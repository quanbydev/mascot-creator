// Qee's animation library.
//
// Keys are authored as poses: [time, { target: { rot, dx, dy, sx, sy, s, op } }, ease?]
//   rot     rotation in degrees, relative to the rest pose
//   dx, dy  offset from the rest position
//   sx, sy  scale (s sets both); op = opacity
// The ease on a key shapes the segment that starts at that key.
// Wings (the hoodie sleeves) are posed with wing()/wings(), which take *screen*
// angles for the upper and fore wing (90 = hanging straight down, 180 = straight
// out to the side, 270 = straight up), mirrored for the right side; or with
// wingTo(), which solves the angles so the hand lands on a point (2-bone IK).
// "L" is the viewer's left. Every animation in a state-machine layer is padded
// so it keys every property the layer touches.
import { restBoneAngles, WING_JOINTS, WING_LEN, WING } from './rig.js';

export const POSES = ['idle', 'wave', 'thinking', 'document', 'tablet', 'success', 'presentLeft', 'presentRight',
  'shrug', 'clap', 'heart', 'curious', 'sleep', 'tired', 'cheer', 'celebrate', 'dance', 'stamp', 'sign', 'read'];
export const MOODS = ['neutral', 'happy', 'curious', 'confident', 'winking', 'determined', 'sad', 'surprised', 'sleepy', 'tired'];
export const ONE_SHOTS = [
  { trigger: 'jump', animation: 'hop' },
  { trigger: 'hi', animation: 'hi' },
  { trigger: 'poke', animation: 'poke' },
];

const anim = (name, duration, keys, opts = {}) => ({ name, duration, keys, loop: 'loop', ...opts });
const merge = (...ps) => {
  const out = {};
  for (const p of ps) for (const [k, v] of Object.entries(p || {})) out[k] = { ...(out[k] || {}), ...v };
  return out;
};
const norm = (d) => { d = ((d % 360) + 360) % 360; return +(d > 180 ? d - 360 : d).toFixed(3); };

// ---- wing posing --------------------------------------------------------------
const REST = restBoneAngles();
const screen = (side, a) => (side === 'L' ? a : 180 - a);
const DEG = 180 / Math.PI;
/** One wing: upper/fore screen angles; `tip` flicks the feather tip (+ curls it toward the body). */
// The hand frame is counter-rotated so held props (phone, stylus, stamp) stay upright.
function wing(side, upper, fore, { tip = 0 } = {}) {
  const u = screen(side, upper), f = screen(side, fore), t = side === 'L' ? tip : -tip;
  return {
    [`wing${side}`]: { rot: norm(u - REST[`upperWing${side}`]) },
    [`foreWing${side}`]: { rot: norm(f - u - (REST[`foreWing${side}`] - REST[`upperWing${side}`])) },
    [`wingTip${side}`]: { rot: t },
    [`hand${side}`]: { rot: norm(-(f + t - REST[`wingTip${side}`])) },
  };
}
const wings = (upper, fore, opts) => merge(wing('L', upper, fore, opts), wing('R', upper, fore, opts));
/**
 * Wing tip to a point (assembled space, rest skeleton). `bend` picks which way
 * the elbow folds: 1 = elbow out/down (default), -1 = elbow up/in.
 */
function wingTo(side, [tx, ty], { bend = 1, tip = 0 } = {}) {
  const S = WING_JOINTS[side][0];
  const L1 = WING_LEN * WING.elbow, L2 = WING_LEN * (1 - WING.elbow);
  let dx = tx - S[0], dy = ty - S[1];
  const d = Math.min(L1 + L2 - 0.5, Math.max(Math.abs(L1 - L2) + 1, Math.hypot(dx, dy)));
  const th = Math.atan2(dy, dx);
  const al = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
  const sgn = (side === 'L' ? 1 : -1) * bend;
  const u = th + sgn * al;
  const E = [S[0] + Math.cos(u) * L1, S[1] + Math.sin(u) * L1];
  const tgt = [S[0] + (dx / Math.hypot(dx, dy)) * d, S[1] + (dy / Math.hypot(dx, dy)) * d];
  const f = Math.atan2(tgt[1] - E[1], tgt[0] - E[0]);
  // back to the L-frame screen angles wing() takes
  const toParam = (a) => (side === 'L' ? a * DEG : 180 - a * DEG);
  return wing(side, toParam(u), toParam(f), { tip });
}
// Spine bends spread over the two spine bones; head tilts on its own.
const spine = (lower, upper) => ({ spine1: { rot: lower }, spine2: { rot: upper } });
// Shoulders: + lifts both shoulders, - drops them.
const shrug = (deg, degR = deg) => ({ shoulderL: { rot: deg }, shoulderR: { rot: -degR } });

// Samples a sine wave into keys: target.prop = amp * sin(2π(t/period) + phase) + base
function wave(target, prop, { amp, period, phase = 0, base = 0, duration, steps = 8 }) {
  const keys = [];
  const n = Math.round((duration / period) * steps);
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration;
    keys.push([+t.toFixed(4), { [target]: { [prop]: +(base + amp * Math.sin((2 * Math.PI * t) / period + phase)).toFixed(3) } }, 'linear']);
  }
  return keys;
}

