# Mascot Creator: Hoot the owl

<p align="center"><img src="dist/hoot.svg" alt="Hoot the owl, rest pose" width="260" /></p>

Mascot Creator turns a flat **parts-sheet reference image** into a bone-rigged, state-machine-driven [Rive](https://rive.app) mascot, **generated entirely from code**. No Rive editor is needed. The first mascot is **Hoot**, a friendly owl with 16 poses, 8 moods, 8 colors, blinking, gaze tracking, reading glasses and a head-only avatar mode, all driven by one state machine.

It's adapted from [Kabi](https://github.com/bryllim/kabi-mascot) by Bryl Lim (CC BY 4.0) and uses the same pipeline: trace the reference, rig it in JavaScript, compile straight to Rive's binary format.

**Just want the mascot?** Download [`dist/hoot.riv`](dist/hoot.riv) and drop it into any Rive runtime (web, iOS, Android, Flutter, React). The inputs are listed [below](#state-machine-hoot).

<p align="center"><img src="docs/poses.jpg" alt="All 16 poses" width="760" /></p>

## Quick start

Requires Node.js 18+.

```bash
npm install
npm run dev        # builds dist/ and serves http://localhost:5173/web/
```

- **Viewer**: `http://localhost:5173/web/`. Ready-made "moments", every pose, mood, color, trigger and toggle, eyes that follow the cursor, tap to poke, and integration snippets.
- **Pose lab**: `http://localhost:5173/web/lab.html?cells=thinking:neutral:glasses,idle:happy:head`. Renders several configurations side by side (`pose[:mood][:glasses][:head][:outline][:trigger!]`).
- **Editor**: `http://localhost:5173/web/editor.html`. Pose bones by dragging them, edit keyframes on a timeline, change the palette, test the state machine live, and export `.riv`, model JSON or SVG.

## What's in `dist/`

| File | What it is |
| --- | --- |
| `hoot.riv` | The Rive runtime file (~125 KB). Artboard `Hoot` 1000×1000, state machine `Hoot`. |
| `hoot.model.json` | Editable source model. The editor imports and exports this format. |
| `hoot.svg` | Rest pose as flat vectors, for Figma or the Rive editor. |

## State machine `Hoot`

| Input | Type | Values |
| --- | --- | --- |
| `pose` | number | 0 idle · 1 wave · 2 flap · 3 thinking · 4 celebrate · 5 sleep · 6 presentLeft · 7 presentRight · 8 shrug · 9 clap · 10 heart · 11 dance · 12 tired · 13 hug · 14 curious · 15 cheer |
| `mood` | number | 0 neutral · 1 happy · 2 determined · 3 tired · 4 sad · 5 surprised · 6 sleepy · 7 proud |
| `color` | number | 0 brown · 1 snowy · 2 gray · 3 blue · 4 pink · 5 green · 6 purple · 7 orange |
| `glasses` | bool | round reading glasses (default off) |
| `outline` | bool | light rim around the silhouette, for dark backgrounds |
| `headOnly` | bool | just the head, zoomed to fill the frame (avatars, chat bubbles) |
| `lookX` / `lookY` | number | −100…100 gaze |
| `jump`, `hi`, `poke` | trigger | one-shots that return to the current pose |

Ten layers run at once: **Body** (poses and one-shots), **Ambient** (tail swish, ear-tuft sway and twitches), **Blink**, **Face** (moods, plus a surprised flash on `poke`), **Glasses**, **Color**, **View**, **Outline**, **LookX**, **LookY**. Pose, mood, color and toggles combine freely.

```js
import { Rive } from '@rive-app/canvas';
const hoot = new Rive({ src: 'hoot.riv', canvas, stateMachines: 'Hoot', autoplay: true, onLoad() {
  const i = Object.fromEntries(hoot.stateMachineInputs('Hoot').map((x) => [x.name, x]));
  i.pose.value = 4; i.mood.value = 1; i.glasses.value = true; i.jump.fire();   // "You did it!"
}});
```

The viewer also has React, SwiftUI, Android and Flutter snippets.

## Rig

```
root ─┬─ shadow
      └─ lift ─┬─ footL, footR                        (feet stay planted while the body bobs)
               └─ body ─┬─ tail ─ ●tail1 ●tail2
                        └─ chest ─ ●spine1 ●spine2 ─┬─ head ─┬─ tuftL/R ─ ●tuft1 ●tuft2
                                                   │        └─ face ─ eyes, lids, brows, beak, cheeks, glasses
                                                   └─ ●shoulderL/R ─ wing ─ ●upperWing ●upperWingB ●foreWing ●foreWingB ●wingTip
```

- **Skinned parts:** body, belly, wings, ear tufts and tail are each one vector path skinned to their bones, so they bend in smooth curves. Skin weights are computed automatically from the bind pose on every build.
- **`lift` vs `body`:** `lift` carries the whole owl off the ground (hops, flying); `body` handles bobs and squashes that keep the feet planted.
- **Wings:** 5 bones each. Every elbow bend is spread over three joints (25/50/25), and the shoulder, fore wing and tip lag slightly behind the body (follow-through). Poses use screen angles (`wing(side, upper, fore)`) or a 2-bone IK helper (`wingTo(side, [x, y])`) that puts the wing tip on a point.
- **Eyes:** cream discs with pupils inside a mask. Two separate eyelids (one for moods, one for blinks) so the Face and Blink layers never fight over the same property.

## How it's built

There's no Rive editor in this pipeline. The `.riv` is written directly from code.

1. `tools/trace.mjs` segments `reference.jpeg` by color, then vectorizes each part with potrace into `src/character/traced.js`.
2. `src/character/rig.js` slides the parts into place, builds the bones and adds the hand-drawn extras: eyes, lids, brows, open beak, cheeks, glasses, sweat, Zzz, hearts and sparkles.
3. `src/character/animations.js` defines the poses, moods, one-shots and ambient motion.
4. `src/character/index.js` assembles the model and the state machine, pads every layer so switching states never leaves stale values, spreads elbow bends and adds follow-through.
5. `src/riv/` (from Kabi) encodes the model in Rive's binary runtime format (v7).

`npm run build -- --model path/to/edited.json` compiles a model exported from the editor. `npm run build:site` builds the static site for Vercel (config in `vercel.json`).

## Make a new mascot

1. **Draw a parts sheet** like `reference.jpeg`: flat colors only (no gradients, shading or outlines), every part separated by white space, front view, on white. `reference.svg` is the owl's editable source.
2. **Trace it:** in `tools/trace.mjs`, set `CLASSES` to the sheet's colors and `P` to one point inside each part, then run `npm run trace`.
3. **Rig it:** in `src/character/rig.js`, set `PART_OFFSETS` (where each part slides to), `JOINTS` (pivots) and the draw order.
4. **Animate it:** edit the poses in `src/character/animations.js` and run `npm run dev` to check them in the viewer and pose lab.

## Notes

- The file loads in the official Rive web runtime (`@rive-app/canvas` 2.43, copied into `web/vendor` by `npm run build`). It only uses long-standing Rive core objects, so it should also load in the iOS, Android and Flutter runtimes, but it hasn't been tested on devices yet.
- The Rive editor can't open `.riv` files as editable projects. To keep working in Rive's own editor, import `dist/hoot.svg` and rig it there. Otherwise, keep editing here and re-export.

## Project layout

```
reference.jpeg / .svg   owl parts sheet the vectors are traced from (svg = editable source)
src/character/          the mascot: traced art, rig, animations, state machine
src/riv/                model -> .riv compiler (binary writer, skinning, SVG export)
tools/                  build, trace, dev-server and site scripts
web/                    viewer (index.html), editor (editor.html), pose lab (lab.html)
dist/                   built outputs: hoot.riv, hoot.model.json, hoot.svg
docs/                   README images
```

## License and credits

Licensed under **[CC BY 4.0](LICENSE)**. See [NOTICE](NOTICE) for details. This project is adapted from Kabi, so keep this credit when you reuse it:

> Based on Kabi mascot by [Bryl Lim](https://github.com/bryllim/kabi-mascot), licensed under CC BY 4.0.

The Rive web runtime (`@rive-app/canvas`) is a third-party dependency under its own MIT license. It's installed from npm, not included in this repository.
