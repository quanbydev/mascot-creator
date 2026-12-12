// Hoot's skeleton + artwork.
//
// Everything is authored in "assembled space": reference-sheet pixels after
// each exploded part has been slid into place (PART_OFFSETS). The builder turns
// world-space joints into parent-local transforms, which is what Rive stores.
//
// Skeleton (● = Rive bone, ○ = group node):
//   ○root ─┬─ shadow
//          └─ ○lift ─┬─ ○footL, ○footR                         (feet stay planted while the body bobs)
//                    └─ ○body ─┬─ ○tail ─ ●tail1 ●tail2
//                              └─ ○chest ─ ●spine1 ●spine2 ─┬─ ○head ─┬─ ○tuftL ─ ●tuftL1 ●tuftL2   (same for R)
//                                                           │         └─ ○face ─ eyes, lids, brows, beak, cheeks, glasses
//                                                           └─ ●shoulderL ─ ○wingL ─ ●upperWingL ●upperWingBL ●foreWingL ●foreWingBL ●wingTipL
// Body, wings, tufts and tail are single vector paths skinned to their bone
// chains, so they bend smoothly instead of hinging like cut-out pieces.
// `lift` carries the whole owl off the ground (hops, flying); `body` is for
// bobs and squashes that keep the feet planted.
import traced from './traced.js';
import { parsePath, transformContours, contoursToSvg } from '../riv/path.js';
import { compose, mul, invert, angleOf } from '../riv/math.js';

export const PALETTE = {
  body: '#7b4f32',
  dark: '#5a3722',
  belly: '#f0d6ad',
  eyeWhite: '#f2e2c4',
  pupil: '#2b1d16',
  glint: '#ffffff',
  beak: '#f4a234',
  mouth: '#7a2e22',
  blush: '#f2867a',
  frame: '#2b1d16',
  sweat: '#6cc4ff',
  zzz: '#8d97bd',
  sparkle: '#ffc93c',
  accent: '#ff5a2e',
  heart: '#ef4f6a',
  shadow: '#00000024',
  outline: '#e8dccb',
};

// Silhouette outline (for dark backgrounds): each listed part gets a stroked copy
// drawn behind every fill, so only the outer edge of the character shows a rim.
export const OUTLINE_PARTS = ['tailShape', 'neckFill', 'torso', 'footLShape', 'footRShape', 'wingLShape', 'wingRShape', 'tuftLShape', 'tuftRShape', 'headShape'];
export const OUTLINE_WIDTH = 14;

// Where the exploded reference parts get slid to form the standing owl.
export const PART_OFFSETS = {
  head: [0, 70],
  tuftL: [125, 67], tuftR: [-125, 67],
  beak: [-330, 60],
  torso: [0, 0], belly: [0, 0],
  wingL: [100, 20], wingR: [-100, 20],
  footL: [14, -48], footR: [-14, -48],
  tail: [-300, -62],
};

// Joints in assembled space.
export const JOINTS = {
  root: [550, 804], // ground point between the feet
  body: [550, 730],
  spine: [[550, 722], [550, 575], [550, 432]],
  head: [550, 432], // the head turns and tilts around its base
  face: [550, 295],
  tuftL: [[452, 224], [416, 172], [384, 126]],
  tuftR: [[648, 224], [684, 172], [716, 126]],
  shoulderL: [[500, 470], [412, 452]],
  shoulderR: [[600, 470], [688, 452]],
  wingL: [412, 452], wingR: [688, 452], // shoulders
  wingTipL: [350, 728], wingTipR: [750, 728],
  footL: [496, 712], footR: [604, 712],
  tail: [550, 700],
};

// The tail fan peeks out from under the middle of the body, behind the feet.
export const TAIL_ANGLE = 0;
export const TAIL_SCALE = 0.72;
export const PART_ROTATIONS = { tail: [TAIL_ANGLE, JOINTS.tail, TAIL_SCALE] };
const rotAbout = (deg, [cx, cy], s = 1) => mul(compose(cx, cy, deg, s, s), compose(-cx, -cy));

