// Pixel helpers for the mascot maker. Images are { width, height, data } with
// RGBA bytes (canvas ImageData or a decoded PNG/JPEG). No DOM, no Node APIs.

export const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
export function hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function fromHsl(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  if (s === 0) return [l, l, l].map((v) => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [f(p, q, h + 1 / 3), f(p, q, h), f(p, q, h - 1 / 3)].map((v) => Math.round(v * 255));
}
export const hex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function crop(img, x0, y0, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, y0 + y);
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, x0 + x), si = (sy * img.width + sx) * 4, di = (y * w + x) * 4;
      // composite transparency onto white
      const a = img.data[si + 3] / 255;
      out[di] = 255 + (img.data[si] - 255) * a; out[di + 1] = 255 + (img.data[si + 1] - 255) * a; out[di + 2] = 255 + (img.data[si + 2] - 255) * a; out[di + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

/** Background = near-white pixels connected to the border (so enclosed white, like eye whites, stays). */
export function backgroundMask(img, { tol = 22, clearWhite = false } = {}) {
  const { width: W, height: H, data } = img, N = W * H;
  const white = new Uint8Array(N);
  for (let i = 0; i < N; i++) white[i] = 255 * 3 - data[i * 4] - data[i * 4 + 1] - data[i * 4 + 2] < tol * 1.6 ? 1 : 0;
  if (clearWhite) return white;
  const bg = new Uint8Array(N), stack = [];
  const push = (i) => { if (white[i] && !bg[i]) { bg[i] = 1; stack.push(i); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % W;
    if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (i >= W) push(i - W); if (i < N - W) push(i + W);
  }
  return bg;
}

/** Palette of the flat colours in an image: only "solid" pixels (uniform 3x3) vote, so anti-aliasing is ignored. */
export function palette(img, bg, { maxColors = 12, mergeDist = 13, minShare = 0.0008 } = {}) {
  const { width: W, height: H, data } = img;
  const samples = [];
  const step = Math.max(1, Math.round(Math.sqrt((W * H) / 60000)));
  for (let y = 1; y < H - 1; y += step) for (let x = 1; x < W - 1; x += step) {
    const i = y * W + x;
    if (bg[i]) continue;
    let solid = true;
    for (const j of [i - 1, i + 1, i - W, i + W]) if (bg[j] || Math.abs(data[j * 4] - data[i * 4]) + Math.abs(data[j * 4 + 1] - data[i * 4 + 1]) + Math.abs(data[j * 4 + 2] - data[i * 4 + 2]) > 18) { solid = false; break; }
    if (solid) samples.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
  }
  if (!samples.length) return [];
  // k-means++ with a fixed seed so results are repeatable
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const centers = [samples[Math.floor(rnd() * samples.length)].slice()];
  while (centers.length < Math.min(maxColors, samples.length)) {
    const d2 = samples.map((s) => Math.min(...centers.map((c) => dist(s, c))) ** 2);
    const tot = d2.reduce((a, b) => a + b, 0); if (tot === 0) break;
    let r = rnd() * tot, k = 0; while (r > d2[k]) r -= d2[k++];
    centers.push(samples[Math.min(k, samples.length - 1)].slice());
  }
  let assign = new Int32Array(samples.length);
  for (let it = 0; it < 12; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    samples.forEach((s, i) => { let b = 0, bd = Infinity; centers.forEach((c, k) => { const d = dist(s, c); if (d < bd) { bd = d; b = k; } }); assign[i] = b; const t = sum[b]; t[0] += s[0]; t[1] += s[1]; t[2] += s[2]; t[3]++; });
    sum.forEach((t, k) => { if (t[3]) centers[k] = [t[0] / t[3], t[1] / t[3], t[2] / t[3]]; });
  }
  const count = centers.map(() => 0); assign.forEach((k) => count[k]++);
  let cols = centers.map((c, k) => ({ rgb: c, n: count[k] })).filter((c) => c.n > 0);
  // merge near-identical colours
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let a = 0; a < cols.length; a++) for (let b = a + 1; b < cols.length; b++) if (dist(cols[a].rgb, cols[b].rgb) < mergeDist) {
      const n = cols[a].n + cols[b].n;
      cols[a] = { rgb: cols[a].rgb.map((v, i) => (v * cols[a].n + cols[b].rgb[i] * cols[b].n) / n), n }; cols.splice(b, 1); merged = true; break outer;
    }
  }
  const total = cols.reduce((a, c) => a + c.n, 0);
  return cols.filter((c) => c.n / total >= minShare).sort((a, b) => b.n - a.n).map((c) => ({ rgb: c.rgb.map(Math.round), share: c.n / total }));
}

