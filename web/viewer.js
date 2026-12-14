// Mascot viewer: one page for every mascot. A list on the left (the built-in Qee plus any
// mascot added from a reference image), and the same controls for all of them on the right:
// moments, pose, mood, body colour, reactions, gear & view, gaze, code.
import Potrace from './vendor/potrace.js';
import { mountRive, inputsOf, autoResize, containTransform, store } from './lib/stage.js';
import { POSES as QEE_POSES, MOODS as QEE_MOODS, INPUTS as QEE_INPUTS, SKINS as QEE_SKINS } from '../src/character/index.js';
import { PALETTE as QEE_PALETTE } from '../src/character/rig.js';
import { setPotrace } from '../src/maker/trace.js';
import { analyze } from '../src/maker/analyze.js';
import { buildMascot } from '../src/maker/build.js';
import { compileModel } from '../src/riv/compile.js';
import { addBadge } from '../src/maker/badge.js';

setPotrace(Potrace);
const $ = (s) => document.querySelector(s);
const canvas = $('#canvas'), stage = $('#stage');
const label = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let r = null, inp = {}, cur = null;      // cur: the selected mascot record
const mascots = [];                       // { id, name, sm, file, riv (Uint8Array | url), meta, builtin, thumb, moments }

// ---- moments ---------------------------------------------------------------------
// Every mascot gets these defaults (only those whose pose and mood it has). Qee has its own set.
const DEFAULT_MOMENTS = [
  { name: 'Hello!', pose: 'wave', mood: 'happy' },
  { name: 'Welcome back', pose: 'idle', mood: 'happy', trigger: 'hi' },
  { name: 'Let me think', pose: 'thinking', mood: 'curious' },
  { name: 'Here you go', pose: 'showItem', mood: 'happy' },
  { name: 'Look here', pose: 'presentLeft', mood: 'happy' },
  { name: 'Next up', pose: 'presentRight', mood: 'confident' },
  { name: 'All done!', pose: 'celebrate', mood: 'happy' },
  { name: 'You got this', pose: 'cheer', mood: 'determined' },
  { name: 'Nice work', pose: 'clap', mood: 'happy' },
  { name: 'Thank you', pose: 'heart', mood: 'happy' },
  { name: 'Hmm?', pose: 'curious', mood: 'curious' },
  { name: 'Not sure', pose: 'shrug', mood: 'surprised' },
  { name: 'Something’s wrong', pose: 'idle', mood: 'sad' },
  { name: 'Long day', pose: 'tired', mood: 'tired' },
  { name: 'Paused', pose: 'sleep', mood: 'sleepy' },
  { name: 'Whoa!', pose: 'idle', mood: 'surprised', trigger: 'poke' },
  { name: 'Party', pose: 'dance', mood: 'winking' },
];
const QEE_MOMENTS = [
  { name: 'Hi! I’m Qee', pose: 'wave', mood: 'happy' },
  { name: 'Welcome back', pose: 'idle', mood: 'happy', trigger: 'hi' },
  { name: 'Let me check', pose: 'thinking', mood: 'curious' },
  { name: 'Your document', pose: 'document', mood: 'happy' },
  { name: 'Filling it in', pose: 'tablet', mood: 'neutral' },
  { name: 'Verified!', pose: 'success', mood: 'winking' },
  { name: 'Sign here', pose: 'sign', mood: 'confident' },
  { name: 'Notarized', pose: 'stamp', mood: 'determined' },
  { name: 'Reviewing', pose: 'read', mood: 'neutral', glasses: true },
  { name: 'Step by step', pose: 'presentLeft', mood: 'happy' },
  { name: 'Next up', pose: 'presentRight', mood: 'confident' },
  { name: 'All done!', pose: 'celebrate', mood: 'happy' },
  { name: 'You got this', pose: 'cheer', mood: 'determined' },
  { name: 'Nice work', pose: 'clap', mood: 'happy' },
  { name: 'Thank you', pose: 'heart', mood: 'happy' },
  { name: 'Hmm?', pose: 'curious', mood: 'curious' },
  { name: 'Not sure', pose: 'shrug', mood: 'surprised' },
  { name: 'Something’s missing', pose: 'idle', mood: 'sad' },
  { name: 'Long day', pose: 'tired', mood: 'tired' },
  { name: 'Session paused', pose: 'sleep', mood: 'sleepy' },
  { name: 'Whoa!', pose: 'idle', mood: 'surprised', trigger: 'poke' },
  { name: 'Party', pose: 'dance', mood: 'winking' },
];
const momentsFor = (m) => (m.moments || DEFAULT_MOMENTS).filter((x) => m.meta.poses.includes(x.pose) && m.meta.moods.includes(x.mood));

