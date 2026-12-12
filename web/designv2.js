// Design v2: the tarsier, traced from the artwork. Each pose is a set of flat vector layers
// grouped into head / body / tail / eyes; small live motion is applied to the groups.
const NS = 'http://www.w3.org/2000/svg';
const POSES = [['wave', 'Wave'], ['wink', 'Wink'], ['sit', 'Sit']];
const $ = (s) => document.querySelector(s);
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
const svg = $('#art'), stage = $('#stage');
const VW = 1000, VH = 1000;
svg.setAttribute('viewBox', `0 0 ${VW} ${VH}`);
const built = {};
let current = null;

function build(name, j) {
  const s = Math.min(820 / j.w, 860 / j.h), ox = (VW - j.w * s) / 2, oy = 930 - j.ground[1] * s;
  const pose = el('g', { class: 'pose', id: `pose-${name}`, transform: `translate(${ox} ${oy}) scale(${s})`, opacity: 0 }, svg);
  const shadow = el('g', { id: `${name}-shadow` }, pose);
  const fig = el('g', { id: `${name}-figure` }, pose);
  const tail = el('g', { id: `${name}-tail` }, fig);
  const body = el('g', { id: `${name}-body` }, fig);
  // a still copy of the lower head under the moving head, so a tilt never opens a gap at the neck
  const clip = el('clipPath', { id: `${name}-neckclip` }, pose); el('circle', { cx: j.neck[0], cy: j.neck[1], r: 190 }, clip);
  const under = el('g', { 'clip-path': `url(#${name}-neckclip)` }, fig);
  const head = el('g', { id: `${name}-head` }, fig);
  const eyes = [];
  for (const p of j.parts) {
    const parent = { shadow, tail, body, head }[p.g];
    if (p.eye !== undefined) {
      const [x0, y0, x1, y1] = p.box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      el('path', { d: p.d, fill: '#e59259' }, head); // fur behind the eye, seen when it closes
      const open = el('g', { id: `${name}-eye${p.eye}` }, head);
      el('path', { d: p.d, fill: p.fill, id: `${name}-${p.id}` }, open);
      const cp = el('clipPath', { id: `${name}-eyeclip${p.eye}` }, pose); el('path', { d: p.d }, cp);
      const hold = el('g', { 'clip-path': `url(#${name}-eyeclip${p.eye})` }, open);
      const pupil = el('g', { id: `${name}-pupil${p.eye}` }, hold);
      const w = x1 - x0;
      const arc = el('path', { d: `M${cx - w * 0.34} ${cy - w * 0.02}C${cx - w * 0.2} ${cy + w * 0.2} ${cx + w * 0.2} ${cy + w * 0.2} ${cx + w * 0.34} ${cy - w * 0.02}`, fill: 'none', stroke: '#1a0e05', 'stroke-width': w * 0.07, 'stroke-linecap': 'round', opacity: 0 }, head);
      eyes[p.eye] = { open, pupil, arc, cx, cy, look: [0, 0] };
      continue;
    }
    if (p.pupil !== undefined) { el('path', { d: p.d, fill: p.fill, 'fill-rule': 'evenodd', id: `${name}-${p.id}` }, eyes[p.pupil].pupil); continue; }
    el('path', { d: p.d, fill: p.fill, id: `${name}-${p.id}` }, parent);
    if (p.g === 'head' && !['#1a0e05', '#54200d', '#c23731', '#793c1b'].includes(p.fill)) el('path', { d: p.d, fill: p.fill }, under);
  }
  built[name] = { j, pose, fig, tail, head, eyes, s, ox, oy, layers: j.parts.length, hop: -1, blink: -1, wag: -1, nextBlink: 2 + Math.random() * 2 };
}

const about = (x, y, t) => `translate(${x} ${y}) ${t} translate(${-x} ${-y})`;
const mouse = { x: 0, y: 0, on: false };
stage.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(), k = Math.min(r.width / VW, r.height / VH); mouse.x = (e.clientX - r.left - (r.width - VW * k) / 2) / k; mouse.y = (e.clientY - r.top - (r.height - VH * k) / 2) / k; mouse.on = true; });
stage.addEventListener('pointerleave', () => { mouse.on = false; });
svg.addEventListener('click', () => { if (current) built[current].hop = performance.now() / 1000; });

