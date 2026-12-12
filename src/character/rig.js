// Qee's skeleton + artwork. Qee is Quanby Legal's friendly owl guide.
//
// Everything is authored in "assembled space": reference-sheet pixels after
// each exploded part has been slid into place (PART_OFFSETS). The builder turns
// world-space joints into parent-local transforms, which is what Rive stores.
//
// Skeleton (● = Rive bone, ○ = group node):
//   ○root ─┬─ shadow
//          └─ ○lift ─┬─ ○footL, ○footR                       (feet stay planted while the body bobs)
//                    └─ ○body ─ ○chest ─ ●spine1 ●spine2 ─┬─ ○head ─┬─ ○tuftL ─ ●tuftL1 ●tuftL2   (same for R)
//                                  │                      │         └─ ○face ─ eyes, lids, brows, beak, mouths, cheeks, glasses
//                                  │                      └─ ●shoulderL ─ ○wingL ─ ●upperWingL ●upperWingBL ●foreWingL ●foreWingBL ●wingTipL ─ ○handL (stylus)
//                                  └─ ○props: envelope, tablet, paper            (handR carries the phone and stamp)
// Hoodie, sleeves (wings), feather hands and tufts are single vector paths
// skinned to their bone chains, so they bend smoothly. Every main part carries a
// dark outline stroke, like the character sheet.
// `lift` carries the whole owl off the ground (hops); `body` is for bobs and
// squashes that keep the feet planted.
import traced from './traced.js';
import { parsePath, transformContours, contoursToSvg } from '../riv/path.js';
import { compose, mul, invert, angleOf } from '../riv/math.js';

export const PALETTE = {
  body: '#6821a8', // primary purple (head, hoodie, sleeves, tufts, hands)
  shade: '#5b1c98', // hood collar, pocket, hem
  line: '#3d0f78', // outlines
  dark: '#4c148c', // brows
  face: '#f6ead6', // cream face disc, belly fluff, eyelids
  beak: '#f39c34',
  beakLine: '#c96f14',
  eye: '#111111',
  glint: '#ffffff',
  mouth: '#8a2f1f',
  tongue: '#f08a8a',
  blush: '#f7a8c4',
  logo: '#ffffff',
  brand: '#6821a8', // fixed brand purple on props (not recolored by skins)
  lavender: '#ede4fb',
  paper: '#fffaf1',
  paperLine: '#d9cde6',
  ink: '#2b2b33',
  device: '#4a4d59',
  screen: '#ede4fb',
  frame: '#4c148c',
  sweat: '#6cc4ff',
  zzz: '#8d97bd',
  sparkle: '#f39c34',
  accent: '#8a3ffc',
  heart: '#ef4f6a',
  shadow: '#2a0a4a22',
  outline: '#ede4fb',
};
export const LINE_W = 7;

// Silhouette outline (for dark backgrounds): each listed part gets a stroked copy
// drawn behind every fill, so only the outer edge of the character shows a rim.
export const OUTLINE_PARTS = ['fluffShape', 'footLShape', 'footRShape', 'torso', 'hoodShape', 'wingLShape', 'handLShape', 'wingRShape', 'handRShape', 'tuftLShape', 'tuftRShape', 'headShape'];
export const OUTLINE_WIDTH = 14;

// Where the exploded reference parts get slid to form the standing owl
// (the negatives of the offsets tools/gen-sheet used to slide them apart).
export const PART_OFFSETS = {
  head: [-100, 190], face: [-100, 190],
  tuftL: [330, 180], tuftR: [-530, 180],
  beak: [440, 200],
  hood: [-580, 280],
  torso: [-100, 80], pocket: [-100, 80], hem: [-100, 80],
  wingL: [200, 80], handL: [200, 80], wingR: [-430, 80], handR: [-430, 80],
  footL: [-60, 20], footR: [-140, 20],
  fluff: [300, -60],
};
export const PART_ROTATIONS = {};
const rotAbout = (deg, [cx, cy], s = 1) => mul(compose(cx, cy, deg, s, s), compose(-cx, -cy));