// ---- storage: added mascots live in this browser (IndexedDB) -------------------------
const DB = new Promise((ok) => {
  try {
    const q = indexedDB.open('mascots', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('mascots', { keyPath: 'id' });
    q.onsuccess = () => ok(q.result); q.onerror = () => ok(null);
  } catch { ok(null); }
});
const tx = async (mode, fn) => { const db = await DB; if (!db) return null; return new Promise((ok) => { const t = db.transaction('mascots', mode), q = fn(t.objectStore('mascots')); t.oncomplete = () => ok(q?.result ?? null); t.onerror = () => ok(null); }); };
const saveMascot = (m) => tx('readwrite', (s) => s.put({ id: m.id, name: m.name, sm: m.sm, file: m.file, riv: m.riv, meta: m.meta, thumb: m.thumb, added: m.added, base: m.base, badgeUrl: m.badgeUrl }));
const dropMascot = (id) => tx('readwrite', (s) => s.delete(id));
const loadMascots = () => tx('readonly', (s) => s.getAll());

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); }

// ---- controls (rebuilt for whichever mascot is selected) ---------------------------------
function set(name, value) { if (!inp[name]) return; inp[name].value = value; sync(); }
function fire(name) { inp[name]?.fire(); }
function chip(html, onclick) { const b = document.createElement('button'); b.className = 'chip'; b.innerHTML = html; b.onclick = onclick; b.setAttribute('aria-pressed', 'false'); return b; }
function markMoment(el) { document.querySelectorAll('.moment').forEach((m) => m.setAttribute('aria-pressed', String(m === el))); }
const bools = () => cur.meta.inputs.filter((i) => i.type === 'bool');

