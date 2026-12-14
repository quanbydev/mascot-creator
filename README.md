# Mascot Creator: Qee

<p align="center"><img src="dist/qee.svg" alt="Qee, rest pose" width="260" /></p>

Mascot Creator turns a flat **parts-sheet reference image** into a bone-rigged, state-machine-driven [Rive](https://rive.app) mascot, **generated entirely from code**. No Rive editor is needed. The mascot here is **Qee**, Quanby Legal's friendly owl guide: 20 poses (including holding a document, writing on a tablet, signing, stamping and reading), 10 moods, blinking, gaze tracking, reading glasses and a head-only avatar mode, all driven by one state machine.

It's adapted from [Kabi](https://github.com/bryllim/kabi-mascot) by Bryl Lim (CC BY 4.0) and uses the same pipeline: trace the reference, rig it in JavaScript, compile straight to Rive's binary format.

**Just want the mascot?** Download [`dist/qee.riv`](dist/qee.riv) and drop it into any Rive runtime (web, iOS, Android, Flutter, React). The inputs are listed [below](#state-machine-qee).

<p align="center"><img src="docs/poses.jpg" alt="All 20 poses" width="820" /></p>

## Quick start

Requires Node.js 18+.

```bash
npm install
npm run dev        # builds dist/ and serves http://localhost:5173/web/
```

- **Viewer**: `http://localhost:5173/web/`. One page for every mascot: a list on the left, **+ Add a mascot** to upload a reference image in the [upload format](docs/UPLOAD-FORMAT.md), and the same controls for all of them. Ready-made "moments", every pose, mood, color, trigger and toggle, eyes that follow the cursor, tap to poke, and integration snippets.
- **Pose lab**: `http://localhost:5173/web/lab.html?cells=thinking:neutral:glasses,idle:happy:head`. Renders several configurations side by side (`pose[:mood][:glasses][:head][:outline][:trigger!]`).
- **Editor**: `http://localhost:5173/web/editor.html`. Pose bones by dragging them, edit keyframes on a timeline, change the palette, test the state machine live, and export `.riv`, model JSON or SVG.

## What's in `dist/`

| File | What it is |
| --- | --- |
| `qee.riv` | The Rive runtime file (~180 KB). Artboard `Qee` 1000×1000, state machine `Qee`. |
| `qee.model.json` | Editable source model. The editor imports and exports this format. |
| `qee.svg` | Rest pose as flat vectors, for Figma or the Rive editor. |

## State machine `Qee`

| Input | Type | Values |
| --- | --- | --- |
| `pose` | number | 0 idle · 1 wave · 2 thinking · 3 document · 4 tablet · 5 success · 6 presentLeft · 7 presentRight · 8 shrug · 9 clap · 10 heart · 11 curious · 12 sleep · 13 tired · 14 cheer · 15 celebrate · 16 dance · 17 stamp · 18 sign · 19 read |
| `mood` | number | 0 neutral · 1 happy · 2 curious · 3 confident · 4 winking · 5 determined · 6 sad · 7 surprised · 8 sleepy · 9 tired |
| `color` | number | 0 purple (brand) · 1 indigo · 2 magenta · 3 teal · 4 charcoal (recolors body, sleeves and dark details) |
| `glasses` | bool | round reading glasses (default off) |
| `hoodie` | bool | hoodie on (default) or off, showing the cream belly |
| `outline` | bool | light rim around the silhouette, for dark backgrounds |
| `headOnly` | bool | just the head, zoomed to fill the frame (avatars, chat bubbles) |
| `lookX` / `lookY` | number | −100…100 gaze |
| `jump`, `hi`, `poke` | trigger | one-shots that return to the current pose |

Eleven layers run at once: **Body** (poses and one-shots), **Ambient** (feather-tuft sway and twitches), **Blink**, **Face** (moods, plus a surprised flash on `poke`), **Glasses**, **Color**, **View**, **Outline**, **Hoodie**, **LookX**, **LookY**. Pose, mood, color and toggles combine freely.

```js
import { Rive } from '@rive-app/canvas';
const qee = new Rive({ src: 'qee.riv', canvas, stateMachines: 'Qee', autoplay: true, onLoad() {
  const i = Object.fromEntries(qee.stateMachineInputs('Qee').map((x) => [x.name, x]));
  i.pose.value = 5; i.mood.value = 4;   // success + wink: "Verified!"
}});
```

The viewer also has React, SwiftUI, Android and Flutter snippets.

## Rig

```
root ─┬─ shadow
      └─ lift ─┬─ footL, footR                        (feet stay planted while the body bobs)
               └─ body ─ chest ─ ●spine1 ●spine2 ─┬─ head ─┬─ tuftL/R ─ ●tuft1 ●tuft2
                            │                     │        └─ face ─ eyes, lids, brows, beak, mouths, cheeks, glasses
                            │                     └─ ●shoulderL/R ─ wing ─ ●upperWing ●upperWingB ●foreWing ●foreWingB ●wingTip ─ hand
                            └─ props: envelope, tablet, paper        (hands carry the stylus, phone and stamp)
```

- **Clean curves:** the parts sheet is rendered at 3x and traced, and the traced parts keep potrace's own curves (few, smooth beziers) instead of being resampled, the way Kabi does it. The hoodie, hood and tufts are skinned to their bones.
- **Flat style, no outlines:** like Kabi, parts are flat fills separated by tone (body, slightly darker sleeves, dark hood, pocket and feather hands), so same-colored parts merge into one clean silhouette. Every colored region is its own part on the sheet, so no edge is cut by color.
- **Procedural arms:** like Kabi's, each arm is not traced but generated: one tapered sleeve outline with a round shoulder, sampled every ~10 px and skinned with soft weights, ending in the feather hand. Bends are smooth curves and the hand can't detach.
- **`lift` vs `body`:** `lift` carries Qee off the ground (hops); `body` handles bobs and squashes that keep the feet planted.
- **Wings:** 5 bones each, with bends spread over three joints and follow-through. Poses use screen angles (`wing(side, upper, fore)`) or a 2-bone IK helper (`wingTo(side, [x, y])`) that puts the hand on a point, which is how Qee grips props.
- **Props:** hidden by default; each pose fades in what it needs. Hand-held props stay upright because the hand frame counter-rotates.
- **Eyes:** glossy discs with glints. Two separate cream eyelids (moods and blinks) so the Face and Blink layers never fight over one property.

## How it's built

There's no Rive editor in this pipeline. The `.riv` is written directly from code.

1. `tools/trace.mjs` segments `reference.jpeg` (the sheet rendered at 3x) by color, then vectorizes each part with potrace into `src/character/traced.js`, scaled back to sheet units.
2. `src/character/rig.js` slides the parts into place, builds the bones and adds the code-drawn extras: eyes, lids, brows, mouths, drawstrings, the Q logo, props, glasses and effects.
3. `src/character/animations.js` defines the poses, moods, one-shots and ambient motion.
4. `src/character/index.js` assembles the model and the state machine, pads every layer so switching states never leaves stale values, spreads elbow bends and adds follow-through.
5. `src/riv/` (from Kabi) encodes the model in Rive's binary runtime format (v7).

`npm run build -- --model path/to/edited.json` compiles a model exported from the editor. `npm run build:site` builds the static site for Vercel (config in `vercel.json`).

## Make a new mascot (upload)

In the **Viewer**, click **+ Add a mascot** and upload one image in the **mascot upload format**. A couple of seconds later it joins the mascot list with the same Moments, Pose, Mood, Body color, Reactions and Gear controls as every other mascot, and a `.riv` download. It all runs in the browser, and added mascots are kept in that browser. The image can be made with any tool (an AI image generator, Figma, Illustrator, by hand); only the format matters. The full spec is in [`docs/UPLOAD-FORMAT.md`](docs/UPLOAD-FORMAT.md).

<p align="center"><img src="web/format/guide.png" alt="The upload format: a 5 x 3 grid of parts, shown with Qee" width="760" /></p>

- Template: [`web/format/template.svg`](web/format/template.svg) (draw on it, hide the Guides layer, export PNG) or [`template.png`](web/format/template.png).
- Examples in `web/format/`: Qee (owl), Resi (invoices.ph receipt), Miko (cat), Bruno (bear), Kalabaw (carabao), Bit (robot). Each one uses different optional cells.
- Logo or seal: draw a plain round badge on the body, then add the real image with **+ Badge image** when adding the mascot (or `node tools/add-badge.mjs model.json logo.png out.riv`). It is embedded in the `.riv` exactly as supplied and moves with the body.
- Command line: `node tools/make-mascot.mjs my-sheet.png out/ --name Mochi` writes `mochi.riv`, the model JSON, an SVG and a report.

Every generated mascot gets 15 poses, 10 moods, blinking, gaze, colour variants, jump/hi/poke reactions, an outline for dark backgrounds, head-only view, and a toggle for each piece of gear you drew (outfit, glasses, hat). Code: `src/maker/` (analyze, trace, build, animations).

### Hand-built route (how Qee itself is made)

1. **Draw a parts sheet** like `reference.jpeg`: flat colors only (no gradients, shading or outlines), every part separated by white space, front view, on white. Qee's sheet is generated by `tools/gen-sheet.py`, which draws the parts in assembled position and slides them apart.
2. **Trace it:** in `tools/trace.mjs`, set `CLASSES` to the sheet's colors and `P` to one point inside each part, then run `npm run trace`.
3. **Rig it:** in `src/character/rig.js`, set `PART_OFFSETS` (where each part slides to), `JOINTS` (pivots) and the draw order.
4. **Animate it:** edit the poses in `src/character/animations.js` and run `npm run dev` to check them in the viewer and pose lab.

## Notes

- The file loads in the official Rive web runtime (`@rive-app/canvas` 2.43, copied into `web/vendor` by `npm run build`). It only uses long-standing Rive core objects, so it should also load in the iOS, Android and Flutter runtimes, but it hasn't been tested on devices yet.
- The Rive editor can't open `.riv` files as editable projects. To keep working in Rive's own editor, import `dist/qee.svg` and rig it there. Otherwise, keep editing here and re-export.

## Project layout

```
reference.jpeg / .svg   Qee parts sheet the vectors are traced from (generated by tools/gen-sheet.py)
src/character/          the mascot: traced art, rig, animations, state machine
src/maker/              upload format -> mascot: image analysis, tracing, auto-rig, animations
src/riv/                model -> .riv compiler (binary writer, skinning, SVG export)
tools/                  build, trace, dev-server and site scripts
web/                    viewer with the mascot list and upload (index.html), editor (editor.html), pose lab (lab.html)
web/format/             upload template, guide and the Qee example upload
dist/                   built outputs: qee.riv, qee.model.json, qee.svg
docs/                   README images
```

## License and credits

The code and tooling are licensed under **[CC BY 4.0](LICENSE)**. See [NOTICE](NOTICE). This project is adapted from Kabi, so keep this credit when you reuse the code:

> Based on Kabi mascot by [Bryl Lim](https://github.com/bryllim/kabi-mascot), licensed under CC BY 4.0.

Qee and the Quanby Legal brand belong to Quanby Solutions, Inc.

The Rive web runtime (`@rive-app/canvas`) is a third-party dependency under its own MIT license. It's installed from npm, not included in this repository.
