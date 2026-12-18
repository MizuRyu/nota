# What this skill took, and what it changed

Both sources are MIT; the licence texts are in `LICENSE.txt` beside this file.

## `junjie721/canvas-explainer-videos` — code

Copyright (c) 2026 WANG JUN · https://github.com/junjie721/canvas-explainer-videos

The architecture is theirs: one HTML file whose Canvas draws every frame, a
picture that is a pure function of the frame number (`renderFrame(n)`), a CONTENT
section that is the only part a writer edits, `canvas.toDataURL` plus parallel
pages for export, and ffmpeg for the mux. The helper vocabulary in
`template.html` (`prog` / `vis` / `ease` / `rnd`, `box` / `arrow` / `packet` /
`panel`, the segmented progress bar, the `?capture=1` export flag) is theirs too.

What changed:

- **No music and no browser speech.** Their template synthesizes a soundtrack with
  Web Audio and previews narration with `speechSynthesis`. Both were removed: the
  soundtrack is mixed under nothing here, and the narration has to be the voice
  `edge-tts` actually produced, so a browser preview that sounds different would be
  a second source of truth. The preview now animates silently, and the audio exists
  only in the exported MP4.
- **The example is Japanese**, follows the beat sheet in `SKILL.md`, and runs 30
  seconds. The font stacks name Japanese faces, because a box without one draws
  every CJK character as an empty box.
- **`scripts/` is a rewrite**, not a copy: `check.mjs`, `make-video.mjs` and
  `doctor.mjs` were written for this tree. What they keep from the original is the
  interface (`?capture=1`, `window.renderFrame`, `window.VIDEO_META`) and the shape
  of the checks — every frame rendered, the timeline tiling, narration fit against
  its window, previews written for a human to look at. What they add: dependency
  resolution across the several `node_modules` roots a run can have, a font-coverage
  check, a measured narration-length model, concatenation instead of mixing (so the
  audio level does not depend on which ffmpeg build is installed), and the real
  measured length of each line reported as it is placed.
- Their `references/` documents, `agents/` definitions, `install.mjs` and worked
  examples were not taken.

## `addsumtech/topic-to-video` — no code

Copyright (c) 2026 Leo-Lyu · https://github.com/addsumtech/topic-to-video

The beat sheet (hook → tension → mechanism → boundary → payoff), "one claim per
segment", and the rule that a number without a source is not spoken are taken from
that project's way of structuring an explainer. No file, line or code was copied;
`SKILL.md` carries the ideas, restated for this skill.