function sync() {
  if (!r || !cur) return;
  const m = cur.meta, pose = inp.pose.value, mood = inp.mood.value;
  document.querySelectorAll('#poses .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === pose)));
  document.querySelectorAll('#moods .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === mood)));
  document.querySelectorAll('#colors .color').forEach((b, i) => b.setAttribute('aria-pressed', String(i === inp.color?.value)));
  for (const t of bools()) { const el = document.getElementById(`tg-${t.name}`); if (el && inp[t.name]) el.checked = inp[t.name].value; }
  $('#readout').textContent = `${cur.name} · pose ${pose} ${m.poses[pose]} · mood ${mood} ${m.moods[mood]}`;
  const state = { pose, mood, color: inp.color?.value ?? 0 }; for (const t of bools()) if (inp[t.name]) state[t.name] = inp[t.name].value;
  store.set(`mascot.state.${cur.id}`, state);
}

function buildControls() {
  const m = cur.meta;
  $('#moments').replaceChildren(...momentsFor(cur).map((x) => {
    const b = document.createElement('button'); b.className = 'moment'; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<b>${esc(x.name)}</b><span>${label(x.pose).toLowerCase()} · ${x.mood}${x.trigger ? ' · ' + x.trigger : ''}</span>`;
    b.onclick = () => { set('pose', m.poses.indexOf(x.pose)); set('mood', m.moods.indexOf(x.mood)); if (inp.glasses && x.glasses !== undefined) set('glasses', x.glasses); if (x.trigger) setTimeout(() => fire(x.trigger), 350); markMoment(b); };
    return b;
  }));
  $('#poses').replaceChildren(...m.poses.map((p, i) => chip(`<span class="n">${i}</span>${label(p)}`, () => { set('pose', i); markMoment(null); })));
  $('#moods').replaceChildren(...m.moods.map((p, i) => chip(`<span class="n">${i}</span>${label(p)}`, () => { set('mood', i); markMoment(null); })));
  $('#colors').replaceChildren(...m.skins.map((name, i) => {
    const b = document.createElement('button'); b.className = 'color'; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<i style="background:${m.swatches?.[i] || '#bbb'}"></i>${label(name)}`; b.onclick = () => set('color', i); return b;
  }));
  $('#toggles').replaceChildren(...bools().map((t) => {
    const l = document.createElement('label'); l.className = 'toggle';
    l.innerHTML = `<span>${esc(label(t.name))} <span class="muted">(<code>${esc(t.name)}</code>)</span></span><input type="checkbox" id="tg-${esc(t.name)}" />`;
    l.querySelector('input').onchange = (e) => { set(t.name, e.target.checked); if (t.name === 'outline' && e.target.checked) setBg('dark'); };
    return l;
  }));
  $('#inputs').innerHTML = m.inputs.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.type}</td><td>${esc(i.description || '')}</td></tr>`).join('');
  $('#smName').textContent = cur.sm;
  buildCode();
  showBadgeSection();
}

// ---- stage: background, gaze, poke ---------------------------------------------------
function setBg(bg) { stage.dataset.bg = bg; document.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.bg === bg))); store.set('mascot.bg', bg); }
document.querySelectorAll('.swatch').forEach((s) => (s.onclick = () => setBg(s.dataset.bg)));
if (store.get('mascot.bg')) setBg(store.get('mascot.bg'));
document.querySelectorAll('[data-trigger]').forEach((b) => (b.onclick = () => fire(b.dataset.trigger)));
const gaze = { lookX: 0, lookY: 0 }, target = { lookX: 0, lookY: 0 };
for (const axis of ['lookX', 'lookY']) $(`#${axis}`).oninput = (e) => { $('#follow').checked = false; gaze[axis] = +e.target.value; target[axis] = +e.target.value; };
stage.addEventListener('pointermove', (e) => {
  if (!$('#follow').checked || !cur) return;
  const rect = canvas.getBoundingClientRect(), { s, ox, oy } = containTransform(rect.width, rect.height, 1000, 1000);
  const headX = ox + 500 * s, headY = oy + (inp.headOnly?.value ? 510 : cur.builtin ? 430 : 380) * s;
  target.lookX = Math.max(-100, Math.min(100, ((e.clientX - rect.left - headX) / (220 * s)) * 100));
  target.lookY = Math.max(-100, Math.min(100, ((e.clientY - rect.top - headY) / (220 * s)) * 100));
});
stage.addEventListener('pointerleave', () => { if ($('#follow').checked) target.lookX = target.lookY = 0; });
canvas.addEventListener('click', () => fire('poke'));
(function tick() {
  if (r) for (const k of ['lookX', 'lookY']) { gaze[k] += (target[k] - gaze[k]) * 0.12; if (inp[k]) inp[k].value = Math.round(gaze[k] * 10) / 10; $(`#${k}`).value = gaze[k]; $(`#${k}v`).textContent = Math.round(gaze[k]); }
  requestAnimationFrame(tick);
})();
autoResize(canvas, () => r);

// ---- code snippets, written for the selected mascot -------------------------------------
function snippets() {
  const f = cur.file, sm = cur.sm, v = f.replace(/[^a-z0-9]/gi, '') || 'mascot', m = cur.meta;
  const p = Math.min(1, m.poses.length - 1), md = Math.min(1, m.moods.length - 1), b = bools().find((t) => !['outline', 'headOnly'].includes(t.name))?.name || 'headOnly';
  return {
    Web: `import { Rive } from '@rive-app/canvas';\n\nconst ${v} = new Rive({\n  src: '${f}.riv',\n  canvas: document.querySelector('canvas'),\n  stateMachines: '${sm}',\n  autoplay: true,\n  onLoad: () => {\n    ${v}.resizeDrawingSurfaceToCanvas();\n    const input = Object.fromEntries(\n      ${v}.stateMachineInputs('${sm}').map((i) => [i.name, i]));\n    input.pose.value = ${p};      // ${m.poses[p]}\n    input.mood.value = ${md};      // ${m.moods[md]}\n    input.jump.fire();         // one-shot hop\n  },\n});`,
    React: `import { useRive, useStateMachineInput } from '@rive-app/react-canvas';\n\nexport function Mascot({ pose = 0, mood = 0 }) {\n  const { rive, RiveComponent } = useRive({\n    src: '/${f}.riv', stateMachines: '${sm}', autoplay: true,\n  });\n  const poseIn = useStateMachineInput(rive, '${sm}', 'pose');\n  const moodIn = useStateMachineInput(rive, '${sm}', 'mood');\n  const jump = useStateMachineInput(rive, '${sm}', 'jump');\n  if (poseIn) poseIn.value = pose;\n  if (moodIn) moodIn.value = mood;\n  return <RiveComponent onClick={() => jump?.fire()} />;\n}`,
    SwiftUI: `import RiveRuntime\n\nstruct MascotView: View {\n  @StateObject var mascot = RiveViewModel(fileName: "${f}",\n                                           stateMachineName: "${sm}")\n  var body: some View {\n    mascot.view()\n      .onAppear {\n        mascot.setInput("pose", value: ${p}.0)   // ${m.poses[p]}\n        mascot.setInput("mood", value: ${md}.0)   // ${m.moods[md]}\n        mascot.setInput("${b}", value: true)\n      }\n      .onTapGesture { mascot.triggerInput("poke") }\n  }\n}`,
    Android: `// res/raw/${f}.riv  +  <app.rive.runtime.kotlin.RiveAnimationView\n//   app:riveResource="@raw/${f}" app:riveStateMachine="${sm}" />\nview.setNumberState("${sm}", "pose", ${p}f)      // ${m.poses[p]}\nview.setNumberState("${sm}", "mood", ${md}f)      // ${m.moods[md]}\nview.setBooleanState("${sm}", "${b}", true)\nview.fireState("${sm}", "hi")`,
    Flutter: `RiveAnimation.asset(\n  'assets/${f}.riv',\n  stateMachines: const ['${sm}'],\n  onInit: (artboard) {\n    final c = StateMachineController.fromArtboard(artboard, '${sm}')!;\n    artboard.addController(c);\n    (c.findInput<double>('pose') as SMINumber).value = ${p};  // ${m.poses[p]}\n    (c.findInput<bool>('jump') as SMITrigger).fire();\n  },\n)`,
  };
}
let codeTab = 'Web';
function buildCode() {
  const S = snippets(), tabs = $('#codeTabs');
  const show = (k) => { codeTab = k; $('#code').textContent = S[k]; tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.textContent === k))); };
  tabs.replaceChildren(...Object.keys(S).map((k) => { const b = document.createElement('button'); b.setAttribute('role', 'tab'); b.textContent = k; b.onclick = () => show(k); return b; }));
  show(codeTab);
}

