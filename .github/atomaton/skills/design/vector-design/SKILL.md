---
name: vector-design
description: Load when a run makes a mark as vector art — a logo, an icon, a mascot, an illustration — where the SVG is written by hand and rendered to be looked at. The canvas and the grid, how shapes are built and aligned, how colour is chosen, and how a logo or a mascot is assembled to survive at 24px.
---

# Making a mark as vector art

A mark is a small number of shapes that still say the thing at 24px. Everything
here serves that sentence: the canvas is chosen so the shapes can be placed, the
shapes are built from primitives and paths so they scale, and every draft is
rendered and looked at before the next change.

## The file is the design

The `.svg` file is the deliverable and the PNG is derived from it. So:

- **one mark per file**, named for what it is (`mascot.svg`, `mark-mono.svg`);
- **the canvas is in `viewBox`, and there is no `width`/`height`** — a file that
  sizes itself in pixels does not scale in a browser, which is the one property a
  vector mark exists to have;
- **no `<image>`**, no embedded raster, no base64: a mark that carries a picture
  is a picture wearing an SVG extension;
- **no `<text>` for a wordmark** — it renders in whatever font the machine has.
  Letters are `<path>` geometry, like everything else;
- **flatten what you can**: flat fills and strokes travel everywhere. Gradients
  and filters are supported by the renderer but are the first thing to look wrong
  in another program, and a mark rarely needs one.

The smallest canvas that holds the idea is the right one. A 96-unit canvas with
integer coordinates is easier to keep aligned than a 1000-unit one, and the
renderer scales it to any width.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <g fill="none" stroke="#1b1b1f" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M26 62 L48 32 L70 62"/>
    <path d="M36 72 L48 60 L60 72"/>
  </g>
</svg>
```

## Shapes: build from what the idea needs

Pick a primitive before reaching for a path — a path you did not need is a path
nobody can edit later.

| Need | Use |
| --- | --- |
| a field, a bar, a building block | `<rect>`, with `rx` for a rounded corner |
| a dot, a head, a wheel | `<circle>` |
| a body, a leaf, an egg | `<ellipse>` |
| a letter, a curve, an arrow | `<path>` |
| a repeated group, a rotated prop | `<g transform="translate(…) rotate(…)">` |

Path commands, in the order you will use them: `M` move, `L` line, `H`/`V`
horizontal/vertical line (shortest to read and to align), `C`/`S` cubic curve,
`Q`/`T` quadratic, `A` arc, `Z` close. Curves are written with their control
points on the grid, so the result stays symmetric: a shape mirrored about `x=48`
has its points at `48±d`.

**Strokes and fills do different jobs.** A stroke is a line of constant weight —
good for a monoline mascot, a letter built from a pen, a diagram. A fill is an
area — good for a silhouette, an app icon, anything that must read when tiny.
`stroke-linecap="round"` and `stroke-linejoin="round"` keep a monoline mark from
looking broken at the ends. If the same mark must work both ways, build the
stroked version first and convert to a filled outline only when a variant needs
it.

Keep coordinates to integers, or two decimals at most. A path with nine decimals
is a traced path, and the next person cannot move it.

## Alignment and spacing: the grid is the design

1. **Choose a unit and stay on it.** On a 96 canvas, 4 or 8 is a good unit; a
   stroke of 6 or 8; a gap of at least 4. Every coordinate in the file should be a
   multiple of the unit unless it is a curve's control point.
2. **Leave a margin.** The drawing fills about 85–90% of the canvas, never 100%:
   a mark that touches its own edge looks crowded beside another logo and is
   clipped by any rounded container. `6` units on a 96 canvas is a safe margin,
   and the drawing still fills 87% of it.
3. **Align to edges and centres you can name.** If two shapes share a centre,
   give them the same `cx`. If three shapes are in a row, their gaps are equal
   and their baselines match — write the numbers, do not nudge.
4. **Centre optically, not by bounding box.** A circle whose box matches a square
   reads smaller; a triangle with its point up sits low. Shift those up by a unit
   or two until the area looks balanced. This is the one rule the numbers cannot
   do for you — render it and look.
5. **Keep stroke weight constant** across a mark. Two weights means two objects
   that do not belong to each other; if the drawing needs hierarchy, use size,
   not another stroke.
6. **At the small size, the smallest gap is the design.** If two features sit a
   unit and a half apart on a 96 canvas, at 24px they are a third of a pixel and
   merge. Space features so that the gap survives at the size the brief names.

## Colour: three values, and one of them is the ink

- **Start from the product's own colour if there is one.** A mark that clashes
  with the thing it labels is a second brand, not a logo.
- **Three values at most**: an ink (the dark), a ground (the light, often
  transparent), and one accent. More than that and the small size becomes mush.
- **Use a near-black, not `#000`, and a near-white, not `#fff`** — `#1b1b1f` and
  `#f7f7f5` read as designed rather than defaulted.
