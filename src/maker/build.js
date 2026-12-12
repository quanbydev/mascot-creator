// Builds a complete mascot model (rig, artwork, animations, state machine) from
// an analysed upload. The model is the same JSON the compiler and the editor
// use, so it compiles straight to a .riv.
import { compose, mul, invert, angleOf } from '../riv/math.js';
import { parsePath, transformContours, contoursToSvg } from '../riv/path.js';
import { sampleTrack } from '../riv/sample.js';
import { makeAnimations, MOODS, ONE_SHOTS } from './animations.js';
import { hsl, fromHsl, hex } from './raster.js';

const r2 = (v) => +v.toFixed(3);
const mapPath = (d, m) => contoursToSvg(transformContours(parsePath(d), (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]));
const oval = (rx, ry, cx = 0, cy = 0) => {
  const k = 0.5523;
  return `M${cx - rx} ${cy}C${cx - rx} ${cy - ry * k} ${cx - rx * k} ${cy - ry} ${cx} ${cy - ry}C${cx + rx * k} ${cy - ry} ${cx + rx} ${cy - ry * k} ${cx + rx} ${cy}` +
    `C${cx + rx} ${cy + ry * k} ${cx + rx * k} ${cy + ry} ${cx} ${cy + ry}C${cx - rx * k} ${cy + ry} ${cx - rx} ${cy + ry * k} ${cx - rx} ${cy}Z`;
};
function closedSmooth(pts) {
  const n = pts.length;
  let d = `M${pts[0].map(r2)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${[p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6].map(r2)} ${[p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6].map(r2)} ${p2.map(r2)}`;
  }
  return d + 'Z';
}
const pathPoints = (d) => parsePath(d).flatMap((c) => c.points.map((p) => [p.x, p.y]));

export const ARTBOARD = { width: 1000, height: 1000, rootX: 500, rootY: 900 };
const CHAR_HEIGHT = 680;
const WING = { elbow: 0.45, wrist: 0.8, hand: 0.86 };
const WING_BONES = (s) => [`upperWing${s}`, `upperWingB${s}`, `foreWing${s}`, `foreWingB${s}`, `wingTip${s}`];
// Qee's torso box in Qee's assembled space: the animation library's hand targets are relative to it
const QEE_TORSO = [427.2, 551.8, 772.8, 843.4];