// ---- the mascot list ------------------------------------------------------------------------
function renderList() {
  $('#count').textContent = `${mascots.length}`;
  $('#mlist').replaceChildren(...mascots.map((m) => {
    const b = document.createElement('div'); b.className = 'mitem'; b.setAttribute('role', 'button'); b.tabIndex = 0; b.setAttribute('aria-current', String(m === cur));
    b.innerHTML = `${m.thumb ? `<img src="${m.thumb}" alt="" />` : '<span class="ph"></span>'}<div><b>${esc(m.name)}</b><span>${m.builtin ? 'built in' : `${m.meta.poses.length} poses · ${m.meta.moods.length} moods`}</span></div>${m.builtin ? '' : '<button class="x" title="Remove this mascot" aria-label="Remove">×</button>'}`;
    b.onclick = (e) => { if (e.target.classList.contains('x')) return remove(m); select(m); };
    b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(m); } };
    return b;
  }));
}
async function remove(m) {
  mascots.splice(mascots.indexOf(m), 1); await dropMascot(m.id); store.del(`mascot.state.${m.id}`);
  toast(`Removed ${m.name}`);
  if (cur === m) await select(mascots[0]); else renderList();
}
async function select(m) {
  cur = m; store.set('mascot.current', m.id); renderList();
  if (r) { try { r.cleanup(); } catch { /* ignore */ } r = null; }
  $('#readout').textContent = `loading ${m.name}…`;
  try {
    r = await mountRive(canvas, m.riv, { stateMachine: m.sm });
    inp = inputsOf(r, m.sm);
    buildControls();
    const saved = store.get(`mascot.state.${m.id}`);
    if (saved) for (const [k, v] of Object.entries(saved)) if (inp[k] && typeof inp[k].value === typeof v) inp[k].value = Math.max(0, v);
    sync();
    $('#tag').textContent = `${m.name} · state machine ${m.sm}`;
    const dl = $('#dlRiv'); dl.download = `${m.file}.riv`;
    dl.href = typeof m.riv === 'string' ? m.riv : URL.createObjectURL(new Blob([m.riv], { type: 'application/octet-stream' }));
    setTimeout(() => fire('hi'), 500);
    if (!m.thumb) setTimeout(() => thumb(m), 1600);
  } catch (e) { console.error(e); $('#readout').textContent = `Could not load ${m.name}`; }
}
function thumb(m) {
  if (cur !== m || !r) return;
  try {
    const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d');
    const s = Math.min(canvas.width, canvas.height); g.drawImage(canvas, (canvas.width - s) / 2, (canvas.height - s) / 2, s, s, 0, 0, 96, 96);
    m.thumb = c.toDataURL('image/png'); if (!m.builtin) saveMascot(m); else store.set(`mascot.thumb.${m.id}`, m.thumb);
    renderList();
  } catch { /* a thumbnail is optional */ }
}

