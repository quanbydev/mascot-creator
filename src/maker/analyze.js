// Reads an upload in the mascot format (see format.js) and turns it into a
// description of the character: traced colour regions per part, measured arms,
// and the face features (eyes, brows, mouth, cheeks) found on the head, which
// the rig replaces with animated versions. All coordinates are cell ("frame")
// pixels; the rig scales them.
import { GRID, SLOTS } from './format.js';
import { crop, backgroundMask, palette, labels, components, dilate, erode, fillHoles, hsl, lum, dist, hex } from './raster.js';
import { traceMask } from './trace.js';

const U = 3; // tracing resolution multiplier (smooth curves from anti-aliased edges)

export function analyze(img, { onProgress = () => {} } = {}) {
  const report = { errors: [], warnings: [], found: [] };
  const cw = img.width / GRID.cols, ch = img.height / GRID.rows;
  if (Math.abs(cw - ch) / cw > 0.03) {
    report.errors.push(`The image must be 5:3 (5 x 3 square cells). This one is ${img.width} x ${img.height}.`);
    return { report };
  }
  const C = Math.round(Math.min(cw, ch));
  if (C < 300) report.warnings.push(`Cells are only ${C} px; 600 px or more gives cleaner curves.`);

  const colors = []; // global palette: [{ key, rgb }]
  const keyOf = (rgb) => {
    for (const c of colors) if (dist(c.rgb, rgb) < 10) return c.key;
    const key = `c${colors.length}`; colors.push({ key, rgb, hex: hex(rgb) }); return key;
  };

  const parts = {};
  SLOTS.forEach((slot, si) => {
    onProgress(`Reading ${slot.label.toLowerCase()}`, si / SLOTS.length);
    const [col, row] = slot.cell;
    const cell = crop(img, Math.round(col * cw), Math.round(row * ch), C, C);
    const bg = backgroundMask(cell, { clearWhite: slot.clearWhite });
    let fg = 0; for (let i = 0; i < bg.length; i++) if (!bg[i]) fg++;
    if (fg < C * C * 0.0006) {
      if (slot.required) report.errors.push(`Missing: ${slot.label} (cell ${si + 1}).`);
      return;
    }
    // touching the cell edge usually means the part was cropped
    let edge = 0; for (let i = 0; i < C; i++) edge += (1 - bg[i]) + (1 - bg[(C - 1) * C + i]) + (1 - bg[i * C]) + (1 - bg[i * C + C - 1]);
    if (edge > C * 0.02) report.warnings.push(`${slot.label} touches the edge of its cell; it may be cut off.`);
    const pal = palette(cell, bg);
    if (pal.length > 9) report.warnings.push(`${slot.label} has many colours; flat colours work best.`);
    const keys = pal.map((p) => keyOf(p.rgb));
    const part = { id: slot.id, size: C, keys };
    if (slot.id === 'head') Object.assign(part, readFace(cell, bg, pal, keys, C, report));
    if (slot.id === 'armL' || slot.id === 'armR') Object.assign(part, measureArm(cell, bg, pal, keys));
    else Object.assign(part, traceRegions(cell, bg, pal, keys, slot, part));
    parts[slot.id] = part;
    report.found.push(slot.id);
  });
  return { report, parts, colors, cell: C };
}

// ---------------------------------------------------------------------------
// Regions: a filled silhouette in the part's base colour, then every other
// colour region on top (largest first). Tiny overlaps hide anti-alias seams.

function bboxOfMask(mask, W, H) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}