// Wing chain: shoulder -> elbow (45%) -> wrist (85%) -> tip.
export const WING = { elbow: 0.45, wrist: 0.85 };
function wingJoints(side) {
  const S = JOINTS[`wing${side}`], T = JOINTS[`wingTip${side}`];
  const at = (f) => [+(S[0] + (T[0] - S[0]) * f).toFixed(2), +(S[1] + (T[1] - S[1]) * f).toFixed(2)];
  return [S, at(WING.elbow), at(WING.wrist), T];
}
export const WING_JOINTS = { L: wingJoints('L'), R: wingJoints('R') };
export const WING_LEN = Math.hypot(JOINTS.wingTipL[0] - JOINTS.wingL[0], JOINTS.wingTipL[1] - JOINTS.wingL[1]);

// Artboard placement of the root pivot (the ground point between the feet).
export const ARTBOARD = { width: 1000, height: 1000, rootX: 500, rootY: 900 };

// The head is drawn at this scale (around its base) so expressions read clearly.
export const HEAD_SCALE = 1.12;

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
      for (let k = -blur * 2; k <= blur * 2; k++) {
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
  const worldArt = (id, parent, d, props) => shapes.push({ id, parent, d: mapPath(d, invert(world.get(parent))), ...props });

  // ---- skeleton -------------------------------------------------------------
  node('root', null, ...JOINTS.root);
  node('lift', 'root', ...JOINTS.root);
  for (const s of ['L', 'R']) node(`foot${s}`, 'lift', ...JOINTS[`foot${s}`]);
  node('body', 'lift', ...JOINTS.body);
  // Tail: two bones along the swept tail so it can swish.
  node('tail', 'body', ...JOINTS.tail);
  {
    const a = ((90 + -TAIL_ANGLE) * Math.PI) / 180; // screen direction of the rotated tail
    const [tx, ty] = JOINTS.tail, d = [Math.cos(a), Math.sin(a)];
    const L = 145 * TAIL_SCALE;
    chain(['tail1', 'tail2'], 'tail', [[tx, ty], [tx + d[0] * L / 2, ty + d[1] * L / 2], [tx + d[0] * L, ty + d[1] * L]]);
  }
  node('chest', 'body', ...JOINTS.spine[0]);
  chain(['spine1', 'spine2'], 'chest', JOINTS.spine);
  for (const s of ['L', 'R']) {
    chain([`shoulder${s}`], 'spine2', JOINTS[`shoulder${s}`]);
    node(`wing${s}`, `shoulder${s}`, ...JOINTS[`wing${s}`]);
    chain(WING_BONES(s), `wing${s}`, splitLimb(WING_JOINTS[s]));
  }
  node('head', 'spine2', ...JOINTS.head);
  for (const s of ['L', 'R']) {
    node(`tuft${s}`, 'head', ...JOINTS[`tuft${s}`][0]);
    chain([`tuft${s}1`, `tuft${s}2`], `tuft${s}`, JOINTS[`tuft${s}`]);
  }
  node('face', 'head', ...JOINTS.face);
  for (const s of ['L', 'R']) {
    const x = s === 'L' ? -56 : 56;
    rel(`eye${s}`, 'face', x, 0);
    rel(`eyeOpen${s}`, `eye${s}`, 0, 0);
    rel(`pupil${s}`, `eyeOpen${s}`, s === 'L' ? 5 : -5, 4);
    rel(`lid${s}`, `eye${s}`, 0, -58, { scaleY: 0 }); // mood eyelid, grows down from the top
    rel(`blink${s}`, `eye${s}`, 0, -58, { scaleY: 0 }); // blink eyelid
    rel(`brow${s}`, 'face', x * 1.02, -66);
    rel(`cheek${s}`, 'face', s === 'L' ? -98 : 98, 48, { opacity: 0 });
  }
  rel('beak', 'face', 0, 17);
  rel('glasses', 'face', 0, 0, { opacity: 0 });
  rel('sweat', 'head', 150, -170, { opacity: 0 });
  rel('zzz', 'head', 160, -240, { opacity: 0 });
  rel('hearts', 'head', 0, -250, { opacity: 0 });
  rel('sparkles', 'root', 0, -560, { opacity: 0 });

  // ---- artwork, back to front ----------------------------------------------
  art('shadow', 'root', { ellipse: { w: 340, h: 32, cy: 2 }, fill: 'shadow' });

  // Tail feathers behind the body, skinned to their 2 bones.
  tracedShape('tailShape', 'tail', 'tail', 'dark', { smooth: { keep: 40, blur: 2 }, skin: ['tail1', 'tail2'], skinFalloff: 3 });

  // Body: the traced egg + belly patch, skinned to the spine so it bends and
  // breathes. A filler under the head bridges the narrow top of the egg to the
  // wide head.
  const SPINE = ['spine1', 'spine2'];
  worldArt('neckFill', 'chest', oval(128, 58, 550, 446), { fill: 'body', skin: SPINE, skinFalloff: 3 });
  tracedShape('torso', 'chest', 'torso', 'body', { smooth: { keep: 36, blur: 3 }, skin: SPINE, skinFalloff: 3 });
  tracedShape('belly', 'chest', 'belly', 'belly', { smooth: { keep: 28, blur: 3 }, skin: SPINE, skinFalloff: 3 });

  // Feet: in front of the bottom of the body, planted on the ground.
  for (const s of ['L', 'R']) tracedShape(`foot${s}Shape`, `foot${s}`, `foot${s}`, 'beak', { smooth: { keep: 44, blur: 1.5 } });

  // Wings: in front of the body, behind the head (raised wings tuck behind it).
  // Each is one densely-resampled traced outline skinned to its 5-bone chain.
  for (const s of ['L', 'R']) {
    tracedShape(`wing${s}Shape`, `wing${s}`, `wing${s}`, 'dark', {
      smooth: { keep: 48, blur: 2 }, skin: [`shoulder${s}`, ...WING_BONES(s)], skinFalloff: 4,
    });
  }

  // Ear tufts, behind the head.
  for (const s of ['L', 'R']) tracedShape(`tuft${s}Shape`, `tuft${s}`, `tuft${s}`, 'dark', { smooth: { keep: 26, blur: 2 }, skin: [`tuft${s}1`, `tuft${s}2`], skinFalloff: 3 });

  tracedShape('headShape', 'head', 'head', 'body', { smooth: { keep: 34, blur: 3 } });

  // Eyes: big cream discs. The pupil + glint sit in eyeOpen (squashed for wide or
  // narrow eyes); a body-coloured ring keeps the pupil inside the disc when it
  // looks around. Two eyelids (body colour) grow down from the top: `lid` for
  // moods, `blink` for blinks, so the two layers never fight over one property.
  const EYE_R = 50;
  for (const s of ['L', 'R']) {
    art(`eyeWhite${s}`, `eye${s}`, { ellipse: { w: EYE_R * 2, h: EYE_R * 2 }, fill: 'eyeWhite' });
    art(`pupil${s}Shape`, `pupil${s}`, { ellipse: { w: 52, h: 52 }, fill: 'pupil' });
    art(`glint${s}`, `pupil${s}`, { ellipse: { w: 15, h: 15, cx: s === 'L' ? 9 : -9, cy: -10 }, fill: 'glint' });
    art(`eyeMask${s}`, `eyeOpen${s}`, { d: `${oval(EYE_R + 9, EYE_R + 9)}${oval(EYE_R, EYE_R)}`, fill: 'body', evenOdd: true });
    // Lids: drawn from the top of the eye downward; scaleY 1 covers the top half.
    const LID = `M${-EYE_R - 6} -6L${EYE_R + 6} -6L${EYE_R + 6} 40C${EYE_R * 0.5} 62 ${-EYE_R * 0.5} 62 ${-EYE_R - 6} 40Z`;
    art(`lid${s}Shape`, `lid${s}`, { d: LID, fill: 'body' });
    art(`blink${s}Shape`, `blink${s}`, { d: LID, fill: 'body' });
    // Happy ^ and closed u eyes, drawn on the cream disc.
    art(`eyeHappy${s}`, `eye${s}`, { d: 'M-27 10C-15 -16 15 -16 27 10', stroke: { color: 'pupil', width: 10 }, opacity: 0 });
    art(`eyeClosed${s}`, `eye${s}`, { d: 'M-27 -2C-15 18 15 18 27 -2', stroke: { color: 'pupil', width: 10 }, opacity: 0 });
  }
  // Brows: short rounded bars in the wing colour.
  art('browLShape', 'browL', { d: rr(54, 14, 7), fill: 'dark', rotation: -10 });
  art('browRShape', 'browR', { d: rr(54, 14, 7), fill: 'dark', rotation: 10 });
  for (const s of ['L', 'R']) art(`cheek${s}Shape`, `cheek${s}`, { ellipse: { w: 40, h: 22 }, fill: 'blush' });

  // Beak + mouth. The open mouth and lower beak sit just under the traced upper
  // beak; the Face layer shows them for open-beak moods.
  art('mouthOpen', 'beak', { ellipse: { w: 34, h: 30, cy: 60 }, fill: 'mouth', opacity: 0 });
  art('beakLower', 'beak', { d: 'M-15 66C-9 84 9 84 15 66C9 74 -9 74 -15 66Z', fill: 'beak', opacity: 0 });
  tracedShape('beakShape', 'beak', 'beak', 'beak', { smooth: { keep: 18, blur: 2 }, local: compose(0, 0, 0, 0.8, 0.8) });

  // Round reading glasses (toggle).
  for (const s of ['L', 'R']) art(`glassesRim${s}`, 'glasses', { ellipse: { w: 112, h: 112, cx: s === 'L' ? -59 : 59 }, stroke: { color: 'frame', width: 7 } });
  art('glassesBridge', 'glasses', { d: 'M-4 -8C-2 -14 2 -14 4 -8', stroke: { color: 'frame', width: 7 } });

  // FX: sweat drops, Zzz, hearts, sparkles.
  const drop = 'M0 -15C5 -7 9 -1 9 4C9 9 5 13 0 13C-5 13 -9 9 -9 4C-9 -1 -5 -7 0 -15Z';
  art('sweat1', 'sweat', { d: drop, fill: 'sweat' });
  art('sweat2', 'sweat', { d: drop, fill: 'sweat', x: -300, y: 40, scaleX: 0.8, scaleY: 0.8 });
  const z = 'M-10 -10L10 -10L-10 10L10 10';
  art('z1', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 0.7, scaleY: 0.7 });
  art('z2', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' } });
  art('z3', 'zzz', { d: z, stroke: { color: 'zzz', width: 5, join: 'round' }, scaleX: 1.3, scaleY: 1.3 });
  const heartD = 'M0 12C-14 2 -22 -6 -22 -14C-22 -22 -14 -26 -8 -24C-4 -23 -1 -20 0 -16C1 -20 4 -23 8 -24C14 -26 22 -22 22 -14C22 -6 14 2 0 12Z';
  [[-60, 0], [0, -20], [60, 0]].forEach(([x, y], i) => art(`heart${i + 1}`, 'hearts', { d: heartD, fill: 'heart', x, y, scaleX: 0, scaleY: 0 }));
  const star = 'M0 -22C2 -7 7 -2 22 0C7 2 2 7 0 22C-2 7 -7 2 -22 0C-7 -2 -2 -7 0 -22Z';
  const sparkleAt = [[-290, 80], [280, 40], [-220, -50], [230, -80], [0, -110]];
  sparkleAt.forEach(([x, y], i) => art(`sparkle${i + 1}`, 'sparkles', { d: star, fill: i % 2 ? 'accent' : 'sparkle', x, y }));

  // Scale the head last: its children were placed in unscaled space, so everything
  // under it (face, tufts, glasses, FX) grows around the head's base.
  const head = nodes.find((n) => n.id === 'head');
  head.scaleX = head.scaleY = HEAD_SCALE;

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
