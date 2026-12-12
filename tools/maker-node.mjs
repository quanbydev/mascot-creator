// Node helpers for the mascot maker: decode PNG/JPEG and plug in potrace.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { setPotrace } from '../src/maker/trace.js';

const require = createRequire(import.meta.url);
setPotrace(require('potrace/lib/Potrace.js'));

export function readImage(file) {
  const buf = fs.readFileSync(file);
  if (buf[0] === 0x89) { const p = PNG.sync.read(buf); return { width: p.width, height: p.height, data: p.data }; }
  const j = jpeg.decode(buf, { useTArray: true });
  return { width: j.width, height: j.height, data: j.data };
}