// ---- the badge of the selected mascot: add, change or remove at any time ----------------------
const badgeMsg = (t, kind = '') => { const el = $('#badgeMsg'); el.textContent = t; el.className = 'progress ' + kind; };
function showBadgeSection() {
  const sec = $('#badgeSec'); sec.classList.toggle('hidden', !!cur.builtin);
  if (cur.builtin) return;
  const has = !!cur.badgeUrl; $('#badgeNow').classList.toggle('hidden', !has); if (has) $('#badgeNow').src = cur.badgeUrl;
  $('#setBadge').textContent = has ? 'Change badge image' : 'Add badge image'; $('#rmBadge').classList.toggle('hidden', !has);
  badgeMsg(cur.base ? '' : 'This mascot was added before badges were supported. Remove it and add it again to give it a badge.');
  $('#setBadge').disabled = !cur.base;
}
async function rebuildWithBadge(m, b) {
  const state = { ...(store.get(`mascot.state.${m.id}`) || {}) };
  let model = m.base;
  if (b) model = addBadge(structuredClone(m.base), b).model;
  m.riv = compileModel(model); m.badgeUrl = b ? b.url : null; m.thumb = null;
  await saveMascot(m); store.set(`mascot.state.${m.id}`, state);
  await select(m);
}
$('#setBadge').onclick = () => $('#badgeFile2').click();
$('#badgeFile2').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !cur?.base) return;
  badgeMsg('Adding the badge…');
  try { await rebuildWithBadge(cur, await prepBadge(f)); badgeMsg('Badge added. It is in the .riv download too.'); toast('Badge added'); }
  catch (err) { console.error(err); badgeMsg(err.message || String(err), 'bad'); }
};
$('#rmBadge').onclick = async () => { if (!cur?.base) return; await rebuildWithBadge(cur, null); badgeMsg('Badge removed.'); };

