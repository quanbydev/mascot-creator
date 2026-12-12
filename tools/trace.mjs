// Vectorizes the exploded Qee reference sheet into clean bezier paths, one per
// body part / detail layer. Output: src/character/traced.js (reference-pixel coords).
//
//   node tools/trace.mjs
//
// Only needs re-running if reference.jpeg changes; the rig in src/character/rig.js
// consumes the traced paths and places them around per-part pivots.
import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import potrace from 'potrace';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const img = jpeg.decode(fs.readFileSync(path.join(ROOT, 'reference.jpeg')));
const { width: W, height: H, data } = img;
// The sheet is designed at 1500 px wide and rendered larger, so traced edges are
// smooth. Points and positions below are in design px; S converts to image px.
const S = W / 1500;

// Palette sampled from the reference (Qee parts sheet).
const CLASSES = {
  white: [255, 255, 255],
  body: [0x4f, 0x1f, 0x9a],
  shade: [0x43, 0x1a, 0x86],
  cream: [0xfb, 0xf3, 0xe4],
  orange: [0xe8, 0x94, 0x3a],
};
const classNames = Object.keys(CLASSES);
const cls = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) {
  let best = 0, bd = Infinity;
  classNames.forEach((n, k) => {
    const c = CLASSES[n];
    const d = (data[i * 4] - c[0]) ** 2 + (data[i * 4 + 1] - c[1]) ** 2 + (data[i * 4 + 2] - c[2]) ** 2;
    if (d < bd) { bd = d; best = k; }
  });
  cls[i] = best;
}
const C = Object.fromEntries(classNames.map((n, k) => [n, k]));

// Connected components of "ink" (anything not paper/shadow).
const ink = (p) => { const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2]; return (r + g + b) / 3 < 200 || (r > 200 && r - b > 10); };
const label = new Int32Array(W * H).fill(-1);
const comps = [];
for (let p0 = 0; p0 < W * H; p0++) {
  if (label[p0] >= 0 || !ink(p0)) continue;
  const id = comps.length, stack = [p0], c = { id, n: 0, x0: W, y0: H, x1: 0, y1: 0 };
  label[p0] = id;
  while (stack.length) {
    const q = stack.pop(), x = q % W, y = (q / W) | 0;
    c.n++; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y);
    for (const r of [q - 1, q + 1, q - W, q + W]) {
      if (r < 0 || r >= W * H || label[r] >= 0 || !ink(r)) continue;
      if (Math.abs((r % W) - x) > 1) continue;
      label[r] = id; stack.push(r);
    }
  }
  comps.push(c);
}
const big = comps.filter((c) => c.n > 150 * S * S);
const compAt = (x, y) => label[Math.round(y * S) * W + Math.round(x * S)];

// Morphology helpers on a boolean mask.
let BOX = [0, 0, W - 1, H - 1]; // morphology only runs inside the current part's box
function morph(mask, r, erode) {
  const out = new Uint8Array(W * H);
  for (let y = BOX[1]; y <= BOX[3]; y++) for (let x = BOX[0]; x <= BOX[2]; x++) {
    let v = erode ? 1 : 0;
    for (let dy = -r; dy <= r && (erode ? v : !v); dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const xx = x + dx, yy = y + dy;
      const m = xx >= 0 && yy >= 0 && xx < W && yy < H ? mask[yy * W + xx] : 0;
      if (erode && !m) { v = 0; break; }
      if (!erode && m) { v = 1; break; }
    }
    out[y * W + x] = v;
  }
  return out;
}
const open = (m, r = 2) => morph(morph(m, r, true), r, false);
const close = (m, r = 2) => morph(morph(m, r, false), r, true);

