// Qee's skeleton + artwork. Qee is Quanby Legal's friendly owl guide.
//
// The art is measured against the front view on Qee's character sheet. Points
// written with R(x, y) are in that drawing's pixel space; R() scales them into
// "assembled space", where the traced parts are slid into place (PART_OFFSETS).
// The builder turns world-space joints into parent-local transforms for Rive.
//
// Skeleton (● = Rive bone, ○ = group node):
//   ○root ─┬─ shadow
//          └─ ○lift ─┬─ ○footL, ○footR                       (feet stay planted while the body bobs)
//                    └─ ○body ─ ○chest ─ ●spine1 ●spine2 ─┬─ ○head ─┬─ ○tuftL ─ ●tuftL1 ●tuftL2   (same for R)
//                                  │                      │         └─ ○face ─ eyes, lids, brows, beak, mouths, cheeks, glasses
//                                  │                      └─ ●shoulderL ─ ○wingL ─ ●upperWingL ●upperWingBL ●foreWingL ●foreWingBL ●wingTipL ─ ○handL (stylus)
//                                  └─ ○props: envelope, tablet, paper            (handR carries the phone and stamp)
// Flat fills, no outlines (like Kabi): parts are separated by tone, and
// same-colored parts merge into one clean silhouette.
// Traced parts keep potrace's own curves (few, smooth beziers), as in Kabi. The
// arms (hoodie sleeves ending in feather hands) are drawn procedurally: one
// densely-sampled tapered outline per arm, skinned with soft weights, so every
// bend is a smooth curve and the hand can never detach from the sleeve.
import traced from './traced.js';
import { parsePath, transformContours, contoursToSvg } from '../riv/path.js';
import { compose, mul, invert, angleOf } from '../riv/math.js';

export const PALETTE = {
  body: '#5522a3', // purple (head, tufts, hoodie / body)
  sleeve: '#481c90', // arms: a touch darker so they read against the body
  shade: '#3d177c', // hood, pocket, hem, feather hands
  line: '#2a0d5c', // small dark details (brows, prop outlines)
  face: '#fbf3e4', // cream face, bib, belly, eyelids
  fluff: '#efe0c6', // belly fluff under the hem: a touch darker so it shows on white
  beak: '#e08b38',
  beakLow: '#c4622c',
  feet: '#e8963a',
  beakLine: '#b96a22',
  eye: '#0d0d0f',
  sclera: '#ffffff',
  glint: '#ffffff',
  mouth: '#4a1b10',
  tongue: '#ef8f7a',
  blush: '#f9b4c6',
  logo: '#ffffff',
  zip: '#d6d0e2',
  brand: '#6821a8', // fixed brand purple on props (not recolored by skins)
  lavender: '#ede4fb',
  paper: '#fffaf1',
  paperLine: '#d9cde6',
  ink: '#2b2b33',
  device: '#4a4d59',
  screen: '#ede4fb',
  frame: '#2a0d5c',
  sweat: '#6cc4ff',
  zzz: '#8d97bd',
  sparkle: '#f39c34',
  accent: '#8a3ffc',
  heart: '#ef4f6a',
  shadow: '#4f1f9a2e',
  outline: '#ede4fb',
};

// Character-sheet pixels -> assembled space.
export const K = 1.8;
export const R = (x, y) => [+(600 + (x - 170) * K).toFixed(2), +(892 + (y - 393) * K).toFixed(2)];
const REF = [K, 0, 0, K, 600 - 170 * K, 892 - 393 * K];

// Silhouette outline (for dark backgrounds): each listed part gets a stroked copy
// drawn behind every fill, so only the outer edge of the character shows a rim.
export const OUTLINE_PARTS = ['fluffShape', 'footLShape', 'footRShape', 'torso', 'hoodShape', 'wingLShape', 'wingRShape', 'tuftLShape', 'tuftRShape', 'headShape'];
export const OUTLINE_WIDTH = 14;

