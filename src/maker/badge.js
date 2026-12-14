// Put an owner-supplied image (a logo or seal) on a mascot: it replaces the round "mount" drawn
// on the body, is embedded in the .riv, moves with the body and stays behind the arms.
const nums = (d) => (d.match(/-?\d+(\.\d+)?(e-?\d+)?/g) || []).map(Number);
export function pathBox(d) {
  const n = nums(d); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < n.length; i += 2) { x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]); }
  return [x0, y0, x1, y1];
}
/** The mount: a shape of the given colour, or else the largest round shape on the body art. */
export function findMount(model, colour) {
  const hex = (s) => (model.palette[s.fill] || s.fill || '').toLowerCase();
  const body = model.shapes.find((s) => s.id === 'bodyShape');
  const bw = body?.d ? pathBox(body.d)[2] - pathBox(body.d)[0] : 400;
  const cands = model.shapes.filter((s) => s.d && !s.id.endsWith('Outline') && s.id !== 'bodyShape' && (colour ? hex(s) === colour.toLowerCase() : /^(bodyArt|gear|chest)$/.test(s.parent)))
    .map((s) => { const b = pathBox(s.d), w = b[2] - b[0], h = b[3] - b[1]; return { s, b, w, h }; })
    .filter((c) => colour || (c.w > bw * 0.15 && c.w < bw * 0.75 && Math.abs(c.w / c.h - 1) < 0.15))
    .sort((a, b) => b.w * b.h - a.w * a.h);
  return cands[0] || null;
}
/** png: { bytes: Uint8Array, width, height } */
export function addBadge(model, png, { colour = null, scale = 1 } = {}) {
  const m = findMount(model, colour);
  if (!m) throw new Error('No round badge found on the body to put the image on.');
  const size = Math.max(m.w, m.h) * scale;
  model.assets = [{ name: 'badge', width: png.width, height: png.height, bytes: png.bytes }];
  const last = model.shapes.map((s) => s.parent).lastIndexOf(m.s.parent);
  model.shapes.splice(last + 1, 0, { id: 'badgeImage', parent: m.s.parent, x: (m.b[0] + m.b[2]) / 2, y: (m.b[1] + m.b[3]) / 2, image: { asset: 0, size } });
  return { model, size, at: [(m.b[0] + m.b[2]) / 2, (m.b[1] + m.b[3]) / 2], parent: m.s.parent };
}