/**
 * Label every pixel: 0 = background, k+1 = palette colour k. Optionally upscaled
 * (bilinear) by U for smooth tracing. Edge pixels are anti-aliased against the
 * white background, so each colour is matched as "palette colour blended with
 * white": the faint fringe of a dark part is not mistaken for a light colour.
 */
export function labels(img, bg, pal, U = 1) {
  const { width: W, height: H, data } = img, w = W * U, h = H * U;
  const out = new Uint8Array(w * h);
  const P = pal.map((p) => p.rgb), D = P.map((p) => [p[0] - 255, p[1] - 255, p[2] - 255]), DD = D.map((d) => d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(H - 1.001, Math.max(0, (y + 0.5) / U - 0.5)), y0 = Math.floor(fy), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(W - 1.001, Math.max(0, (x + 0.5) / U - 0.5)), x0 = Math.floor(fx), tx = fx - x0;
      const i00 = y0 * W + x0, ids = [i00, i00 + 1, i00 + W, i00 + W + 1];
      const wts = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty];
      let bgv = 0, r = 0, g = 0, b = 0;
      for (let k = 0; k < 4; k++) { const j = ids[k] * 4, wk = wts[k]; bgv += bg[ids[k]] * wk; r += data[j] * wk; g += data[j + 1] * wk; b += data[j + 2] * wk; }
      if (bgv >= 0.5) continue;
      const nearBg = bgv > 0 || bg[ids[0]] || bg[ids[1]] || bg[ids[2]] || bg[ids[3]];
      let best = 0, bd = Infinity;
      for (let k = 0; k < P.length; k++) {
        let d;
        if (nearBg) {
          // best blend a*P + (1-a)*white, a in [0.35, 1]
          const cr = r - 255, cg = g - 255, cb = b - 255;
          const a = Math.max(0.35, Math.min(1, (cr * D[k][0] + cg * D[k][1] + cb * D[k][2]) / DD[k]));
          d = (cr - a * D[k][0]) ** 2 + (cg - a * D[k][1]) ** 2 + (cb - a * D[k][2]) ** 2;
        } else d = (r - P[k][0]) ** 2 + (g - P[k][1]) ** 2 + (b - P[k][2]) ** 2;
        if (d < bd) { bd = d; best = k; }
      }
      out[y * w + x] = best + 1;
    }
  }
  return { width: w, height: h, data: out };
}

/** Connected components of mask (Uint8Array, 1 = in). Returns [{ id, n, x0, y0, x1, y1, cx, cy }] and the label map. */
export function components(mask, W, H, minArea = 1) {
  const lab = new Int32Array(W * H).fill(-1), comps = [], stack = [];
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || lab[s] >= 0) continue;
    const c = { id: comps.length, n: 0, x0: W, y0: H, x1: 0, y1: 0, sx: 0, sy: 0 };
    lab[s] = c.id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0;
      c.n++; c.sx += x; c.sy += y; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const j of nb) if (j >= 0 && mask[j] && lab[j] < 0) { lab[j] = c.id; stack.push(j); }
    }
    c.cx = c.sx / c.n; c.cy = c.sy / c.n;
    comps.push(c);
  }
  return { comps: comps.filter((c) => c.n >= minArea), lab };
}

export function dilate(mask, W, H, r) {
  if (r <= 0) return mask;
  let cur = mask;
  for (let k = 0; k < r; k++) {
    const out = new Uint8Array(cur);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (cur[i]) continue;
      if ((x > 0 && cur[i - 1]) || (x < W - 1 && cur[i + 1]) || (y > 0 && cur[i - W]) || (y < H - 1 && cur[i + W])) out[i] = 1;
    }
    cur = out;
  }
  return cur;
}
export function erode(mask, W, H, r) {
  const inv = mask.map((v) => (v ? 0 : 1));
  return dilate(inv, W, H, r).map((v) => (v ? 0 : 1));
}
export function fillHoles(mask, W, H) {
  const outside = new Uint8Array(W * H), stack = [];
  const push = (i) => { if (!mask[i] && !outside[i]) { outside[i] = 1; stack.push(i); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (stack.length) { const i = stack.pop(), x = i % W; if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (i >= W) push(i - W); if (i < W * H - W) push(i + W); }
  return outside.map((v) => (v ? 0 : 1));
}
