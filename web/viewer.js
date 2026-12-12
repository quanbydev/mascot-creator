import { mountRive, inputsOf, autoResize, containTransform, store } from './lib/stage.js';
import { POSES, MOODS, INPUTS, SKINS } from '../src/character/index.js';
import { PALETTE, ARTBOARD } from '../src/character/rig.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#canvas');
const stage = $('#stage');
let r = null;
let inp = {};

const label = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

// Workout-app moments: each sets several inputs at once.
const MOMENTS = [
  { name: 'Hi! I’m Qee', hint: 'wave · happy', pose: 'wave', mood: 'happy' },
  { name: 'Welcome back', hint: 'idle · happy · says hi', pose: 'idle', mood: 'happy', trigger: 'hi' },
  { name: 'Let me check', hint: 'thinking · curious', pose: 'thinking', mood: 'curious' },
  { name: 'Your document', hint: 'holding document · happy', pose: 'document', mood: 'happy' },
  { name: 'Filling it in', hint: 'tablet · neutral', pose: 'tablet', mood: 'neutral' },
  { name: 'Verified!', hint: 'success · winking', pose: 'success', mood: 'winking' },
  { name: 'Sign here', hint: 'sign · confident', pose: 'sign', mood: 'confident' },
  { name: 'Notarized', hint: 'stamp · determined', pose: 'stamp', mood: 'determined' },
  { name: 'Reviewing', hint: 'read · neutral, glasses', pose: 'read', mood: 'neutral', glasses: true },
  { name: 'Step by step', hint: 'present left · happy', pose: 'presentLeft', mood: 'happy' },
  { name: 'Next up', hint: 'present right · confident', pose: 'presentRight', mood: 'confident' },
  { name: 'All done!', hint: 'celebrate · happy', pose: 'celebrate', mood: 'happy' },
  { name: 'You got this', hint: 'cheer · determined', pose: 'cheer', mood: 'determined' },
  { name: 'Nice work', hint: 'clap · happy', pose: 'clap', mood: 'happy' },
  { name: 'Thank you', hint: 'heart · happy', pose: 'heart', mood: 'happy' },
  { name: 'Hmm?', hint: 'curious · curious', pose: 'curious', mood: 'curious' },
  { name: 'Not sure', hint: 'shrug · surprised', pose: 'shrug', mood: 'surprised' },
  { name: 'Something’s missing', hint: 'idle · sad', pose: 'idle', mood: 'sad' },
  { name: 'Long day', hint: 'tired · tired', pose: 'tired', mood: 'tired' },
  { name: 'Session paused', hint: 'sleep · sleepy', pose: 'sleep', mood: 'sleepy' },
  { name: 'Whoa!', hint: 'idle · surprised · poke', pose: 'idle', mood: 'surprised', trigger: 'poke' },
  { name: 'Party', hint: 'dance · winking', pose: 'dance', mood: 'winking' },
];

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1400);
}

function set(name, value) {
  if (!inp[name]) return;
  inp[name].value = value;
  sync();
}
function fire(name) { inp[name]?.fire(); }

