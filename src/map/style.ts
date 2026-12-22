// The map style. It is part of the app. Text is drawn with the phone's own fonts, so no font files are loaded.
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

export type Theme = 'dark' | 'light' | 'cabin';
export const EXAGGERATION = 1.3;
export const LAND_TRAIL = 'land-trail';
export const ROUTE = 'route';

const FONT = ['Roboto Medium', 'sans-serif'];
const text = (id: string, source: string, more: Partial<Extract<LayerSpecification, { type: 'symbol' }>>): LayerSpecification => ({
  id, type: 'symbol', source, ...more,
  layout: { 'text-font': FONT, 'text-field': ['get', 'n'], 'text-size': 13, 'text-max-width': 8, 'text-padding': 6, ...more.layout },
  paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(6,18,34,0.82)', 'text-halo-width': 1.4, ...more.paint },
}) as LayerSpecification;

/** Shows a place earlier the more important it is: rank 0 from zoom 2, rank 8 from zoom 8. */
const byRank = (offset: number): ExpressionSpecification => ['step', ['zoom'], ['<=', ['get', 'r'], 1 - offset], 3, ['<=', ['get', 'r'], 2 - offset], 4, ['<=', ['get', 'r'], 3 - offset], 5, ['<=', ['get', 'r'], 5 - offset], 6, ['<=', ['get', 'r'], 7 - offset], 7, true] as unknown as ExpressionSpecification;
const vectorName: ExpressionSpecification = ['coalesce', ['get', 'name:latin'], ['get', 'name']];
const road = (id: string, classes: string[], color: string, width: ExpressionSpecification, more: Record<string, unknown> = {}): LayerSpecification => ({
  id, type: 'line', source: 'vector', 'source-layer': 'transportation', minzoom: 7,
  filter: ['in', ['get', 'class'], ['literal', classes]],
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': color, 'line-width': width, 'line-opacity': 0.8, ...more },
});
const empty = { type: 'FeatureCollection', features: [] } as const;

