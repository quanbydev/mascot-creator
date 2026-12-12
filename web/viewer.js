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
  { name: 'Welcome back', hint: 'idle · happy · says hi', pose: 'idle', mood: 'happy', trigger: 'hi' },
  { name: 'Hello there', hint: 'wave · happy', pose: 'wave', mood: 'happy' },
  { name: 'Let me think', hint: 'thinking · neutral, glasses', pose: 'thinking', mood: 'neutral', glasses: true },
  { name: 'Hmm?', hint: 'curious · surprised', pose: 'curious', mood: 'surprised' },
  { name: 'Here’s how', hint: 'present left · happy, glasses', pose: 'presentLeft', mood: 'happy', glasses: true },
  { name: 'Your plan', hint: 'present right · happy', pose: 'presentRight', mood: 'happy' },
  { name: 'You did it!', hint: 'celebrate · happy', pose: 'celebrate', mood: 'happy' },
  { name: 'Let’s go', hint: 'cheer · determined', pose: 'cheer', mood: 'determined' },
  { name: 'Nice work', hint: 'clap · happy', pose: 'clap', mood: 'happy' },
  { name: 'Party time', hint: 'dance · happy', pose: 'dance', mood: 'happy' },
  { name: 'On my way', hint: 'flap · determined', pose: 'flap', mood: 'determined' },
  { name: 'Thank you', hint: 'heart · happy', pose: 'heart', mood: 'happy' },
  { name: 'Big hug', hint: 'hug · proud', pose: 'hug', mood: 'proud' },
  { name: 'Not sure', hint: 'shrug · surprised', pose: 'shrug', mood: 'surprised' },
  { name: 'Oops', hint: 'idle · sad', pose: 'idle', mood: 'sad' },
  { name: 'Long day', hint: 'tired · tired', pose: 'tired', mood: 'tired' },
  { name: 'Night night', hint: 'sleep · sleepy', pose: 'sleep', mood: 'sleepy' },
  { name: 'Whoa!', hint: 'idle · surprised · poke', pose: 'idle', mood: 'surprised', trigger: 'poke' },
  { name: 'Hop to it', hint: 'idle · happy · jump', pose: 'idle', mood: 'happy', trigger: 'jump' },
  { name: 'Smarty pants', hint: 'idle · proud, glasses', pose: 'idle', mood: 'proud', glasses: true },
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
  $('#readout').textContent = `pose ${pose} · ${POSES[pose]}   mood ${mood} · ${MOODS[mood]}`;
  store.set('hoot.viewer', { pose, mood, color: inp.color.value, glasses: inp.glasses.value, headOnly: inp.headOnly.value });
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
  for (const axis of ['lookX', 'lookY']) {
    $(`#${axis}`).oninput = (e) => { $('#follow').checked = false; gaze[axis] = +e.target.value; target[axis] = +e.target.value; };
  }
  document.querySelectorAll('.swatch').forEach((s) => (s.onclick = () => {
    stage.dataset.bg = s.dataset.bg;
    document.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x === s)));
    store.set('hoot.bg', s.dataset.bg);
  }));
  const bg = store.get('hoot.bg');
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
  const headX = ox + 500 * s, headY = oy + (inp.headOnly?.value ? 500 : 375) * s;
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

const hoot = new Rive({
  src: 'hoot.riv',
  canvas: document.querySelector('canvas'),
  stateMachines: 'Hoot',
  autoplay: true,
  onLoad: () => {
    hoot.resizeDrawingSurfaceToCanvas();
    const input = Object.fromEntries(
      hoot.stateMachineInputs('Hoot').map((i) => [i.name, i]));
    input.pose.value = 4;      // celebrate
    input.mood.value = 1;      // happy
    input.color.value = 1;     // snowy
    input.jump.fire();         // one-shot hop
  },
});`,
  React: `import { useRive, useStateMachineInput } from '@rive-app/react-canvas';

export function Hoot({ pose = 0, mood = 0 }) {
  const { rive, RiveComponent } = useRive({
    src: '/hoot.riv', stateMachines: 'Hoot', autoplay: true,
  });
  const poseIn = useStateMachineInput(rive, 'Hoot', 'pose');
  const moodIn = useStateMachineInput(rive, 'Hoot', 'mood');
  const jump = useStateMachineInput(rive, 'Hoot', 'jump');
  if (poseIn) poseIn.value = pose;
  if (moodIn) moodIn.value = mood;
  return <RiveComponent onClick={() => jump?.fire()} />;
}`,
  SwiftUI: `import RiveRuntime

struct HootView: View {
  @StateObject var hoot = RiveViewModel(fileName: "hoot",
                                        stateMachineName: "Hoot")
  var body: some View {
    hoot.view()
      .onAppear {
        hoot.setInput("pose", value: 2.0)   // flap
        hoot.setInput("mood", value: 2.0)   // determined
        hoot.setInput("glasses", value: true)
      }
      .onTapGesture { hoot.triggerInput("poke") }
  }
}`,
  Android: `// res/raw/hoot.riv  +  <app.rive.runtime.kotlin.RiveAnimationView
//   app:riveResource="@raw/hoot" app:riveStateMachine="Hoot" />
hootView.setNumberState("Hoot", "pose", 5f)       // sleep
hootView.setNumberState("Hoot", "mood", 6f)       // sleepy
hootView.setBooleanState("Hoot", "glasses", true)
hootView.fireState("Hoot", "hi")`,
  Flutter: `RiveAnimation.asset(
  'assets/hoot.riv',
  stateMachines: const ['Hoot'],
  onInit: (artboard) {
    final c = StateMachineController.fromArtboard(artboard, 'Hoot')!;
    artboard.addController(c);
    (c.findInput<double>('pose') as SMINumber).value = 3;  // thinking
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
  r = await mountRive(canvas, '../dist/hoot.riv', { stateMachine: 'Hoot' });
  autoResize(canvas, () => r);
  inp = inputsOf(r);
  const saved = store.get('hoot.viewer');
  if (saved) for (const [k, v] of Object.entries(saved)) if (inp[k]) inp[k].value = v;
  sync();
  setTimeout(() => fire('hi'), 600);
} catch (e) {
  $('#readout').textContent = 'Could not load dist/hoot.riv — run `npm run build`';
  console.error(e);
}
