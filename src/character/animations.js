// Hoot's animation library.
//
// Keys are authored as poses: [time, { target: { rot, dx, dy, sx, sy, s, op } }, ease?]
//   rot     rotation in degrees, relative to the rest pose
//   dx, dy  offset from the rest position
//   sx, sy  scale (s sets both); op = opacity
// The ease on a key shapes the segment that starts at that key.
// Wings are posed with wing()/wings(), which take *screen* angles for the
// upper and fore wing (90 = hanging straight down, 180 = straight out to the
// side, 270 = straight up), mirrored for the right side; or with wingTo(),
// which solves the angles so the wing tip lands on a point (2-bone IK).
// Every animation in a state-machine layer is padded so it keys every property
// the layer touches; switching states never leaves stale values behind.
import { restBoneAngles, WING_JOINTS, WING_LEN, WING } from './rig.js';

export const POSES = ['idle', 'wave', 'flap', 'thinking', 'celebrate', 'sleep', 'presentLeft', 'presentRight',
  'shrug', 'clap', 'heart', 'dance', 'tired', 'hug', 'curious', 'cheer'];
export const MOODS = ['neutral', 'happy', 'determined', 'tired', 'sad', 'surprised', 'sleepy', 'proud'];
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
const add = (a, keys) => { a.keys.push(...keys); };

// ---- wing posing --------------------------------------------------------------
const REST = restBoneAngles();
const screen = (side, a) => (side === 'L' ? a : 180 - a);
const DEG = 180 / Math.PI;
/** One wing: upper/fore screen angles; `tip` flicks the feather tip (+ curls it toward the body). */
function wing(side, upper, fore, { tip = 0 } = {}) {
  const u = screen(side, upper), f = screen(side, fore);
  return {
    [`wing${side}`]: { rot: norm(u - REST[`upperWing${side}`]) },
    [`foreWing${side}`]: { rot: norm(f - u - (REST[`foreWing${side}`] - REST[`upperWing${side}`])) },
    [`wingTip${side}`]: { rot: side === 'L' ? tip : -tip },
  };
}
const wings = (upper, fore, opts) => merge(wing('L', upper, fore, opts), wing('R', upper, fore, opts));
const REST_WING = [REST.upperWingL, REST.foreWingL];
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

// ---------------------------------------------------------------------------
// Body layer: looping poses (driven by `pose`)

// Idle: breathing, a slow sway through the body, wings drifting, head bobbing.
const idle = anim('idle', 3.2, [
  [0, merge(wings(106, 104), spine(-0.8, -1), shrug(0), { body: { dy: 0, dx: 0 }, chest: { sx: 1, sy: 1 }, head: { rot: -2 } }), 'sine'],
  [1.6, merge(wings(99, 96), spine(0.8, 1), shrug(3), { body: { dy: -2, dx: 2 }, chest: { sx: 0.99, sy: 1.025 }, head: { rot: 2 } }), 'sine'],
  [3.2, merge(wings(106, 104), spine(-0.8, -1), shrug(0), { body: { dy: 0, dx: 0 }, chest: { sx: 1, sy: 1 }, head: { rot: -2 } })],
]);

// Wave: right wing up, the fore wing doing the waving, body leaning away.
const waveKeys = [[0, merge(wing('L', 104, 100), wing('R', 200, 248), spine(-1, -3), shrug(-1, 8), { head: { rot: 5 }, body: { dy: 0 } }), 'sine']];
for (let i = 1; i <= 8; i++) {
  const out = i % 2;
  waveKeys.push([i * 0.25, merge(wing('R', out ? 196 : 206, out ? 230 : 266, { tip: out ? 24 : -20 }), { body: { dy: out ? -3 : 0 }, head: { rot: out ? 7 : 4 } }), 'sine']);
}
const waveAnim = anim('wave', 2.0, waveKeys);

