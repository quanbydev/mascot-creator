// Put a real image (a logo or seal the owner supplied) on a mascot, embedded in the .riv.
// usage: node tools/add-badge.mjs model.json image.png out.riv [--mount "#f2c94c"] [--scale 1]
// Without --mount it uses the largest round shape on the body.
import fs from 'node:fs';
import { compileModel } from '../src/riv/compile.js';
import { addBadge } from '../src/maker/badge.js';
const [modelFile, imageFile, outFile] = process.argv.slice(2);
const flag = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
if (!outFile) { console.error('usage: node tools/add-badge.mjs model.json image.png out.riv [--mount "#f2c94c"] [--scale 1]'); process.exit(1); }
const model = JSON.parse(fs.readFileSync(modelFile, 'utf8'));
const bytes = new Uint8Array(fs.readFileSync(imageFile)), dv = new DataView(bytes.buffer, bytes.byteOffset);
if (dv.getUint32(0) !== 0x89504e47) { console.error('The image must be a PNG.'); process.exit(1); }
const r = addBadge(model, { bytes, width: dv.getUint32(16), height: dv.getUint32(20) }, { colour: flag('mount', null), scale: +flag('scale', 1) });
const riv = compileModel(r.model); fs.writeFileSync(outFile, riv);
console.log(`${outFile} ${(riv.length / 1024).toFixed(1)} KB · badge ${Math.round(r.size)} px on "${r.parent}" at ${r.at.map(Math.round).join(', ')}`);
