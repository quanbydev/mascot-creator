// Mask -> smooth bezier path with potrace. Potrace is injected (Node: the npm
// package; browser: the bundle built into web/vendor/potrace.js) and fed pixels
// directly, so no image library is involved.
import { parsePath, transformContours, contoursToSvg } from '../riv/path.js';

let PotraceCtor = null;
export const setPotrace = (P) => { PotraceCtor = P; };

/**
 * mask: Uint8Array (1 = inside) of size W x H. `map(x, y)` converts mask pixels
 * to output coordinates. Sub-paths smaller than `minSize` mask px are dropped.
 */
export function traceMask(mask, W, H, map, { minSize = 12, turd = 40 } = {}) {
  if (!PotraceCtor) throw new Error('potrace not set (call setPotrace first)');
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { const v = mask[i] ? 0 : 255; rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v; rgba[i * 4 + 3] = 255; }
  const fake = { bitmap: { width: W, height: H, data: rgba }, scan(x0, y0, w, h, f) { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f(x, y, (y * W + x) * 4); } };
  const t = new PotraceCtor({ turdSize: turd, alphaMax: 1.0, optCurve: true, optTolerance: 1.2, threshold: 128 });
  t._processLoadedImage(fake);
  t._imageLoaded = true;
  const tag = t.getPathTag();
  const m = / d="([^"]*)"/.exec(tag);
  if (!m || !m[1].trim()) return '';
  const contours = parsePath(m[1].trim()).filter((c) => {
    const xs = c.points.map((p) => p.x), ys = c.points.map((p) => p.y);
    return Math.max(...xs) - Math.min(...xs) >= minSize && Math.max(...ys) - Math.min(...ys) >= minSize;
  });
  if (!contours.length) return '';
  return contoursToSvg(transformContours(contours, map));
}