// Joints in assembled space.
export const JOINTS = {
  root: [600, 892], // ground point between the feet
  body: [600, 850],
  spine: [[600, 846], [600, 722], [600, 600]],
  head: [600, 600], // the head turns and tilts around its base
  face: [600, 453], // eye line
  tuftL: [[458, 334], [434, 290], [414, 250]],
  tuftR: [[742, 334], [766, 290], [786, 250]],
  shoulderL: [[556, 640], [470, 626]],
  shoulderR: [[644, 640], [730, 626]],
  wingL: [444, 628], wingR: [756, 628], // shoulders
  wingTipL: [418, 842], wingTipR: [782, 842],
  footL: [556, 852], footR: [644, 852],
  chestProps: [600, 738], // envelope / tablet / paper, held in front of the belly
};

// Wing chain: shoulder -> elbow (45%) -> wrist (82%) -> tip. Hands sit at 86%.
export const WING = { elbow: 0.45, wrist: 0.82, hand: 0.86 };
function wingJoints(side) {
  const S = JOINTS[`wing${side}`], T = JOINTS[`wingTip${side}`];
  const at = (f) => [+(S[0] + (T[0] - S[0]) * f).toFixed(2), +(S[1] + (T[1] - S[1]) * f).toFixed(2)];
  return [S, at(WING.elbow), at(WING.wrist), T, at(WING.hand)];
}
export const WING_JOINTS = { L: wingJoints('L'), R: wingJoints('R') };
export const WING_LEN = Math.hypot(JOINTS.wingTipL[0] - JOINTS.wingL[0], JOINTS.wingTipL[1] - JOINTS.wingL[1]);

// Artboard placement of the root pivot (the ground point between the feet).
export const ARTBOARD = { width: 1000, height: 1000, rootX: 500, rootY: 880 };
export const HEAD_SCALE = 1.0;
export const HEAD_BOUNDS = { top: 244, bottom: 612 }; // tuft tips .. chin, for the head-only view

// ---------------------------------------------------------------------------

export const rr = (w, h, r) => {
  const x = -w / 2, y = -h / 2, k = 0.5523 * r;
  return `M${x + r} ${y}L${x + w - r} ${y}C${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r}` +
    `L${x + w} ${y + h - r}C${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h}` +
    `L${x + r} ${y + h}C${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r}` +
    `L${x} ${y + r}C${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y}Z`;
};
const oval = (rx, ry, cx = 0, cy = 0) => {
  const k = 0.5523;
  return `M${cx - rx} ${cy}C${cx - rx} ${cy - ry * k} ${cx - rx * k} ${cy - ry} ${cx} ${cy - ry}C${cx + rx * k} ${cy - ry} ${cx + rx} ${cy - ry * k} ${cx + rx} ${cy}` +
    `C${cx + rx} ${cy + ry * k} ${cx + rx * k} ${cy + ry} ${cx} ${cy + ry}C${cx - rx * k} ${cy + ry} ${cx - rx} ${cy + ry * k} ${cx - rx} ${cy}Z`;
};
const mapPath = (d, m) => contoursToSvg(transformContours(parsePath(d), (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]));
const r2 = (v) => +v.toFixed(3);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
// Long segments are split in two so a bend spreads over several joints
// (the build distributes each elbow rotation across them).
const splitLimb = (pts) => [pts[0], mid(pts[0], pts[1]), pts[1], mid(pts[1], pts[2]), pts[2], pts[3]];