// Flap: hovering just off the ground. Wings beat down (the body pushes up) and
// recover; feet dangle, the shadow shrinks.
const flapUp = (dy) => merge(wings(222, 246, { tip: -18 }), shrug(6), { lift: { dy }, chest: { sy: 1.03, sx: 0.98 }, shadow: { s: 0.72 }, footL: { rot: 6 }, footR: { rot: -6 }, head: { dy: 4 } });
const flapDown = (dy) => merge(wings(146, 128, { tip: 22 }), shrug(-2), { lift: { dy }, chest: { sy: 0.97, sx: 1.02 }, shadow: { s: 0.78 }, footL: { rot: -4 }, footR: { rot: 4 }, head: { dy: -4 } });
const flap = anim('flap', 0.6, [
  [0, flapUp(-92), 'easeIn'],
  [0.24, flapDown(-112), 'easeOut'],
  [0.6, flapUp(-92)],
]);

// Thinking: wing tip under the chin, the other wing folded across the belly
// propping it up; head tilts as it mulls things over.
const thinkA = merge(wingTo('R', [588, 470], { tip: 24 }), wingTo('L', [610, 616], { tip: 10 }), spine(0, -1), shrug(1, 4), { head: { rot: 7 }, body: { dy: 0 } });
const thinkB = merge(wingTo('R', [584, 464], { tip: 30 }), wingTo('L', [606, 612], { tip: 14 }), spine(0, 1), shrug(0, 5), { head: { rot: 11 }, body: { dy: -2 } });
const thinking = anim('thinking', 3.6, [[0, thinkA, 'sine'], [1.8, thinkB, 'sine'], [3.6, thinkA]]);