function traceRegions(cell, bg, pal, keys, slot, part) {
  // work on the part's bounding box only
  const fgMask = bg.map((v) => (v ? 0 : 1));
  const bb = bboxOfMask(fgMask, cell.width, cell.height);
  const pad = 4, ox = Math.max(0, bb[0] - pad), oy = Math.max(0, bb[1] - pad);
  const w = Math.min(cell.width, bb[2] + pad + 1) - ox, h = Math.min(cell.height, bb[3] + pad + 1) - oy;
  const sub = crop(cell, ox, oy, w, h);
  const sbg = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sbg[y * w + x] = bg[(oy + y) * cell.width + ox + x];
  const L = labels(sub, sbg, pal, U), W = L.width, H = L.height;
  const map = (x, y) => [ox + x / U, oy + y / U];
  const opts = { minSize: 3 * U, turd: 6 * U * U };

  let sil = L.data.map((v) => (v ? 1 : 0));
  if (!slot.clearWhite) sil = fillHoles(sil, W, H);
  // base colour = the colour along the outside edge
  const edgeCount = pal.map(() => 0);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (!L.data[i]) continue;
    if (!L.data[i - 1] || !L.data[i + 1] || !L.data[i - W] || !L.data[i + W]) edgeCount[L.data[i] - 1]++;
  }
  const base = edgeCount.indexOf(Math.max(...edgeCount));
  const out = { bbox: [bb[0], bb[1], bb[2] + 1, bb[3] + 1], base: keys[base], silhouette: traceMask(sil, W, H, map, opts), regions: [] };

  const areaOf = pal.map(() => 0); for (const v of L.data) if (v) areaOf[v - 1]++;
  const total = areaOf.reduce((a, b) => a + b, 0);
  const order = pal.map((_, k) => k).filter((k) => k !== base && areaOf[k] > total * 0.0015).sort((a, b) => areaOf[b] - areaOf[a]);
  for (const k of order) {
    const m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) m[i] = L.data[i] === k + 1 ? 1 : 0;
    if (part.splitComponents) {
      // per component, so the face can sort features into their own layer
      const { comps, lab } = components(m, W, H, opts.turd);
      for (const c of comps) {
        const cm = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) cm[i] = lab[i] === c.id ? 1 : 0;
        const d = traceMask(dilate(cm, W, H, 1), W, H, map, opts);
        if (d) out.regions.push({ key: keys[k], d, area: c.n / (U * U), bbox: [ox + c.x0 / U, oy + c.y0 / U, ox + (c.x1 + 1) / U, oy + (c.y1 + 1) / U], touchesEdge: touches(c, lab, sil, W, H) });
      }
    } else {
      const d = traceMask(dilate(m, W, H, 1), W, H, map, opts);
      if (d) out.regions.push({ key: keys[k], d, area: areaOf[k] / (U * U) });
    }
  }
  return out;
}
// does component c reach the silhouette's outer edge?
function touches(c, lab, sil, W, H) {
  for (let y = Math.max(1, c.y0); y <= Math.min(H - 2, c.y1); y++) for (let x = Math.max(1, c.x0); x <= Math.min(W - 2, c.x1); x++) {
    const i = y * W + x; if (lab[i] !== c.id) continue;
    if (!sil[i - 1] || !sil[i + 1] || !sil[i - W] || !sil[i + W]) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Face: find eyes, brows, mouth and cheeks, measure them, paint them out of the
// head (with the colour around them), then trace what is left.

function readFace(cell, bg, pal, keys, C, report) {
  const W = cell.width, H = cell.height, L = labels(cell, bg, pal, 1).data;
  const info = pal.map((p) => { const [h, s, l] = hsl(...p.rgb); return { h, s, l, y: lum(...p.rgb) }; });
  const sil = fillHoles(L.map((v) => (v ? 1 : 0)), W, H);
  const hb = bboxOfMask(sil, W, H); let headArea = 0; for (const v of sil) headArea += v;
  const headW = hb[2] - hb[0], headCx = (hb[0] + hb[2]) / 2;
  const classMask = (pred) => { const m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) m[i] = L[i] && pred(L[i] - 1) ? 1 : 0; return m; };
  const isDark = (k) => info[k].y < 0.2;
  const isWhite = (k) => info[k].y > 0.82 && info[k].s < 0.35;
  const area = pal.map(() => 0); for (const v of L) if (v) area[v - 1]++;
  // major colours (head, face patch): ones with a single blob over 8% of the head
  const majorK = new Set();
  for (let k = 0; k < pal.length; k++) { const { comps } = components(L.map((v) => (v === k + 1 ? 1 : 0)), W, H, headArea * 0.08); if (comps.length) majorK.add(k); }
  const big = (k) => majorK.has(k);

  const face = { eyes: [], brows: [], cheeks: [], mouth: null };
  // eyes: the best matching pair of dark blobs
  const dark = classMask(isDark);
  const { comps: dc, lab: dlab } = components(dark, W, H, headArea * 0.0015);
  const inner = dc.filter((c) => c.x0 > hb[0] + 1 && c.x1 < hb[2] - 1 && c.y0 > hb[1] + 1 && c.n < headArea * 0.15);
  let pair = null, best = 0;
  for (let a = 0; a < inner.length; a++) for (let b = a + 1; b < inner.length; b++) {
    const A = inner[a], B = inner[b], hA = A.y1 - A.y0 + 1, hB = B.y1 - B.y0 + 1;
    const ratio = Math.max(A.n, B.n) / Math.min(A.n, B.n);
    if (ratio > 2.2 || Math.abs(A.cy - B.cy) > 0.4 * Math.max(hA, hB)) continue;
    if (Math.abs(A.cx - B.cx) < 0.8 * Math.max(A.x1 - A.x0, B.x1 - B.x0)) continue;
    const score = A.n + B.n - Math.abs(((A.cx + B.cx) / 2) - headCx) * 4;
    if (score > best) { best = score; pair = A.cx < B.cx ? [A, B] : [B, A]; }
  }
  const erase = []; // [mask, ...] painted out afterwards
  if (!pair) report.warnings.push('Could not find two eyes on the head; using default eyes.');
  else for (const c of pair) {
    const m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) m[i] = dlab[i] === c.id ? 1 : 0;
    let box = [c.x0, c.y0, c.x1 + 1, c.y1 + 1];
    // eye whites around the pupil
    const ew = box[2] - box[0], eh = box[3] - box[1];
    const exp = [box[0] - ew * 0.25, box[1] - eh * 0.25, box[2] + ew * 0.25, box[3] + eh * 0.25];
    const white = classMask(isWhite);
    const { comps: wc } = components(white, W, H, 4);
    let whiteN = 0, scleraKey = null, scleraRgb = null;
    for (const w of wc) if (w.cx > exp[0] && w.cx < exp[2] && w.cy > exp[1] && w.cy < exp[3] && w.n < headArea * 0.3) {
      box = [Math.min(box[0], w.x0), Math.min(box[1], w.y0), Math.max(box[2], w.x1 + 1), Math.max(box[3], w.y1 + 1)];
      whiteN += w.n;
    }
    const bw = box[2] - box[0], bh = box[3] - box[1];
    const hasSclera = whiteN > bw * bh * 0.08;
    // pupil: erode away a thin outline ring, keep the biggest blob
    const r = Math.max(1, Math.round(Math.min(c.x1 - c.x0, c.y1 - c.y0) * 0.08));
    const er = erode(m, W, H, r);
    const { comps: pc } = components(er, W, H, 2);
    const pb = pc.sort((a, b) => b.n - a.n)[0];
    const pupil = pb ? [pb.x0 - r, pb.y0 - r, pb.x1 + 1 + r, pb.y1 + 1 + r] : [c.x0, c.y0, c.x1 + 1, c.y1 + 1];
    // outline ring: dark pixels hugging the eye's edge
    let ringN = 0, ringTot = 0;
    const ecx = (box[0] + box[2]) / 2, ecy = (box[1] + box[3]) / 2, rx = bw / 2, ry = bh / 2;
    for (let y = Math.floor(box[1]); y < box[3]; y++) for (let x = Math.floor(box[0]); x < box[2]; x++) {
      const q = ((x + 0.5 - ecx) / rx) ** 2 + ((y + 0.5 - ecy) / ry) ** 2;
      if (q > 0.72 && q <= 1) { ringTot++; if (dark[y * W + x]) ringN++; }
    }
    // glints inside the pupil
    const pw = pupil[2] - pupil[0];
    const glints = wc.filter((w) => w.x0 >= pupil[0] - 1 && w.x1 <= pupil[2] + 1 && w.y0 >= pupil[1] - 1 && w.y1 <= pupil[3] + 1 && Math.max(w.x1 - w.x0, w.y1 - w.y0) < pw * 0.45).sort((a, b) => b.n - a.n).slice(0, 2)
      .map((w) => ({ x: (w.x0 + w.x1 + 1) / 2, y: (w.y0 + w.y1 + 1) / 2, r: Math.max(w.x1 - w.x0 + 1, w.y1 - w.y0 + 1) / 2 }));
    if (hasSclera) {
      // the white colour with the most pixels inside the eye
      const cnt = {};
      for (let y = Math.floor(box[1]); y < box[3]; y++) for (let x = Math.floor(box[0]); x < box[2]; x++) { const k = L[y * W + x]; if (k && isWhite(k - 1)) cnt[k] = (cnt[k] || 0) + 1; }
      const k = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      if (k) { scleraKey = keys[k - 1]; scleraRgb = pal[k - 1].rgb; }
    }
    // coloured rim around the eye white (a fur ring): same colour all round, just outside the white
    let rim = null;
    if (hasSclera) {
      const at = (q, a) => { const x = Math.round(ecx + Math.cos(a) * rx * q), y = Math.round(ecy + Math.sin(a) * ry * q); return x >= 0 && y >= 0 && x < W && y < H ? L[y * W + x] : 0; };
      const cnt = {}; for (let i = 0; i < 24; i++) { const k = at(1.08, (i / 24) * Math.PI * 2); if (k) cnt[k] = (cnt[k] || 0) + 1; }
      const rk = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      if (rk && cnt[rk] >= 14 && !isWhite(rk - 1)) {
        const th = [];
        for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; if (at(1.08, a) !== rk) continue; let q = 1.08; while (q < 1.8 && at(q + 0.02, a) === rk) q += 0.02; th.push((q - 1) * Math.min(rx, ry)); }
        th.sort((a, b) => a - b); const t = th[th.length >> 1];
        if (t >= 2 && t < Math.min(rx, ry) * 0.45) rim = { key: keys[rk - 1], width: t };
      }
    }
    const em = ellipseMask(W, H, box, rim ? Math.max(1.14, 1 + (rim.width + 3) / Math.min(rx, ry)) : 1.14);
    if (rim) em.rimmed = true;
    erase.push(em);
    face.eyes.push({
      box, pupil, hasSclera, scleraKey, rim, ring: hasSclera && ringTot > 0 && ringN / ringTot > 0.3, ringWidth: r,
      pupilKey: keys[L[Math.round(c.cy) * W + Math.round(c.cx)] - 1] || keys[pal.findIndex((_, k) => isDark(k))], glints,
      lidKey: keys[surroundClass(L, em, W, H, pal.length) - 1],
    });
  }
  // eyes with a fur rim are painted out in the face colour found between the two eyes, so both sides match
  if (face.eyes.length === 2) {
    const [a, b] = face.eyes, mx = Math.round((a.box[0] + a.box[2] + b.box[0] + b.box[2]) / 4), my = Math.round((a.box[1] + a.box[3] + b.box[1] + b.box[3]) / 4);
    // a rim found on one eye only (the other is partly hidden or uneven) is shared, and both use the thinner width
    if (a.rim || b.rim) {
      const w = Math.min(a.rim ? a.rim.width : Infinity, b.rim ? b.rim.width : Infinity), key = (a.rim || b.rim).key;
      const wMax = Math.max(a.rim ? a.rim.width : 0, b.rim ? b.rim.width : 0);
      [a, b].forEach((e, i) => {
        e.rim = { key, width: w };
        const r = Math.min(e.box[2] - e.box[0], e.box[3] - e.box[1]) / 2;
        // lift off the whole drawn rim (its widest part), so no slivers of it stay on the head
        erase[i] = ellipseMask(W, H, e.box, Math.max(1.14, 1 + (wMax * 1.25 + 4) / r)); erase[i].rimmed = true;
      });
    }
    const fk = L[my * W + mx];
    if (fk) for (const m of erase) if (m.rimmed) m.forceK = fk;
    if (fk) for (const e of face.eyes) if (e.rim) e.lidKey = keys[fk - 1];
  }
  const eyeTop = face.eyes.length ? Math.min(...face.eyes.map((e) => e.box[1])) : hb[1] + (hb[3] - hb[1]) * 0.4;
  const eyeBot = face.eyes.length ? Math.max(...face.eyes.map((e) => e.box[3])) : hb[1] + (hb[3] - hb[1]) * 0.6;
  const eyeH = eyeBot - eyeTop, eyeW = face.eyes.length ? face.eyes[0].box[2] - face.eyes[0].box[0] : headW * 0.18;
  const eyeMid = face.eyes.length ? (face.eyes[0].box[0] + face.eyes[0].box[2] + face.eyes[1].box[0] + face.eyes[1].box[2]) / 4 : headCx;
  const inEyes = (c) => face.eyes.some((e) => c.cx > e.box[0] - 2 && c.cx < e.box[2] + 2 && c.cy > e.box[1] - 2 && c.cy < e.box[3] + 2);

  // small features: components of each non-major colour, one colour at a time
  // (a beak, the mouth under it and a lip all touch, but are different colours)
  const sc = [];
  for (let k = 0; k < pal.length; k++) {
    if (big(k)) continue;
    const { comps, lab } = components(L.map((v) => (v === k + 1 ? 1 : 0)), W, H, Math.max(4, headArea * 0.0004));
    for (const c of comps) { c.k = k; c.lab = lab; sc.push(c); }
  }
  const compMask = (c) => { const m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) m[i] = c.lab[i] === c.id ? 1 : 0; return m; };
  const classAt = (c) => c.k;

  // brows: thin strokes above each eye
  for (const e of face.eyes) {
    const ecx = (e.box[0] + e.box[2]) / 2;
    const cands = sc.filter((c) => !inEyes(c) && c.cy < e.box[1] && c.cy > hb[1] && c.x1 - c.x0 >= eyeW * 0.35 && (c.x1 - c.x0) / Math.max(1, c.y1 - c.y0) > 2 && Math.abs(c.cx - ecx) < eyeW * 0.8 && c.n < headArea * 0.03)
      .sort((a, b) => b.cy - a.cy);
    const c = cands[0]; if (!c) continue;
    const m = compMask(c);
    // centre line through the stroke
    const pts = [];
    for (let x = c.x0; x <= c.x1; x++) { let s = 0, n = 0; for (let y = c.y0; y <= c.y1; y++) if (m[y * W + x]) { s += y; n++; } if (n) pts.push([x + 0.5, s / n + 0.5, n]); }
    const at = (f) => pts[Math.min(pts.length - 1, Math.round(f * (pts.length - 1)))];
    const thick = pts.map((p) => p[2]).sort((a, b) => a - b)[pts.length >> 1];
    face.brows.push({ side: ecx < eyeMid ? 'L' : 'R', pts: [at(0.06), at(0.5), at(0.94)].map((p) => [p[0], p[1]]), thick, key: keys[classAt(c)] });
    erase.push(dilate(m, W, H, 2));
  }
  // mouth: the darkest blob below the eyes, near the middle, plus lips / tongue touching it
  const mouthC = sc.filter((c) => !inEyes(c) && c.cy > eyeBot - eyeH * 0.1 && Math.abs(c.cx - eyeMid) < headW * 0.2 && info[classAt(c)] && info[classAt(c)].y < 0.3)
    .sort((a, b) => b.n - a.n)[0];
  if (mouthC) {
    let m = compMask(mouthC), box = [mouthC.x0, mouthC.y0, mouthC.x1 + 1, mouthC.y1 + 1], lipKey = null;
    const touch = dilate(m, W, H, 2);
    for (const c of sc) {
      if (c === mouthC || c.n > mouthC.n * 1.6 || c.cy < mouthC.cy - 1) continue;
      const k = classAt(c); if (k < 0 || !info[k]) continue;
      const reddish = (info[k].h < 40 || info[k].h > 320) && info[k].s > 0.3;
      if (!reddish) continue;
      const cm = compMask(c); let hit = false; for (let i = 0; i < W * H && !hit; i++) if (cm[i] && touch[i]) hit = true;
      if (hit) { c.used = true; lipKey = lipKey || keys[k]; for (let i = 0; i < W * H; i++) if (cm[i]) m[i] = 1; box = [Math.min(box[0], c.x0), Math.min(box[1], c.y0), Math.max(box[2], c.x1 + 1), Math.max(box[3], c.y1 + 1)]; }
    }
    face.mouth = { box, open: (box[3] - box[1]) / (box[2] - box[0]) > 0.32, key: keys[classAt(mouthC)], lipKey };
    const mm = dilate(m, W, H, 2);
    // paint the mouth out in the face colour just below it, not whatever touches it (a beak, a muzzle edge)
    const bx = Math.round((box[0] + box[2]) / 2), by = Math.min(H - 1, Math.round(box[3] + Math.max(6, (box[3] - box[1]) * 0.35)));
    const below = L[by * W + bx];
    if (below && below !== classAt(mouthC) + 1) mm.forceK = below;
    erase.push(mm);
  }
  // cheeks: pink blobs below the eyes
  for (const c of sc) {
    const k = classAt(c); if (k < 0 || !info[k]) continue;
    const pink = (info[k].h > 300 || info[k].h < 20) && info[k].s > 0.3 && info[k].l > 0.6;
    // not the tongue or lip (already part of the mouth), and off to the side of the face
    if (!pink || c.used || inEyes(c) || c.cy < eyeTop || Math.abs(c.cx - eyeMid) < eyeW * 0.6) continue;
    face.cheeks.push({ x: c.cx + 0.5, y: c.cy + 0.5, w: c.x1 - c.x0 + 1, h: c.y1 - c.y0 + 1, key: keys[k] });
    erase.push(dilate(compMask(c), W, H, 2));
  }
  face.eyeLine = face.eyes.length ? (face.eyes[0].box[1] + face.eyes[0].box[3] + face.eyes[1].box[1] + face.eyes[1].box[3]) / 4 : (eyeTop + eyeBot) / 2;
  face.eyeMid = eyeMid; face.eyeW = eyeW; face.eyeH = eyeH; face.headBox = [hb[0], hb[1], hb[2] + 1, hb[3] + 1];

  // paint the features out with the colour around each one
  for (const m of erase) paintOut(cell, L, m, W, H, pal);
  return { face, splitComponents: true };
}