// Rebuilds a closed traced outline as a clean curve: flatten it, even out the
// spacing, blur away pixel wobble, then refit with `keep` smooth bezier segments.
// More segments = more skinned vertices = smoother bends.
function smoothOutline(d, { keep = 22, blur = 4 } = {}) {
  const out = [];
  for (const c of parsePath(d)) {
    const pts = [], P = c.points, n = P.length;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      for (let k = 0; k < 16; k++) {
        const t = k / 16, u = 1 - t;
        pts.push([
          u * u * u * a.x + 3 * u * u * t * a.outX + 3 * u * t * t * b.inX + t * t * t * b.x,
          u * u * u * a.y + 3 * u * u * t * a.outY + 3 * u * t * t * b.inY + t * t * t * b.y,
        ]);
      }
    }
    const seg = [0];
    for (let i = 1; i <= pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i % pts.length][0] - pts[i - 1][0], pts[i % pts.length][1] - pts[i - 1][1]));
    const total = seg[seg.length - 1], N = 200, even = [];
    for (let j = 0, i = 0; j < N; j++) {
      const L = (j / N) * total;
      while (seg[i + 1] < L) i++;
      const f = (L - seg[i]) / (seg[i + 1] - seg[i] || 1), p = pts[i], q = pts[(i + 1) % pts.length];
      even.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
    }
    const sm = even.map((_, j) => {
      let x = 0, y = 0, w = 0;
      for (let k = -Math.ceil(blur * 2); k <= Math.ceil(blur * 2); k++) {
        const g = Math.exp(-(k * k) / (2 * blur * blur)), p = even[(j + k + N) % N];
        x += p[0] * g; y += p[1] * g; w += g;
      }
      return [x / w, y / w];
    });
    const key = Array.from({ length: keep }, (_, j) => sm[Math.round((j * N) / keep) % N]);
    let dd = `M${key[0].map(r2)}`;
    for (let i = 0; i < keep; i++) {
      const p0 = key[(i - 1 + keep) % keep], p1 = key[i], p2 = key[(i + 1) % keep], p3 = key[(i + 2) % keep];
      dd += `C${[p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6].map(r2)} ${[p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6].map(r2)} ${p2.map(r2)}`;
    }
    out.push(dd + 'Z');
  }
  return out.join('');
}

export const WING_BONES = (s) => [`upperWing${s}`, `upperWingB${s}`, `foreWing${s}`, `foreWingB${s}`, `wingTip${s}`];

// The Q logo: a ring with a tail, in local coordinates (r = ring radius).
const qRing = (r) => oval(r, r);
const qTail = (r) => `M${r * 0.25} ${r * 0.3}L${r * 1.05} ${r * 1.1}`;