export function buildMascot(an, { name = 'Mascot', autoBlush = true } = {}) {
  const P = an.parts, col = Object.fromEntries(an.colors.map((c) => [c.key, c.hex]));
  // ---- scale: frame px -> assembled space -----------------------------------
  const boxes = ['head', 'earL', 'earR', 'hat', 'body', 'footL', 'footR', 'outfit'].filter((k) => P[k]).map((k) => P[k].bbox || P[k].face?.headBox);
  const top = Math.min(...boxes.map((b) => b[1]));
  const bottom = Math.max(...['footL', 'footR', 'body'].filter((k) => P[k]).map((k) => P[k].bbox[3]));
  const K = CHAR_HEIGHT / (bottom - top);
  const F = ([x, y]) => [x * K, y * K];
  const SCALE = [K, 0, 0, K, 0, 0];
  const bb = P.body.bbox, bodyW = (bb[2] - bb[0]) * K, bodyH = (bb[3] - bb[1]) * K;
  const cx = ((bb[0] + bb[2]) / 2) * K;
  const ROOT = [cx, bottom * K];

  const nodes = [], shapes = [], world = new Map();
  const ROOT_PARENT = compose(ROOT[0] - ARTBOARD.rootX, ROOT[1] - ARTBOARD.rootY);
  const add = (n, wm) => { nodes.push(n); world.set(n.id, wm); };
  const parentWorld = (p) => (p ? world.get(p) : ROOT_PARENT);
  const node = (id, parent, wx, wy, extra = {}) => {
    const wm = compose(wx, wy), local = mul(invert(parentWorld(parent)), wm), rot = angleOf(local);
    add({ id, parent: parent || null, x: r2(local[4]), y: r2(local[5]), ...(Math.abs(rot) > 1e-4 ? { rotation: r2(rot) } : {}), ...extra }, wm);
  };
  const rel = (id, parent, lx, ly, extra = {}) => { const pm = world.get(parent); node(id, parent, pm[4] + lx, pm[5] + ly, extra); };
  const chain = (ids, parent, pts) => {
    let prev = angleOf(parentWorld(parent));
    ids.forEach((id, i) => {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], wa = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI, length = r2(Math.hypot(bx - ax, by - ay)), wm = compose(ax, ay, wa);
      if (i === 0) { const local = mul(invert(parentWorld(parent)), wm); add({ id, parent, type: 'rootBone', x: r2(local[4]), y: r2(local[5]), rotation: r2(angleOf(local)), length }, wm); }
      else add({ id, parent: ids[i - 1], type: 'bone', rotation: r2(wa - prev), length }, wm);
      prev = wa;
    });
  };
  const art = (id, parent, props) => shapes.push({ id, parent, ...props });
  const worldArt = (id, parent, d, props) => shapes.push({ id, parent, d: mapPath(d, invert(world.get(parent))), ...props });
  // traced shapes mark their holes with even-odd filling (glasses rims, a ring logo)
  const tracedArt = (id, parent, d, props) => worldArt(id, parent, mapPath(d, SCALE), { evenOdd: true, ...props });
  // a traced part: silhouette in its base colour, then its colour regions
  const partArt = (prefix, parent, part, props = {}, filter = () => true) => {
    const ids = [];
    if (part.silhouette) { tracedArt(`${prefix}Shape`, parent, part.silhouette, { fill: part.base, ...props }); ids.push(`${prefix}Shape`); }
    part.regions.filter(filter).forEach((r, i) => { tracedArt(`${prefix}R${i}`, parent, r.d, { fill: r.key, ...props }); ids.push(`${prefix}R${i}`); });
    return ids;
  };

  // ---- skeleton ---------------------------------------------------------------
  node('root', null, ...ROOT);
  node('lift', 'root', ...ROOT);
  for (const s of ['L', 'R']) { const f = P[`foot${s}`]; if (f) node(`foot${s}`, 'lift', ((f.bbox[0] + f.bbox[2]) / 2) * K, f.bbox[1] * K); }
  node('body', 'lift', cx, bb[3] * K - bodyH * 0.04);
  const SP = [[cx, bb[3] * K - bodyH * 0.04], [cx, (bb[1] + bb[3]) / 2 * K], [cx, bb[1] * K + bodyH * 0.06]];
  node('chest', 'body', ...SP[0]);
  chain(['spine1', 'spine2'], 'chest', SP);
  node('bodyArt', 'chest', ...SP[0]);
  if (P.outfit) rel('gear', 'bodyArt', 0, 0);
  if (P.tail) {
    const pts = pathPoints(P.tail.silhouette).map(F), bc = [cx, (bb[1] + bb[3]) / 2 * K];
    const base = pts.reduce((a, p) => (Math.hypot(p[0] - bc[0], p[1] - bc[1]) < Math.hypot(a[0] - bc[0], a[1] - bc[1]) ? p : a));
    const tip = pts.reduce((a, p) => (Math.hypot(p[0] - base[0], p[1] - base[1]) > Math.hypot(a[0] - base[0], a[1] - base[1]) ? p : a));
    node('tail', 'body', ...base);
    chain(['tail1', 'tail2'], 'tail', [base, [(base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2], tip]);
  }
  // arms
  const ARM = {}, WING_JOINTS = {};
  for (const s of ['L', 'R']) {
    const a = P[`arm${s}`].arm;
    const r0 = Math.max(...a.samples.filter((q) => q.t < 0.3).map((q) => (q.hi - q.lo) / 2));
    const S = F([a.top[0] + a.dir[0] * r0, a.top[1] + a.dir[1] * r0]), T = F(a.bottom);
    const at = (f) => [S[0] + (T[0] - S[0]) * f, S[1] + (T[1] - S[1]) * f];
    WING_JOINTS[s] = [S, at(WING.elbow), at(WING.wrist), T, at(WING.hand)];
    ARM[s] = { a, S, T };
    const inner = [cx + (S[0] - cx) * 0.4, S[1] + bodyH * 0.05];
    chain([`shoulder${s}`], 'spine2', [inner, S]);
    node(`wing${s}`, `shoulder${s}`, ...S);
    const w = WING_JOINTS[s], m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    chain(WING_BONES(s), `wing${s}`, [w[0], m(w[0], w[1]), w[1], m(w[1], w[2]), w[2], w[3]]);
    node(`hand${s}`, `wingTip${s}`, ...w[4]);
  }
  const WING_LEN = Math.hypot(WING_JOINTS.L[3][0] - WING_JOINTS.L[0][0], WING_JOINTS.L[3][1] - WING_JOINTS.L[0][1]);
  if (P.item) rel('item', 'handR', 0, 0, { opacity: 0 });
  // head
  const face = P.head.face, hb = face.headBox, headH = (hb[3] - hb[1]) * K;
  const pivot = [((hb[0] + hb[2]) / 2) * K, hb[3] * K - headH * 0.05];
  node('head', 'spine2', ...pivot);
  for (const s of ['L', 'R']) {
    const e = P[`ear${s}`]; if (!e) continue;
    const pts = pathPoints(e.silhouette).map(F), hc = F([(hb[0] + hb[2]) / 2, (hb[1] + hb[3]) / 2]);
    const base = pts.reduce((a, p) => (Math.hypot(p[0] - hc[0], p[1] - hc[1]) < Math.hypot(a[0] - hc[0], a[1] - hc[1]) ? p : a));
    const tip = pts.reduce((a, p) => (Math.hypot(p[0] - base[0], p[1] - base[1]) > Math.hypot(a[0] - base[0], a[1] - base[1]) ? p : a));
    // the chain starts a little inside the head so the base stays tucked in
    const b2 = [base[0] + (base[0] - tip[0]) * 0.1, base[1] + (base[1] - tip[1]) * 0.1];
    node(`tuft${s}`, 'head', ...b2);
    chain([`tuft${s}1`, `tuft${s}2`], `tuft${s}`, [b2, [(b2[0] + tip[0]) / 2, (b2[1] + tip[1]) / 2], tip]);
  }
  const FACE = F([face.eyeMid, face.eyeLine]);
  node('face', 'head', ...FACE);
  if (P.hat) rel('hat', 'head', 0, 0);
  if (P.glasses) rel('glasses', 'face', 0, 0);
  const hbA = hb.map((v) => v * K);
  rel('question', 'head', hbA[2] - pivot[0] - 10, hbA[1] - pivot[1] - 10, { opacity: 0 });
  rel('sweat', 'head', hbA[2] - pivot[0], hbA[1] - pivot[1] + headH * 0.25, { opacity: 0 });
  rel('zzz', 'head', hbA[2] - pivot[0], hbA[1] - pivot[1] - 10, { opacity: 0 });
  rel('hearts', 'head', 0, hbA[1] - pivot[1] - 70, { opacity: 0 });
  rel('sparkles', 'root', 0, -CHAR_HEIGHT * 0.95, { opacity: 0 });

  const SPINE = ['spine1', 'spine2'];
  const SK = { skin: SPINE, skinFalloff: 3 };

  // ---- artwork, back to front ----------------------------------------------------
  art('shadow', 'root', { ellipse: { w: Math.max(bodyW * 1.05, 200), h: 30 }, fill: 'shadow' });
  const silhouettes = [];
  if (P.tail) silhouettes.push(...partArt('tail', 'tail', P.tail, { skin: ['tail1', 'tail2'], skinFalloff: 3 }).slice(0, 1));
  for (const s of ['L', 'R']) if (P[`foot${s}`]) silhouettes.push(partArt(`foot${s}`, `foot${s}`, P[`foot${s}`])[0]);
  silhouettes.push(partArt('body', 'bodyArt', P.body, SK)[0]);
  if (P.outfit) silhouettes.push(partArt('outfit', 'gear', P.outfit, SK)[0]);
  if (P.item) {
    // held item, centred a little above the right hand
    const it = P.item, ib = it.bbox, icx = (ib[0] + ib[2]) / 2, icy = (ib[1] + ib[3]) / 2, ih = (ib[3] - ib[1]) * K;
    const hw = world.get('item');
    const toHand = mul(compose(hw[4], hw[5] - ih * 0.42), compose(-icx * K, -icy * K));
    const itemD = (d) => mapPath(mapPath(d, SCALE), toHand);
    worldArt('itemShape', 'item', itemD(it.silhouette), { fill: it.base, evenOdd: true });
    it.regions.forEach((r, i) => worldArt(`itemR${i}`, 'item', itemD(r.d), { fill: r.key, evenOdd: true }));
  }
  // arms: rebuilt as one smooth outline each (sleeve) plus the hand tip
  for (const s of ['L', 'R']) {
    const { a } = ARM[s], bones = [`shoulder${s}`, ...WING_BONES(s)];
    const Pt = (along, off) => F([a.top[0] + a.dir[0] * along + a.nrm[0] * off, a.top[1] + a.dir[1] * along + a.nrm[1] * off]);
    const side = a.samples.filter((q) => q.t <= a.tipFrom);
    const A = side.map((q) => ({ al: q.t * a.len, p: Pt(q.t * a.len, q.hi) }));
    const B = side.map((q) => ({ al: q.t * a.len, p: Pt(q.t * a.len, q.lo) }));
    const tip = a.tip.map((q) => ({ al: q.a, p: Pt(q.a, q.o) }));
    const ring = [...A, ...tip, ...B.reverse()];
    worldArt(`wing${s}Shape`, `wing${s}`, closedSmooth(ring.map((q) => q.p)), { fill: a.sleeveKey, skin: bones, skinFalloff: 4 });
    silhouettes.push(`wing${s}Shape`);
    const endCap = (id, from, key) => {
      const c = from * a.len, seg = ring.filter((q) => q.al >= c);
      const sm = a.samples.reduce((p, q) => (Math.abs(q.t - from) < Math.abs(p.t - from) ? q : p));
      const edge = []; for (let k = 1; k < 6; k++) { const f = k / 6, off = sm.lo + (sm.hi - sm.lo) * f; edge.push(Pt(c - (a.len * 0.03) * Math.sin(Math.PI * f), off)); }
      worldArt(id, `wing${s}`, closedSmooth([...seg.map((q) => q.p), ...edge]), { fill: key, skin: bones, skinFalloff: 4 });
    };
    if (a.cuff && a.handKey !== a.sleeveKey) endCap(`hand${s}Shape`, a.cuff, a.handKey);
    if (a.fist && a.fistKey) endCap(`fist${s}Shape`, a.fist, a.fistKey);
  }
  // ears behind the head
  for (const s of ['L', 'R']) if (P[`ear${s}`]) silhouettes.push(partArt(`tuft${s}`, `tuft${s}`, P[`ear${s}`], { skin: [`tuft${s}1`, `tuft${s}2`], skinFalloff: 3 })[0]);
  // head: silhouette + large regions; small inner features go on the face layer later
  const headArea = (hb[2] - hb[0]) * (hb[3] - hb[1]);
  const isFeature = (r) => !r.touchesEdge && r.area < headArea * 0.05;
  silhouettes.push(partArt('head', 'head', P.head, {}, (r) => !isFeature(r))[0]);

  // ---- generated face ---------------------------------------------------------------
  const pal = { ...col };
  const eyesFound = face.eyes.length === 2;
  const eyeSpec = eyesFound ? face.eyes : (() => {
    const w = (hb[2] - hb[0]) * 0.17, y = hb[1] + (hb[3] - hb[1]) * 0.5, mx = (hb[0] + hb[2]) / 2;
    return [-1, 1].map((d) => ({ box: [mx + d * w * 0.9 - w / 2, y - w * 0.6, mx + d * w * 0.9 + w / 2, y + w * 0.6], pupil: null, hasSclera: false, glints: [], lidKey: P.head.base, pupilKey: null }));
  })();
  pal.eyeDark = '#121214'; pal.glint = '#ffffff'; pal.blush = '#f7a8c4'; pal.tongue = '#ef8f7a';
  const mouthKey = face.mouth?.key || 'eyeDark';
  let maxEyeR = 0;
  // eyelids take the face colour, never the eye rim's
  const lidOk = eyeSpec.map((e) => (e.lidKey && e.lidKey !== e.rim?.key ? e.lidKey : null));
  const lidFor = () => (lidOk[0] && lidOk[0] === lidOk[1] ? lidOk[0] : P.head.base);
  eyeSpec.forEach((e, i) => {
    const s = i === 0 ? 'L' : 'R';
    const ec = F([(e.box[0] + e.box[2]) / 2, (e.box[1] + e.box[3]) / 2]), rx = ((e.box[2] - e.box[0]) / 2) * K, ry = ((e.box[3] - e.box[1]) / 2) * K;
    maxEyeR = Math.max(maxEyeR, rx);
    node(`eye${s}`, 'face', ...ec);
    if (e.rim) { // the patch left where the eye was lifted off the head: one even face colour under both eyes
      const rxp = (e.box[2] - e.box[0]) / 2, ryp = (e.box[3] - e.box[1]) / 2, sc = Math.max(1.14, 1 + (e.rim.width * 2 + 6) / Math.min(rxp, ryp)) * 1.03;
      art(`eyeSocket${s}`, `eye${s}`, { ellipse: { w: rx * 2 * sc, h: ry * 2 * sc }, fill: lidFor(i) });
    }
    rel(`eyeOpen${s}`, `eye${s}`, 0, 0);
    const pb = e.pupil ? e.pupil.map((v) => v * K) : [ec[0] - rx * 0.8, ec[1] - ry * 0.85, ec[0] + rx * 0.8, ec[1] + ry * 0.85];
    const pc = [(pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2];
    node(`pupil${s}`, `eyeOpen${s}`, ...pc);
    const rimK = e.rim ? e.rim.width * K : 0;
    rel(`lid${s}`, `eye${s}`, 0, -ry - 6 - rimK, { scaleY: 0 });
    rel(`blink${s}`, `eye${s}`, 0, -ry - 6 - rimK, { scaleY: 0 });
    const dark = e.pupilKey || 'eyeDark';
    if (e.rim) art(`eyeRim${s}`, `eyeOpen${s}`, { ellipse: { w: (rx + rimK) * 2, h: (ry + rimK) * 2 }, fill: e.rim.key });
    if (e.hasSclera) art(`eyeWhite${s}`, `eyeOpen${s}`, { ellipse: { w: rx * 2, h: ry * 2 }, fill: e.scleraKey || 'glint', ...(e.ring ? { stroke: { color: dark, width: Math.max(2.5, e.ringWidth * K * 1.1) } } : {}) });
    art(`eyeBall${s}`, `pupil${s}`, { ellipse: { w: pb[2] - pb[0], h: pb[3] - pb[1] }, fill: dark });
    const gl = e.glints.length ? e.glints : [{ x: (pb[0] + (pb[2] - pb[0]) * 0.65) / K, y: (pb[1] + (pb[3] - pb[1]) * 0.3) / K, r: ((pb[2] - pb[0]) * 0.14) / K }, { x: (pb[0] + (pb[2] - pb[0]) * 0.32) / K, y: (pb[1] + (pb[3] - pb[1]) * 0.72) / K, r: ((pb[2] - pb[0]) * 0.06) / K }];
    gl.forEach((g, k) => art(`glint${k}${s}`, `pupil${s}`, { ellipse: { w: g.r * 2 * K, h: g.r * 2 * K, cx: g.x * K - pc[0], cy: g.y * K - pc[1] }, fill: 'glint' }));
    // eyelids only show inside the eye's own outline (eyes that reach past the head edge would
    // otherwise show the lid's square corners)
    art(`eyeClip${s}`, `eye${s}`, { ellipse: { w: (rx + rimK) * 2 + 1, h: (ry + rimK) * 2 + 1 }, fill: '#ffffff00' });
    for (const id of [`lid${s}`, `blink${s}`]) nodes.find((n) => n.id === id).clip = `eyeClip${s}`;
    const lw = rx + 8 + rimK, lh = ry + 6 + rimK * 2;
    const LID = `M${-lw} -6L${lw} -6L${lw} ${lh * 0.9}C${lw * 0.5} ${lh * 1.32} ${-lw * 0.5} ${lh * 1.32} ${-lw} ${lh * 0.9}Z`;
    art(`lid${s}Shape`, `lid${s}`, { d: LID, fill: lidFor(i) });
    art(`lidEdge${s}`, `lid${s}`, { d: `M${-rx * 0.82} ${lh * 1.02}C${-rx * 0.45} ${lh * 1.32} ${rx * 0.45} ${lh * 1.32} ${rx * 0.82} ${lh * 1.02}`, stroke: { color: dark, width: Math.max(3, rx * 0.1), transformAffectsStroke: false }, opacity: 0 });
    art(`blink${s}Shape`, `blink${s}`, { d: LID, fill: lidFor(i) });
    const aw = rx * 0.78, sw = Math.max(4, rx * 0.2);
    art(`eyeHappy${s}`, `eye${s}`, { d: `M${-aw} ${aw * 0.35}C${-aw * 0.55} ${-aw * 0.6} ${aw * 0.55} ${-aw * 0.6} ${aw} ${aw * 0.35}`, stroke: { color: dark, width: sw }, opacity: 0 });
    art(`eyeClosed${s}`, `eye${s}`, { d: `M${-aw} ${-aw * 0.05}C${-aw * 0.55} ${aw * 0.62} ${aw * 0.55} ${aw * 0.62} ${aw} ${-aw * 0.05}`, stroke: { color: dark, width: sw }, opacity: 0 });
  });
  const lidShut = ((Math.max(...eyeSpec.map((e) => e.box[3] - e.box[1])) * K) + 12) / ((Math.max(...eyeSpec.map((e) => e.box[3] - e.box[1])) * K) / 2 + 6) / 1.15;
  // brows: detected strokes, or soft defaults that only show in expressive moods
  const browsOn = face.brows.length === 2;
  const browColor = browsOn ? face.brows[0].key : (() => { const [h, s, l] = hsl(...hexRgb(col[P.head.base])); pal.browAuto = hex(fromHsl(h, s, Math.max(0.08, l * 0.45))); return 'browAuto'; })();
  for (const s of ['L', 'R']) {
    const e = eyeSpec[s === 'L' ? 0 : 1], b = face.brows.find((q) => q.side === s);
    let pts, thick;
    if (b) { pts = b.pts.map(F); thick = b.thick * K; } else {
      const w = (e.box[2] - e.box[0]) * K * 0.75, x = ((e.box[0] + e.box[2]) / 2) * K, y = e.box[1] * K - (e.box[3] - e.box[1]) * K * 0.28;
      pts = [[x - w / 2, y + w * 0.12], [x, y - w * 0.08], [x + w / 2, y + w * 0.12]]; thick = Math.max(5, w * 0.12);
    }
    const mid = pts[1];
    node(`brow${s}`, 'face', ...mid);
    const q = [2 * pts[1][0] - (pts[0][0] + pts[2][0]) / 2, 2 * pts[1][1] - (pts[0][1] + pts[2][1]) / 2];
    const c1 = [pts[0][0] + (2 / 3) * (q[0] - pts[0][0]), pts[0][1] + (2 / 3) * (q[1] - pts[0][1])], c2 = [pts[2][0] + (2 / 3) * (q[0] - pts[2][0]), pts[2][1] + (2 / 3) * (q[1] - pts[2][1])];
    const L = (p) => `${r2(p[0] - mid[0])} ${r2(p[1] - mid[1])}`;
    art(`brow${s}Shape`, `brow${s}`, { d: `M${L(pts[0])}C${L(c1)} ${L(c2)} ${L(pts[2])}`, stroke: { color: browColor, width: thick } });
  }
  // cheeks
  for (const s of ['L', 'R']) {
    const e = eyeSpec[s === 'L' ? 0 : 1], ch = face.cheeks.find((c) => (s === 'L' ? c.x < face.eyeMid : c.x >= face.eyeMid));
    const ew = (e.box[2] - e.box[0]);
    const pos = ch ? F([ch.x, ch.y]) : F([(e.box[0] + e.box[2]) / 2 + (s === 'L' ? -1 : 1) * ew * 0.55, e.box[3] + ew * 0.2]);
    node(`cheek${s}`, 'face', ...pos, { opacity: 0 });
    art(`cheek${s}Shape`, `cheek${s}`, { ellipse: { w: ch ? ch.w * K : autoBlush ? ew * 0.55 * K : 0.01, h: ch ? ch.h * K : autoBlush ? ew * 0.3 * K : 0.01 }, fill: ch ? ch.key : 'blush' });
  }
  // mouths, sized to the mouth on the upload
  const mb = face.mouth ? face.mouth.box : (() => { const e = eyeSpec[0], ew = e.box[2] - e.box[0], y = Math.max(...eyeSpec.map((q) => q.box[3])) + ew * 0.45; return [face.eyeMid - ew * 0.25, y, face.eyeMid + ew * 0.25, y + ew * 0.2]; })();
  node('mouth', 'face', ...F([(mb[0] + mb[2]) / 2, (mb[1] + mb[3]) / 2]));
  const ms = Math.max(0.5, ((mb[2] - mb[0]) * K) / 40), M = (d) => mapPath(d, [ms, 0, 0, ms, 0, 0]);
  const sw = Math.max(3, 5.5 * ms);
  if (face.mouth?.lipKey) pal.lip = col[face.mouth.lipKey]; else pal.lip = '#d36a4c';
  art('mouthLine', 'mouth', { d: M('M-15 -4C-7 6 7 6 15 -4'), stroke: { color: mouthKey, width: sw } });
  art('mouthSmile', 'mouth', { d: M('M-19 -12C-9 -6 9 -6 19 -12C18 18 -18 18 -19 -12Z'), fill: mouthKey });
  art('mouthSmileLip', 'mouth', { d: M('M-13 8C-6 1 6 1 13 8C9 16 -9 16 -13 8Z'), fill: 'lip' });
  art('mouthGrin', 'mouth', { d: M('M-22 -14C-10 -8 10 -8 22 -14C21 26 -21 26 -22 -14Z'), fill: mouthKey, opacity: 0 });
  art('mouthTongue', 'mouth', { d: M('M-13 13C-6 3 6 3 13 13C8 24 -8 24 -13 13Z'), fill: 'tongue', opacity: 0 });
  art('mouthO', 'mouth', { ellipse: { w: 22 * ms, h: 26 * ms, cy: 2 * ms }, fill: mouthKey, opacity: 0 });
  art('mouthFrown', 'mouth', { d: M('M-15 6C-7 -4 7 -4 15 6'), stroke: { color: mouthKey, width: sw }, opacity: 0 });
  art('mouthFlat', 'mouth', { d: M('M-13 0L13 0'), stroke: { color: mouthKey, width: sw }, opacity: 0 });
  art('mouthSmirk', 'mouth', { d: M('M-13 -2C-4 4 8 2 20 -8'), stroke: { color: mouthKey, width: sw }, opacity: 0 });
  const neutralMouth = face.mouth?.open ? ['mouthSmile', 'mouthSmileLip'] : ['mouthLine'];
  // small static features (beak, nose, markings) sit on top of the mouth
  P.head.regions.filter(isFeature).forEach((r, i) => tracedArt(`feature${i}`, 'face', r.d, { fill: r.key }));
  if (P.hat) silhouettes.push(partArt('hat', 'hat', P.hat)[0]);
  if (P.glasses) partArt('glasses', 'glasses', P.glasses);

  // effects
  // effect colours come from the mascot's own palette: the boldest colour is the accent
  // ("?", sparkles), the body colour tints the shadow and the dark-background rim
  const scored = an.colors.map((c) => { const [h, sat, l] = hsl(...c.rgb); return { c, h, sat, l, score: sat * (1 - Math.abs(l - 0.45) * 1.6) }; }).sort((a, b) => b.score - a.score);
  // gear colour first (hat, then outfit), otherwise the boldest colour on the sheet
  const gearKey = [P.hat, P.outfit].filter(Boolean).map((g) => g.base)[0];
  const acc = scored.find((q) => q.c.key === gearKey && q.sat > 0.25) || scored[0] || { h: 270, sat: 0.8, l: 0.55 };
  const [bh, bs] = hsl(...hexRgb(col[P.body.base] || col[P.head.base]));
  pal.accent = hex(fromHsl(acc.h, Math.max(0.55, acc.sat), Math.min(0.5, Math.max(0.38, acc.l))));
  pal.sparkle = hex(fromHsl(acc.h + 8, Math.max(0.55, acc.sat), 0.62));
  pal.zzz = hex(fromHsl(acc.h, 0.25, 0.62));
  pal.shadow = hex(fromHsl(bh, Math.min(0.5, bs), 0.14)) + '22';
  pal.outline = hex(fromHsl(bh, Math.min(0.6, bs), 0.93));
  pal.sweat = '#6cc4ff'; pal.heart = '#ef4f6a';
  art('questionHook', 'question', { d: 'M-18 -20C-18 -46 18 -46 18 -20C18 -2 0 0 0 16', stroke: { color: 'accent', width: 12 } });
  art('questionDot', 'question', { ellipse: { w: 14, h: 14, cy: 38 }, fill: 'accent' });
  const drop = 'M0 -15C5 -7 9 -1 9 4C9 9 5 13 0 13C-5 13 -9 9 -9 4C-9 -1 -5 -7 0 -15Z';
  art('sweat1', 'sweat', { d: drop, fill: 'sweat' });
  art('sweat2', 'sweat', { d: drop, fill: 'sweat', x: -(hbA[2] - hbA[0]) * 1.05, y: 30, scaleX: 0.8, scaleY: 0.8 });
  const z = 'M-10 -10L10 -10L-10 10L10 10';
  art('z1', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 0.7, scaleY: 0.7 });
  art('z2', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' } });
  art('z3', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 1.3, scaleY: 1.3 });
  const heartD = 'M0 12C-14 2 -22 -6 -22 -14C-22 -22 -14 -26 -8 -24C-4 -23 -1 -20 0 -16C1 -20 4 -23 8 -24C14 -26 22 -22 22 -14C22 -6 14 2 0 12Z';
  [[-70, 0], [0, -24], [70, 0]].forEach(([x, y], i) => art(`heart${i + 1}`, 'hearts', { d: heartD, fill: 'heart', x, y, scaleX: 0, scaleY: 0 }));
  const star = 'M0 -22C2 -7 7 -2 22 0C7 2 2 7 0 22C-2 7 -7 2 -22 0C-7 -2 -2 -7 0 -22Z';
  [[-330, 120], [330, 90], [-270, -20], [280, -40], [0, -80]].forEach(([x, y], i) => art(`sparkle${i + 1}`, 'sparkles', { d: star, fill: i % 2 ? 'accent' : 'sparkle', x, y }));

  // outline copies (rim for dark backgrounds) go right after the shadow
  const outlines = silhouettes.filter(Boolean).map((id) => {
    const src = shapes.find((sh) => sh.id === id);
    const { fill, stroke, opacity, ...rest } = src;
    return { ...rest, id: `${id}Outline`, stroke: { color: 'outline', width: 14, join: 'round', cap: 'round' } };
  });
  shapes.splice(1, 0, ...outlines);

  // ---- animations ---------------------------------------------------------------------
  const tb = [bb[0] * K, bb[1] * K, bb[2] * K, bb[3] * K];
  const T = (x, y) => [tb[0] + ((x - QEE_TORSO[0]) / (QEE_TORSO[2] - QEE_TORSO[0])) * (tb[2] - tb[0]), tb[1] + ((y - QEE_TORSO[1]) / (QEE_TORSO[3] - QEE_TORSO[1])) * (tb[3] - tb[1])];
  const ang = (p, q) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
  const REST = {};
  for (const s of ['L', 'R']) { const w = WING_JOINTS[s]; REST[`upperWing${s}`] = ang(w[0], w[1]); REST[`foreWing${s}`] = ang(w[1], w[2]); REST[`wingTip${s}`] = ang(w[2], w[3]); }
  const lib = makeAnimations({
    REST, WING_JOINTS, WING_LEN, WING, T, hasItem: !!P.item, browsOn, neutralMouth, lidShut: Math.max(1.6, lidShut),
    look: { face: Math.max(6, (hbA[2] - hbA[0]) * 0.035), pupil: Math.max(3, maxEyeR * 0.14) },
  });
  const gear = { outfit: !!P.outfit, glasses: !!P.glasses, hat: !!P.hat };
  const extras = ['earL', 'earR', 'hat'].filter((k) => P[k]);
  const earTops = extras.map((k) => P[k].bbox[1] * K);
  const earSpan = extras.length ? [Math.min(...extras.map((k) => P[k].bbox[0] * K)), Math.max(...extras.map((k) => P[k].bbox[2] * K))] : null;
  return assemble({ name, nodes, shapes, pal, lib, gear, K, ROOT, hbA, pivot, colors: an.colors, bodyBase: P.body.base, earTops, earSpan });
}
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// ---------------------------------------------------------------------------
// Model assembly: tracks, layer padding, bend spreading, follow-through, skins,
// toggles and the state machine.