// ---- adding a mascot from a reference image ----------------------------------------------------
const addMsg = (t, kind = '') => { const el = $('#addMsg'); el.textContent = t; el.className = 'msg ' + kind; };
$('#add').onclick = () => { $('#addbox').classList.remove('hidden'); $('#add').classList.add('hidden'); $('#newName').focus(); };
$('#cancelAdd').onclick = () => { $('#addbox').classList.add('hidden'); $('#add').classList.remove('hidden'); pending = null; };
$('#pick').onclick = () => $('#file').click();
$('#file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) addFrom(f); };
let pending = null;
// optional badge image (a logo or seal), placed on the round badge drawn on the body
let badge = null;   // { bytes, width, height, url }
$('#pickBadge').onclick = () => $('#badgeFile').click();
$('#badgeFile').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { badge = await prepBadge(f); showBadge(f.name); } };
function showBadge(name) { $('#badgeName').innerHTML = badge ? `<img src="${badge.url}" alt="" /> ${esc(name)} <button class="x" id="clearBadge" title="Remove the badge image">×</button>` : ''; const c = document.getElementById('clearBadge'); if (c) c.onclick = () => { badge = null; showBadge(''); }; }
/** Cut the image to a clean circle around its content (white or transparent surround removed), as a PNG. */
async function prepBadge(file) {
  const url = URL.createObjectURL(file), img = new Image();
  await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Could not read the badge image.')); img.src = url; });
  const c0 = document.createElement('canvas'); c0.width = img.naturalWidth; c0.height = img.naturalHeight;
  const g0 = c0.getContext('2d'); g0.drawImage(img, 0, 0); URL.revokeObjectURL(url);
  // the badge is the largest connected non-white area (ignores stray lines or text around it)
  const k = Math.min(1, 240 / Math.max(c0.width, c0.height)), sw = Math.max(1, Math.round(c0.width * k)), sh = Math.max(1, Math.round(c0.height * k));
  const cs = document.createElement('canvas'); cs.width = sw; cs.height = sh; const gs = cs.getContext('2d'); gs.drawImage(c0, 0, 0, sw, sh);
  const d = gs.getImageData(0, 0, sw, sh).data, on = new Uint8Array(sw * sh), lab = new Int32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) on[i] = d[i * 4 + 3] > 40 && (d[i * 4] < 230 || d[i * 4 + 1] < 230 || d[i * 4 + 2] < 230) ? 1 : 0;
  let best = null;
  for (let i = 0, n = 0; i < sw * sh; i++) if (on[i] && !lab[i]) {
    n++; const st = [i]; lab[i] = n; let area = 0, bx0 = sw, by0 = sh, bx1 = 0, by1 = 0;
    while (st.length) { const j = st.pop(), x = j % sw, y = (j / sw) | 0; area++; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      for (const q of [j - 1, j + 1, j - sw, j + sw]) if (q >= 0 && q < sw * sh && on[q] && !lab[q] && Math.abs((q % sw) - x) <= 1) { lab[q] = n; st.push(q); } }
    if (!best || area > best.area) best = { area, bx0, by0, bx1, by1 };
  }
  let x0 = 0, y0 = 0, x1 = c0.width - 1, y1 = c0.height - 1;
  if (best) { x0 = best.bx0 / k; y0 = best.by0 / k; x1 = (best.bx1 + 1) / k; y1 = (best.by1 + 1) / k; }
  const side = Math.max(x1 - x0, y1 - y0) + 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, S = Math.min(640, Math.max(256, side));
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2); g.clip();
  g.drawImage(c0, cx - side / 2, cy - side / 2, side, side, 0, 0, S, S);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: S, height: S, url: c.toDataURL('image/png') };
}
$('#consent').onchange = (e) => { if (e.target.checked && pending) { const f = pending; pending = null; addFrom(f); } };
stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('over'); });
stage.addEventListener('dragleave', () => stage.classList.remove('over'));
stage.addEventListener('drop', (e) => { e.preventDefault(); stage.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) { $('#add').click(); addFrom(f); } });
const EXAMPLES = [['cicc', 'CICC Bot', 'cicc-seal.png', { blush: false }], ['resi', 'Resi'], ['miko', 'Miko'], ['bruno', 'Bruno'], ['kalabaw', 'Kalabaw'], ['bit', 'Bit'], ['tarsi', 'Tarsi']];
$('#examples').replaceChildren(...EXAMPLES.map(([id, name, seal, opts]) => { const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = `Try ${name}`; b.onclick = async () => { addMsg(`Loading the ${name} example…`); const blob = await (await fetch(`./format/example-${id}.png`)).blob(); if (seal) { const sb = await (await fetch(`./format/${seal}`)).blob(); badge = await prepBadge(new File([sb], seal, { type: sb.type })); showBadge(seal); } $('#newName').value = name.replace(/[^A-Za-z0-9 ]/g, ''); addFrom(new File([blob], `${id}.png`, { type: blob.type }), true, opts); }; return b; }));