function frame(ms) {
  const t = ms / 1000, b = built[current];
  if (b) {
    const idle = $('#idle').checked, { j } = b;
    // whole figure: breathing, and a hop with squash and stretch
    let sx = 1, sy = 1, dy = 0;
    if (idle) { const k = Math.sin(t * 2.1); sy += 0.012 * k; sx -= 0.006 * k; }
    if (b.hop >= 0) { const u = (t - b.hop) / 0.62; if (u >= 1) b.hop = -1; else { const up = Math.sin(Math.PI * u); dy = -70 * up; const q = u < 0.12 ? -Math.sin((u / 0.12) * Math.PI) * 0.1 : u > 0.86 ? -Math.sin(((u - 0.86) / 0.14) * Math.PI) * 0.08 : 0.05 * up; sy += q; sx -= q * 0.6; } }
    b.fig.setAttribute('transform', `translate(0 ${dy}) ${about(j.ground[0], j.ground[1], `scale(${sx} ${sy})`)}`);
    // head sway, leaning a little toward the cursor
    const lx = b.ox + j.neck[0] * b.s, lean = mouse.on && $('#follow').checked ? Math.max(-1, Math.min(1, (mouse.x - lx) / 400)) : 0;
    b.lean = (b.lean || 0) + (lean - (b.lean || 0)) * 0.06;
    const rot = (idle ? 1.2 * Math.sin(t * 1.05) : 0) + b.lean * 1.4;
    b.head.setAttribute('transform', about(j.neck[0], j.neck[1], `rotate(${rot})`));
    // tail sway and wag
    let tr = idle ? 3 * Math.sin(t * 1.6 + 1) : 0;
    if (b.wag >= 0) { const u = (t - b.wag) / 1.1; if (u >= 1) b.wag = -1; else tr += 9 * Math.sin(u * Math.PI * 6) * (1 - u); }
    b.tail.setAttribute('transform', about(j.tail[0], j.tail[1], `rotate(${tr}) scale(1.03)`));
    // blink
    if (idle && t > b.nextBlink && b.blink < 0) { b.blink = t; b.nextBlink = t + 2.5 + Math.random() * 3; }
    let lid = 1;
    if (b.blink >= 0) { const u = (t - b.blink) / 0.2; if (u >= 1) b.blink = -1; else lid = Math.abs(Math.cos(Math.PI * u)); }
    for (const e of b.eyes) {
      if (!e) continue;
      e.open.setAttribute('transform', about(e.cx, e.cy, `scale(1 ${Math.max(0.04, lid)})`));
      e.open.setAttribute('opacity', lid < 0.12 ? 0 : 1); e.arc.setAttribute('opacity', lid < 0.12 ? 1 : 0);
      // pupils follow the cursor, clipped to the eye white
      let gx = 0, gy = 0;
      if (mouse.on && $('#follow').checked) { const ex = b.ox + e.cx * b.s, ey = b.oy + e.cy * b.s, dx = mouse.x - ex, dyy = mouse.y - ey, d = Math.hypot(dx, dyy) || 1, m = Math.min(1, d / 250) * 16; gx = (dx / d) * m; gy = (dyy / d) * m; }
      e.look[0] += (gx - e.look[0]) * 0.12; e.look[1] += (gy - e.look[1]) * 0.12;
      e.pupil.setAttribute('transform', `translate(${e.look[0].toFixed(2)} ${e.look[1].toFixed(2)})`);
    }
  }
  requestAnimationFrame(frame);
}

function show(name) {
  current = name;
  for (const n in built) built[n].pose.setAttribute('opacity', n === name ? 1 : 0);
  document.querySelectorAll('#poses .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.pose === name)));
  const b = built[name];
  $('#readout').textContent = `${POSES.find((p) => p[0] === name)[1]} · ${b.layers} vector layers`;
  $('#count').textContent = `This pose: ${b.layers} layers in 4 groups (head, body, tail, shadow) plus eyes. Tap the mascot to make it hop.`;
  explode();
  // downloadable layered SVG of this pose, at rest
  const clone = svg.cloneNode(false); clone.setAttribute('viewBox', `0 0 ${b.j.w} ${b.j.h}`); clone.removeAttribute('id');
  const g = b.pose.cloneNode(true); g.removeAttribute('transform'); g.setAttribute('opacity', 1); clone.appendChild(g);
  $('#dlSvg').href = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' })); $('#dlSvg').download = `tarsier-${name}.svg`;
}
function explode() {
  const on = $('#explode').checked, b = built[current]; if (!b) return;
  b.pose.querySelectorAll('path[id]').forEach((p) => { p.setAttribute('stroke', on ? '#ffffff' : 'none'); p.setAttribute('stroke-width', on ? 3 : 0); });
}

$('#poses').replaceChildren(...POSES.map(([id, label], i) => { const c = document.createElement('button'); c.className = 'chip'; c.dataset.pose = id; c.innerHTML = `<span class="n">${i}</span>${label}`; c.onclick = () => show(id); return c; }));
$('#hop').onclick = () => { built[current].hop = performance.now() / 1000; };
$('#blink').onclick = () => { built[current].blink = performance.now() / 1000; };
$('#wiggle').onclick = () => { built[current].wag = performance.now() / 1000; };
$('#explode').onchange = explode;
document.querySelectorAll('.swatch').forEach((s) => (s.onclick = () => { stage.dataset.bg = s.dataset.bg; document.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x === s))); }));
for (const [name] of POSES) build(name, await (await fetch(`./v2/${name}.json`)).json());
show(POSES[0][0]);
window.__v2Ready = true;
requestAnimationFrame(frame);
