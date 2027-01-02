---
name: explainer-video
description: Load when a run must deliver a short narrated explainer video — a concept, a flow, a mechanism, 15–90 seconds with spoken narration — drawn from one HTML canvas file, narrated with edge-tts and muxed to MP4, then checked frame by frame and looked at before it is published.
---

# Recording an explainer

One self-contained HTML file draws every frame on a Canvas; `edge-tts` speaks the
narration; ffmpeg muxes the two into an MP4. No image assets, no stock footage, no
editor — which is also the constraint: what you cannot draw in code, you do not
show.

**The picture is a pure function of the frame number.** `renderFrame(n)` may read
`SEG`, `NARRATION` and `n`, and nothing else — no `Date.now()`, no `Math.random()`
(the template's seeded `rnd` is there for that). Frame 400 has to be the same
picture on every machine and in every re-render, or the preview you looked at is
not the video you shipped.

## Two rules that outrank the rest of this file

**1. Look at the previews before you deliver.** `check.mjs` proves every frame
renders and that the words fit their time. It cannot see that a label sits on top
of an arrow, that two panels overlap, or that a caption is cut off by the edge.
Look at `preview/sheet.png` — one glance at the whole arc — and at any
`preview/seg-*.png` whose layout you changed, then say in the delivery what you
saw. A video nobody looked at is a file whose content the run does not know.

**2. The template may be left behind.** It exists so that a first video takes
minutes, not so that every video looks like this one. The interface below is the
contract; the layout, palette, motion vocabulary and even the "dark grid with
rounded cards" look are not. If the topic wants a different grammar — a scale, a
timeline, a side-by-side, a single number growing — draw that, and keep only what
`check.mjs` and `make-video.mjs` rely on:

| Kept | Because |
| --- | --- |
| `renderFrame(n)` pure, defined on `window` | the exporter calls it once per frame |
| `window.VIDEO_META` — `fps`, `width`, `height`, `scale`, `duration`, `frames`, `narration` (real seconds), `segs` | the exporter and the checker read the timeline from it |
| `?capture=1` renders frame 0 and stops | otherwise the live preview races the exporter |
| `SEG` tiles `0 ~ duration/scale` with no gap, `NARRATION` starts inside the segment it describes | `check.mjs` fails the render otherwise |

## In what order

1. **The lesson, in one sentence.** "After these seconds the viewer can answer: ___."
   A segment that does not serve that sentence is time to cut, not to fill.
2. **The beat sheet.** Open by stating what this video is for — what the viewer
   will understand or decide — in the first few seconds, then move into the Hook.
   Scale the seconds to the length you were asked for.

   | Beat | 30s | 60s | What it does |
   | --- | --- | --- | --- |
   | Goal | 0–3 | 0–5 | what this video is for — what to decide or what becomes clear |
   | Hook | 3–7 | 5–12 | a counter-intuitive fact or question — buys attention |
   | Tension | 7–12 | 12–20 | why the obvious answer fails |
   | Mechanism | 12–21 | 20–39 | how it actually works: the "why", not the "what" |
   | Boundary | 21–25 | 39–48 | where the rule breaks — stops over-generalising |
   | Payoff | 25–30 | 48–60 | what to do with it: a rule of thumb, not a slogan |

   When the video asks the viewer to make a decision, spend the body explaining
   every option and how they differ — not only the recommended one — so the viewer
   can choose from watching alone without reading accompanying prose.

3. **One claim per screen, simple motion.** Write the sentence first, then design
   a picture that *proves* it. A segment needing two sentences or two ideas on
   screen is two segments. Keep motion strictly explanatory — reveal items in the
   order they are discussed and move a highlight or pointer to what changes — and
   leave out decorative animation. Nothing checks this; it is the difference
   between a lesson and a slideshow.
4. **Show the real artifact, then point at it.** Do not settle for abstract boxes
   and generic labels. Reproduce the actual comment body, UI screen, command
   output, or configuration lines in canvas layout, then draw a red box,
   highlight, or arrow on the exact part that reacts or changes so the viewer sees
   what you mean immediately.
5. **Every fact.** A number, an ID, a version, a price or a statistic that appears
   on screen comes from a real run, or is labelled as illustrative. `check.mjs`
   never validates facts, and a plausible invented number is the fastest way to
   lose the audience that would have trusted the rest.

   | What is on screen | Where the real value comes from |
   | --- | --- |
   | a count, a size, a split point | run the thing and paste its output |
   | a version | the tool's own `--version` |
   | a price, a limit, a latency | the vendor's documented figure, or your own measurement |
   | anything you did not measure | label it: 「例」 / "illustrative" |

6. **The narration**, written before the drawing. One idea per line, spoken
   register, concrete numbers instead of adjectives, numbers spelled the way they
   should be read.
7. **The picture** — copy `template.html`, edit only the CONTENT section first.
8. `check.mjs` until every line is ✓.
9. **Look** at the previews.
10. `make-video.mjs`, then publish.

## Narration: voice, and how much fits

Spoken narration is the default; use `--no-audio` only as a temporary motion
check. Include the three anchors in the spoken script, not only on screen: the
opening goal (what this video is for), what the red box or highlight is pointing
to on the real artifact, and — when asking for a decision — how each option
differs.

`--voice` picks an `edge-tts` voice. Measured against the live voice list:

| Language | Default | Alternative |
| --- | --- | --- |
| Japanese | `ja-JP-NanamiNeural` (female) | `ja-JP-KeitaNeural` (male) |
| anything Latin | `en-US-AriaNeural` | any name `doctor.mjs --voices en-US` lists |

`edge-tts` needs the network. Without it there is no narration; the scripts stop
rather than substituting a system voice nobody listened to.

**How long a line takes**, measured on `ja-JP-NanamiNeural` with ffprobe and
silencedetect: about 5.2 Japanese characters a second, plus roughly 0.2s of silence
before the voice and 0.9s after it. So a line needs `1.0 + characters / 5.2`
seconds, and a 5-second window holds about twenty characters — the padding is what
a character count alone gets wrong. `check.mjs` uses exactly this model, and
`make-video.mjs` re-measures the real files and refuses to place a line that would
run into the next one.

Length: **15–90 seconds** is what an explainer is for. With narration, staying under
about 45 seconds is easier to write well; above 60, use six to eight segments of at
most fifteen seconds each, or split it into episodes.

## The scripts

`${ATOMATON_MACHINERY_ROOT:-.}` is where a run's copy of the machinery lives; the
settlement in the shell has the checkout as the fallback, so these are the paths to
paste.

| Script | What it does |
| --- | --- |
| `scripts/doctor.mjs` | what is missing and the install command for this platform, whether a browser starts, and whether it can draw the narration's script |
| `scripts/check.mjs` | renders every frame, validates the timeline, prices each line against its window, writes previews |
| `scripts/make-video.mjs` | frames → `edge-tts` narration → MP4 |

```bash
bun "${ATOMATON_MACHINERY_ROOT:-.}/.github/atomaton/skills/design/explainer-video/scripts/doctor.mjs"
bun "${ATOMATON_MACHINERY_ROOT:-.}/.github/atomaton/skills/design/explainer-video/scripts/check.mjs" out/page.html --sheet
bun "${ATOMATON_MACHINERY_ROOT:-.}/.github/atomaton/skills/design/explainer-video/scripts/make-video.mjs" out/page.html
```

They are plain ESM with no build step, so `node` runs them too. That is worth
knowing because `bun` keeps a transpile cache under `$HOME`: on a box where `$HOME`
is read-only the command above stops with `bun is unable to write files to tempdir:
EACCES`, and either `BUN_INSTALL_CACHE_DIR=<a writable directory>` or `node` is the
way through.

`check.mjs` exits non-zero when the video would be wrong: a frame that throws, a
timeline with a gap or an overlap, a narration line outside the segment it
describes, a line too long for its window, or **no font for the script the
narration is written in** — which draws every character as an empty box everywhere
in the video and is invisible to every other check. `doctor.mjs` measures that same
font, with the same stack and the same probe, before the first frame is rendered.

`make-video.mjs` writes the MP4 next to the page (`--out` to move it), keeps the
frames under `build/` so `--reuse` can re-mux without re-rendering, and prints the
measured length of every line as it places it. `--no-audio` makes a silent video
for checking motion.

## What is not checked

Facts. Whether the picture matches the words. Whether the video teaches anything.
Those are the writer's, and the previews are where the picture half of it is caught.

## Delivering it

Publish the MP4 the way this project publishes any document — `publish_draft` for a
run, or the path itself when a person asked for a file. Then say in the delivery:
the duration, the resolution, the voice, and what you saw in the previews. A human
who reads "40 秒 / 1280×720 / Ja-Nanami、プレビュー5枚を見た、4枚目で字幕が右端に
寄っていたので直した" knows whether to open it. "動画を作りました" tells them nothing.