const RW = [98, 96]; // relaxed wings

// ---------------------------------------------------------------------------
// Body layer: looping poses (driven by `pose`)

// Idle: breathing, a slow sway, wings drifting, head bobbing.
const idle = anim('idle', 3.2, [
  [0, merge(wings(99, 97, { tip: -3 }), spine(-0.8, -1), shrug(0), { body: { dy: 0, dx: 0 }, chest: { sx: 1, sy: 1 }, head: { rot: -1.5, dy: 0 } }), 'sine'],
  [1.6, merge(wings(94, 91, { tip: 5 }), spine(0.8, 1), shrug(3.5), { body: { dy: -2, dx: 2.5 }, chest: { sx: 0.99, sy: 1.025 }, head: { rot: 1.5, dy: -2 } }), 'sine'],
  [3.2, merge(wings(99, 97, { tip: -3 }), spine(-0.8, -1), shrug(0), { body: { dy: 0, dx: 0 }, chest: { sx: 1, sy: 1 }, head: { rot: -1.5, dy: 0 } })],
]);

// Waving hello: left wing up beside the head, hand waving, body leaning away.
const waveUp = (out) => wing('L', out ? 190 : 196, out ? 248 : 284, { tip: out ? 22 : -18 });
const waveKeys = [[0, merge(wing('R', 97, 94), wing('L', 193, 266), spine(1, 3), shrug(8, -1), { head: { rot: -5 }, body: { dy: 0 } }), 'sine']];
for (let i = 1; i <= 8; i++) waveKeys.push([i * 0.25, merge(waveUp(i % 2), { body: { dy: i % 2 ? -3 : 0 }, head: { rot: i % 2 ? -7 : -4 } }), 'sine']);
const waveAnim = anim('wave', 2.0, waveKeys);

// Thinking: right hand to the chin, left wing folded across the belly, head
// tilted, a question mark bobbing above.
const thinkA = merge(wingTo('R', [742, 566], { bend: -1, tip: 10 }), wingTo('L', [640, 716], { tip: 8 }), spine(0, -1), shrug(1, 5), { head: { rot: 6 }, body: { dy: 0 }, question: { op: 1, dy: 0, rot: 8, s: 1 } });
const thinkB = merge(wingTo('R', [738, 558], { bend: -1, tip: 16 }), wingTo('L', [636, 712], { tip: 12 }), spine(0, 1), shrug(0, 6), { head: { rot: 9 }, body: { dy: -2 }, question: { op: 1, dy: -14, rot: -4, s: 1.08 } });
const thinking = anim('thinking', 3.6, [[0, thinkA, 'sine'], [1.8, thinkB, 'sine'], [3.6, thinkA]]);

// Holding document: both hands grip an envelope in front of the belly.
const gripDoc = (dy = 0) => merge(wingTo('L', [512, 742 + dy], { tip: 10 }), wingTo('R', [688, 742 + dy], { tip: 10 }));
const documentPose = anim('document', 3.2, [
  [0, merge(gripDoc(), spine(0, -1), shrug(2), { doc: { op: 1, dy: 0, rot: -2 }, head: { rot: -3 }, body: { dy: 0 } }), 'sine'],
  [1.6, merge(gripDoc(-8), spine(0, 1), shrug(4), { doc: { op: 1, dy: -8, rot: 2 }, head: { rot: 3 }, body: { dy: -2 } }), 'sine'],
  [3.2, merge(gripDoc(), spine(0, -1), shrug(2), { doc: { op: 1, dy: 0, rot: -2 }, head: { rot: -3 }, body: { dy: 0 } })],
]);

// Writing / using tablet: right hand holds the tablet, left hand writes on it.
const writeAt = (x, y) => wingTo('L', [x, y], { tip: 6 });
const tabletPose = anim('tablet', 2.4, [
  [0, merge(wingTo('R', [700, 770], { tip: 8 }), writeAt(566, 722), spine(0, 1), shrug(2), { tablet: { op: 1 }, stylus: { op: 1 }, head: { rot: 4, dy: 4 }, body: { dy: 0 } }), 'sine'],
  [0.4, writeAt(596, 716), 'sine'], [0.8, writeAt(572, 734), 'sine'], [1.2, writeAt(602, 730), 'sine'],
  [1.6, writeAt(576, 746), 'sine'], [2.0, writeAt(598, 742), 'sine'],
  [1.2, { head: { rot: 6, dy: 6 }, body: { dy: -2 } }, 'sine'],
  [2.4, merge(wingTo('R', [700, 770], { tip: 8 }), writeAt(566, 722), spine(0, 1), shrug(2), { head: { rot: 4, dy: 4 }, body: { dy: 0 } })],
]);

