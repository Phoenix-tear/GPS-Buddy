// Makes the offline places, borders and labels in public/world from Natural Earth and OurAirports (both public domain).
// Usage: node scripts/data/make-world.mjs folder-with-downloads
import fs from 'node:fs';

const dir = process.argv[2];
const read = (n) => JSON.parse(fs.readFileSync(`${dir}/${n}.geojson`, 'utf8')).features;
const r = (v, d = 3) => Number(v.toFixed(d));
const write = (name, data) => {
  fs.mkdirSync('public/world', { recursive: true });
  const s = JSON.stringify(data);
  fs.writeFileSync(`public/world/${name}.json`, s);
  console.log(name, `${(s.length / 1000).toFixed(0)} kB`);
};
const feature = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const collection = (features) => ({ type: 'FeatureCollection', features });
function round(g, d) {
  const walk = (c) => {
    if (typeof c[0] === 'number') return [r(c[0], d), r(c[1], d)];
    const out = c.map(walk);
    return typeof out[0]?.[0] === 'number' ? out.filter((p, i) => i === 0 || p[0] !== out[i - 1][0] || p[1] !== out[i - 1][1]) : out;
  };
  return { type: g.type, coordinates: walk(g.coordinates) };
}

const code = (p) => (p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.ISO_A2 !== '-99' ? p.ISO_A2 : p.ADM0_A3);
const countries = read('ne_50m_admin_0_countries');
write('countries', countries.map((f) => {
  const g = round(f.geometry, 2);
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p.filter((ring) => ring.length > 3)).filter((p) => p.length);
  return { code: code(f.properties), name: f.properties.NAME_EN || f.properties.NAME, polys: polys.map((p) => p.map((ring) => ring.flat())) };
}));

// CSV with quotes.
const rows = fs.readFileSync(`${dir}/airports.csv`, 'utf8').split('\n').filter(Boolean).map((l) => [...l.matchAll(/("([^"]|"")*"|[^,]*)(,|\r?$)/g)].map((m) => m[1].replace(/^"|"$/g, '').replaceAll('""', '"')));
const head = rows[0], col = (n) => head.indexOf(n);
const size = { large_airport: 3, medium_airport: 2, small_airport: 1 };
const airports = rows.slice(1).filter((a) => /^[A-Z]{3}$/.test(a[col('iata_code')]) && size[a[col('type')]] && (a[col('scheduled_service')] === 'yes' || size[a[col('type')]] > 1))
  .map((a) => [a[col('iata_code')], a[col('name')], a[col('municipality')], a[col('iso_country')], r(Number(a[col('latitude_deg')]), 4), r(Number(a[col('longitude_deg')]), 4), Math.round(Number(a[col('elevation_ft')] || 0) * 0.3048), size[a[col('type')]]]);
const cities = read('ne_10m_populated_places_simple').map(({ properties: p }) => [p.name, p.iso_a2 === '-99' ? '' : p.iso_a2, r(p.latitude), r(p.longitude), p.pop_max, p.scalerank]).filter((c) => c[4] > 0 || c[5] < 8).sort((a, b) => b[4] - a[4]);
write('places', { airports, cities });

const labels = [
  ...countries.filter((f) => f.properties.LABELRANK < 7).map((f) => feature({ type: 'Point', coordinates: [r(f.properties.LABEL_X, 2), r(f.properties.LABEL_Y, 2)] }, { k: 'country', n: f.properties.NAME_EN || f.properties.NAME, r: f.properties.LABELRANK })),
  ...read('ne_10m_populated_places_simple').filter((f) => f.properties.scalerank <= 7).map(({ properties: p }) => feature({ type: 'Point', coordinates: [r(p.longitude), r(p.latitude)] }, { k: p.adm0cap ? 'capital' : 'city', n: p.name, r: p.scalerank })),
  ...read('ne_10m_geography_regions_elevation_points').filter((f) => f.properties.name && f.properties.elevation > 0 && f.properties.featurecla === 'mountain').map(({ properties: p, geometry: g }) => feature({ type: 'Point', coordinates: g.coordinates.slice(0, 2).map((v) => r(v)) }, { k: 'peak', n: p.name, r: p.scalerank, e: Math.round(p.elevation) })),
];
write('labels', collection(labels));
const area = (f, k) => {
  // Label point: middle of the largest ring's box.
  const rings = f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p) => p[0]);
  const ring = rings.sort((a, b) => b.length - a.length)[0];
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  return feature({ type: 'Point', coordinates: [r((Math.min(...xs) + Math.max(...xs)) / 2, 2), r((Math.min(...ys) + Math.max(...ys)) / 2, 2)] }, { k, n: f.properties.name_en || f.properties.name || f.properties.NAME_EN || f.properties.NAME, r: f.properties.scalerank ?? f.properties.SCALERANK ?? 5 });
};
write('regions', collection([
  ...read('ne_10m_geography_regions_polys').filter((f) => /Range|Desert|Plateau/i.test(f.properties.FEATURECLA ?? f.properties.featurecla) && (f.properties.SCALERANK ?? f.properties.scalerank) <= 5).map((f) => area(f, 'range')),
  ...read('ne_50m_geography_marine_polys').filter((f) => (f.properties.scalerank ?? 9) <= 4).map((f) => area(f, 'sea')),
  ...read('ne_50m_lakes').filter((f) => f.properties.name && f.properties.scalerank <= 4).map((f) => area(f, 'lake')),
].filter((f) => f.properties.n)));
write('lines', collection([
  ...read('ne_50m_admin_0_boundary_lines_land').map((f) => feature(round(f.geometry, 2), { k: 'border' })),
  ...read('ne_50m_rivers_lake_centerlines').filter((f) => f.geometry).map((f) => feature(round(f.geometry, 2), { k: 'river', n: f.properties.name_en || f.properties.name || '', r: f.properties.scalerank })),
]));
console.log(airports.length, 'airports', cities.length, 'cities', labels.length, 'labels');
for (const c of ['DEL', 'IXL', 'BOM', 'LHR']) console.log(airports.find((a) => a[0] === c)?.join(' | '));