// Where the exploded reference parts get slid to form the standing owl
// (the negatives of the offsets tools/gen-sheet.py uses to slide them apart).
export const PART_OFFSETS = {
  head: [-150, 180], face: [340, -264],
  tuftL: [250, 150], tuftR: [-500, 150],
  beak: [380, 200],
  hood: [-620, 190], bib: [330, 120],
  torso: [-150, 20], pocket: [-583, 170],
  fluff: [360, -120],
  footL: [-170, -100], footR: [-170, -100],
};
export const PART_ROTATIONS = {};
const rotAbout = (deg, [cx, cy], s = 1) => mul(compose(cx, cy, deg, s, s), compose(-cx, -cy));

// Joints in assembled space.
export const JOINTS = {
  root: R(170, 393), // ground point between the feet
  body: R(170, 362),
  spine: [R(170, 360), R(170, 290), R(170, 216)],
  head: R(170, 216), // the head turns and tilts around its base
  face: R(170, 138), // eye line
  tuftL: [R(90, 62), R(62, 48), R(38, 35)],
  tuftR: [R(250, 62), R(278, 48), R(302, 35)],
  shoulderL: [R(124, 246), R(79, 243)],
  shoulderR: [R(216, 246), R(261, 243)],
  wingL: R(77, 243), wingR: R(263, 243), // shoulders (under the hood's edge)
  wingTipL: R(57, 358), wingTipR: R(283, 358),
  footL: R(118, 372), footR: R(222, 372),
  chestProps: R(170, 305), // envelope / tablet / paper, held in front of the belly
};

// Arm chain: shoulder -> elbow (45%) -> wrist (76%) -> tip. Props hang at 86%.
export const WING = { elbow: 0.45, wrist: 0.76, hand: 0.86 };
// Sleeve shape: full width along the arm (fraction of its length), the cuff
// position, and the three feather lobes of the hand at the tip.
export const SLEEVE = { widths: [[0, 80], [0.22, 92], [0.48, 88], [0.68, 74], [0.8, 82]], cuff: 0.66, end: 0.8 };
function wingJoints(side) {
  const S = JOINTS[`wing${side}`], T = JOINTS[`wingTip${side}`];
  const at = (f) => [+(S[0] + (T[0] - S[0]) * f).toFixed(2), +(S[1] + (T[1] - S[1]) * f).toFixed(2)];
  return [S, at(WING.elbow), at(WING.wrist), T, at(WING.hand)];
}
export const WING_JOINTS = { L: wingJoints('L'), R: wingJoints('R') };
export const WING_LEN = Math.hypot(JOINTS.wingTipL[0] - JOINTS.wingL[0], JOINTS.wingTipL[1] - JOINTS.wingL[1]);

// Artboard placement of the root pivot (the ground point between the feet).
export const ARTBOARD = { width: 1000, height: 1000, rootX: 500, rootY: 890 };
export const HEAD_SCALE = 1.0;
export const HEAD_BOUNDS = { top: R(0, 32)[1], bottom: R(0, 226)[1] }; // tuft tips .. chin, for the head-only view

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

