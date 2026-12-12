// Builds a mascot from an upload in the mascot format.
//
//   node tools/make-mascot.mjs upload.png out-dir [--name Qee]
//
// Writes <name>.riv, <name>.model.json, <name>.svg (rest pose) and report.json.
import fs from 'node:fs';
import path from 'node:path';
import { readImage } from './maker-node.mjs';
import { analyze } from '../src/maker/analyze.js';
import { buildMascot } from '../src/maker/build.js';
import { compileModel } from '../src/riv/compile.js';
import { modelToSvg } from '../src/riv/svg.js';

const [file, outDir = 'out'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const nameArg = process.argv.indexOf('--name');
const name = nameArg > 0 ? process.argv[nameArg + 1] : 'Mascot';
if (!file) { console.error('usage: node tools/make-mascot.mjs upload.png out-dir [--name Name]'); process.exit(1); }
const t0 = Date.now();
const an = analyze(readImage(file), { onProgress: (m) => process.stdout.write(`\r${m.padEnd(40)}`) });
console.log('');
for (const e of an.report.errors) console.log('ERROR  ', e);
for (const w of an.report.warnings) console.log('warning', w);
if (an.report.errors.length) process.exit(1);
const model = buildMascot(an, { name, autoBlush: !process.argv.includes('--no-blush') });
const riv = compileModel(model);
fs.mkdirSync(outDir, { recursive: true });
const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
fs.writeFileSync(path.join(outDir, `${base}.riv`), riv);
fs.writeFileSync(path.join(outDir, `${base}.model.json`), JSON.stringify(model));
fs.writeFileSync(path.join(outDir, `${base}.svg`), modelToSvg({ ...model, shapes: model.shapes.filter((s) => !s.id.endsWith('Outline')) }));
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ ...an.report, face: { eyes: an.parts.head.face.eyes.length, brows: an.parts.head.face.brows.length, mouth: !!an.parts.head.face.mouth, cheeks: an.parts.head.face.cheeks.length } }, null, 1));
console.log(`${base}.riv ${(riv.length / 1024).toFixed(1)} KB · ${model.nodes.length} nodes · ${model.shapes.length} shapes · ${model.animations.length} animations · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log('poses:', model.meta.poses.join(', '));
console.log('inputs:', model.meta.inputs.map((i) => `${i.name}:${i.type}`).join(', '));