function sync() {
  if (!r) return;
  const pose = inp.pose.value, mood = inp.mood.value;
  document.querySelectorAll('#poses .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === pose)));
  document.querySelectorAll('#moods .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === mood)));
  document.querySelectorAll('#colors .color').forEach((b, i) => b.setAttribute('aria-pressed', String(i === inp.color.value)));
  $('#glasses').checked = inp.glasses.value;
  $('#headOnly').checked = inp.headOnly.value;
  $('#hoodie').checked = inp.hoodie.value;
  $('#readout').textContent = `pose ${pose} · ${POSES[pose]}   mood ${mood} · ${MOODS[mood]}`;
  store.set('qee.viewer', { pose, mood, color: inp.color.value, glasses: inp.glasses.value, headOnly: inp.headOnly.value, hoodie: inp.hoodie.value });
}

function buildControls() {
  $('#poses').append(...POSES.map((p, i) => chip(`<span class="n">${i}</span>${label(p)}`, () => { set('pose', i); markMoment(null); })));
  $('#moods').append(...MOODS.map((m, i) => chip(`<span class="n">${i}</span>${label(m)}`, () => { set('mood', i); markMoment(null); })));
  $('#moments').append(...MOMENTS.map((m) => {
    const b = document.createElement('button');
    b.className = 'moment'; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<b>${m.name}</b><span>${m.hint}</span>`;
    b.onclick = () => applyMoment(m, b);
    return b;
  }));
  $('#colors').append(...SKINS.map((c, i) => {
    const b = document.createElement('button');
    b.className = 'color'; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<i style="background:${c.body.startsWith('#') ? c.body : PALETTE[c.body]}"></i>${label(c.name)}`;
    b.onclick = () => set('color', i);
    return b;
  }));
  document.querySelectorAll('[data-trigger]').forEach((b) => (b.onclick = () => fire(b.dataset.trigger)));
  $('#glasses').onchange = (e) => set('glasses', e.target.checked);
  $('#headOnly').onchange = (e) => set('headOnly', e.target.checked);
  $('#hoodie').onchange = (e) => set('hoodie', e.target.checked);
  for (const axis of ['lookX', 'lookY']) {
    $(`#${axis}`).oninput = (e) => { $('#follow').checked = false; gaze[axis] = +e.target.value; target[axis] = +e.target.value; };
  }
  document.querySelectorAll('.swatch').forEach((s) => (s.onclick = () => {
    stage.dataset.bg = s.dataset.bg;
    document.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x === s)));
    store.set('qee.bg', s.dataset.bg);
  }));
  const bg = store.get('qee.bg');
  if (bg) document.querySelector(`.swatch[data-bg="${bg}"]`)?.click();

  $('#inputs').innerHTML = INPUTS.map((i) => `<tr><td>${i.name}</td><td>${i.type}</td><td>${i.description}</td></tr>`).join('');
  buildCode();
}

function chip(html, onclick) {
  const b = document.createElement('button');
  b.className = 'chip'; b.innerHTML = html; b.onclick = onclick; b.setAttribute('aria-pressed', 'false');
  return b;
}
function markMoment(el) { document.querySelectorAll('.moment').forEach((m) => m.setAttribute('aria-pressed', String(m === el))); }
function applyMoment(m, el) {
  set('pose', POSES.indexOf(m.pose));
  set('mood', MOODS.indexOf(m.mood));
  set('glasses', m.glasses ?? false);
  if (m.trigger) setTimeout(() => fire(m.trigger), 350);
  markMoment(el);
}

// ---- gaze: follow the pointer, ease back to center -------------------------
const gaze = { lookX: 0, lookY: 0 }, target = { lookX: 0, lookY: 0 };
stage.addEventListener('pointermove', (e) => {
  if (!$('#follow').checked) return;
  const rect = canvas.getBoundingClientRect();
  const { s, ox, oy } = containTransform(rect.width, rect.height, ARTBOARD.width, ARTBOARD.height);
  const headX = ox + 500 * s, headY = oy + (inp.headOnly?.value ? 520 : 430) * s;
  target.lookX = Math.max(-100, Math.min(100, ((e.clientX - rect.left - headX) / (220 * s)) * 100));
  target.lookY = Math.max(-100, Math.min(100, ((e.clientY - rect.top - headY) / (220 * s)) * 100));
});
stage.addEventListener('pointerleave', () => { if ($('#follow').checked) target.lookX = target.lookY = 0; });
canvas.addEventListener('click', () => fire('poke'));
(function tick() {
  if (r) {
    for (const k of ['lookX', 'lookY']) {
      gaze[k] += (target[k] - gaze[k]) * 0.12;
      if (inp[k]) inp[k].value = Math.round(gaze[k] * 10) / 10;
      $(`#${k}`).value = gaze[k]; $(`#${k}v`).textContent = Math.round(gaze[k]);
    }
  }
  requestAnimationFrame(tick);
})();

