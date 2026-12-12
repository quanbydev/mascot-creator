// Mascot Maker page: upload a parts sheet in the mascot format, build the rig,
// animations and state machine in the browser, preview it live, download .riv.
import Potrace from './vendor/potrace.js';
import { setPotrace } from '../src/maker/trace.js';
import { analyze } from '../src/maker/analyze.js';
import { buildMascot } from '../src/maker/build.js';
import { SLOTS } from '../src/maker/format.js';
import { compileModel } from '../src/riv/compile.js';
import { modelToSvg } from '../src/riv/svg.js';
import { mountRive, inputsOf, containTransform, autoResize } from './lib/stage.js';

setPotrace(Potrace);
autoResize(document.querySelector('#canvas'), () => r);
const $ = (s) => document.querySelector(s);
const stage = $('#stage'), canvas = $('#canvas');
let r = null, inp = {}, model = null, smName = 'Mascot';
const label = (s) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const status = $('#status');
const progress = (t, kind = '') => {
  $('#progress').textContent = t; $('#progress').className = 'progress ' + kind;
  status.textContent = t; status.className = 'status ' + kind; status.hidden = !t;
};
window.__makerReady = true;

// ---- choosing a file ------------------------------------------------------------
const pick = () => $('#file').click();
$('#pick').onclick = pick;
$('#file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) start(f); };
let pending = null;
$('#consent').onchange = (e) => { if (e.target.checked && pending) { const f = pending; pending = null; start(f); } };
const drop = $('#drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) start(f); });
stage.addEventListener('dragover', (e) => e.preventDefault());
stage.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) start(f); });

async function readFile(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Could not read that image.')); img.src = url; });
  // cap the size so big uploads stay fast (cells of ~800 px are plenty)
  const s = Math.min(1, 4000 / img.naturalWidth);
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return g.getImageData(0, 0, c.width, c.height);
}

async function start(file, own = false) {
  if (!own && !$('#consent').checked) {
    pending = file;
    progress(`Got "${file.name}". Tick "I own this character" on the right to build it.`, 'need');
    $('.consent').classList.add('flash'); setTimeout(() => $('.consent').classList.remove('flash'), 1600);
    $('#consent').focus(); return;
  }
  smName = ($('#name').value.trim() || file.name.replace(/\.[^.]+$/, '')).replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 24) || 'Mascot';
  $('#report').innerHTML = ''; progress('Reading the image…');
  await new Promise((ok) => setTimeout(ok, 30));
  try {
    const img = await readFile(file);
    const t0 = performance.now();
    const an = analyze(img, { onProgress: (m) => progress(m + '…') });
    showReport(an);
    if (an.report.errors.length) { progress(an.report.errors[0] + ' See the format rules.', 'bad'); return; }
    progress('Rigging and animating…');
    await new Promise((ok) => setTimeout(ok, 30));
    model = buildMascot(an, { name: smName, autoBlush: document.body.dataset.blush !== 'off' });
    const bytes = compileModel(model);
    await show(bytes);
    progress(`Built in ${((performance.now() - t0) / 1000).toFixed(1)} s · ${(bytes.length / 1024).toFixed(0)} KB`, 'good');
    setTimeout(() => { status.hidden = true; }, 2500);
    offerDownloads(bytes);
  } catch (err) {
    console.error(err);
    progress('Something went wrong: ' + (err?.message || err), 'bad');
  }
}

function showReport(an) {
  const rep = an.report, html = [];
  for (const e of rep.errors) html.push(`<div class="err">✕ ${esc(e)}</div>`);
  for (const w of rep.warnings) html.push(`<div class="warn">! ${esc(w)}</div>`);
  if (an.parts?.head) {
    const f = an.parts.head.face;
    html.push(`<div class="ok">✓ Face: ${f.eyes.length === 2 ? 'two eyes' : 'default eyes'}${f.brows.length ? `, ${f.brows.length} brows` : ''}${f.mouth ? ', mouth' : ''}${f.cheeks.length ? `, ${f.cheeks.length} cheeks` : ''}</div>`);
  }
  $('#report').innerHTML = html.join('');
  $('#slots').innerHTML = SLOTS.map((s) => `<span class="${rep.found?.includes(s.id) ? 'on' : ''} ${s.required ? 'req' : ''}" title="${esc(s.label)}">${esc(label(s.id).replace(/ ([LR])$/, ' $1'))}</span>`).join('');
}