- **Contrast is a number.** A shape that carries meaning needs at least **3:1**
  against what it sits on; lettering needs **4.5:1**. Check the pair you chose,
  not the pair you meant.
- **Never let colour alone separate two parts.** If the mark is one colour in a
  mono print, or read by someone who cannot tell the accent from the ink, the
  shapes have to differ in form too.
- **Render it on both grounds.** `render` takes `background`; paint the mark on
  the light colour and on the dark one before calling it done. A mark with a
  transparent background looks finished on white and can disappear on a dark
  header.
- **Write the palette down as hex** in the handover. "Warm blue" is not a value
  somebody can use.

## Logos: one idea, tested three ways

A logo is one idea, not a scene. If the mark needs a sentence longer than "a
bowl that is also a smile" to explain it, it is two marks arguing.

Build the mark first, then the wordmark, then the lockup:

1. **The mark.** Design at the final canvas, then render at 48px and at 24px.
   The **silhouette test** is the one that matters: fill every shape solid and
   ask whether the shape still reads. If it needs its internal detail, simplify
   until it does not.
2. **The wordmark.** Draw the letters as `<path>`, built from the same stroke
   weight and the same curves as the mark. Letterspacing is optical: the gap
   between `A` and `V` is smaller than between `H` and `I`, because the shapes
   lean apart. Counters (the holes in `o`, `a`, `e`) must not fill in at 24px.
3. **The lockup.** Mark and wordmark in one file with a fixed relationship: the
   mark's height about 1.2× the capital height, the gap about half a cap height,
   both aligned to the same baseline. **Clear space** around the whole lockup is
   a quarter of the mark's height — keep it empty, and say so in the handover.
4. **The variants.** Mark-only (for an icon), lockup (for a header), and a mono
   version in one ink (for a stamp, a favicon, a print). The mono version is the
   honest test of the shape: if it does not survive one colour, the design is
   leaning on the palette.

## Mascots: silhouette first, then face

A mascot is read as a shape at a distance and as a face up close; get them in
that order.

- **Silhouette first.** Draw the body as one filled shape, with no face, and look
  at it at 32px. If you cannot tell what it is, the pose is wrong — not the eyes.
- **A head-to-body ratio you chose.** A large head reads friendly and survives
  small sizes; a realistic ratio does not. Two-and-a-half to three heads tall for
  a character mark is the usual trade.
- **Fewer features, bigger.** Two eyes and a mouth is a face. An eye needs to be
  about 6 units wide on a 96 canvas — a pixel and a half once the mark is 24px —
  or it is not there at all. Brows carry the expression more than the mouth does.
- **Keep the outline weight constant** around the whole body, and let one prop —
  a bowl, a pencil, a leaf — carry the context. One prop, and it must read as a
  silhouette of its own.
- **Face front** unless the brief needs a profile. A front-facing character is
  the one that works as an avatar.
- **Check the mirror.** Flip the drawing horizontally and look again: asymmetry
  you did not intend shows up immediately.

## The check loop

`render` returns the PNG inline, so the loop is short and should be used more
than once — a project that declares no renderer is one where these are the checks
written into the handover for whoever can:

1. render at the smallest size the brief names (`width: 24`), and look — this is
   the size that decides whether the mark works;
2. render at a working size (`width: 256`) and fix the geometry that only shows
   there;
3. render on the ground it will sit on (`background: "#111111"`), and once in
   mono if the brief needs it;
4. on the last round, render the size that ships.

What the tool cannot tell you, and the handover must: whether it matches a brand
colour nobody supplied, how it looks in print, and whether the person who asked
for it likes it.