const PROP_OF = { rot: 'rotation', dx: 'x', dy: 'y', sx: 'scaleX', sy: 'scaleY', op: 'opacity' };
function restValue(obj, prop) {
  switch (prop) {
    case 'x': return obj.x ?? 0; case 'y': return obj.y ?? 0; case 'rotation': return obj.rotation ?? 0;
    case 'scaleX': return obj.scaleX ?? 1; case 'scaleY': return obj.scaleY ?? 1; case 'opacity': return obj.opacity ?? 1;
    default: throw new Error(prop);
  }
}
function posesToTracks(a, objects) {
  const tracks = new Map();
  for (const [time, pose, ease] of a.keys) for (const [target, vals] of Object.entries(pose)) {
    const obj = objects.get(target); if (!obj) continue; // parts this character doesn't have
    const ex = { ...vals }; if ('s' in ex) { ex.sx ??= ex.s; ex.sy ??= ex.s; delete ex.s; }
    for (const [k, v] of Object.entries(ex)) {
      const prop = PROP_OF[k], value = k === 'dx' || k === 'dy' || k === 'rot' ? restValue(obj, prop) + v : v, id = `${target}.${prop}`;
      if (!tracks.has(id)) tracks.set(id, { target, prop, keys: [] });
      const keys = tracks.get(id).keys, i = keys.findIndex((kk) => Math.abs(kk[0] - time) < 1e-6), key = [+time.toFixed(4), +value.toFixed(4), ease || 'easeInOut'];
      if (i >= 0) keys[i] = key; else keys.push(key);
    }
  }
  for (const t of tracks.values()) t.keys.sort((p, q) => p[0] - q[0]);
  return [...tracks.values()];
}
function padLayer(anims, objects) {
  const all = new Map(); for (const a of anims) for (const t of a.tracks) all.set(`${t.target}.${t.prop}`, t);
  for (const a of anims) { const have = new Set(a.tracks.map((t) => `${t.target}.${t.prop}`)); for (const [id, t] of all) if (!have.has(id)) a.tracks.push({ target: t.target, prop: t.prop, keys: [[0, restValue(objects.get(t.target), t.prop), 'hold']] }); }
}
const BEND_SPLIT = ['L', 'R'].map((s) => ({ main: `foreWing${s}`, before: `upperWingB${s}`, after: `foreWingB${s}` }));
function distributeBends(a, objects) {
  for (const { main, before, after } of BEND_SPLIT) {
    const tr = a.tracks.find((t) => t.target === main && t.prop === 'rotation'); if (!tr) continue;
    const r0 = restValue(objects.get(main), 'rotation'), rb = restValue(objects.get(before), 'rotation'), ra = restValue(objects.get(after), 'rotation');
    const share = (rest, f) => tr.keys.map(([t, v, e]) => [t, +(rest + (v - r0) * f).toFixed(4), e]);
    a.tracks = a.tracks.filter((t) => !(t.prop === 'rotation' && (t.target === before || t.target === after)));
    a.tracks.push({ target: before, prop: 'rotation', keys: share(rb, 0.25) }, { target: after, prop: 'rotation', keys: share(ra, 0.25) });
    tr.keys = share(r0, 0.5);
  }
}
const FOLLOW = { shoulderL: 0.04, shoulderR: 0.04, upperWingBL: 0.05, upperWingBR: 0.05, foreWingL: 0.09, foreWingR: 0.09, foreWingBL: 0.12, foreWingBR: 0.12, wingTipL: 0.15, wingTipR: 0.15, handL: 0.15, handR: 0.15, head: 0.06 };
function followThrough(a) {
  const D = a.duration;
  for (const tr of a.tracks) {
    const lag = FOLLOW[tr.target]; if (!lag || tr.prop === 'color' || tr.keys.length < 2) continue;
    if (a.loop === 'oneShot') {
      const first = tr.keys[0][1], shifted = tr.keys.map(([t, v, e]) => [+(t + lag).toFixed(4), v, e]).filter((k) => k[0] < D - 1e-4);
      tr.keys = [[0, first, 'linear'], ...shifted, [D, +sampleTrack(tr.keys, D - lag).toFixed(4), 'linear']];
      continue;
    }
    const v0 = sampleTrack(tr.keys, 0), vD = sampleTrack(tr.keys, D), vals = tr.keys.map((k) => k[1]);
    if (Math.max(...vals) - Math.min(...vals) < 1e-3 || Math.abs(v0 - vD) > 1e-3) continue;
    const seam = +sampleTrack(tr.keys, D - lag).toFixed(4);
    const keys = tr.keys.filter((k) => k[0] < D - 1e-6).map(([t, v, e]) => [+(((t + lag) % D)).toFixed(4), v, e]).sort((p, q) => p[0] - q[0]);
    const last = [...keys].reverse().find((k) => k[0] > 0); if (last && keys[keys.length - 1] === last) last[2] = 'linear';
    tr.keys = [[0, seam, 'linear'], ...keys.filter((k) => k[0] > 1e-4), [D, seam, 'linear']];
  }
}
const mesh = (names, input, duration) => names.flatMap((from) => names.map((to, j) => (from === to ? null : { from, to, duration, ease: 'easeInOut', conditions: [{ input, op: 'eq', value: j }] })).filter(Boolean));
const held = (name, tracks) => ({ name, duration: 0.5, loop: 'loop', fps: 60, tracks });