function ellipseMask(W, H, box, s) {
  const m = new Uint8Array(W * H), cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, rx = ((box[2] - box[0]) / 2) * s, ry = ((box[3] - box[1]) / 2) * s;
  for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(H, Math.ceil(cy + ry)); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(W, Math.ceil(cx + rx)); x++)
    if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) m[y * W + x] = 1;
  return m;
}
// most common colour class in a ring just outside mask m
function surroundClass(L, m, W, H, nClasses) {
  const ring = dilate(m, W, H, 3), cnt = new Array(nClasses + 1).fill(0);
  for (let i = 0; i < W * H; i++) if (ring[i] && !m[i] && L[i]) cnt[L[i]]++;
  let best = 1; for (let k = 1; k <= nClasses; k++) if (cnt[k] > cnt[best]) best = k;
  return best;
}
function paintOut(cell, L, m, W, H, pal) {
  const k = m.forceK || surroundClass(L, m, W, H, pal.length), [r, g, b] = pal[k - 1].rgb;
  for (let i = 0; i < W * H; i++) if (m[i] && L[i]) { cell.data[i * 4] = r; cell.data[i * 4 + 1] = g; cell.data[i * 4 + 2] = b; L[i] = k; }
}

// ---------------------------------------------------------------------------
// Arms: measure the shape (centre line, width along it, the hand's outline and
// colours) so the rig can rebuild each arm as one smooth, bendable outline.