function maskFor(comp, pred, { clean = 0, fill = 0 } = {}) {
  let m = new Uint8Array(W * H);
  for (let y = comp.y0; y <= comp.y1; y++) for (let x = comp.x0; x <= comp.x1; x++) {
    const p = y * W + x;
    if (label[p] === comp.id && pred(p, x / S, y / S)) m[p] = 1;
  }
  const pad = Math.ceil(12 * S);
  BOX = [Math.max(0, comp.x0 - pad), Math.max(0, comp.y0 - pad), Math.min(W - 1, comp.x1 + pad), Math.min(H - 1, comp.y1 + pad)];
  if (clean) m = open(m, Math.round(clean * S));
  if (fill) m = close(m, Math.round(fill * S)); // seal notches left where other parts overlapped
  return m;
}

function traceMask(mask) {
  const png = new PNG({ width: W, height: H });
  for (let i = 0; i < W * H; i++) {
    const v = mask[i] ? 0 : 255;
    png.data[i * 4] = png.data[i * 4 + 1] = png.data[i * 4 + 2] = v; png.data[i * 4 + 3] = 255;
  }
  const buf = PNG.sync.write(png);
  return new Promise((res, rej) => {
    const t = new potrace.Potrace({ turdSize: Math.round(20 * S * S), alphaMax: 1.0, optCurve: true, optTolerance: 0.4 * S, threshold: 128 });
    t.loadImage(buf, (err) => {
      if (err) return rej(err);
      const tag = t.getPathTag();
      // back to design px
      const d = / d="([^"]+)"/.exec(tag)[1].trim().replace(/-?\d+(\.\d+)?/g, (n) => String(+(n / S).toFixed(3)));
      // drop specks: sub-paths smaller than 14 design px across (classification noise on soft edges)
      res(d.split(/(?=M)/).filter((sub) => {
        const n = sub.match(/-?\d+(\.\d+)?/g).map(Number);
        const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
        return Math.max(...xs) - Math.min(...xs) > 14 && Math.max(...ys) - Math.min(...ys) > 14;
      }).join(''));
    });
  });
}

const byPoint = (x, y) => big.find((c) => c.id === compAt(x, y));
// One sample point inside each exploded part on the sheet.
const P = {
  head: byPoint(750, 86),
  tuftL: byPoint(174, 134), tuftR: byPoint(1276, 134),
  beak: byPoint(220, 273),
  hood: byPoint(1058, 382),
  bib: byPoint(270, 452),
  body: byPoint(750, 669),
  fluff: byPoint(240, 958),
  footL: byPoint(676, 969), footR: byPoint(864, 969),
};
for (const [k, v] of Object.entries(P)) if (!v) throw new Error('missing part ' + k);

const any = () => true;
const is = (...names) => (p) => names.some((n) => cls[p] === C[n]);
const jobs = {
  head: [P.head, any, { fill: 3 }], face: [P.head, is('cream'), { clean: 1 }],
  tuftL: [P.tuftL, any], tuftR: [P.tuftR, any],
  beak: [P.beak, any],
  hood: [P.hood, any], bib: [P.bib, any],
  torso: [P.body, any, { fill: 3 }], pocket: [P.body, is('shade'), { clean: 1 }],
  fluff: [P.fluff, any],
  footL: [P.footL, any], footR: [P.footR, any],
};

const out = { source: 'reference.jpeg', width: W, height: H, parts: {} };
for (const [name, [comp, pred, opts]] of Object.entries(jobs)) {
  const m = maskFor(comp, pred, opts);
  let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0;
  for (let i = 0; i < W * H; i++) if (m[i]) { n++; const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const d = await traceMask(m);
  out.parts[name] = { d, bbox: [x0, y0, x1 + 1, y1 + 1], area: n };
  console.log(name.padEnd(13), `${n}px`.padStart(8), [x0, y0, x1 + 1, y1 + 1].join(','));
}
fs.mkdirSync(path.join(ROOT, 'src/character'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'src/character/traced.js'),
  '// Generated by tools/trace.mjs from reference.jpeg. Do not edit by hand.\n' +
  `export default ${JSON.stringify(out, null, 1)};\n`);
console.log('wrote src/character/traced.js');