// Pop in -> twinkle -> gone. `offset` is a fraction of the loop (<= 0.55 so it never wraps).
const sparklePop = (i, period, offset) => {
  const seq = [[0, 0, 0], [0.12, 1.15, 45], [0.3, 0.9, 90], [0.45, 0, 135]];
  const keys = seq.map(([dt, s, rot]) => [+((offset + dt) * period).toFixed(3), { [`sparkle${i}`]: { s, rot } }, 'easeOut']);
  if (offset > 0) keys.unshift([0, { [`sparkle${i}`]: { s: 0, rot: 0 } }, 'hold']);
  keys.push([period, { [`sparkle${i}`]: { s: 0, rot: 0 } }]);
  return keys;
};
// Celebrate: wings thrown up in a V, bouncing jumps, sparkles.
const celebrate = anim('celebrate', 1.1, [
  [0, merge(wings(232, 250, { tip: -10 }), shrug(4), { lift: { dy: 0 }, body: { dy: 12 }, chest: { sy: 0.93, sx: 1.05 }, shadow: { s: 1 }, head: { rot: -4 }, sparkles: { op: 1 } }), 'easeOut'],
  [0.38, merge(wings(240, 262, { tip: 16 }), shrug(12), { lift: { dy: -96 }, body: { dy: 0 }, chest: { sy: 1.05, sx: 0.97 }, shadow: { s: 0.66 }, head: { rot: 4 } }), 'easeIn'],
  [0.7, merge(wings(226, 244, { tip: -14 }), shrug(2), { lift: { dy: 0 }, body: { dy: 14 }, chest: { sy: 0.92, sx: 1.06 }, shadow: { s: 1 }, head: { rot: -2 } }), 'easeOut'],
  [0.86, merge(wings(230, 248), shrug(5), { body: { dy: 2 }, chest: { sy: 1, sx: 1 } }), 'easeInOut'],
  [1.1, merge(wings(232, 250, { tip: -10 }), shrug(4), { lift: { dy: 0 }, body: { dy: 12 }, chest: { sy: 0.93, sx: 1.05 }, head: { rot: -4 } })],
  ...[0, 0.12, 0.25, 0.4, 0.55].flatMap((o, i) => sparklePop(i + 1, 1.1, o)),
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
// Sleep: head nodding down onto the chest, slow deep breaths, floating Zzz.
const sleep = anim('sleep', 4.0, [
  [0, merge(wings(100, 97), spine(1, 2), shrug(-5), { body: { dy: 6 }, chest: { sy: 0.97, sx: 1.01 }, head: { dy: 14, rot: 6 }, zzz: { op: 1 } }), 'sine'],
  [2.0, merge(wings(103, 100), spine(0.5, 1.5), shrug(-2), { body: { dy: 4 }, chest: { sy: 1.03, sx: 0.995 }, head: { dy: 9, rot: 4 } }), 'sine'],
  [4.0, merge(wings(100, 97), spine(1, 2), shrug(-5), { body: { dy: 6 }, chest: { sy: 0.97, sx: 1.01 }, head: { dy: 14, rot: 6 } })],
  ...zFloat('z1', 0, 4.0), ...zFloat('z2', 1.33, 4.0), ...zFloat('z3', 2.66, 4.0),
]);

// Present: one wing swept out to the side, "check this out"; the body leans
// toward it. presentLeft/Right present to the viewer's left/right.
const present = (side) => {
  const other = side === 'L' ? 'R' : 'L', lean = side === 'L' ? 1 : -1;
  const a = merge(wing(side, 170, 196, { tip: -16 }), wing(other, 104, 100), spine(0, 2 * lean), shrug(...(side === 'L' ? [5, 0] : [0, 5])), { head: { rot: -6 * lean }, body: { dy: 0 } });
  const b = merge(wing(side, 174, 204, { tip: -22 }), wing(other, 102, 98), spine(0, 3 * lean), { head: { rot: -8 * lean }, body: { dy: -2 } });
  return anim(side === 'L' ? 'presentLeft' : 'presentRight', 2.8, [[0, a, 'sine'], [1.4, b, 'sine'], [2.8, a]]);
};
const presentLeft = present('L'), presentRight = present('R');

// Shrug: wings out low and open, shoulders bouncing up, head tilted.
const shrugA = merge(wings(134, 168, { tip: -16 }), shrug(4), { head: { rot: 6 }, body: { dy: 2 } });
const shrugB = merge(wings(130, 176, { tip: -22 }), shrug(16), { head: { rot: 10 }, body: { dy: -4 } });
const shrugPose = anim('shrug', 2.2, [[0, shrugA, 'easeInOut'], [0.7, shrugB, 'easeInOut'], [1.3, shrugA, 'easeInOut'], [2.2, shrugA]]);

// Clap: wing tips swing together in front of the belly.
const clapOpen = merge(wings(138, 166, { tip: -8 }), shrug(2), { body: { dy: 0 }, chest: { sx: 1, sy: 1 } });
const clapShut = merge(wingTo('L', [544, 560], { tip: 10 }), wingTo('R', [556, 560], { tip: 10 }), shrug(5), { body: { dy: 4 }, chest: { sx: 1.02, sy: 0.98 } });
const clap = anim('clap', 1.2, [
  [0, clapOpen, 'easeIn'], [0.24, clapShut, 'hold'], [0.36, clapShut, 'easeOut'],
  [0.6, clapOpen, 'easeIn'], [0.84, clapShut, 'hold'], [0.96, clapShut, 'easeOut'], [1.2, clapOpen],
]);

// Heart: wing pressed to the chest, head tilted, little hearts floating up.
const heartFloat = (i, start) => [
  [start, { [`heart${i}`]: { s: 0, dy: 0 } }, 'back'],
  [start + 0.5, { [`heart${i}`]: { s: 1, dy: -40 } }, 'easeOut'],
  [start + 1.6, { [`heart${i}`]: { s: 0, dy: -120 } }, 'hold'],
];
const heartA = merge(wingTo('R', [528, 540], { tip: 16 }), wing('L', 104, 100), spine(0, -1), shrug(1, 3), { head: { rot: -6 }, chest: { sx: 1, sy: 1 }, body: { dy: 0 }, hearts: { op: 1 } });
const heartB = merge(wingTo('R', [524, 534], { tip: 20 }), wing('L', 102, 98), spine(0, 1), shrug(3, 5), { head: { rot: -9 }, chest: { sx: 1.02, sy: 1.03 }, body: { dy: -2 } });
const heart = anim('heart', 3.4, [
  [0, heartA, 'sine'], [1.7, heartB, 'sine'], [3.4, heartA],
  [0, { heart1: { s: 0, dy: 0 }, heart2: { s: 0, dy: 0 }, heart3: { s: 0, dy: 0 } }, 'hold'],
  ...heartFloat(1, 0.1), ...heartFloat(2, 0.9), ...heartFloat(3, 1.7),
  [3.4, { heart1: { s: 0, dy: 0 }, heart2: { s: 0, dy: 0 }, heart3: { s: 0, dy: 0 } }],
]);

// Dance: side-to-side groove, wings swapping up and down, feet tapping.
const danceSide = (dir) => merge(
  wing(dir > 0 ? 'L' : 'R', 206, 236, { tip: -12 }), wing(dir > 0 ? 'R' : 'L', 120, 104),
  spine(2 * dir, 4 * dir), { body: { dx: 16 * dir, dy: 6 }, head: { rot: -8 * dir, dx: 0 }, lift: { dy: 0 } },
  dir > 0 ? { footL: { dy: 0, rot: 0 }, footR: { dy: -12, rot: -8 } } : { footR: { dy: 0, rot: 0 }, footL: { dy: -12, rot: 8 } },
);
const danceMid = merge(wings(150, 150), spine(0, 0), { body: { dx: 0, dy: -6 }, head: { rot: 0 }, lift: { dy: -14 }, footL: { dy: 0, rot: 0 }, footR: { dy: 0, rot: 0 } });
const dance = anim('dance', 1.2, [[0, danceSide(1), 'easeOut'], [0.3, danceMid, 'easeIn'], [0.6, danceSide(-1), 'easeOut'], [0.9, danceMid, 'easeIn'], [1.2, danceSide(1)]]);

// One drip: appear, slide down while fading, then snap back (hidden) for reuse.
const drip = (target, start, travel = 1.05) => [
  [start, { [target]: { dy: 0, op: 0, s: 0.6 } }, 'easeIn'],
  [start + 0.25, { [target]: { op: 1, s: 1 } }, 'easeIn'],
  [start + travel, { [target]: { dy: 38, op: 0, s: 0.9 } }, 'hold'],
];
// Tired: slumped, wings dangling, heavy breathing, sweat.
const tiredBase = merge(wings(96, 93), { body: { dy: 10 }, sweat: { op: 1 } });
const tired = anim('tired', 3.0, [
  [0, merge(tiredBase, spine(3, 4), shrug(-7), { chest: { sy: 0.94, sx: 1.02 }, head: { dy: 12, rot: -3 } }), 'sine'],
  [1.5, merge(wings(99, 97), spine(2, 2), shrug(-3), { chest: { sy: 0.99, sx: 1 }, head: { dy: 7, rot: -1 } }), 'sine'],
  [3.0, merge(tiredBase, spine(3, 4), shrug(-7), { chest: { sy: 0.94, sx: 1.02 }, head: { dy: 12, rot: -3 } })],
  ...drip('sweat1', 0), ...drip('sweat1', 1.5), ...drip('sweat2', 0.75),
  [0, { sweat2: { dy: 0, op: 0, s: 0.6 } }, 'hold'],
  [3.0, { sweat1: { dy: 0, op: 0, s: 0.6 }, sweat2: { dy: 0, op: 0, s: 0.6 } }],
]);

// Hug: wings wrapped across the belly, chest puffed, swaying with contentment.
const hugA = merge(wingTo('L', [618, 640], { tip: 14 }), wingTo('R', [482, 618], { tip: 14 }), shrug(3), spine(0, 0), { chest: { sx: 1.03, sy: 1 }, head: { rot: -3 }, body: { dx: 0, dy: 0 } });
const hugB = merge(wingTo('L', [614, 636], { tip: 18 }), wingTo('R', [486, 614], { tip: 18 }), shrug(5), spine(0, 1.5), { chest: { sx: 1.05, sy: 1.02 }, head: { rot: 4 }, body: { dx: 3, dy: -2 } });
const hug = anim('hug', 3.6, [[0, hugA, 'sine'], [1.8, hugB, 'sine'], [3.6, hugA]]);

// Curious: the classic owl head tilt, bobbing between angles, leaning in.
const curious = anim('curious', 3.0, [
  [0, merge(wings(108, 106), spine(0, -2), shrug(2), { head: { rot: 16, dy: 0 }, body: { dy: 0 } }), 'easeInOut'],
  [0.5, merge({ head: { rot: 21, dy: -4 } }), 'easeInOut'],
  [1.1, merge({ head: { rot: 14, dy: 0 } }), 'easeInOut'],
  [1.6, merge(spine(0, -3), { head: { rot: -12, dy: -2 }, body: { dy: -1 } }), 'easeInOut'],
  [2.2, merge(spine(0, -2), { head: { rot: -17, dy: -4 } }), 'easeInOut'],
  [2.6, merge({ head: { rot: -12, dy: 0 } }), 'easeInOut'],
  [3.0, merge(wings(108, 106), spine(0, -2), shrug(2), { head: { rot: 16, dy: 0 }, body: { dy: 0 } })],
]);

// Cheer: one wing punched up, pumping; chest proud.
const cheerA = merge(wing('R', 214, 246, { tip: 8 }), wing('L', 106, 100), spine(0, -2), shrug(2, 9), { chest: { sx: 1.03, sy: 1 }, body: { dy: 0 }, head: { rot: -4 } });
const cheerB = merge(wing('R', 220, 258, { tip: 18 }), wing('L', 104, 98), spine(0, -3), shrug(2, 12), { chest: { sx: 1.05, sy: 1.02 }, body: { dy: -4 }, head: { rot: -6 } });
const cheer = anim('cheer', 1.0, [[0, cheerA, 'easeInOut'], [0.5, cheerB, 'easeInOut'], [1.0, cheerA]]);

// ---- one-shots (triggers) ---------------------------------------------------
const hop = anim('hop', 0.9, [
  [0, merge(wings(...REST_WING), shrug(0), { lift: { dy: 0 }, body: { dy: 0 }, chest: { sy: 1, sx: 1 }, shadow: { s: 1 } }), 'easeOut'],
  [0.12, merge(wings(118, 90), shrug(-4), { body: { dy: 16 }, chest: { sy: 0.9, sx: 1.06 } }), 'easeOut'],
  [0.24, merge(wings(170, 200), { lift: { dy: -50 }, body: { dy: 0 } }), 'easeIn'],
  [0.36, merge(wings(222, 246, { tip: -10 }), shrug(11), { lift: { dy: -120 }, chest: { sy: 1.06, sx: 0.97 }, shadow: { s: 0.6 }, sparkles: { op: 1 } }), 'easeIn'],
  [0.6, merge(wings(140, 130), shrug(-3), { lift: { dy: 0 }, body: { dy: 16 }, chest: { sy: 0.9, sx: 1.06 }, shadow: { s: 1 } }), 'easeOut'],
  [0.75, merge(wings(112, 108), { body: { dy: -3 }, chest: { sy: 1.02, sx: 0.99 } }), 'easeInOut'],
  [0.9, merge(wings(...REST_WING), shrug(0), { body: { dy: 0 }, chest: { sy: 1, sx: 1 }, sparkles: { op: 0 } })],
  ...[1, 2, 3, 4, 5].flatMap((i) => [[0.2 + i * 0.03, { [`sparkle${i}`]: { s: 0, rot: 0 } }, 'back'], [0.42 + i * 0.03, { [`sparkle${i}`]: { s: 1, rot: 60 } }, 'easeIn'], [0.85, { [`sparkle${i}`]: { s: 0, rot: 120 } }]]),
], { loop: 'oneShot' });

const hiKeys = [[0, merge(wing('R', ...REST_WING), shrug(0), { head: { rot: 0 } }), 'easeOut'], [0.3, merge(wing('R', 200, 248), shrug(-1, 8), { head: { rot: 6 } }), 'sine']];
for (let i = 1; i <= 5; i++) hiKeys.push([0.3 + i * 0.2, wing('R', i % 2 ? 196 : 206, i % 2 ? 230 : 266, { tip: i % 2 ? 24 : -20 }), 'sine']);
hiKeys.push([1.5, merge(wing('R', 200, 248), shrug(-1, 8), { head: { rot: 6 } }), 'easeInOut'], [1.9, merge(wing('R', ...REST_WING), shrug(0), { head: { rot: 0 } })]);
const hi = anim('hi', 1.9, hiKeys, { loop: 'oneShot' });

const poke = anim('poke', 0.75, [
  [0, merge(wings(...REST_WING), shrug(0), { body: { dy: 0 }, chest: { sy: 1, sx: 1 }, head: { dy: 0 } }), 'easeOut'],
  [0.08, merge(wings(112, 92), shrug(-3), { body: { dy: 14 }, chest: { sy: 0.86, sx: 1.1 }, head: { dy: 8 } }), 'easeOut'],
  [0.24, merge(wings(150, 172, { tip: -20 }), shrug(10), { body: { dy: -26 }, chest: { sy: 1.08, sx: 0.95 }, head: { dy: -8 } }), 'easeInOut'],
  [0.42, merge(wings(124, 116), shrug(2), { body: { dy: 4 }, chest: { sy: 0.97, sx: 1.02 }, head: { dy: 2 } }), 'easeInOut'],
  [0.58, merge(wings(110, 106), { body: { dy: -3 }, chest: { sy: 1.01, sx: 1 } }), 'easeInOut'],
  [0.75, merge(wings(...REST_WING), shrug(0), { body: { dy: 0 }, chest: { sy: 1, sx: 1 }, head: { dy: 0 } })],
], { loop: 'oneShot' });

export const BODY_ANIMATIONS = [idle, waveAnim, flap, thinking, celebrate, sleep, presentLeft, presentRight,
  shrugPose, clap, heart, dance, tired, hug, curious, cheer, hop, hi, poke];

// ---------------------------------------------------------------------------
// Ambient layer: tail swish + ear-tuft sway and twitches, always running

const AMB = 6;
export const AMBIENT_ANIMATIONS = [anim('ambient', AMB, [
  ...wave('tail1', 'rot', { amp: 3, period: 3, duration: AMB }),
  ...wave('tail2', 'rot', { amp: 6, period: 3, phase: -0.7, duration: AMB }),
  ...wave('tuftL2', 'rot', { amp: 4, period: 2, duration: AMB, steps: 6 }),
  ...wave('tuftR2', 'rot', { amp: 4, period: 2, phase: 1.3, duration: AMB, steps: 6 }),
  [0, { tuftL: { rot: 0 }, tuftR: { rot: 0 } }, 'hold'],
  [1.8, { tuftL: { rot: 0 } }, 'easeOut'], [1.9, { tuftL: { rot: -14 } }, 'easeInOut'], [2.05, { tuftL: { rot: 4 } }, 'easeInOut'], [2.2, { tuftL: { rot: 0 } }, 'hold'],
  [4.2, { tuftR: { rot: 0 } }, 'easeOut'], [4.3, { tuftR: { rot: 14 } }, 'easeInOut'], [4.45, { tuftR: { rot: -4 } }, 'easeInOut'], [4.6, { tuftR: { rot: 0 } }, 'easeOut'],
  [4.7, { tuftR: { rot: 9 } }, 'easeInOut'], [4.85, { tuftR: { rot: 0 } }, 'hold'],
  [AMB, { tuftL: { rot: 0 }, tuftR: { rot: 0 } }],
])];

// Blink: the blink lids drop over the eyes and lift again (double blink at the end).
const LID_SHUT = 1.85;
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

const face = ({ eyes = 'open', lid = 0, eyeW = 1, eyeH = 1, pupil = 1, browL = [0, 0], browR, mouth = 0, cheeks = 0 }) => {
  browR = browR || [-browL[0], browL[1]];
  const p = { mouthOpen: { op: mouth ? 1 : 0, s: mouth || 1 }, beakLower: { op: mouth ? 1 : 0, s: mouth || 1 } };
  for (const s of ['L', 'R']) {
    Object.assign(p, {
      [`eyeOpen${s}`]: { op: eyes === 'open' ? 1 : 0, sx: eyeW, sy: eyeH },
      [`eyeHappy${s}`]: { op: eyes === 'happy' ? 1 : 0 },
      [`eyeClosed${s}`]: { op: eyes === 'closed' ? 1 : 0 },
      [`pupil${s}`]: { s: pupil },
      [`lid${s}`]: { sy: eyes === 'open' ? lid : 0 },
      [`brow${s}`]: { rot: (s === 'L' ? browL : browR)[0], dy: (s === 'L' ? browL : browR)[1] },
      [`cheek${s}`]: { op: cheeks },
    });
  }
  return p;
};
export const FACES = {
  neutral: face({}),
  happy: face({ eyes: 'happy', browL: [-8, -8], mouth: 0.9, cheeks: 1 }),
  determined: face({ lid: 0.75, pupil: 0.9, browL: [26, 12] }),
  tired: face({ lid: 0.95, pupil: 0.85, browL: [-16, 8], mouth: 0.6 }),
  sad: face({ lid: 0.4, pupil: 0.95, browL: [-26, -2] }),
  surprised: face({ eyeW: 1.06, eyeH: 1.06, pupil: 0.62, browL: [0, -18], mouth: 1.25 }),
  sleepy: face({ eyes: 'closed', browL: [-6, 6] }),
  proud: face({ lid: 0.6, browL: [-12, -10], browR: [16, 4], cheeks: 0.8 }),
};
export const FACE_ANIMATIONS = [
  ...MOODS.map((m) => anim(`face_${m}`, 1, [[0, FACES[m], 'hold'], [1, FACES[m]]])),
  anim('face_poke', 0.8, [[0, FACES.surprised, 'hold'], [0.8, FACES.surprised]], { loop: 'oneShot' }),
];

// ---------------------------------------------------------------------------
// Accessory + look layers

export const GLASSES_ANIMATIONS = [
  anim('glasses_on', 0.5, [[0, { glasses: { dy: 0, s: 1, op: 1 } }, 'hold'], [0.5, { glasses: { dy: 0, s: 1, op: 1 } }]]),
  // Off: the glasses lift away and fade out.
  anim('glasses_off', 0.5, [[0, { glasses: { dy: -90, s: 0.8, op: 0 } }, 'hold'], [0.5, { glasses: { dy: -90, s: 0.8, op: 0 } }]]),
];
const look = (name, p) => anim(name, 0.5, [[0, p, 'hold'], [0.5, p]]);
export const LOOK_ANIMATIONS = [
  look('look_left', { face: { dx: -18 }, pupilL: { dx: -10 }, pupilR: { dx: -10 }, tuftL: { dx: 6 }, tuftR: { dx: 6 } }),
  look('look_center', { face: { dx: 0 }, pupilL: { dx: 0 }, pupilR: { dx: 0 }, tuftL: { dx: 0 }, tuftR: { dx: 0 } }),
  look('look_right', { face: { dx: 18 }, pupilL: { dx: 10 }, pupilR: { dx: 10 }, tuftL: { dx: -6 }, tuftR: { dx: -6 } }),
  look('look_up', { face: { dy: -10 }, pupilL: { dy: -10 }, pupilR: { dy: -10 } }),
  look('look_middle', { face: { dy: 0 }, pupilL: { dy: 0 }, pupilR: { dy: 0 } }),
  look('look_down', { face: { dy: 9 }, pupilL: { dy: 9 }, pupilR: { dy: 9 } }),
];