export function buildStyle(theme: Theme, base = new URL('.', location.href).href): StyleSpecification {
  return {
    version: 8,
    projection: { type: 'vertical-perspective' },
    sources: {
      satellite: { type: 'raster', tiles: ['gps://satellite/{z}/{x}/{y}'], tileSize: 256, maxzoom: 14 },
      terrain: { type: 'raster-dem', tiles: ['gps://terrain/{z}/{x}/{y}'], tileSize: 256, maxzoom: 13, encoding: 'terrarium' },
      vector: { type: 'vector', tiles: ['gps://vector/{z}/{x}/{y}'], minzoom: 6, maxzoom: 14 },
      lines: { type: 'geojson', data: `${base}world/lines.json`, tolerance: 0.6 },
      labels: { type: 'geojson', data: `${base}world/labels.json` },
      regions: { type: 'geojson', data: `${base}world/regions.json` },
      [ROUTE]: { type: 'geojson', data: empty },
      [LAND_TRAIL]: { type: 'geojson', data: empty },
      area: { type: 'geojson', data: empty },
      points: { type: 'geojson', data: empty },
    },
    terrain: { source: 'terrain', exaggeration: EXAGGERATION },
    sky: skyFor(theme),
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#0b1a2c' } },
      { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-fade-duration': 150, ...rasterPaint(theme) } },
      { id: 'area', type: 'fill', source: 'area', paint: { 'fill-color': '#ffb238', 'fill-opacity': 0.22 } },
      { id: 'border', type: 'line', source: 'lines', paint: { 'line-color': '#ffffff', 'line-opacity': 0.5, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 6, 1.4, 10, 2.2], 'line-dasharray': [4, 2] } },
      road('minor', ['minor', 'service', 'track'], '#e9eef3', ['interpolate', ['exponential', 1.6], ['zoom'], 12, 0.4, 16, 5], { 'line-opacity': 0.5 }),
      road('tertiary', ['secondary', 'tertiary'], '#f4efe2', ['interpolate', ['exponential', 1.6], ['zoom'], 9, 0.5, 16, 8]),
      road('primary', ['motorway', 'trunk', 'primary'], '#ffd98a', ['interpolate', ['exponential', 1.6], ['zoom'], 7, 0.7, 16, 11]),
      road('rail', ['rail'], '#d6dde6', ['interpolate', ['linear'], ['zoom'], 9, 0.8, 16, 3], { 'line-dasharray': [3, 1.5] }),
      { id: 'route-shade', type: 'line', source: ROUTE, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#04101f', 'line-width': 6, 'line-opacity': 0.45 } },
      { id: ROUTE, type: 'line', source: ROUTE, layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 2.4, 'line-opacity': 0.9, 'line-dasharray': [2, 1.6] } },
      { id: 'land-trail-shade', type: 'line', source: LAND_TRAIL, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#04101f', 'line-width': 9, 'line-opacity': 0.55 } },
      { id: LAND_TRAIL, type: 'line', source: LAND_TRAIL, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5.5 } },
      text('range', 'regions', { minzoom: 4, maxzoom: 9, filter: ['==', ['get', 'k'], 'range'], layout: { 'text-size': 12, 'text-letter-spacing': 0.2, 'text-transform': 'uppercase' }, paint: { 'text-color': '#f3e2c4' } }),
      text('sea', 'regions', { minzoom: 2, maxzoom: 8, filter: ['!=', ['get', 'k'], 'range'], layout: { 'text-size': 12, 'text-letter-spacing': 0.12 }, paint: { 'text-color': '#b9d9f5' } }),
      text('road-name', 'vector', {
        'source-layer': 'transportation_name', minzoom: 12,
        layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'ref'], vectorName], 'text-size': 11 },
      }),
      text('village', 'vector', {
        'source-layer': 'place', minzoom: 8, filter: ['in', ['get', 'class'], ['literal', ['town', 'village', 'suburb', 'hamlet']]],
        layout: { 'text-field': vectorName, 'text-size': 12, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20] },
      }),
      text('peak', 'labels', {
        minzoom: 7, filter: ['==', ['get', 'k'], 'peak'],
        layout: { 'text-field': ['concat', '▲ ', ['get', 'n'], ['case', ['has', 'e'], ['concat', '\n', ['to-string', ['get', 'e']], ' m'], '']], 'text-size': 11.5 }, paint: { 'text-color': '#ffe7bd' },
      }),
      text('city', 'labels', {
        minzoom: 3, filter: ['all', ['==', ['get', 'k'], 'city'], byRank(0)],
        layout: { 'text-size': ['interpolate', ['linear'], ['get', 'r'], 0, 15, 8, 12], 'symbol-sort-key': ['get', 'r'] },
      }),
      text('capital', 'labels', { minzoom: 2.5, filter: ['all', ['==', ['get', 'k'], 'capital'], byRank(1)], layout: { 'text-size': 14.5, 'symbol-sort-key': ['get', 'r'] }, paint: { 'text-color': '#ffe08f' } }),
      text('country', 'labels', { maxzoom: 7, filter: ['all', ['==', ['get', 'k'], 'country'], byRank(-1)], layout: { 'text-size': ['interpolate', ['linear'], ['zoom'], 1, 11, 5, 17], 'text-letter-spacing': 0.08, 'symbol-sort-key': ['get', 'r'] } }),
      { id: 'points', type: 'circle', source: 'points', paint: { 'circle-radius': 7, 'circle-color': '#ffb238', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } },
      text('points-name', 'points', { layout: { 'text-size': 14, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true } }),
    ],
  };
}

export function rasterPaint(theme: Theme): Record<string, number> {
  if (theme === 'cabin') return { 'raster-brightness-max': 0.3, 'raster-saturation': -0.75, 'raster-contrast': 0.05 };
  if (theme === 'dark') return { 'raster-brightness-max': 0.92, 'raster-saturation': 0.12, 'raster-contrast': 0.06 };
  return { 'raster-brightness-max': 1, 'raster-saturation': 0.15, 'raster-contrast': 0.02 };
}

export function skyFor(theme: Theme): NonNullable<StyleSpecification['sky']> {
  const common = { 'fog-ground-blend': 0.72, 'horizon-fog-blend': 0.7, 'sky-horizon-blend': 0.75 };
  if (theme === 'cabin') return { ...common, 'sky-color': '#060201', 'horizon-color': '#1d0c06', 'fog-color': '#120804', 'atmosphere-blend': 0.15 };
  if (theme === 'dark') return { ...common, 'sky-color': '#1d4f8f', 'horizon-color': '#a9cbea', 'fog-color': '#8fb2d3', 'atmosphere-blend': 0.8 };
  return { ...common, 'sky-color': '#4a8fd6', 'horizon-color': '#dcebf8', 'fog-color': '#c4d9eb', 'atmosphere-blend': 0.85 };
}