// Pop in -> twinkle -> gone. `offset` is a fraction of the loop (<= 0.55 so it never wraps).
const sparklePop = (i, period, offset) => {
  const seq = [[0, 0, 0], [0.12, 1.15, 45], [0.3, 0.9, 90], [0.45, 0, 135]];
  const keys = seq.map(([dt, s, rot]) => [+((offset + dt) * period).toFixed(3), { [`sparkle${i}`]: { s, rot } }, 'easeOut']);
  if (offset > 0) keys.unshift([0, { [`sparkle${i}`]: { s: 0, rot: 0 } }, 'hold']);
  keys.push([period, { [`sparkle${i}`]: { s: 0, rot: 0 } }]);
  return keys;
};
const sparkleLoop = (period) => [0, 0.12, 0.25, 0.4, 0.55].flatMap((o, i) => sparklePop(i + 1, period, o));

// Success: left wing waving high, the phone with its verified shield held up in
// the right hand, confetti sparkles.
const phoneUp = (dy) => wingTo('R', [806, 712 + dy], { tip: -6 });
const success = anim('success', 1.6, [
  [0, merge(wing('L', 193, 266, { tip: -12 }), phoneUp(0), spine(0, 1), shrug(8, 3), { phone: { op: 1 }, sparkles: { op: 1 }, head: { rot: -4 }, body: { dy: 0 } }), 'sine'],
  [0.4, merge(wing('L', 190, 248, { tip: 20 }), phoneUp(-10), { head: { rot: -6 }, body: { dy: -5 } }), 'sine'],
  [0.8, merge(wing('L', 196, 284, { tip: -18 }), phoneUp(0), { head: { rot: -3 }, body: { dy: 0 } }), 'sine'],
  [1.2, merge(wing('L', 190, 248, { tip: 20 }), phoneUp(-10), { head: { rot: -6 }, body: { dy: -5 } }), 'sine'],
  [1.6, merge(wing('L', 193, 266, { tip: -12 }), phoneUp(0), spine(0, 1), shrug(8, 3), { head: { rot: -4 }, body: { dy: 0 } })],
  ...sparkleLoop(1.6),
]);

// Present: one wing swept out to the side, "check this out"; the body leans
// toward it. presentLeft/Right present to the viewer's left/right.
const present = (side) => {
  const other = side === 'L' ? 'R' : 'L', lean = side === 'L' ? 1 : -1;
  const a = merge(wing(side, 166, 192, { tip: -14 }), wing(other, 99, 96), spine(0, 2 * lean), shrug(...(side === 'L' ? [5, 0] : [0, 5])), { head: { rot: -5 * lean }, body: { dy: 0 } });
  const b = merge(wing(side, 170, 200, { tip: -20 }), wing(other, 97, 94), spine(0, 3 * lean), { head: { rot: -7 * lean }, body: { dy: -2 } });
  return anim(side === 'L' ? 'presentLeft' : 'presentRight', 2.8, [[0, a, 'sine'], [1.4, b, 'sine'], [2.8, a]]);
};
const presentLeft = present('L'), presentRight = present('R');

// Shrug: wings out low and open, shoulders bouncing up, head tilted.
const shrugA = merge(wings(132, 166, { tip: -16 }), shrug(4), { head: { rot: 5 }, body: { dy: 2 } });
const shrugB = merge(wings(128, 174, { tip: -22 }), shrug(15), { head: { rot: 8 }, body: { dy: -4 } });
const shrugPose = anim('shrug', 2.2, [[0, shrugA, 'easeInOut'], [0.7, shrugB, 'easeInOut'], [1.3, shrugA, 'easeInOut'], [2.2, shrugA]]);

// Clap: hands swing together in front of the belly.
const clapOpen = merge(wings(134, 160, { tip: -8 }), shrug(2), { body: { dy: 0 }, chest: { sx: 1, sy: 1 } });
const clapShut = merge(wingTo('L', [588, 716], { tip: 10 }), wingTo('R', [612, 716], { tip: 10 }), shrug(5), { body: { dy: 4 }, chest: { sx: 1.02, sy: 0.98 } });
const clap = anim('clap', 1.2, [
  [0, clapOpen, 'easeIn'], [0.24, clapShut, 'hold'], [0.36, clapShut, 'easeOut'],
  [0.6, clapOpen, 'easeIn'], [0.84, clapShut, 'hold'], [0.96, clapShut, 'easeOut'], [1.2, clapOpen],
]);