function assemble({ name, nodes, shapes, pal, lib, gear, ROOT, hbA, pivot, colors, bodyBase, earTops, earSpan }) {
  const objects = new Map([...nodes, ...shapes].map((o) => [o.id, o]));
  const animations = [];
  const compile = (group, { pad = true, body = false } = {}) => {
    const out = group.map((a) => ({ name: a.name, duration: a.duration, loop: a.loop, fps: 60, tracks: posesToTracks(a, objects) }));
    if (pad) padLayer(out, objects);
    if (body) out.forEach((a) => { distributeBends(a, objects); followThrough(a); });
    animations.push(...out); return out;
  };
  compile(lib.BODY_ANIMATIONS, { body: true });
  compile(lib.AMBIENT_ANIMATIONS); compile(lib.BLINK_ANIMATIONS); compile(lib.FACE_ANIMATIONS);
  if (gear.glasses) compile(lib.GLASSES_ANIMATIONS);
  if (gear.hat) compile(lib.HAT_ANIMATIONS);
  const looks = compile(lib.LOOK_ANIMATIONS, { pad: false });
  padLayer(looks.filter((a) => /left|center|right/.test(a.name)), objects); padLayer(looks.filter((a) => /up|middle|down/.test(a.name)), objects);

  // colour skins: hue-shift the main colour family (the body's colour and its shades)
  const [mh, ms] = hsl(...hexRgb(pal[bodyBase]));
  const family = colors.filter((c) => { const [h, s, l] = hsl(...c.rgb); return s > 0.18 && l > 0.08 && l < 0.92 && Math.min(Math.abs(h - mh), 360 - Math.abs(h - mh)) < 30; }).map((c) => c.key);
  const extra = ['browAuto'].filter((k) => pal[k]);
  const targets = shapes.filter((s) => !s.id.endsWith('Outline') && ((s.fill && [...family, ...extra].includes(s.fill)) || (!s.fill && s.stroke && [...family, ...extra].includes(s.stroke.color))));
  const HUES = [['blue', 222], ['teal', 178], ['green', 140], ['orange', 26], ['red', 356], ['pink', 328], ['purple', 272]]
    .filter(([, h]) => Math.min(Math.abs(h - mh), 360 - Math.abs(h - mh)) > 30).slice(0, 5);
  const skins = [{ name: 'original', shift: 0 }, ...(ms > 0.15 ? HUES.map(([n, h]) => ({ name: n, shift: h - mh })) : [])];
  const recolor = (key, shift) => { const [h, s, l] = hsl(...hexRgb(pal[key])); return hex(fromHsl(h + shift, s, l)); };
  for (const sk of skins) animations.push(held(`color_${sk.name}`, targets.map((s) => { const key = s.fill || s.stroke.color; return { target: s.id, prop: 'color', keys: [[0, sk.shift ? recolor(key, sk.shift) : pal[key], 'hold']] }; })));
  // outline rim on / off
  const rims = shapes.filter((s) => s.id.endsWith('Outline'));
  animations.push(held('outline_on', rims.map((s) => ({ target: s.id, prop: 'strokeColor', keys: [[0, pal.outline, 'hold']] }))));
  animations.push(held('outline_off', rims.map((s) => ({ target: s.id, prop: 'strokeColor', keys: [[0, `${pal.outline.slice(0, 7)}00`, 'hold']] }))));
  if (gear.outfit) { animations.push(held('outfit_on', [{ target: 'gear', prop: 'opacity', keys: [[0, 1, 'hold']] }]), held('outfit_off', [{ target: 'gear', prop: 'opacity', keys: [[0, 0, 'hold']] }])); }
  // head-only view
  const root = nodes.find((n) => n.id === 'root');
  const headTop = Math.min(hbA[1], ...earTops);
  // wide horns, ears or hat brims must fit in the avatar view too
  const headW = Math.max((hbA[2] - hbA[0]) * 1.3, earSpan ? (Math.max(hbA[2], earSpan[1]) - Math.min(hbA[0], earSpan[0])) * 1.1 : 0), headHt = hbA[3] - headTop;
  const scale = Math.min(2.2, 820 / Math.max(headW, headHt * 1.1));
  const centre = (headTop + hbA[3]) / 2, rise = ROOT[1] - centre, dy = +(ARTBOARD.height / 2 - ARTBOARD.rootY + rise * scale).toFixed(2);
  const BELOW = ['tail', 'wingL', 'wingR', 'footL', 'footR', 'bodyArt', 'shadow'].filter((id) => objects.has(id));
  const view = (on) => held(on ? 'view_head' : 'view_full', [
    ...BELOW.map((target) => ({ target, prop: 'opacity', keys: [[0, on ? 0 : 1, 'hold']] })),
    { target: 'root', prop: 'scaleX', keys: [[0, on ? scale : 1, 'hold']] }, { target: 'root', prop: 'scaleY', keys: [[0, on ? scale : 1, 'hold']] },
    { target: 'root', prop: 'y', keys: [[0, root.y + (on ? dy : 0), 'hold']] },
  ]);
  animations.push(view(false), view(true));

  const POSES = lib.POSES;
  const INPUTS = [
    { name: 'pose', type: 'number', value: 0, description: `Body pose: ${POSES.map((p, i) => `${i}=${p}`).join(', ')}` },
    { name: 'mood', type: 'number', value: 0, description: `Facial expression: ${MOODS.map((p, i) => `${i}=${p}`).join(', ')}` },
    { name: 'color', type: 'number', value: 0, description: `Colour: ${skins.map((c, i) => `${i}=${c.name}`).join(', ')}` },
    ...(gear.outfit ? [{ name: 'outfit', type: 'bool', value: true, description: 'Outfit on or off' }] : []),
    ...(gear.glasses ? [{ name: 'glasses', type: 'bool', value: true, description: 'Glasses on or off' }] : []),
    ...(gear.hat ? [{ name: 'hat', type: 'bool', value: true, description: 'Hat on or off' }] : []),
    { name: 'outline', type: 'bool', value: false, description: 'Light rim around the silhouette, for dark backgrounds' },
    { name: 'headOnly', type: 'bool', value: false, description: 'Show just the head, zoomed in (avatars)' },
    { name: 'lookX', type: 'number', value: 0, description: 'Gaze, -100 (left) .. 100 (right)' },
    { name: 'lookY', type: 'number', value: 0, description: 'Gaze, -100 (up) .. 100 (down)' },
    { name: 'jump', type: 'trigger', description: 'One-shot hop' },
    { name: 'hi', type: 'trigger', description: 'One-shot wave hello' },
    { name: 'poke', type: 'trigger', description: 'One-shot surprised squash (e.g. on tap)' },
  ];
  const poseStates = POSES.map((p) => `pose_${p}`), moodStates = MOODS.map((m) => `mood_${m}`), skinStates = skins.map((c) => `color_${c.name}`);
  const toggle = (lname, input, on, off, duration) => ({
    name: lname, entry: INPUTS.find((i) => i.name === input).value ? 'on' : 'off',
    states: [{ name: 'on', animation: on }, { name: 'off', animation: off }],
    transitions: [{ from: 'on', to: 'off', duration, ease: 'easeInOut', conditions: [{ input, value: false }] }, { from: 'off', to: 'on', duration, ease: 'easeInOut', conditions: [{ input, value: true }] }],
  });
  const blend = (lname, input, anims) => ({ name: lname, entry: 'blend', states: [{ name: 'blend', blend: { input, animations: anims.map(([animation, value]) => ({ animation, value })) } }] });
  const sm = {
    name,
    inputs: INPUTS.map(({ description, ...i }) => i),
    layers: [
      { name: 'Body', entry: poseStates[0], states: [...POSES.map((p) => ({ name: `pose_${p}`, animation: p })), ...ONE_SHOTS.map((o) => ({ name: `once_${o.trigger}`, animation: o.animation }))],
        transitions: [...mesh(poseStates, 'pose', 480), ...ONE_SHOTS.map((o) => ({ from: 'any', to: `once_${o.trigger}`, duration: 140, ease: 'easeOut', conditions: [{ input: o.trigger }] })),
          ...ONE_SHOTS.flatMap((o) => poseStates.map((to, j) => ({ from: `once_${o.trigger}`, to, exitTime: 100, duration: 320, ease: 'easeInOut', conditions: [{ input: 'pose', op: 'eq', value: j }] })))] },
      { name: 'Ambient', entry: 'ambient', states: [{ name: 'ambient', animation: 'ambient' }] },
      { name: 'Blink', entry: 'blink', states: [{ name: 'blink', animation: 'blink' }] },
      { name: 'Face', entry: moodStates[0], states: [...MOODS.map((m) => ({ name: `mood_${m}`, animation: `face_${m}` })), { name: 'face_poke', animation: 'face_poke' }],
        transitions: [...mesh(moodStates, 'mood', 220), { from: 'any', to: 'face_poke', duration: 60, conditions: [{ input: 'poke' }] }, ...moodStates.map((to, j) => ({ from: 'face_poke', to, exitTime: 100, duration: 200, conditions: [{ input: 'mood', op: 'eq', value: j }] }))] },
      ...(gear.glasses ? [toggle('Glasses', 'glasses', 'glasses_on', 'glasses_off', 380)] : []),
      ...(gear.hat ? [toggle('Hat', 'hat', 'hat_on', 'hat_off', 380)] : []),
      ...(gear.outfit ? [toggle('Outfit', 'outfit', 'outfit_on', 'outfit_off', 300)] : []),
      { name: 'Color', entry: skinStates[0], states: skinStates.map((n) => ({ name: n, animation: n })), transitions: mesh(skinStates, 'color', 350) },
      toggle('View', 'headOnly', 'view_head', 'view_full', 220),
      toggle('Outline', 'outline', 'outline_on', 'outline_off', 250),
      blend('LookX', 'lookX', [['look_left', -100], ['look_center', 0], ['look_right', 100]]),
      blend('LookY', 'lookY', [['look_up', -100], ['look_middle', 0], ['look_down', 100]]),
    ],
  };
  return {
    format: 'mascot-model@1', name,
    artboard: { name, width: ARTBOARD.width, height: ARTBOARD.height },
    palette: pal, nodes, shapes, animations, stateMachines: [sm],
    meta: { poses: POSES, moods: MOODS, skins: skins.map((c) => c.name), swatches: skins.map((c) => (c.shift ? recolor(bodyBase, c.shift) : pal[bodyBase])), oneShots: ONE_SHOTS, inputs: INPUTS, gear },
  };
}
