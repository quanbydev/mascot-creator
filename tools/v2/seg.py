# Segment each figure of the user's artwork into flat colour parts (hole-filled, so hidden
# interiors are complete), save one upscaled mask per part for tracing.
import json, sys, numpy as np
from PIL import Image
from scipy import ndimage as nd
PAL = {'green': '#4a9a4c', 'dgreen': '#397f3f', 'f1': '#e59259', 'f2': '#cd7d48', 'peach': '#eca978', 'f3': '#ba703e', 'notch': '#a36139',
       'dark': '#1a0e05', 'nose': '#793c1b', 'mouth': '#54200d', 'red': '#c23731', 'white': '#ffffff', 'grey': '#dfe0df', 'hand': '#e49d67'}
names = list(PAL); P = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in PAL.values()])
full = Image.open('/mnt/user-data/uploads/535d342c-image.png').convert('RGB')
FIGS = {'wink': (0, 150, 850, 1362), 'sit': (854, 400, 1652, 1362), 'wave': (1630, 150, 2512, 1300)}
U = 2
for fig, box in FIGS.items():
    im = np.asarray(full.crop(box)).astype(int); H, W = im.shape[:2]
    L = ((im[:, :, None, :] - P[None, None]) ** 2).sum(-1).argmin(-1)
    # drop thin anti-aliasing fringes: pixels that don't survive an opening get the nearest solid label
    solid = np.zeros_like(L, bool)
    for i in range(len(names)): solid |= nd.binary_opening(L == i, np.ones((3, 3)))
    for i in range(len(names)):
        lab, k = nd.label((L == i) & solid)
        if k:
            sizes = nd.sum(np.ones_like(lab), lab, range(1, k + 1))
            small = np.isin(lab, [j + 1 for j, s in enumerate(sizes) if s < 40]); solid &= ~small
    idx = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    L = L[idx[0], idx[1]]
    wi, gi = names.index('white'), names.index('grey')
    bg = nd.label(L == wi)[0]; edge = set(bg[0]) | set(bg[-1]) | set(bg[:, 0]) | set(bg[:, -1]); edge.discard(0)
    comps = []
    for i, n in enumerate(names):
        lab, k = nd.label(L == i)
        for j, sl in enumerate(nd.find_objects(lab)):
            m = lab == j + 1; a = int(m.sum())
            if a < 40: continue
            if n == 'white' and (bg[m][0] in edge): continue
            if n == 'grey' and sl[0].start < H * 0.5: continue   # clouds
            touches = sl[1].start == 0 or sl[1].stop == W
            if touches and a < 6000 and n != 'grey': continue     # bits of the neighbouring figure
            f = m if n == 'dark' else (nd.binary_fill_holes(nd.binary_closing(np.pad(m, 6), np.ones((7, 7)))[6:-6, 6:-6] | m))   # pupils keep their highlight; hairline leaks are closed first
            if n == 'white' and a > 8000:
                # the pupil sits on the edge of the eye white: complete the white underneath it
                dk = nd.label(L == names.index('dark'))[0]; near = nd.binary_dilation(m, iterations=3)
                for q in set(dk[near]) - {0}:
                    pm = dk == q
                    if pm.sum() < a: f = nd.binary_fill_holes(f | pm)
            cy, cx = nd.center_of_mass(m)
            cid = f'{n}{len(comps)}'
            big = np.asarray(Image.fromarray((f * 255).astype('uint8')).resize((W * U, H * U), Image.BICUBIC)) > 127
            Image.fromarray((big * 255).astype('uint8')).save(f'tr/{fig}_{cid}.png')
            comps.append(dict(id=cid, cls=n, color=PAL[n], area=a, farea=int(f.sum()), x0=sl[1].start, x1=sl[1].stop, y0=sl[0].start, y1=sl[0].stop, cx=round(cx, 1), cy=round(cy, 1)))
    comps.sort(key=lambda c: -c['farea'])
    json.dump(dict(w=W, h=H, u=U, comps=comps), open(f'tr/{fig}.json', 'w'))
    print(fig, W, H, len(comps))
    for c in comps: print('  ', c['id'], c['area'], 'x', c['x0'], c['x1'], 'y', c['y0'], c['y1'], 'c', int(c['cx']), int(c['cy']))