// Heart: hand pressed to the chest, head tilted, little hearts floating up.
const heartFloat = (i, start) => [
  [start, { [`heart${i}`]: { s: 0, dy: 0 } }, 'back'],
  [start + 0.5, { [`heart${i}`]: { s: 1.2, dy: -40 } }, 'easeOut'],
  [start + 1.6, { [`heart${i}`]: { s: 0, dy: -120 } }, 'hold'],
];
const heartA = merge(wingTo('R', [600, 700], { tip: 14 }), wing('L', 99, 96), spine(0, -1), shrug(1, 3), { head: { rot: -5 }, chest: { sx: 1, sy: 1 }, body: { dy: 0 }, hearts: { op: 1 } });
const heartB = merge(wingTo('R', [596, 694], { tip: 18 }), wing('L', 97, 94), spine(0, 1), shrug(3, 5), { head: { rot: -8 }, chest: { sx: 1.02, sy: 1.03 }, body: { dy: -2 } });
const heart = anim('heart', 3.4, [
  [0, heartA, 'sine'], [1.7, heartB, 'sine'], [3.4, heartA],
  [0, { heart1: { s: 0, dy: 0 }, heart2: { s: 0, dy: 0 }, heart3: { s: 0, dy: 0 } }, 'hold'],
  ...heartFloat(1, 0.1), ...heartFloat(2, 0.9), ...heartFloat(3, 1.7),
  [3.4, { heart1: { s: 0, dy: 0 }, heart2: { s: 0, dy: 0 }, heart3: { s: 0, dy: 0 } }],
]);

// Curious: the classic owl head tilt, bobbing between angles, leaning in.
const curious = anim('curious', 3.0, [
  [0, merge(wings(101, 99), spine(0, -2), shrug(2), { head: { rot: 13, dy: 0 }, body: { dy: 0 } }), 'easeInOut'],
  [0.5, { head: { rot: 17, dy: -4 } }, 'easeInOut'],
  [1.1, { head: { rot: 12, dy: 0 } }, 'easeInOut'],
  [1.6, merge(spine(0, -3), { head: { rot: -10, dy: -2 }, body: { dy: -1 } }), 'easeInOut'],
  [2.2, merge(spine(0, -2), { head: { rot: -14, dy: -4 } }), 'easeInOut'],
  [2.6, { head: { rot: -10, dy: 0 } }, 'easeInOut'],
  [3.0, merge(wings(101, 99), spine(0, -2), shrug(2), { head: { rot: 13, dy: 0 }, body: { dy: 0 } })],
]);

const zFloat = (target, start, period, travel = 2.6) => {
  const keys = [];
  const put = (t, v, ease = 'easeOut') => keys.push([+t.toFixed(3), { [target]: v }, ease]);
  const off = { dx: 0, dy: 0, op: 0, s: 0.5, rot: -10 };
  const mid = { op: 1 };
  const end = { dx: 34, dy: -120, op: 0, s: 1.15, rot: 12 };
  if (start + travel <= period) {
    put(0, off, 'hold'); put(start, off, 'easeOut'); put(start + 0.35, mid, 'linear'); put(start + travel, end, 'hold'); put(period, off, 'hold');
  } else {
    const f = (period - start) / travel;
    const lerp = (a, b) => +(a + (b - a) * f).toFixed(3);
    const wrap = { dx: lerp(0, 34), dy: lerp(0, -120), op: 1, s: lerp(0.5, 1.15), rot: lerp(-10, 12) };
    put(0, wrap, 'linear'); put(start + travel - period, end, 'hold'); put(start, off, 'easeOut'); put(Math.min(start + 0.35, period), mid, 'linear'); put(period, wrap);
  }
  return keys;
};
// Sleep: head nodding down, slow deep breaths, floating Zzz.
const sleep = anim('sleep', 4.0, [
  [0, merge(wings(96, 94), spine(1, 2), shrug(-5), { body: { dy: 6 }, chest: { sy: 0.97, sx: 1.01 }, head: { dy: 12, rot: 6 }, zzz: { op: 1 } }), 'sine'],
  [2.0, merge(wings(98, 96), spine(0.5, 1.5), shrug(-2), { body: { dy: 4 }, chest: { sy: 1.03, sx: 0.995 }, head: { dy: 8, rot: 4 } }), 'sine'],
  [4.0, merge(wings(96, 94), spine(1, 2), shrug(-5), { body: { dy: 6 }, chest: { sy: 0.97, sx: 1.01 }, head: { dy: 12, rot: 6 } })],
  ...zFloat('z1', 0, 4.0), ...zFloat('z2', 1.33, 4.0), ...zFloat('z3', 2.66, 4.0),
]);

// One drip: appear, slide down while fading, then snap back (hidden) for reuse.
const drip = (target, start, travel = 1.05) => [
  [start, { [target]: { dy: 0, op: 0, s: 0.6 } }, 'easeIn'],
  [start + 0.25, { [target]: { op: 1, s: 1 } }, 'easeIn'],
  [start + travel, { [target]: { dy: 38, op: 0, s: 0.9 } }, 'hold'],
];
// Tired: slumped, wings dangling, heavy breathing, sweat.
const tiredBase = merge(wings(93, 91), { body: { dy: 10 }, sweat: { op: 1 } });
const tired = anim('tired', 3.0, [
  [0, merge(tiredBase, spine(3, 4), shrug(-7), { chest: { sy: 0.94, sx: 1.02 }, head: { dy: 12, rot: -3 } }), 'sine'],
  [1.5, merge(wings(95, 94), spine(2, 2), shrug(-3), { chest: { sy: 0.99, sx: 1 }, head: { dy: 7, rot: -1 } }), 'sine'],
  [3.0, merge(tiredBase, spine(3, 4), shrug(-7), { chest: { sy: 0.94, sx: 1.02 }, head: { dy: 12, rot: -3 } })],
  ...drip('sweat1', 0), ...drip('sweat1', 1.5), ...drip('sweat2', 0.75),
  [0, { sweat2: { dy: 0, op: 0, s: 0.6 } }, 'hold'],
  [3.0, { sweat1: { dy: 0, op: 0, s: 0.6 }, sweat2: { dy: 0, op: 0, s: 0.6 } }],
]);