export function buildRig() {
  const nodes = [];
  const shapes = [];
  const world = new Map(); // id -> world matrix (assembled space)
  const ROOT_PARENT = compose(JOINTS.root[0] - ARTBOARD.rootX, JOINTS.root[1] - ARTBOARD.rootY);

  const add = (n, wm) => { nodes.push(n); world.set(n.id, wm); };
  const parentWorld = (p) => (p ? world.get(p) : ROOT_PARENT);

  // Group node at a world point with no world rotation.
  const node = (id, parent, wx, wy, extra = {}) => {
    const wm = compose(wx, wy);
    const local = mul(invert(parentWorld(parent)), wm);
    const rot = angleOf(local);
    add({ id, parent: parent || null, x: r2(local[4]), y: r2(local[5]), ...(Math.abs(rot) > 1e-4 ? { rotation: r2(rot) } : {}), ...extra }, wm);
  };
  const rel = (id, parent, lx, ly, extra = {}) => {
    const pm = world.get(parent);
    node(id, parent, pm[4] + lx, pm[5] + ly, extra);
  };
  // Bone chain through world points: the first is a RootBone, the rest Bones.
  const chain = (ids, parent, pts) => {
    let prevWorldAngle = angleOf(parentWorld(parent));
    ids.forEach((id, i) => {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const worldAngle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      const length = r2(Math.hypot(bx - ax, by - ay));
      const wm = compose(ax, ay, worldAngle);
      if (i === 0) {
        const local = mul(invert(parentWorld(parent)), wm);
        add({ id, parent, type: 'rootBone', x: r2(local[4]), y: r2(local[5]), rotation: r2(angleOf(local)), length }, wm);
      } else {
        add({ id, parent: ids[i - 1], type: 'bone', rotation: r2(worldAngle - prevWorldAngle), length }, wm);
      }
      prevWorldAngle = worldAngle;
    });
  };

  // Traced artwork: reference px -> assembled space -> parent-local.
  const tracedShape = (id, parent, part, fill, { smooth, local, ...extra } = {}) => {
    const [ox, oy] = PART_OFFSETS[part];
    let place = compose(ox, oy);
    if (PART_ROTATIONS[part]) place = mul(rotAbout(...PART_ROTATIONS[part]), place);
    let m = mul(invert(world.get(parent)), place);
    if (local) m = mul(local, m);
    const d = smooth ? smoothOutline(traced.parts[part].d, smooth) : traced.parts[part].d;
    shapes.push({ id, parent, d: mapPath(d, m), fill, part, ...extra });
  };
  const art = (id, parent, props) => shapes.push({ id, parent, ...props });
  const qLogo = (id, parent, x, y, r, color, width) => {
    art(`${id}Ring`, parent, { d: qRing(r), stroke: { color, width }, x, y });
    art(`${id}Tail`, parent, { d: qTail(r), stroke: { color, width }, x, y });
  };

  // ---- skeleton -------------------------------------------------------------
  node('root', null, ...JOINTS.root);
  node('lift', 'root', ...JOINTS.root);
  for (const s of ['L', 'R']) node(`foot${s}`, 'lift', ...JOINTS[`foot${s}`]);
  node('body', 'lift', ...JOINTS.body);
  node('fluff', 'body', 600, 850);
  node('chest', 'body', ...JOINTS.spine[0]);
  chain(['spine1', 'spine2'], 'chest', JOINTS.spine);
  // Props held in front of the belly ride the chest (hidden unless a pose shows them).
  node('props', 'chest', ...JOINTS.chestProps);
  for (const id of ['doc', 'tablet', 'paper']) rel(id, 'props', 0, 0, { opacity: 0 });
  for (const s of ['L', 'R']) {
    chain([`shoulder${s}`], 'spine2', JOINTS[`shoulder${s}`]);
    node(`wing${s}`, `shoulder${s}`, ...JOINTS[`wing${s}`]);
    const w = WING_JOINTS[s], m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    chain(WING_BONES(s), `wing${s}`, [w[0], m(w[0], w[1]), w[1], m(w[1], w[2]), w[2], w[3]]);
    // Hand: an upright frame at the feather hand that held props hang from.
    node(`hand${s}`, `wingTip${s}`, ...w[4]);
  }
  rel('stylus', 'handL', 0, 0, { opacity: 0 });
  rel('phone', 'handR', 0, 0, { opacity: 0 });
  rel('stamp', 'handR', 0, 0, { opacity: 0 });
  node('head', 'spine2', ...JOINTS.head);
  for (const s of ['L', 'R']) {
    node(`tuft${s}`, 'head', ...JOINTS[`tuft${s}`][0]);
    chain([`tuft${s}1`, `tuft${s}2`], `tuft${s}`, JOINTS[`tuft${s}`]);
  }
  node('face', 'head', ...JOINTS.face);
  const EYE_X = 76, EYE_R = 54;
  for (const s of ['L', 'R']) {
    const x = s === 'L' ? -EYE_X : EYE_X;
    rel(`eye${s}`, 'face', x, 0);
    rel(`eyeOpen${s}`, `eye${s}`, 0, 0);
    rel(`pupil${s}`, `eyeOpen${s}`, 0, 0); // carries the glints; the look layers nudge it
    rel(`lid${s}`, `eye${s}`, 0, -EYE_R - 6, { scaleY: 0 }); // mood eyelid, grows down from the top
    rel(`blink${s}`, `eye${s}`, 0, -EYE_R - 6, { scaleY: 0 }); // blink eyelid
    rel(`brow${s}`, 'face', x, -74, { opacity: 0 });
    rel(`cheek${s}`, 'face', s === 'L' ? -138 : 138, 62, { opacity: 0 });
  }
  rel('beak', 'face', 0, 30);
  rel('glasses', 'face', 0, 0, { opacity: 0 });
  rel('question', 'head', 232, -330, { opacity: 0 });
  rel('sweat', 'head', 236, -250, { opacity: 0 });
  rel('zzz', 'head', 230, -340, { opacity: 0 });
  rel('hearts', 'head', 0, -400, { opacity: 0 });
  rel('sparkles', 'root', 0, -640, { opacity: 0 });

  const LINE = { color: 'line', width: LINE_W };
  const SPINE = ['spine1', 'spine2'];

  // ---- artwork, back to front ----------------------------------------------
  art('shadow', 'root', { ellipse: { w: 330, h: 30, cy: 2 }, fill: 'shadow' });

  // Cream belly fluff and feet peek out under the hoodie hem.
  tracedShape('fluffShape', 'fluff', 'fluff', 'face', { smooth: { keep: 44, blur: 1.2 }, stroke: LINE });
  for (const s of ['L', 'R']) tracedShape(`foot${s}Shape`, `foot${s}`, `foot${s}`, 'beak', { smooth: { keep: 44, blur: 1.2 }, stroke: { color: 'beakLine', width: 5 } });

  // Hoodie: body, pocket and hem band, skinned to the spine so they bend and
  // breathe together.
  tracedShape('torso', 'chest', 'torso', 'body', { smooth: { keep: 40, blur: 2 }, stroke: LINE, skin: SPINE, skinFalloff: 3 });
  tracedShape('hem', 'chest', 'hem', 'shade', { smooth: { keep: 30, blur: 1 }, skin: SPINE, skinFalloff: 3 });
  tracedShape('pocket', 'chest', 'pocket', 'shade', { smooth: { keep: 24, blur: 1.5 }, stroke: { color: 'line', width: 5 }, skin: SPINE, skinFalloff: 3 });
  // Hood, bunched around the neck like a collar.
  tracedShape('hoodShape', 'chest', 'hood', 'shade', { smooth: { keep: 32, blur: 2 }, stroke: LINE, skin: SPINE, skinFalloff: 3 });
  // Drawstrings hang out of the hood; the Q logo sits on the chest.
  const worldArt = (id, parent, d, props) => shapes.push({ id, parent, d: mapPath(d, invert(world.get(parent))), ...props });
  worldArt('stringL', 'chest', 'M580 646C578 664 577 680 576 694', { stroke: { color: 'glint', width: 7 }, skin: SPINE, skinFalloff: 3 });
  worldArt('stringR', 'chest', 'M620 646C622 664 623 680 624 694', { stroke: { color: 'glint', width: 7 }, skin: SPINE, skinFalloff: 3 });
  node('logo', 'spine2', 668, 688);
  qLogo('logoQ', 'logo', 0, 0, 15, 'logo', 6);

  // Props in front of the belly (behind the wings, so the hands grip them).
  // Envelope with a purple Q seal.
  art('docBody', 'doc', { d: rr(196, 128, 10), fill: 'paper', stroke: { color: 'line', width: 5 } });
  art('docFlap', 'doc', { d: 'M-92 -58L0 10L92 -58', stroke: { color: 'paperLine', width: 5 } });
  art('docSeal', 'doc', { ellipse: { w: 46, h: 46, cy: 8 }, fill: 'brand' });
  qLogo('docQ', 'doc', -1, 6, 10, 'logo', 4.5);
  // Tablet showing a document.
  art('tabletBody', 'tablet', { d: rr(196, 142, 18), fill: 'device', rotation: -10, x: 26, y: 6 });
  art('tabletScreen', 'tablet', { d: rr(170, 116, 8), fill: 'screen', rotation: -10, x: 26, y: 6 });
  [-30, -10, 10, 30].forEach((y, i) => art(`tabletLine${i}`, 'tablet', { d: `M-58 ${y}L${i === 3 ? 0 : 58} ${y}`, stroke: { color: 'paperLine', width: 6 }, rotation: -10, x: 26, y: 6 }));
  // Paper to sign / stamp / read: text lines, a signature line, and a stamp mark.
  art('paperBody', 'paper', { d: rr(160, 190, 8), fill: 'paper', stroke: { color: 'line', width: 5 } });
  [-66, -48, -30, -12].forEach((y, i) => art(`paperLine${i}`, 'paper', { d: `M-56 ${y}L${i === 3 ? 6 : 56} ${y}`, stroke: { color: 'paperLine', width: 5 } }));
  art('paperSignLine', 'paper', { d: 'M-30 62L58 62', stroke: { color: 'ink', width: 3 } });
  art('paperX', 'paper', { d: 'M-52 52L-42 62M-42 52L-52 62', stroke: { color: 'brand', width: 3.5 } });
  rel('signature', 'paper', -28, 54, { scaleX: 0 }); // grows left to right as Qee signs
  art('signatureInk', 'signature', { d: 'M0 2C8 -16 14 -14 16 0C18 10 26 -12 32 -8C38 -4 36 8 44 2C52 -4 58 -10 66 -2C72 4 78 0 84 -4', stroke: { color: 'brand', width: 3.5 } });
  rel('stampMark', 'paper', 20, 24, { opacity: 0 });
  art('stampMarkRing', 'stampMark', { ellipse: { w: 62, h: 62 }, stroke: { color: 'brand', width: 5 } });
  qLogo('stampMarkQ', 'stampMark', -2, -2, 13, 'brand', 4.5);

  // Wings: sleeves with feather hands, in front of the body, behind the head
  // (raised wings tuck behind it). Skinned to their 5-bone chains.
  for (const s of ['L', 'R']) {
    const bones = [`shoulder${s}`, ...WING_BONES(s)];
    tracedShape(`wing${s}Shape`, `wing${s}`, `wing${s}`, 'body', { smooth: { keep: 56, blur: 1.2 }, stroke: LINE, skin: bones, skinFalloff: 4 });
    tracedShape(`hand${s}Shape`, `wing${s}`, `hand${s}`, 'body', { smooth: { keep: 44, blur: 1 }, stroke: { color: 'line', width: 5 }, skin: bones.slice(-3), skinFalloff: 5 });
  }
  // Hand props, in front of the hands.
  art('stylusBody', 'stylus', { d: rr(11, 96, 5.5), fill: 'ink', rotation: -28, x: 14, y: 2 });
  art('stylusTip', 'stylus', { ellipse: { w: 9, h: 13 }, fill: 'paperLine', rotation: -28, x: 37, y: 45 });
  art('phoneBody', 'phone', { d: rr(84, 138, 16), fill: 'paper', stroke: { color: 'ink', width: 6 }, rotation: 10, x: 16, y: -44 });
  art('phoneShield', 'phone', { d: 'M0 -28C10 -22 20 -20 28 -20C28 6 18 24 0 32C-18 24 -28 6 -28 -20C-20 -20 -10 -22 0 -28Z', fill: 'brand', rotation: 10, x: 17, y: -48 });
  art('phoneCheck', 'phone', { d: 'M-12 0L-3 9L13 -9', stroke: { color: 'logo', width: 6 }, rotation: 10, x: 17, y: -48 });
  art('stampBase', 'stamp', { d: rr(74, 20, 6), fill: 'brand', stroke: { color: 'line', width: 4 }, y: 44 });
  art('stampStem', 'stamp', { d: rr(18, 40, 6), fill: 'line', y: 18 });
  art('stampKnob', 'stamp', { ellipse: { w: 46, h: 30 }, fill: 'line', y: -6 });

  // Feather tufts, behind the head.
  for (const s of ['L', 'R']) tracedShape(`tuft${s}Shape`, `tuft${s}`, `tuft${s}`, 'body', { smooth: { keep: 28, blur: 1.5 }, stroke: LINE, skin: [`tuft${s}1`, `tuft${s}2`], skinFalloff: 3 });

  tracedShape('headShape', 'head', 'head', 'body', { smooth: { keep: 60, blur: 1.2 }, stroke: LINE });
  tracedShape('faceDisc', 'head', 'face', 'face', { smooth: { keep: 48, blur: 2 } });
  for (const s of ['L', 'R']) art(`cheek${s}Shape`, `cheek${s}`, { ellipse: { w: 44, h: 24 }, fill: 'blush' });

  // Eyes: big glossy black discs with two glints, on the cream face. Two cream
  // eyelids grow down from the top: `lid` for moods, `blink` for blinks, so the
  // two layers never fight over one property.
  for (const s of ['L', 'R']) {
    art(`eyeBall${s}`, `eyeOpen${s}`, { ellipse: { w: EYE_R * 2, h: EYE_R * 2 + 6 }, fill: 'eye' });
    art(`glintBig${s}`, `pupil${s}`, { ellipse: { w: 34, h: 34, cx: -17, cy: -20 }, fill: 'glint' });
    art(`glintSmall${s}`, `pupil${s}`, { ellipse: { w: 14, h: 14, cx: 20, cy: 20 }, fill: 'glint' });
    const w = EYE_R + 8;
    const LID = `M${-w} -6L${w} -6L${w} 44C${w * 0.5} 68 ${-w * 0.5} 68 ${-w} 44Z`;
    art(`lid${s}Shape`, `lid${s}`, { d: LID, fill: 'face' });
    art(`blink${s}Shape`, `blink${s}`, { d: LID, fill: 'face' });
    art(`eyeHappy${s}`, `eye${s}`, { d: 'M-40 14C-22 -24 22 -24 40 14', stroke: { color: 'eye', width: 11 }, opacity: 0 });
    art(`eyeClosed${s}`, `eye${s}`, { d: 'M-40 -2C-22 24 22 24 40 -2', stroke: { color: 'eye', width: 11 }, opacity: 0 });
  }
  art('browLShape', 'browL', { d: rr(58, 13, 6.5), fill: 'dark', rotation: -8 });
  art('browRShape', 'browR', { d: rr(58, 13, 6.5), fill: 'dark', rotation: 8 });

  // Mouths under the beak (one at a time, driven by the `mood` layer). The
  // default is a small friendly smile.
  art('mouthSmile', 'beak', { d: 'M-17 62C-8 73 8 73 17 62', stroke: { color: 'mouth', width: 5.5 } });
  art('mouthGrin', 'beak', { d: 'M-22 50L22 50C20 82 -20 82 -22 50Z', fill: 'mouth', opacity: 0 });
  art('mouthTongue', 'beak', { d: 'M-11 70C-5 62 5 62 11 70C6 78 -6 78 -11 70Z', fill: 'tongue', opacity: 0 });
  art('mouthO', 'beak', { ellipse: { w: 20, h: 22, cy: 68 }, fill: 'mouth', opacity: 0 });
  art('mouthFrown', 'beak', { d: 'M-15 72C-7 62 7 62 15 72', stroke: { color: 'mouth', width: 5.5 }, opacity: 0 });
  art('mouthFlat', 'beak', { d: 'M-13 66L13 66', stroke: { color: 'mouth', width: 5.5 }, opacity: 0 });
  art('mouthSmirk', 'beak', { d: 'M-13 66C-4 70 8 68 19 58', stroke: { color: 'mouth', width: 5.5 }, opacity: 0 });
  tracedShape('beakShape', 'beak', 'beak', 'beak', { smooth: { keep: 20, blur: 1.2 }, stroke: { color: 'beakLine', width: 4 } });

  // Round reading glasses (toggle).
  for (const s of ['L', 'R']) art(`glassesRim${s}`, 'glasses', { ellipse: { w: 136, h: 136, cx: s === 'L' ? -EYE_X : EYE_X }, stroke: { color: 'frame', width: 8 } });
  art('glassesBridge', 'glasses', { d: 'M-8 -10C-4 -18 4 -18 8 -10', stroke: { color: 'frame', width: 7 } });

  // FX: question mark, sweat drops, Zzz, hearts, confetti sparkles.
  art('questionHook', 'question', { d: 'M-18 -20C-18 -46 18 -46 18 -20C18 -2 0 0 0 16', stroke: { color: 'accent', width: 12 } });
  art('questionDot', 'question', { ellipse: { w: 14, h: 14, cy: 38 }, fill: 'accent' });
  const drop = 'M0 -15C5 -7 9 -1 9 4C9 9 5 13 0 13C-5 13 -9 9 -9 4C-9 -1 -5 -7 0 -15Z';
  art('sweat1', 'sweat', { d: drop, fill: 'sweat' });
  art('sweat2', 'sweat', { d: drop, fill: 'sweat', x: -470, y: 30, scaleX: 0.8, scaleY: 0.8 });
  const z = 'M-10 -10L10 -10L-10 10L10 10';
  art('z1', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 0.7, scaleY: 0.7 });
  art('z2', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' } });
  art('z3', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 1.3, scaleY: 1.3 });
  const heartD = 'M0 12C-14 2 -22 -6 -22 -14C-22 -22 -14 -26 -8 -24C-4 -23 -1 -20 0 -16C1 -20 4 -23 8 -24C14 -26 22 -22 22 -14C22 -6 14 2 0 12Z';
  [[-70, 0], [0, -24], [70, 0]].forEach(([x, y], i) => art(`heart${i + 1}`, 'hearts', { d: heartD, fill: 'heart', x, y, scaleX: 0, scaleY: 0 }));
  const star = 'M0 -22C2 -7 7 -2 22 0C7 2 2 7 0 22C-2 7 -7 2 -22 0C-7 -2 -2 -7 0 -22Z';
  const sparkleAt = [[-330, 120], [330, 90], [-270, -20], [280, -40], [0, -80]];
  sparkleAt.forEach(([x, y], i) => art(`sparkle${i + 1}`, 'sparkles', { d: star, fill: i % 2 ? 'accent' : 'sparkle', x, y }));

  // Scale the head last: its children were placed in unscaled space.
  const head = nodes.find((n) => n.id === 'head');
  if (HEAD_SCALE !== 1) head.scaleX = head.scaleY = HEAD_SCALE;

  // Outline copies go right after the ground shadow, behind everything else.
  const outlines = OUTLINE_PARTS.map((id) => {
    const src = shapes.find((sh) => sh.id === id);
    if (!src) throw new Error(`Outline part ${id} not found`);
    const { fill, stroke, opacity, part, ...rest } = src;
    const width = (stroke?.width ?? 0) + OUTLINE_WIDTH;
    return { ...rest, id: `${id}Outline`, stroke: { color: 'outline', width, join: 'round', cap: 'round' } };
  });
  shapes.splice(1, 0, ...outlines);

  return { nodes, shapes };
}

/** Rest world angle (degrees) of each wing bone, used to author poses in screen angles. */
export function restBoneAngles() {
  const out = {};
  const ang = ([ax, ay], [bx, by]) => (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  for (const s of ['L', 'R']) {
    const w = WING_JOINTS[s];
    out[`upperWing${s}`] = ang(w[0], w[1]); out[`foreWing${s}`] = ang(w[1], w[2]); out[`wingTip${s}`] = ang(w[2], w[3]);
  }
  return out;
}
