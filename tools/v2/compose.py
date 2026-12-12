# Build a parts sheet (mascot upload format) from the TRACED artwork: head/cap/ears/eyes from
# the front-view sitting figure, body/arm/feet/tail from the standing figure. Hidden areas are
# completed (skull under the cap, ear behind the head, torso under the shirt, eye white under
# the pupil) so every part is whole and can move.
import json, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import ConvexHull
C = dict(green='#4a9a4c', dgreen='#397f3f', f1='#e59259', f2='#cd7d48', peach='#eca978', f3='#ba703e', notch='#a36139', dark='#1a0e05', nose='#793c1b', mouth='#54200d', red='#c23731', white='#ffffff', hand='#e49d67')
CS = 1000                      # cell size of the sheet
K = 0.56 * CS / 600            # crop px -> sheet px
def load(fig, cid): return np.asarray(Image.open(f'tr/{fig}_{cid}.png')) > 127      # 2x masks
def ids(fig): return {c['id']: c for c in json.load(open(f'tr/{fig}.json'))['comps']}
def hull(m):
    ys, xs = np.nonzero(m); pts = np.stack([xs, ys], 1)[::7]; h = ConvexHull(pts)
    im = Image.new('L', (m.shape[1], m.shape[0]), 0); ImageDraw.Draw(im).polygon([tuple(pts[i]) for i in h.vertices], fill=255); return np.asarray(im) > 127
def mirror(m, xc2):
    out = np.zeros_like(m); xs = np.arange(m.shape[1]); src = np.round(2 * xc2 - xs).astype(int); ok = (src >= 0) & (src < m.shape[1]); out[:, xs[ok]] = m[:, src[ok]]; return out
def ellipse(shape, cx, cy, rx, ry):
    y, x = np.ogrid[:shape[0], :shape[1]]; return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
sheet = Image.new('RGB', (CS * 5, CS * 3), '#ffffff')
def put(cell, layers, xc, yn):
    """paint [(mask2x, colour)] into a cell; crop point (xc, yn) lands on frame point (300, 348)"""
    col, row = (cell - 1) % 5, (cell - 1) // 5
    for m, colour in layers:
        # smooth the traced edge (the screenshot's stair-steps and wobble), then keep it crisp
        n = m.sum(); g = nd.gaussian_filter(m.astype(np.float32), 6.5 if n > 30000 else 3.4 if n > 6000 else 1.6)
        g = np.clip((g - 0.5) * 5 + 0.5, 0, 1)
        im = Image.fromarray((g * 255).astype('uint8')).resize((round(m.shape[1] * K / 2), round(m.shape[0] * K / 2)), Image.LANCZOS)
        ox = col * CS + round(300 * CS / 600 - xc * K); oy = row * CS + round(348 * CS / 600 - yn * K)
        sheet.paste(Image.new('RGB', im.size, colour), (ox, oy), im)

# ---------------- head, ears, cap: the sitting (front-view) figure ----------------
S = ids('sit'); L = lambda i: load('sit', i); XC, YN = 405, 624; x2 = XC * 2
face, shade = L('f110'), L('f213')
whites = [L('white51'), L('white52')]; rings = [nd.binary_fill_holes(L('f329') | whites[0]), nd.binary_fill_holes(L('f330') | whites[1])]
vis = face | shade | mirror(shade, x2) | rings[0] | rings[1]
skull = hull(vis) | (ellipse(face.shape, x2, 2 * 400, 2 * 212, 2 * 218) & (np.arange(face.shape[0])[:, None] < 2 * 400))
head = [(skull, C['f1']), (shade, C['f2']), (mirror(shade, x2), C['f2']), (face, C['f1']), (rings[0], C['f3']), (rings[1], C['f3']), (whites[0], C['white']), (whites[1], C['white'])]
for pid in ('dark44', 'dark43'):
    p = L(pid); disc = hull(p); glint = nd.binary_erosion(disc & ~p, iterations=5)
    lab, k = nd.label(glint); glint = lab == (1 + np.argmax(nd.sum(np.ones_like(lab), lab, range(1, k + 1)))) if k else glint
    head += [(disc, C['dark']), (nd.binary_dilation(glint, iterations=2), C['white'])]