// Cheer: one wing punched up, pumping; chest proud.
const cheerA = merge(wing('R', 194, 262, { tip: 8 }), wing('L', 100, 96), spine(0, -2), shrug(2, 9), { chest: { sx: 1.03, sy: 1 }, body: { dy: 0 }, head: { rot: 4 } });
const cheerB = merge(wing('R', 198, 280, { tip: 18 }), wing('L', 98, 94), spine(0, -3), shrug(2, 12), { chest: { sx: 1.05, sy: 1.02 }, body: { dy: -4 }, head: { rot: 6 } });
const cheer = anim('cheer', 1.0, [[0, cheerA, 'easeInOut'], [0.5, cheerB, 'easeInOut'], [1.0, cheerA]]);

// Celebrate: both wings thrown up, bouncing jumps, sparkles.
const celebrate = anim('celebrate', 1.1, [
  [0, merge(wings(194, 264, { tip: -10 }), shrug(4), { lift: { dy: 0 }, body: { dy: 12 }, chest: { sy: 0.93, sx: 1.05 }, shadow: { s: 1 }, head: { rot: -3 }, sparkles: { op: 1 } }), 'easeOut'],
  [0.38, merge(wings(198, 280, { tip: 16 }), shrug(12), { lift: { dy: -80 }, body: { dy: 0 }, chest: { sy: 1.05, sx: 0.97 }, shadow: { s: 0.68 }, head: { rot: 3 } }), 'easeIn'],
  [0.7, merge(wings(190, 256, { tip: -14 }), shrug(2), { lift: { dy: 0 }, body: { dy: 14 }, chest: { sy: 0.92, sx: 1.06 }, shadow: { s: 1 }, head: { rot: -2 } }), 'easeOut'],
  [0.86, merge(wings(193, 262), shrug(5), { body: { dy: 2 }, chest: { sy: 1, sx: 1 } }), 'easeInOut'],
  [1.1, merge(wings(194, 264, { tip: -10 }), shrug(4), { lift: { dy: 0 }, body: { dy: 12 }, chest: { sy: 0.93, sx: 1.05 }, head: { rot: -3 } })],
  ...sparkleLoop(1.1),
]);

// Dance: side-to-side groove, wings swapping up and down, feet tapping.
const danceSide = (dir) => merge(
  wing(dir > 0 ? 'L' : 'R', 190, 256, { tip: -12 }), wing(dir > 0 ? 'R' : 'L', 118, 104),
  spine(2 * dir, 4 * dir), { body: { dx: 14 * dir, dy: 6 }, head: { rot: -7 * dir }, lift: { dy: 0 } },
  dir > 0 ? { footL: { dy: 0, rot: 0 }, footR: { dy: -10, rot: -8 } } : { footR: { dy: 0, rot: 0 }, footL: { dy: -10, rot: 8 } },
);
const danceMid = merge(wings(148, 150), spine(0, 0), { body: { dx: 0, dy: -6 }, head: { rot: 0 }, lift: { dy: -12 }, footL: { dy: 0, rot: 0 }, footR: { dy: 0, rot: 0 } });
const dance = anim('dance', 1.2, [[0, danceSide(1), 'easeOut'], [0.3, danceMid, 'easeIn'], [0.6, danceSide(-1), 'easeOut'], [0.9, danceMid, 'easeIn'], [1.2, danceSide(1)]]);

// ---- legal / notary poses -------------------------------------------------------
// The paper is held in front of the belly by the left hand.
const holdPaper = merge(wingTo('L', [528, 770], { tip: 8 }), { paper: { op: 1 } });