// Closed smooth curve through points (Catmull-Rom -> cubic beziers).
function closedSmooth(pts) {
  const n = pts.length;
  let d = `M${pts[0].map(r2)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${[p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6].map(r2)} ${[p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6].map(r2)} ${p2.map(r2)}`;
  }
  return d + 'Z';
}
// Arm from shoulder S to tip T (assembled space): a tapered sleeve with a round
// shoulder, sampled every ~10px so skinning bends it smoothly, ending in a
// three-lobed feather hand. Returns the outline and the cuff line across it.
function armArt(S, T) {
  const len = Math.hypot(T[0] - S[0], T[1] - S[1]);
  const dir = [(T[0] - S[0]) / len, (T[1] - S[1]) / len], nrm = [-dir[1], dir[0]];
  const P = (l, off) => [S[0] + dir[0] * l + nrm[0] * off, S[1] + dir[1] * l + nrm[1] * off];
  const width = (l) => {
    const W = SLEEVE.widths, f = l / len;
    if (f <= W[0][0]) return W[0][1];
    for (let i = 1; i < W.length; i++) if (f <= W[i][0]) return W[i - 1][1] + ((W[i][1] - W[i - 1][1]) * (f - W[i - 1][0])) / (W[i][0] - W[i - 1][0]);
    return W[W.length - 1][1];
  };
  const end = len * SLEEVE.end, steps = Math.round(end / 10);
  const sideA = [], sideB = [];
  for (let i = 0; i <= steps; i++) { const l = (end * i) / steps; sideA.push(P(l, width(l) / 2)); sideB.push(P(l, -width(l) / 2)); }
  const r = width(0) / 2;
  const cap = Array.from({ length: 7 }, (_, k) => { const a = Math.PI + (Math.PI * (k + 1)) / 8; return P(Math.sin(a) * r, Math.cos(a) * r); });
  // feather lobes: [across, along (px before the tip)]
  const h = width(end) / 2;
  // three rounded feather fingers: [across, along (px before the tip)]
  const lobes = [[h * 1.02, 30], [h * 0.98, 14], [h * 0.8, 4], [h * 0.56, 6], [h * 0.42, 18], [h * 0.36, 26], [h * 0.3, 13], [h * 0.16, 2], [0, 0],
    [-h * 0.16, 2], [-h * 0.3, 13], [-h * 0.36, 26], [-h * 0.42, 18], [-h * 0.56, 6], [-h * 0.8, 4], [-h * 0.98, 14], [-h * 1.02, 30]]
    .map(([off, back]) => P(len - back, off));
  // Feather hand: the tip of the same outline past the cuff line (bowed toward
  // the shoulder), so it always stays flush with the sleeve.
  const c = len * SLEEVE.cuff, hs = Math.max(2, Math.round((end - c) / 6));
  const hA = [], hB = [];
  for (let i = 0; i <= hs; i++) { const l = c + ((end - c) * i) / hs; hA.push(P(l, width(l) / 2)); hB.push(P(l, -width(l) / 2)); }
  const cw = width(c) / 2, edge = [];
  for (let k = 1; k < 6; k++) { const f = k / 6; edge.push(P(c - 7 * Math.sin(Math.PI * f), -cw + 2 * cw * f)); }
  return { outline: closedSmooth([...sideA, ...lobes, ...sideB.reverse(), ...cap]), hand: closedSmooth([...hA, ...lobes, ...hB.reverse(), ...edge]) };
}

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

  // Code-drawn artwork authored in character-sheet pixels (see R()).
  const worldArt = (id, parent, d, props) => shapes.push({ id, parent, d: mapPath(d, invert(world.get(parent))), ...props });
  const refArt = (id, parent, d, props) => shapes.push({ id, parent, d: mapPath(mapPath(d, REF), invert(world.get(parent))), ...props });

  // ---- skeleton -------------------------------------------------------------
  node('root', null, ...JOINTS.root);
  node('lift', 'root', ...JOINTS.root);
  for (const s of ['L', 'R']) node(`foot${s}`, 'lift', ...JOINTS[`foot${s}`]);
  node('body', 'lift', ...JOINTS.body);
  node('fluff', 'body', ...R(170, 360));
  node('chest', 'body', ...JOINTS.spine[0]);
  chain(['spine1', 'spine2'], 'chest', JOINTS.spine);
  node('hoodie', 'chest', ...JOINTS.spine[0]); // everything drawn on the chest (hidden in the head-only view)
  rel('gear', 'hoodie', 0, 0); // hoodie details: pocket, hem, bib, hood, zip, strings (the `hoodie` toggle)
  rel('bare', 'hoodie', 0, 0, { opacity: 0 }); // what shows with the hoodie off: cream belly
  node('props', 'chest', ...JOINTS.chestProps);
  for (const id of ['doc', 'tablet', 'paper']) rel(id, 'props', 0, 0, { opacity: 0 });
  for (const s of ['L', 'R']) {
    chain([`shoulder${s}`], 'spine2', JOINTS[`shoulder${s}`]);
    node(`wing${s}`, `shoulder${s}`, ...JOINTS[`wing${s}`]);
    const w = WING_JOINTS[s], m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    chain(WING_BONES(s), `wing${s}`, [w[0], m(w[0], w[1]), w[1], m(w[1], w[2]), w[2], w[3]]);
    node(`hand${s}`, `wingTip${s}`, ...w[4]); // upright frame that held props hang from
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
  const EYE_X = 50 * K, EYE_RX = 29 * K, EYE_RY = 33 * K;
  for (const s of ['L', 'R']) {
    const x = s === 'L' ? -EYE_X : EYE_X, inward = s === 'L' ? 1 : -1;
    rel(`eye${s}`, 'face', x, 0);
    rel(`eyeOpen${s}`, `eye${s}`, 0, 0);
    rel(`pupil${s}`, `eyeOpen${s}`, 4 * K * inward, 4 * K); // pupils sit slightly inward and low
    rel(`lid${s}`, `eye${s}`, 0, -EYE_RY - 8, { scaleY: 0 }); // mood eyelid, grows down from the top
    rel(`blink${s}`, `eye${s}`, 0, -EYE_RY - 8, { scaleY: 0 }); // blink eyelid
    rel(`brow${s}`, 'face', (s === 'L' ? -55 : 55) * K, -57 * K);
    rel(`cheek${s}`, 'face', (s === 'L' ? -88 : 88) * K, 44 * K, { opacity: 0 });
  }
  rel('beak', 'face', 0, 22 * K);
  rel('glasses', 'face', 0, 0, { opacity: 0 });
  rel('question', 'head', 250, -350, { opacity: 0 });
  rel('sweat', 'head', 250, -260, { opacity: 0 });
  rel('zzz', 'head', 240, -350, { opacity: 0 });
  rel('hearts', 'head', 0, -400, { opacity: 0 });
  rel('sparkles', 'root', 0, -640, { opacity: 0 });

  const SPINE = ['spine1', 'spine2'];
  const SK = { skin: SPINE, skinFalloff: 3 };

  // ---- artwork, back to front ----------------------------------------------
  art('shadow', 'root', { ellipse: { w: 390, h: 34, cy: 0 }, fill: 'shadow' });

  // Cream belly fluff and feet under the hoodie hem.
  tracedShape('fluffShape', 'fluff', 'fluff', 'fluff', {});
  for (const s of ['L', 'R']) {
    tracedShape(`foot${s}Shape`, `foot${s}`, `foot${s}`, 'feet', {});
    const cx = s === 'L' ? 118 : 222;
    refArt(`foot${s}Toes`, `foot${s}`, `M${cx - 8} 383L${cx - 7} 393M${cx + 8} 383L${cx + 7} 393`, { stroke: { color: 'beakLine', width: 4 } });
  }

  // Hoodie: body + kangaroo pocket + hem line, skinned to the spine.
  tracedShape('torso', 'chest', 'torso', 'body', { ...SK });
  // Bare belly (hoodie off): a cream patch with a few feather ticks.
  refArt('bellyShape', 'bare', 'M170 232C212 232 236 262 236 298C236 330 208 354 170 354C132 354 104 330 104 298C104 262 128 232 170 232Z', { fill: 'face', ...SK });
  refArt('bellyTicks', 'bare', 'M150 268C154 274 160 274 164 268M178 268C182 274 188 274 192 268M164 290C168 296 174 296 178 290', { stroke: { color: 'paperLine', width: 4 }, ...SK });
  tracedShape('pocket', 'gear', 'pocket', 'shade', { ...SK });
  refArt('hemLine', 'gear', 'M80 343C110 352 140 354 170 354C200 354 230 352 260 343', { stroke: { color: 'shade', width: 6 }, ...SK });
  // Zip pull and drawstrings.
  refArt('zipper', 'gear', 'M170 258L170 284', { stroke: { color: 'zip', width: 6 }, ...SK });
  refArt('zipperLine', 'gear', 'M170 286L170 302', { stroke: { color: 'shade', width: 4 }, ...SK });
  refArt('stringL', 'gear', 'M140 240C139 254 139 266 140 278', { stroke: { color: 'face', width: 5 }, ...SK });
  refArt('stringR', 'gear', 'M196 240C197 254 197 266 196 278', { stroke: { color: 'face', width: 5 }, ...SK });
  refArt('beadL', 'gear', 'M140 279L140 282', { stroke: { color: 'face', width: 9 }, ...SK });
  refArt('beadR', 'gear', 'M196 279L196 282', { stroke: { color: 'face', width: 9 }, ...SK });
  // Q logo on the chest.
  node('logo', 'spine2', ...R(224, 271));
  qLogo('logoQ', 'logo', 0, 0, 20, 'logo', 8);
  art('logoSwoosh', 'logo', { d: 'M-7 7C-5 -3 2 -8 8 -7', stroke: { color: 'logo', width: 4.5 } });

  // Props in front of the belly (behind the wings, so the hands grip them).
  art('docBody', 'doc', { d: rr(196, 128, 10), fill: 'paper', stroke: { color: 'line', width: 5 } });
  art('docFlap', 'doc', { d: 'M-92 -58L0 10L92 -58', stroke: { color: 'paperLine', width: 5 } });
  art('docSeal', 'doc', { ellipse: { w: 46, h: 46, cy: 8 }, fill: 'brand' });
  qLogo('docQ', 'doc', -1, 6, 10, 'logo', 4.5);
  art('tabletBody', 'tablet', { d: rr(196, 142, 18), fill: 'device', stroke: { color: 'line', width: 4 }, rotation: -10, x: 26, y: 6 });
  art('tabletScreen', 'tablet', { d: rr(170, 116, 8), fill: 'screen', rotation: -10, x: 26, y: 6 });
  [-30, -10, 10, 30].forEach((y, i) => art(`tabletLine${i}`, 'tablet', { d: `M-58 ${y}L${i === 3 ? 0 : 58} ${y}`, stroke: { color: 'paperLine', width: 6 }, rotation: -10, x: 26, y: 6 }));
  art('paperBody', 'paper', { d: rr(160, 190, 8), fill: 'paper', stroke: { color: 'line', width: 5 } });
  [-66, -48, -30, -12].forEach((y, i) => art(`paperLine${i}`, 'paper', { d: `M-56 ${y}L${i === 3 ? 6 : 56} ${y}`, stroke: { color: 'paperLine', width: 5 } }));
  art('paperSignLine', 'paper', { d: 'M-30 62L58 62', stroke: { color: 'ink', width: 3 } });
  art('paperX', 'paper', { d: 'M-52 52L-42 62M-42 52L-52 62', stroke: { color: 'brand', width: 3.5 } });
  rel('signature', 'paper', -28, 54, { scaleX: 0 }); // grows left to right as Qee signs
  art('signatureInk', 'signature', { d: 'M0 2C8 -16 14 -14 16 0C18 10 26 -12 32 -8C38 -4 36 8 44 2C52 -4 58 -10 66 -2C72 4 78 0 84 -4', stroke: { color: 'brand', width: 3.5 } });
  rel('stampMark', 'paper', 20, 24, { opacity: 0 });
  art('stampMarkRing', 'stampMark', { ellipse: { w: 62, h: 62 }, stroke: { color: 'brand', width: 5 } });
  qLogo('stampMarkQ', 'stampMark', -2, -2, 13, 'brand', 4.5);

  // Arms: hoodie sleeves ending in feather hands, in front of the body, under
  // the hood and behind the head. One procedural outline each.
  for (const s of ['L', 'R']) {
    const bones = [`shoulder${s}`, ...WING_BONES(s)];
    const { outline, hand } = armArt(JOINTS[`wing${s}`], JOINTS[`wingTip${s}`]);
    worldArt(`wing${s}Shape`, `wing${s}`, outline, { fill: 'sleeve', skin: bones, skinFalloff: 4 });
    worldArt(`hand${s}Shape`, `wing${s}`, hand, { fill: 'shade', skin: bones, skinFalloff: 4 });
  }
  // The hood drapes over the shoulders, so the sleeves come out from under it.
  tracedShape('bibShape', 'gear', 'bib', 'face', { ...SK });
  tracedShape('hoodShape', 'gear', 'hood', 'shade', { ...SK });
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
  for (const s of ['L', 'R']) tracedShape(`tuft${s}Shape`, `tuft${s}`, `tuft${s}`, 'body', { skin: [`tuft${s}1`, `tuft${s}2`], skinFalloff: 3 });

  // Head: smooth round purple head, cream face with the widow's peak.
  tracedShape('headShape', 'head', 'head', 'body', {});
  tracedShape('faceDisc', 'head', 'face', 'face', {});
  for (const s of ['L', 'R']) art(`cheek${s}Shape`, `cheek${s}`, { ellipse: { w: 46, h: 24 }, fill: 'blush' });

  // Eyes: white with a dark rim, big black pupils with two glints. Two cream
  // eyelids grow down from the top: `lid` for moods, `blink` for blinks, so the
  // two layers never fight over one property.
  for (const s of ['L', 'R']) {
    art(`eyeWhite${s}`, `eyeOpen${s}`, { ellipse: { w: EYE_RX * 2, h: EYE_RY * 2 }, fill: 'sclera', stroke: { color: 'eye', width: 4 } });
    art(`eyeBall${s}`, `pupil${s}`, { ellipse: { w: 49 * K, h: 57 * K }, fill: 'eye' });
    art(`glintBig${s}`, `pupil${s}`, { ellipse: { w: 14 * K, h: 15 * K, cx: 7 * K, cy: -14 * K }, fill: 'glint' });
    art(`glintSmall${s}`, `pupil${s}`, { ellipse: { w: 5 * K, h: 5 * K, cx: -9 * K, cy: 13 * K }, fill: 'glint' });
    const w = EYE_RX + 10;
    const LID = `M${-w} -6L${w} -6L${w} 50C${w * 0.5} 76 ${-w * 0.5} 76 ${-w} 50Z`;
    art(`lid${s}Shape`, `lid${s}`, { d: LID, fill: 'face' });
    // upper-lid line along the lid's lower edge, shown only while a mood lowers the lid
    art(`lidEdge${s}`, `lid${s}`, { d: 'M-42 56C-22 76 22 76 42 56', stroke: { color: 'eye', width: 5, transformAffectsStroke: false }, opacity: 0 });
    art(`blink${s}Shape`, `blink${s}`, { d: LID, fill: 'face' });
    art(`eyeHappy${s}`, `eye${s}`, { d: 'M-42 16C-24 -26 24 -26 42 16', stroke: { color: 'eye', width: 10 }, opacity: 0 });
    art(`eyeClosed${s}`, `eye${s}`, { d: 'M-42 -2C-24 26 24 26 42 -2', stroke: { color: 'eye', width: 10 }, opacity: 0 });
  }
  // Brows: thin arcs above the eyes.
  art('browLShape', 'browL', { d: 'M-30 9C-15 -9 14 -11 31 5', stroke: { color: 'line', width: 8 } });
  art('browRShape', 'browR', { d: 'M30 9C15 -9 -14 -11 -31 5', stroke: { color: 'line', width: 8 } });

  // Mouths under the upper beak (driven by the `mood` layer). The default is a
  // small open smile: dark mouth with the lower beak as its lip.
  const BL = { color: 'beakLine', width: 4 };
  art('mouthSmile', 'beak', { d: 'M-19 18C-9 24 9 24 19 18C18 50 -18 50 -19 18Z', fill: 'mouth' });
  art('mouthSmileLip', 'beak', { d: 'M-14 41C-6 33 6 33 14 41C9 50 -9 50 -14 41Z', fill: 'beakLow' });
  art('mouthGrin', 'beak', { d: 'M-22 16C-10 22 10 22 22 16C21 60 -21 60 -22 16Z', fill: 'mouth', opacity: 0 });
  art('mouthTongue', 'beak', { d: 'M-13 46C-6 36 6 36 13 46C8 58 -8 58 -13 46Z', fill: 'tongue', opacity: 0 });
  art('mouthO', 'beak', { ellipse: { w: 22, h: 26, cy: 36 }, fill: 'mouth', opacity: 0 });
  art('mouthFrown', 'beak', { d: 'M-15 40C-7 30 7 30 15 40', stroke: { color: 'beakLine', width: 5 }, opacity: 0 });
  art('mouthFlat', 'beak', { d: 'M-13 34L13 34', stroke: { color: 'beakLine', width: 5 }, opacity: 0 });
  art('mouthSmirk', 'beak', { d: 'M-13 32C-4 38 8 36 20 26', stroke: { color: 'beakLine', width: 5 }, opacity: 0 });
  tracedShape('beakShape', 'beak', 'beak', 'beak', {});

  // Round reading glasses (toggle).
  for (const s of ['L', 'R']) art(`glassesRim${s}`, 'glasses', { ellipse: { w: 134, h: 140, cx: s === 'L' ? -EYE_X : EYE_X }, stroke: { color: 'frame', width: 8 } });
  art('glassesBridge', 'glasses', { d: 'M-23 -8C-10 -20 10 -20 23 -8', stroke: { color: 'frame', width: 7 } });

  // FX: question mark, sweat drops, Zzz, hearts, confetti sparkles.
  art('questionHook', 'question', { d: 'M-18 -20C-18 -46 18 -46 18 -20C18 -2 0 0 0 16', stroke: { color: 'accent', width: 12 } });
  art('questionDot', 'question', { ellipse: { w: 14, h: 14, cy: 38 }, fill: 'accent' });
  const drop = 'M0 -15C5 -7 9 -1 9 4C9 9 5 13 0 13C-5 13 -9 9 -9 4C-9 -1 -5 -7 0 -15Z';
  art('sweat1', 'sweat', { d: drop, fill: 'sweat' });
  art('sweat2', 'sweat', { d: drop, fill: 'sweat', x: -500, y: 30, scaleX: 0.8, scaleY: 0.8 });
  const z = 'M-10 -10L10 -10L-10 10L10 10';
  art('z1', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 0.7, scaleY: 0.7 });
  art('z2', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' } });
  art('z3', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 1.3, scaleY: 1.3 });
  const heartD = 'M0 12C-14 2 -22 -6 -22 -14C-22 -22 -14 -26 -8 -24C-4 -23 -1 -20 0 -16C1 -20 4 -23 8 -24C14 -26 22 -22 22 -14C22 -6 14 2 0 12Z';
  [[-70, 0], [0, -24], [70, 0]].forEach(([x, y], i) => art(`heart${i + 1}`, 'hearts', { d: heartD, fill: 'heart', x, y, scaleX: 0, scaleY: 0 }));
  const star = 'M0 -22C2 -7 7 -2 22 0C7 2 2 7 0 22C-2 7 -7 2 -22 0C-7 -2 -2 -7 0 -22Z';
  const sparkleAt = [[-340, 120], [340, 90], [-290, -20], [300, -40], [0, -70]];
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