function measureArm(cell, bg, pal, keys) {
  const L = labels(cell, bg, pal, U), W = L.width, H = L.height, M = L.data;
  const rows = []; for (let y = 0; y < H; y++) { let s = 0, n = 0; for (let x = 0; x < W; x++) if (M[y * W + x]) { s += x; n++; } rows.push(n ? s / n : null); }
  const yTop = rows.findIndex((v) => v !== null), yBot = rows.length - 1 - [...rows].reverse().findIndex((v) => v !== null);
  const band = Math.max(2, Math.round((yBot - yTop) * 0.05));
  const avg = (a, b) => { let s = 0, n = 0; for (let y = a; y <= b; y++) if (rows[y] !== null) { s += rows[y]; n++; } return s / n; };
  const top = [avg(yTop, yTop + band), yTop], bot = [avg(yBot - band, yBot), yBot + 1];
  const len = Math.hypot(bot[0] - top[0], bot[1] - top[1]), dir = [(bot[0] - top[0]) / len, (bot[1] - top[1]) / len], nrm = [-dir[1], dir[0]];
  const inside = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return xi >= 0 && yi >= 0 && xi < W && yi < H && M[yi * W + xi] > 0; };
  const at = (t, o) => [top[0] + dir[0] * t * len + nrm[0] * o, top[1] + dir[1] * t * len + nrm[1] * o];
  const extent = (t, sgn) => { let o = 0; const P = at(t, 0); if (!inside(...P)) return 0; while (o < W && inside(...at(t, sgn * (o + 1)))) o += 1; return o + 0.5; };
  // widths along the arm (denser near the round shoulder)
  const samples = [];
  for (let i = 0; i <= 60; i++) { const t = 0.004 + 0.99 * (i / 60) ** 1.25; samples.push({ t, hi: extent(t, 1) / U, lo: -extent(t, -1) / U }); }
  // colour along the arm: where does the hand start?
  const colourAt = (t) => { const cnt = {}; const s = samples.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)); for (let o = s.lo * U * 0.8; o <= s.hi * U * 0.8; o += 1) { const p = at(t, o); const k = M[Math.round(p[1]) * W + Math.round(p[0])]; if (k) cnt[k] = (cnt[k] || 0) + 1; } return +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || 0; };
  const sleeve = colourAt(0.3);
  let cuff = null;
  for (let t = 0.97; t > 0.12; t -= 0.01) { if (colourAt(t) === sleeve) { cuff = t + 0.01; break; } }
  const hand = cuff && cuff < 0.95 ? colourAt(Math.min(0.97, cuff + 0.06)) : sleeve;
  // a fist in a third colour at the very end of the arm
  let fist = null; const fistK = colourAt(0.94);
  if (hand !== sleeve && fistK && fistK !== hand && fistK !== sleeve) for (let t = cuff + 0.06; t < 0.95; t += 0.01) if (colourAt(t) === fistK) { fist = t; break; }
  // tip outline: how far the shape reaches along the arm at each offset across it
  const tipFrom = 0.78, s0 = samples.reduce((a, b) => (Math.abs(b.t - tipFrom) < Math.abs(a.t - tipFrom) ? b : a));
  const tip = [];
  for (let i = 0; i <= 24; i++) {
    const o = (s0.hi + (s0.lo - s0.hi) * (i / 24)) * U;
    let a = tipFrom * len; while (a < len * 1.1 && inside(top[0] + dir[0] * a + nrm[0] * o, top[1] + dir[1] * a + nrm[1] * o)) a += 0.5;
    tip.push({ o: o / U, a: a / U });
  }
  const map = (p) => [p[0] / U, p[1] / U];
  return {
    arm: {
      top: map(top), bottom: map(bot), len: len / U, dir, nrm, samples, tip, tipFrom,
      cuff: hand !== sleeve ? cuff : null,
      sleeveKey: keys[sleeve - 1], handKey: keys[hand - 1], fist, fistKey: fist ? keys[fistK - 1] : null,
    },
  };
}