// Stamp: the right hand raises the notary stamp, brings it down on the paper and
// lifts it to reveal the seal.
const stampAt = (x, y) => wingTo('R', [x, y], { tip: 0 });
const stampUp = stampAt(672, 640), stampDown = stampAt(624, 716);
const stampPose = anim('stamp', 2.6, [
  [0, merge(holdPaper, stampUp, spine(0, 0), shrug(2, 6), { stamp: { op: 1 }, stampMark: { op: 0, s: 1.3 }, head: { rot: 3, dy: 2 }, body: { dy: 0 }, chest: { sy: 1 } }), 'easeInOut'],
  [0.7, merge(stampAt(676, 628), shrug(2, 9), { body: { dy: -3 }, head: { rot: 2 } }), 'easeIn'],
  [0.95, merge(stampDown, shrug(2, 0), { body: { dy: 5 }, chest: { sy: 0.97 }, head: { rot: 5, dy: 5 }, stampMark: { op: 0, s: 1.3 } }), 'hold'],
  [1.0, { stampMark: { op: 1, s: 1 } }, 'hold'],
  [1.25, merge(stampDown, { body: { dy: 5 }, chest: { sy: 0.97 } }), 'easeOut'],
  [1.7, merge(stampUp, shrug(2, 6), { body: { dy: 0 }, chest: { sy: 1 }, head: { rot: 3, dy: 2 } }), 'easeInOut'],
  [2.3, { stampMark: { op: 1, s: 1 } }, 'easeIn'],
  [2.6, merge(holdPaper, stampUp, spine(0, 0), shrug(2, 6), { stampMark: { op: 0, s: 1.3 }, head: { rot: 3, dy: 2 }, body: { dy: 0 }, chest: { sy: 1 } })],
]);

// Sign: the right hand holds the paper, the left hand signs along the line.
const signAt = (x, y) => wingTo('L', [x, y], { tip: 6 });
const signPose = anim('sign', 3.0, [
  [0, merge(wingTo('R', [672, 770], { tip: 8 }), signAt(556, 772), spine(0, 1), shrug(3, 2), { paper: { op: 1 }, stylus: { op: 1 }, signature: { sx: 0 }, head: { rot: 4, dy: 6 }, body: { dy: 0 } }), 'easeInOut'],
  [0.4, merge(signAt(560, 776), { signature: { sx: 0 } }), 'linear'],
  [0.8, merge(signAt(576, 768), { signature: { sx: 0.3 } }), 'linear'],
  [1.2, merge(signAt(594, 778), { signature: { sx: 0.6 } }), 'linear'],
  [1.6, merge(signAt(612, 768), { signature: { sx: 0.85 } }), 'linear'],
  [1.9, merge(signAt(626, 774), { signature: { sx: 1 }, head: { rot: 6, dy: 8 } }), 'easeOut'],
  [2.3, merge(signAt(560, 740), { head: { rot: 2, dy: 2 }, body: { dy: -3 } }), 'easeInOut'],
  [2.8, { signature: { sx: 1 } }, 'hold'],
  [3.0, merge(wingTo('R', [672, 770], { tip: 8 }), signAt(556, 772), spine(0, 1), shrug(3, 2), { signature: { sx: 0 }, head: { rot: 4, dy: 6 }, body: { dy: 0 } })],
]);

// Read: both hands hold the paper up; the head follows the lines.
const gripPaper = (dy = 0) => merge(wingTo('L', [526, 726 + dy], { tip: 8 }), wingTo('R', [674, 726 + dy], { tip: 8 }));
const readPose = anim('read', 3.6, [
  [0, merge(gripPaper(), spine(0, 1), shrug(3), { paper: { op: 1, dy: -22 }, head: { rot: -4, dy: 6 }, body: { dy: 0 } }), 'sine'],
  [0.9, { head: { rot: 4, dy: 7 } }, 'sine'],
  [1.8, merge(gripPaper(-4), { paper: { dy: -26 }, head: { rot: -4, dy: 9 }, body: { dy: -2 } }), 'sine'],
  [2.7, { head: { rot: 4, dy: 10 } }, 'sine'],
  [3.6, merge(gripPaper(), spine(0, 1), shrug(3), { paper: { op: 1, dy: -22 }, head: { rot: -4, dy: 6 }, body: { dy: 0 } })],
]);

// ---- one-shots (triggers) ---------------------------------------------------
const hop = anim('hop', 0.9, [
  [0, merge(wings(...RW), shrug(0), { lift: { dy: 0 }, body: { dy: 0 }, chest: { sy: 1, sx: 1 }, shadow: { s: 1 } }), 'easeOut'],
  [0.12, merge(wings(112, 90), shrug(-4), { body: { dy: 16 }, chest: { sy: 0.9, sx: 1.06 } }), 'easeOut'],
  [0.24, merge(wings(160, 190), { lift: { dy: -44 }, body: { dy: 0 } }), 'easeIn'],
  [0.36, merge(wings(196, 270, { tip: -10 }), shrug(11), { lift: { dy: -104 }, chest: { sy: 1.06, sx: 0.97 }, shadow: { s: 0.62 }, sparkles: { op: 1 } }), 'easeIn'],
  [0.6, merge(wings(134, 128), shrug(-3), { lift: { dy: 0 }, body: { dy: 16 }, chest: { sy: 0.9, sx: 1.06 }, shadow: { s: 1 } }), 'easeOut'],
  [0.75, merge(wings(106, 102), { body: { dy: -3 }, chest: { sy: 1.02, sx: 0.99 } }), 'easeInOut'],
  [0.9, merge(wings(...RW), shrug(0), { body: { dy: 0 }, chest: { sy: 1, sx: 1 }, sparkles: { op: 0 } })],
  ...[1, 2, 3, 4, 5].flatMap((i) => [[0.2 + i * 0.03, { [`sparkle${i}`]: { s: 0, rot: 0 } }, 'back'], [0.42 + i * 0.03, { [`sparkle${i}`]: { s: 1, rot: 60 } }, 'easeIn'], [0.85, { [`sparkle${i}`]: { s: 0, rot: 120 } }]]),
], { loop: 'oneShot' });