head += [(L('f331'), C['f3']), (L('nose45'), C['nose'])]
# neutral mouth: the open smile, drawn at the artwork's mouth position and width
mm = Image.new('L', (face.shape[1], face.shape[0]), 0); d = ImageDraw.Draw(mm); cx, cy, w = x2, 2 * 505, 2 * 58
d.pieslice([cx - w, cy - w * 1.05, cx + w, cy + w * 0.95], 0, 180, fill=255); mouth = np.asarray(mm) > 127
tg = Image.new('L', mm.size, 0); ImageDraw.Draw(tg).ellipse([cx - w * 0.5, cy + w * 0.42, cx + w * 0.5, cy + w * 1.3], fill=255); tongue = (np.asarray(tg) > 127) & mouth
head += [(mouth, C['mouth']), (tongue, C['red'])]
put(2, head, XC, YN)
earL = [(hull(L('f211') | L('peach22')), C['f2']), (L('peach22'), C['peach']), (L('notch41'), C['notch'])]
put(1, earL, XC, YN); put(3, [(mirror(m, x2), c) for m, c in earL], XC, YN)
hat = [(nd.binary_fill_holes(L('green0') | L('dgreen6')), C['green']), (L('dgreen6'), C['dgreen']), (L('dgreen5'), C['dgreen']), (L('white48'), C['white']),
       (L('green1'), C['green']), (L('green2'), C['green']), (L('white49'), C['white']), (L('white50'), C['white'])]
put(4, hat, XC, YN)

# ---------------- body, arm, feet, tail: the standing (waving) figure ----------------
W = ids('wave'); L = lambda i: load('wave', i); XB, YB = 368, 622; b2 = XB * 2
shirt, legs = L('dgreen7'), L('f220')
put(7, [(nd.binary_fill_holes(nd.binary_closing(shirt | legs, iterations=6) | shirt | legs), C['f2'])], XB, YB)
put(9, [(shirt, C['dgreen']), (L('f332'), C['f2'])], XB, YB)
arm = [(L('f219'), C['f2']), (L('green4'), C['green']), (L('hand55'), C['hand'])]
put(8, arm, XB, YB); put(6, [(mirror(m, b2), c) for m, c in arm], XB, YB)
toes = [L(i) for i, c in W.items() if c['cls'] == 'f2' and c['area'] < 400 and c['y0'] > 900]
torso = shirt | legs
tuck = lambda m: m | (nd.binary_dilation(m, iterations=16) & torso)   # extend a part a little under the body so no gap opens at the join
footL, footR = tuck(L('hand56')), tuck(L('hand57'))
put(11, [(footL, C['hand'])] + [(t & footL, C['f2']) for t in toes], XB, YB)
put(13, [(footR, C['hand'])] + [(t & footR, C['f2']) for t in toes], XB, YB)
put(12, [(tuck(L('f333')), C['f3'])], XB, YB)
sheet.save('/home/claude/v2/tarsier-parts.png')
# stacked check
st = Image.new('RGB', (CS, CS), '#ffffff')
for cell in (12, 11, 13, 7, 9, 6, 8, 1, 3, 2, 4):
    col, row = (cell - 1) % 5, (cell - 1) // 5; tile = sheet.crop((col * CS, row * CS, col * CS + CS, row * CS + CS))
    a = np.asarray(tile); mask = Image.fromarray(((a < 250).any(-1) * 255).astype('uint8'))
    if cell == 2: mask = Image.fromarray(((np.asarray(Image.fromarray((skull*255).astype('uint8')).resize((round(skull.shape[1]*K/2), round(skull.shape[0]*K/2)))) > 127) * 255).astype('uint8')); m2 = Image.new('L', (CS, CS), 0); m2.paste(mask, (round(300*CS/600 - XC*K), round(348*CS/600 - YN*K))); mask = m2
    st.paste(tile, (0, 0), mask)
st.save('/home/claude/v2/tarsier-stacked.png'); print('ok', sheet.size)
