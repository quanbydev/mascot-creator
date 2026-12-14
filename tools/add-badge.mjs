// Put a real image (a logo or seal the owner supplied) on a mascot, embedded in the .riv.
// It replaces a round "mount" drawn on the body in a given colour, and moves with the body.
// usage: node tools/add-badge.mjs model.json image.png out.riv --mount "#f2c94c"
import fs from 'node:fs';
import { compileModel } from '../src/riv/compile.js';
const [modelFile, imageFile, outFile] = process.argv.slice(2);
const flag = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
if (!outFile) { console.error('usage: node tools/add-badge.mjs model.json image.png out.riv [--mount "#f2c94c"] [--scale 1]'); process.exit(1); }
const model = JSON.parse(fs.readFileSync(modelFile, 'utf8'));
const bytes = new Uint8Array(fs.readFileSync(imageFile));
const dv = new DataView(bytes.buffer, bytes.byteOffset);
if (dv.getUint32(0) !== 0x89504e47) { console.error('The image must be a PNG.'); process.exit(1); }
const width = dv.getUint32(16), height = dv.getUint32(20);
// the mount: the largest shape filled with the mount colour
const want = flag('mount', '#f2c94c').toLowerCase();
const colour = (s) => (model.palette[s.fill] || s.fill || '').toLowerCase();
const box = (d) => { const n = (d.match(/-?\d+(\.\d+)?/g) || []).map(Number); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i + 1 < n.length; i += 2) { x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]); } return [x0, y0, x1, y1]; };
const mounts = model.shapes.filter((s) => s.d && colour(s) === want && !s.id.endsWith('Outline')).map((s) => ({ s, b: box(s.d) })).sort((a, b) => (b.b[2] - b.b[0]) - (a.b[2] - a.b[0]));
if (!mounts.length) { console.error(`No shape with the mount colour ${want}.`); process.exit(1); }
const { s: mount, b } = mounts[0], size = Math.max(b[2] - b[0], b[3] - b[1]) * +flag('scale', 1);
model.assets = [{ name: 'badge', width, height, bytes }];
// draw it just above the last shape of the mount's own node, so arms and held items stay in front
const last = model.shapes.map((s) => s.parent).lastIndexOf(mount.parent);
model.shapes.splice(last + 1, 0, { id: 'badgeImage', parent: mount.parent, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, image: { asset: 0, size } });
const riv = compileModel(model);
fs.writeFileSync(outFile, riv);
console.log(`${outFile} ${(riv.length / 1024).toFixed(1)} KB · badge ${Math.round(size)} px on "${mount.parent}" at ${Math.round((b[0] + b[2]) / 2)}, ${Math.round((b[1] + b[3]) / 2)}`);