const hiKeys = [[0, merge(wing('L', ...RW), shrug(0), { head: { rot: 0 } }), 'easeOut'], [0.3, merge(wing('L', 193, 266), shrug(8, -1), { head: { rot: -5 } }), 'sine']];
for (let i = 1; i <= 5; i++) hiKeys.push([0.3 + i * 0.2, waveUp(i % 2), 'sine']);
hiKeys.push([1.5, merge(wing('L', 193, 266), shrug(8, -1), { head: { rot: -5 } }), 'easeInOut'], [1.9, merge(wing('L', ...RW), shrug(0), { head: { rot: 0 } })]);
const hi = anim('hi', 1.9, hiKeys, { loop: 'oneShot' });

const poke = anim('poke', 0.75, [
  [0, merge(wings(...RW), shrug(0), { body: { dy: 0 }, chest: { sy: 1, sx: 1 }, head: { dy: 0 } }), 'easeOut'],
  [0.08, merge(wings(106, 92), shrug(-3), { body: { dy: 14 }, chest: { sy: 0.86, sx: 1.1 }, head: { dy: 8 } }), 'easeOut'],
  [0.24, merge(wings(144, 166, { tip: -20 }), shrug(10), { body: { dy: -24 }, chest: { sy: 1.08, sx: 0.95 }, head: { dy: -8 } }), 'easeInOut'],
  [0.42, merge(wings(118, 112), shrug(2), { body: { dy: 4 }, chest: { sy: 0.97, sx: 1.02 }, head: { dy: 2 } }), 'easeInOut'],
  [0.58, merge(wings(104, 100), { body: { dy: -3 }, chest: { sy: 1.01, sx: 1 } }), 'easeInOut'],
  [0.75, merge(wings(...RW), shrug(0), { body: { dy: 0 }, chest: { sy: 1, sx: 1 }, head: { dy: 0 } })],
], { loop: 'oneShot' });

export const BODY_ANIMATIONS = [idle, waveAnim, thinking, documentPose, tabletPose, success, presentLeft, presentRight,
  shrugPose, clap, heart, curious, sleep, tired, cheer, celebrate, dance, stampPose, signPose, readPose, hop, hi, poke];

// ---------------------------------------------------------------------------
// Ambient layer: feather-tuft sway and twitches, always running

const AMB = 6;
export const AMBIENT_ANIMATIONS = [anim('ambient', AMB, [
  ...wave('tuftL2', 'rot', { amp: 4, period: 2, duration: AMB, steps: 6 }),
  ...wave('tuftR2', 'rot', { amp: 4, period: 2, phase: 1.3, duration: AMB, steps: 6 }),
  [0, { tuftL: { rot: 0 }, tuftR: { rot: 0 } }, 'hold'],
  [1.8, { tuftL: { rot: 0 } }, 'easeOut'], [1.9, { tuftL: { rot: -12 } }, 'easeInOut'], [2.05, { tuftL: { rot: 4 } }, 'easeInOut'], [2.2, { tuftL: { rot: 0 } }, 'hold'],
  [4.2, { tuftR: { rot: 0 } }, 'easeOut'], [4.3, { tuftR: { rot: 12 } }, 'easeInOut'], [4.45, { tuftR: { rot: -4 } }, 'easeInOut'], [4.6, { tuftR: { rot: 0 } }, 'easeOut'],
  [4.7, { tuftR: { rot: 8 } }, 'easeInOut'], [4.85, { tuftR: { rot: 0 } }, 'hold'],
  [AMB, { tuftL: { rot: 0 }, tuftR: { rot: 0 } }],
])];

// Blink: the blink lids drop over the eyes and lift again (double blink at the end).
const LID_SHUT = 1.95;
export const BLINK_ANIMATIONS = [anim('blink', 4.2, [
  [0, { blinkL: { sy: 0 }, blinkR: { sy: 0 } }, 'hold'],
  [3.0, { blinkL: { sy: 0 }, blinkR: { sy: 0 } }, 'easeIn'],
  [3.07, { blinkL: { sy: LID_SHUT }, blinkR: { sy: LID_SHUT } }, 'easeOut'],
  [3.17, { blinkL: { sy: 0 }, blinkR: { sy: 0 } }, 'hold'],
  [3.7, { blinkL: { sy: 0 }, blinkR: { sy: 0 } }, 'easeIn'],
  [3.76, { blinkL: { sy: LID_SHUT }, blinkR: { sy: LID_SHUT } }, 'easeOut'],
  [3.86, { blinkL: { sy: 0 }, blinkR: { sy: 0 } }, 'hold'],
  [4.2, { blinkL: { sy: 0 }, blinkR: { sy: 0 } }],
])];

