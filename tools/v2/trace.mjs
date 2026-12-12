// Trace every part mask to a smooth vector path (coordinates in the figure's own pixels).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/home/claude/mascot-creator/package.json');
const { PNG } = require('pngjs');
const { setPotrace, traceMask } = await import('/home/claude/mascot-creator/src/maker/trace.js');
setPotrace(require('potrace/lib/Potrace.js'));
for (const fig of ['wink', 'sit', 'wave']) {
  const j = JSON.parse(fs.readFileSync(`tr/${fig}.json`, 'utf8')), U = j.u;
  for (const c of j.comps) {
    const png = PNG.sync.read(fs.readFileSync(`tr/${fig}_${c.id}.png`));
    const n = png.width * png.height, mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) mask[i] = png.data[i * 4] > 127 ? 1 : 0;
    c.d = traceMask(mask, png.width, png.height, (x, y) => [x / U, y / U], { minSize: 3, turd: 6 });
  }
  j.comps = j.comps.filter((c) => c.d);
  fs.writeFileSync(`tr/${fig}.traced.json`, JSON.stringify(j));
  console.log(fig, j.comps.length, 'paths');
}
