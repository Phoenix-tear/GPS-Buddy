// Makes the small geoid grid in the app: EGM96 (NGA, public domain), one value per degree, in decimetres.
// Usage: node scripts/data/make-geoid.mjs egm96_15.gtx
// Output: 181 rows from 90 N to 90 S, 360 columns from 180 W, signed 16 bit, big-endian.
import fs from 'node:fs';

const gtx = fs.readFileSync(process.argv[2]);
const lat0 = gtx.readDoubleBE(0), lon0 = gtx.readDoubleBE(8), dLat = gtx.readDoubleBE(16), dLon = gtx.readDoubleBE(24);
const rows = gtx.readInt32BE(32), cols = gtx.readInt32BE(36);
const at = (lat, lon) => {
  const r = Math.min(rows - 1, Math.max(0, Math.round((lat - lat0) / dLat)));
  const c = (((Math.round((lon - lon0) / dLon) % cols) + cols) % cols);
  return gtx.readFloatBE(40 + (r * cols + c) * 4);
};
const out = Buffer.alloc(181 * 360 * 2);
for (let r = 0; r <= 180; r++) for (let c = 0; c < 360; c++) out.writeInt16BE(Math.round(at(90 - r, c - 180) * 10), (r * 360 + c) * 2);
fs.mkdirSync('android/app/src/main/assets', { recursive: true });
fs.writeFileSync('android/app/src/main/assets/geoid.bin', out);
console.log({ lat0, lon0, dLat, dLon, rows, cols, bytes: out.length, delhi: at(28.5, 77), leh: at(34, 77.5), srilanka: at(5, 79), iceland: at(65, -18), pole: at(90, 0) });
