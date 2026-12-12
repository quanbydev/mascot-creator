# Mascot upload format (v1)

One image in, one animated Rive mascot out. Upload it from the Viewer with **+ Add a mascot**. Make the image with any tool you like (an AI image generator, Figma, Illustrator, Procreate, by hand). The system only checks that it follows this format.

![The format, shown with Qee](../web/format/guide.png)

- Blank template: [`web/format/template.svg`](../web/format/template.svg) (draw on the Artwork layer, hide the Guides layer, export PNG) or [`template.png`](../web/format/template.png)
- Worked example: [`web/format/example-qee.png`](../web/format/example-qee.png)

## The image

| Rule | Value |
| --- | --- |
| File | One PNG or JPG |
| Shape | **5 : 3**, a grid of 5 × 3 square cells (e.g. 3000 × 1800, cells 600 px) |
| Size | Cells of at least 300 px; 600 px or more recommended |
| Background | Pure white (#FFFFFF). Transparent PNGs are put on white |
| View | Front view, character facing the viewer |
| Style | **Flat colours only.** No gradients, shading, outlines, drop shadows, textures or text labels |
| Colours | Up to about 9 colours per part. Darker/lighter tones of a colour are fine as separate flat areas |

## The cells

| # | Cell | Required | What to draw |
| --- | --- | --- | --- |
| 1 | Left ear / tuft / horn | optional | Anything that sticks up on the left side of the head (as you look at it); it gets a springy wiggle |
| 2 | **Head** | **yes** | The whole head with the face: eyes open, looking forward, neutral or small smile |
| 3 | Right ear / tuft / horn | optional | Mirror of cell 1 |
| 4 | Hat | optional | Headwear. Becomes the `hat` toggle |
| 5 | Glasses | optional | Glasses or goggles. White inside the frames is treated as see-through. Becomes the `glasses` toggle |
| 6 | **Left arm** | **yes** | Arm hanging straight down: shoulder at the top, hand at the bottom. A different hand or cuff colour is kept |
| 7 | **Body** | **yes** | The bare torso (belly patch, markings), without clothes |
| 8 | **Right arm** | **yes** | Mirror of cell 6 |
| 9 | Outfit | optional | Clothing worn over the body (hoodie, shirt, jacket, logo). Becomes the `outfit` toggle |
| 10 | Held item | optional | A prop the mascot can show (document, phone, product). Just centre it in the cell. Adds the `showItem` pose |
| 11 | **Left foot** | **yes** | Foot or shoe, standing on the ground line |
| 12 | Tail | optional | Gets a swaying chain |
| 13 | **Right foot** | **yes** | Mirror of cell 11 |
| 14, 15 | (empty) | | Leave white. Reserved for later versions |

"Left" and "right" mean the left and right of the picture as you look at it.

## Same frame in every cell

This is the most important rule. Every cell except 10 is **the same window onto the finished character**: draw each part exactly where it sits on the assembled mascot, at the same size. If you stacked cells 1 to 13 on top of each other, you'd get the whole character standing on the ground line.

The easy way: draw the full character once, then copy it into every cell and erase everything except that cell's part. (With an AI tool, generate the full character first, then cut it into parts the same way.)

- Parts may overlap in the assembled character (the arm over the body, the outfit over the body). Draw each part complete, including the bit that will be hidden.
- Keep a little white space between each part and its cell's edge.
- Feet stand on the ground line (about 93% down the cell).

## What the system does with it

- **Face:** the eyes (whites, pupils, highlights), eyebrows, mouth (with tongue) and blush are found automatically, removed from the head and rebuilt as animated parts, so the mascot can blink, look around and change expression. Anything else on the face (a beak, nose, freckles) stays as drawn.
- **Arms** are measured (length, width along the arm, hand shape and colour) and rebuilt as smooth bendable arms.
- **Everything else** is traced into vector shapes and rigged to bones (body, head, ears and tail with follow-through).
- **Animation:** 15 poses (idle, wave, thinking, show item, present left/right, shrug, clap, heart, curious, sleep, tired, cheer, celebrate, dance), 10 moods, blinking, gaze, jump / hi / poke reactions, colour variants, an outline for dark backgrounds and a head-only avatar view.

## State machine inputs

The state machine is named after the mascot.

| Input | Type | |
| --- | --- | --- |
| `pose` | number | 0 idle, 1 wave, 2 thinking, 3 showItem (only with a held item), then presentLeft, presentRight, shrug, clap, heart, curious, sleep, tired, cheer, celebrate, dance |
| `mood` | number | 0 neutral, 1 happy, 2 curious, 3 confident, 4 winking, 5 determined, 6 sad, 7 surprised, 8 sleepy, 9 tired |
| `color` | number | 0 = original colours, then generated variants |
| `outfit` / `glasses` / `hat` | bool | Only present if you drew that cell |
| `outline` | bool | Light rim for dark backgrounds |
| `headOnly` | bool | Head-only zoomed view (avatars) |
| `lookX`, `lookY` | number | Gaze, -100 to 100 |
| `jump`, `hi`, `poke` | trigger | One-shot reactions |

## Checks and messages

| Message | Meaning |
| --- | --- |
| "The image must be 5:3" | Wrong shape. Use the template size |
| "Missing: …" | Head, body, both arms and both feet must be drawn |
| "… touches the edge of its cell" | A part is cut off; move it in or shrink it |
| "… has many colours" | Probably shading or a gradient; flatten it |
| "Cells are only … px" | Fine, but bigger cells trace more smoothly |
| "Could not find two eyes" | Eyes need a clear dark pupil (and ideally whites); default eyes are used instead |

Only upload characters you own or have the rights to use.
