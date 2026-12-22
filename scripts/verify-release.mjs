// Downloads the newest release and checks its checksum and signing certificate, without Java.
// It compares the certificate in the APK. The full signature check is done by apksigner in the build.
// Usage: node scripts/verify-release.mjs [base url]
import { createHash, X509Certificate } from 'node:crypto';
import fs from 'node:fs';

const base = process.argv[2] ?? 'https://github.com/Phoenix-tear/GPS-Buddy/releases/latest/download/';
const get = async (name) => {
  const res = await fetch(base + name, { signal: AbortSignal.timeout(100_000) });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  console.log(`downloaded ${res.url.includes('/releases/') ? res.url : name}`);
  return Buffer.from(await res.arrayBuffer());
};
const [apk, sum] = await Promise.all([get('GPS-Buddy.apk'), get('GPS-Buddy.apk.sha256')]);
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

function certificate(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const dir = buf.readUInt32LE(eocd + 16);
  if (buf.toString('latin1', dir - 16, dir) !== 'APK Sig Block 42') throw new Error('The APK has no v2 or v3 signature');
  let p = dir - Number(buf.readBigUInt64LE(dir - 24));
  while (p < dir - 24) {
    const size = Number(buf.readBigUInt64LE(p));
    const id = buf.readUInt32LE(p + 8);
    if (id === 0x7109871a || id === 0xf05368c0) {
      // lengths: all signers, signer, signed data, then the digests block, then the certificates
      const digests = p + 12 + 12;
      const certs = digests + 4 + buf.readUInt32LE(digests);
      const length = buf.readUInt32LE(certs + 4);
      return buf.subarray(certs + 8, certs + 8 + length);
    }
    p += 8 + size;
  }
  throw new Error('No signer found');
}

const cert = certificate(apk);
const expected = fs.readFileSync('docs/SIGNING.md', 'utf8').match(/[0-9a-f]{64}/)[0];
const checks = {
  checksum: sum.toString().startsWith(sha256(apk)),
  certificate: sha256(cert) === expected,
};
console.log(`${(apk.length / 1e6).toFixed(1)} MB, signed by ${new X509Certificate(cert).subject}, ${sha256(cert)}`);
console.log(checks);
process.exitCode = Object.values(checks).every(Boolean) ? 0 : 1;