// ---------------------------------------------------------------------------
// Face layer (driven by `mood`)

const MOUTHS = ['mouthSmile', 'mouthSmileLip', 'mouthGrin', 'mouthTongue', 'mouthO', 'mouthFrown', 'mouthFlat', 'mouthSmirk'];
// eyes: 'open' | 'happy' | 'closed', or [left, right] for a wink.
const face = ({ eyes = 'open', lid = 0, eyeW = 1, eyeH = 1, brows = 1, browL = [0, 0], browR, mouth = ['mouthSmile', 'mouthSmileLip'], mouthScale = 1, cheeks = 0 }) => {
  browR = browR || [-browL[0], browL[1]];
  const p = { mouthO: { s: mouthScale } };
  for (const m of MOUTHS) p[m] = { ...(p[m] || {}), op: mouth.includes(m) ? 1 : 0 };
  ['L', 'R'].forEach((s, i) => {
    const e = Array.isArray(eyes) ? eyes[i] : eyes;
    Object.assign(p, {
      [`eyeOpen${s}`]: { op: e === 'open' ? 1 : 0, sx: eyeW, sy: eyeH },
      [`eyeHappy${s}`]: { op: e === 'happy' ? 1 : 0 },
      [`eyeClosed${s}`]: { op: e === 'closed' ? 1 : 0 },
      [`lid${s}`]: { sy: e === 'open' ? lid : 0 },
      [`lidEdge${s}`]: { op: e === 'open' && lid > 0 ? 1 : 0 },
      [`brow${s}`]: { op: brows, rot: (s === 'L' ? browL : browR)[0], dy: (s === 'L' ? browL : browR)[1] },
      [`cheek${s}`]: { op: cheeks },
    });
  });
  return p;
};
export const FACES = {
  neutral: face({}),
  happy: face({ mouth: ['mouthGrin', 'mouthTongue'], cheeks: 1 }),
  curious: face({ eyeW: 1.05, eyeH: 1.05, browL: [-6, -12], browR: [12, 4], mouth: ['mouthO'], mouthScale: 0.8 }),
  confident: face({ lid: 0.5, browL: [12, 12], browR: [-4, -4], mouth: ['mouthSmirk'] }),
  winking: face({ eyes: ['open', 'happy'], mouth: ['mouthGrin', 'mouthTongue'], cheeks: 1 }),
  determined: face({ lid: 0.6, browL: [22, 20], mouth: ['mouthFlat'] }),
  sad: face({ lid: 0.35, browL: [-24, 2], mouth: ['mouthFrown'] }),
  surprised: face({ eyeW: 1.07, eyeH: 1.07, browL: [0, -16], mouth: ['mouthO'], mouthScale: 1.3 }),
  sleepy: face({ eyes: 'closed', browL: [-6, 6], mouth: ['mouthFlat'] }),
  tired: face({ lid: 0.95, browL: [-16, 12], mouth: ['mouthO'], mouthScale: 0.8 }),
};
export const FACE_ANIMATIONS = [
  ...MOODS.map((m) => anim(`face_${m}`, 1, [[0, FACES[m], 'hold'], [1, FACES[m]]])),
  anim('face_poke', 0.8, [[0, FACES.surprised, 'hold'], [0.8, FACES.surprised]], { loop: 'oneShot' }),
];

// ---------------------------------------------------------------------------
// Accessory + look layers

export const GLASSES_ANIMATIONS = [
  anim('glasses_on', 0.5, [[0, { glasses: { dy: 0, s: 1, op: 1 } }, 'hold'], [0.5, { glasses: { dy: 0, s: 1, op: 1 } }]]),
  anim('glasses_off', 0.5, [[0, { glasses: { dy: -90, s: 0.8, op: 0 } }, 'hold'], [0.5, { glasses: { dy: -90, s: 0.8, op: 0 } }]]),
];
const look = (name, p) => anim(name, 0.5, [[0, p, 'hold'], [0.5, p]]);
// The whole face slides a little and the glints shift inside the eyes.
export const LOOK_ANIMATIONS = [
  look('look_left', { face: { dx: -12 }, pupilL: { dx: -6 }, pupilR: { dx: -6 }, tuftL: { dx: 5 }, tuftR: { dx: 5 } }),
  look('look_center', { face: { dx: 0 }, pupilL: { dx: 0 }, pupilR: { dx: 0 }, tuftL: { dx: 0 }, tuftR: { dx: 0 } }),
  look('look_right', { face: { dx: 12 }, pupilL: { dx: 6 }, pupilR: { dx: 6 }, tuftL: { dx: -5 }, tuftR: { dx: -5 } }),
  look('look_up', { face: { dy: -8 }, pupilL: { dy: -7 }, pupilR: { dy: -7 } }),
  look('look_middle', { face: { dy: 0 }, pupilL: { dy: 0 }, pupilR: { dy: 0 } }),
  look('look_down', { face: { dy: 7 }, pupilL: { dy: 5 }, pupilR: { dy: 5 } }),
];