// ---- integration snippets ------------------------------------------------------
const SNIPPETS = {
  Web: `import { Rive } from '@rive-app/canvas';

const qee = new Rive({
  src: 'qee.riv',
  canvas: document.querySelector('canvas'),
  stateMachines: 'Qee',
  autoplay: true,
  onLoad: () => {
    qee.resizeDrawingSurfaceToCanvas();
    const input = Object.fromEntries(
      qee.stateMachineInputs('Qee').map((i) => [i.name, i]));
    input.pose.value = 5;      // success
    input.mood.value = 1;      // happy
    input.mood.value = 4;      // winking
    input.jump.fire();         // one-shot hop
  },
});`,
  React: `import { useRive, useStateMachineInput } from '@rive-app/react-canvas';

export function Qee({ pose = 0, mood = 0 }) {
  const { rive, RiveComponent } = useRive({
    src: '/qee.riv', stateMachines: 'Qee', autoplay: true,
  });
  const poseIn = useStateMachineInput(rive, 'Qee', 'pose');
  const moodIn = useStateMachineInput(rive, 'Qee', 'mood');
  const jump = useStateMachineInput(rive, 'Qee', 'jump');
  if (poseIn) poseIn.value = pose;
  if (moodIn) moodIn.value = mood;
  return <RiveComponent onClick={() => jump?.fire()} />;
}`,
  SwiftUI: `import RiveRuntime

struct QeeView: View {
  @StateObject var qee = RiveViewModel(fileName: "qee",
                                        stateMachineName: "Qee")
  var body: some View {
    qee.view()
      .onAppear {
        qee.setInput("pose", value: 3.0)   // document
        qee.setInput("mood", value: 2.0)   // determined
        qee.setInput("glasses", value: true)
      }
      .onTapGesture { qee.triggerInput("poke") }
  }
}`,
  Android: `// res/raw/qee.riv  +  <app.rive.runtime.kotlin.RiveAnimationView
//   app:riveResource="@raw/qee" app:riveStateMachine="Qee" />
qeeView.setNumberState("Qee", "pose", 12f)      // sleep
qeeView.setNumberState("Qee", "mood", 6f)       // sleepy
qeeView.setBooleanState("Qee", "glasses", true)
qeeView.fireState("Qee", "hi")`,
  Flutter: `RiveAnimation.asset(
  'assets/qee.riv',
  stateMachines: const ['Qee'],
  onInit: (artboard) {
    final c = StateMachineController.fromArtboard(artboard, 'Qee')!;
    artboard.addController(c);
    (c.findInput<double>('pose') as SMINumber).value = 2;  // thinking
    (c.findInput<bool>('jump') as SMITrigger).fire();
  },
)`,
};
function buildCode() {
  const tabs = $('#codeTabs');
  const show = (k) => {
    $('#code').textContent = SNIPPETS[k];
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.textContent === k)));
  };
  for (const k of Object.keys(SNIPPETS)) {
    const b = document.createElement('button');
    b.setAttribute('role', 'tab'); b.textContent = k; b.onclick = () => show(k);
    tabs.append(b);
  }
  show('Web');
}

// ---- boot ---------------------------------------------------------------------
buildControls();
try {
  r = await mountRive(canvas, '../dist/qee.riv', { stateMachine: 'Qee' });
  autoResize(canvas, () => r);
  inp = inputsOf(r);
  const saved = store.get('qee.viewer');
  if (saved) for (const [k, v] of Object.entries(saved)) if (inp[k]) inp[k].value = v;
  sync();
  setTimeout(() => fire('hi'), 600);
} catch (e) {
  $('#readout').textContent = 'Could not load dist/qee.riv — run `npm run build`';
  console.error(e);
}