async function readImage(file) {
  const url = URL.createObjectURL(file), img = new Image();
  await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Could not read that image.')); img.src = url; });
  const s = Math.min(1, 4000 / img.naturalWidth), c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  return g.getImageData(0, 0, c.width, c.height);
}
async function addFrom(file, ours = false, opts = {}) {
  if (!ours && !$('#consent').checked) { pending = file; addMsg(`Got "${file.name}". Tick the box above to build it.`, 'need'); $('#consent').focus(); return; }
  const name = ($('#newName').value.trim() || file.name.replace(/\.[^.]+$/, '')).replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 24) || 'Mascot';
  addMsg('Reading the image…'); await new Promise((ok) => setTimeout(ok, 30));
  try {
    const t0 = performance.now(), an = analyze(await readImage(file), { onProgress: (m) => addMsg(m + '…') });
    if (an.report.errors.length) { addMsg(an.report.errors[0], 'bad'); return; }
    addMsg('Rigging and animating…'); await new Promise((ok) => setTimeout(ok, 30));
    const base = buildMascot(an, { name, autoBlush: opts.blush !== false }); let model = base, note = '', badgeUrl = null;
    if (badge) { try { model = addBadge(structuredClone(base), badge).model; note = ' with its badge image'; badgeUrl = badge.url; } catch (e) { note = `. ${e.message}`; } }
    const riv = compileModel(model);
    const m = { id: `m${Date.now().toString(36)}`, name, sm: name, file: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), riv, meta: model.meta, added: Date.now(), base, badgeUrl };
    mascots.push(m); await saveMascot(m);
    addMsg(`${name} added${note} in ${((performance.now() - t0) / 1000).toFixed(1)} s${an.report.warnings.length ? '. Note: ' + an.report.warnings[0] : '.'}`);
    badge = null; showBadge('');
    $('#newName').value = ''; toast(`${name} added`);
    $('#addbox').classList.add('hidden'); $('#add').classList.remove('hidden'); addMsg('One image in the mascot format (5 × 3 cells). You can also drop it on the stage.');
    await select(m);
  } catch (err) { console.error(err); addMsg('Something went wrong: ' + (err?.message || err), 'bad'); }
}

// ---- boot -------------------------------------------------------------------------------------
mascots.push({
  id: 'qee', name: 'Qee', sm: 'Qee', file: 'qee', riv: '../dist/qee.riv', builtin: true, moments: QEE_MOMENTS, thumb: store.get('mascot.thumb.qee'),
  meta: { poses: QEE_POSES, moods: QEE_MOODS, skins: QEE_SKINS.map((c) => c.name), swatches: QEE_SKINS.map((c) => (c.body.startsWith('#') ? c.body : QEE_PALETTE[c.body])), inputs: QEE_INPUTS },
});
for (const m of ((await loadMascots()) || []).sort((a, b) => (a.added || 0) - (b.added || 0))) mascots.push(m);
await select(mascots.find((m) => m.id === store.get('mascot.current')) || mascots[0]);
window.__viewerReady = true;