// ---- live preview -----------------------------------------------------------------
async function show(bytes) {
  if (r) { try { r.cleanup(); } catch { /* ignore */ } r = null; }
  r = await mountRive(canvas, bytes, { stateMachine: smName });
  inp = inputsOf(r, smName);
  stage.classList.add('ready');
  buildControls();
}
function chip(html, onclick) { const b = document.createElement('button'); b.className = 'chip'; b.innerHTML = html; b.onclick = onclick; b.setAttribute('aria-pressed', 'false'); return b; }
function sync() {
  const pose = inp.pose.value, mood = inp.mood.value;
  document.querySelectorAll('#poses .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === pose)));
  document.querySelectorAll('#moods .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === mood)));
  document.querySelectorAll('#colors .chip').forEach((b, i) => b.setAttribute('aria-pressed', String(i === inp.color.value)));
  $('#readout').textContent = `${smName} · pose ${pose} ${model.meta.poses[pose]} · mood ${mood} ${model.meta.moods[mood]}`;
}
function buildControls() {
  const m = model.meta;
  $('#controls').classList.remove('hidden'); $('#smname').innerHTML = `state machine <code>${esc(smName)}</code>`;
  $('#poses').replaceChildren(...m.poses.map((p, i) => chip(`<span class="n">${i}</span>${label(p)}`, () => { inp.pose.value = i; sync(); })));
  $('#moods').replaceChildren(...m.moods.map((p, i) => chip(`<span class="n">${i}</span>${label(p)}`, () => { inp.mood.value = i; sync(); })));
  $('#colors').replaceChildren(...m.skins.map((p, i) => chip(label(p), () => { inp.color.value = i; sync(); })));
  const toggles = m.inputs.filter((i) => i.type === 'bool');
  $('#toggles').replaceChildren(...toggles.map((t) => {
    const l = document.createElement('label'); l.className = 'toggle';
    l.innerHTML = `<span>${esc(label(t.name))} <span class="muted">(<code>${esc(t.name)}</code>)</span></span><input type="checkbox" ${t.value ? 'checked' : ''} />`;
    l.querySelector('input').onchange = (e) => { inp[t.name].value = e.target.checked; if (t.name === 'outline' && e.target.checked) setBg('dark'); };
    return l;
  }));
  document.querySelectorAll('[data-trigger]').forEach((b) => (b.onclick = () => inp[b.dataset.trigger]?.fire()));
  $('#inputs').innerHTML = m.inputs.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.type}</td><td>${esc(i.description)}</td></tr>`).join('');
  sync();
}
function offerDownloads(bytes) {
  const base = smName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const link = (el, data, type, fname) => { el.href = URL.createObjectURL(new Blob([data], { type })); el.download = fname; };
  link($('#dlRiv'), bytes, 'application/octet-stream', `${base}.riv`); link($('#dlRiv2'), bytes, 'application/octet-stream', `${base}.riv`);
  link($('#dlJson'), JSON.stringify(model), 'application/json', `${base}.model.json`);
  link($('#dlSvg'), modelToSvg({ ...model, shapes: model.shapes.filter((s) => !s.id.endsWith('Outline')) }), 'image/svg+xml', `${base}.svg`);
  $('#dlRiv').classList.remove('hidden'); $('#downloads').classList.remove('hidden');
}

// background + gaze
function setBg(bg) { stage.dataset.bg = bg; document.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.bg === bg))); }
document.querySelectorAll('.swatch').forEach((s) => (s.onclick = () => setBg(s.dataset.bg)));
const gaze = { lookX: 0, lookY: 0 }, target = { lookX: 0, lookY: 0 };
stage.addEventListener('pointermove', (e) => {
  if (!r || !$('#follow').checked) return;
  const rect = canvas.getBoundingClientRect(), { s, ox, oy } = containTransform(rect.width, rect.height, 1000, 1000);
  const hx = ox + 500 * s, hy = oy + (inp.headOnly?.value ? 500 : 380) * s;
  target.lookX = Math.max(-100, Math.min(100, ((e.clientX - rect.left - hx) / (220 * s)) * 100));
  target.lookY = Math.max(-100, Math.min(100, ((e.clientY - rect.top - hy) / (220 * s)) * 100));
});
stage.addEventListener('pointerleave', () => { target.lookX = target.lookY = 0; });
canvas.addEventListener('click', () => r && inp.poke?.fire());
(function tick() {
  if (r) for (const k of ['lookX', 'lookY']) { gaze[k] += (target[k] - gaze[k]) * 0.12; if (inp[k]) inp[k].value = Math.round(gaze[k] * 10) / 10; }
  requestAnimationFrame(tick);
})();

// A page can ask for one of our own example sheets to be built on open (data-autoload on <body>).
const auto = document.body.dataset.autoload;
if (auto) {
  $('#name').value = document.body.dataset.name || '';
  fetch(auto).then((res) => res.blob()).then((b) => start(new File([b], auto.split('/').pop(), { type: b.type }), true))
    .catch((e) => progress('Could not load the example: ' + e.message, 'bad'));
}
