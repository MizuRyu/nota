---
name: visual-design
description: Load when a run designs visual work — a mascot, a logo, an icon, a palette — for a product or a document. How a design brief is set, how candidates are judged against their own purpose, and what a design delivery has to name for the person reading it.
---

# Designing a visual deliverable in a run

## Which skill, and which tool

A **mark** — a logo, an icon, a mascot — is made as vector art: load
`vector-design`, write the SVG, and look at it the way this project's tools
allow — a renderer, where one is declared, paints it at a width and returns the
picture. That is the default, and what this skill says about the brief and about
judging a candidate applies to it unchanged.

Where an image server is declared, its `generate` draws a **picture** from a
prompt. It is the right tool when the deliverable needs photographic texture or a
painterly illustration — work whose subject cannot be decomposed into paths — and
the rest of this skill is about using it well. A project that declares no image
server has the vector path and nothing else, which is what the caller is told when
the brief asks for a photograph.

## The brief before the pixels

A design that is decided before it is drawn is the only design that can be
judged. Before the first shape is drawn, or the first `generate` call, one
paragraph names:

- **who looks at it, and where** — an app icon read at 48px survives what a
  banner cannot, and the reverse;
- **the feeling in three words** — homey, playful, precise; three, because a
  palette drawn from "warm and friendly and nostalgic" is a filter, not a mood
  board;
- **what must be legible** — the subject shape, at the smallest size it will
  run;
- **what is off-limits** — photorealism next to a flat UI, a mascot that reads
  as a competitor's mark, a palette that clashes with the product's existing
  one.

A brief missing so much that this paragraph cannot be written is not a small
gap — return to the caller with what is missing named, rather than picking for
them.

## Turning intent into calls

`generate` (an image server) draws with a text prompt. The prompt is where the
intent is spent: name the subject first, then the style, then the palette, then
the exclusions — image models weight the sentence, not the paragraph. With no
image server declared there is nothing to prompt: the same intent goes into the
SVG, and the palette and silhouette carry the decisions a prompt would have.

Draft deliberately:

- **Vary one axis per call.** Three candidates changing silhouette, then three
  changing palette — not six changing everything, which is a slot machine.
- **Draft at `low` or `medium` quality, `n: 3-4`.** The money is in the final,
  not the search: spend `high` on the one picture that ships.
- **A wordmark of real text** is where image models fail most — ask for a
  symbol mark instead, or set the text for an icon font later and design for
  its absence. If the image does carry Japanese lettering, expect it to wobble
  and check every glyph.

## Judging the model's own output

The generation results come back inline as pictures. Look at them as a
designer looks at a draft — against the brief, not against "does this look
like AI art":

- **the silhouette reads** at the smallest size the brief names — an app icon
  is judged at 48px, and a mark that needs 256px to resolve is not a mark;
- **the palette**, actually sampled from the image, works beside whatever the
  product already has — a screenshot of the product next to the candidate is
  the honest check a tool can do;
- **the feeling** matches the three words, which is a judgement written down
  per candidate, not a vibe.

State every rejection with its reason. "Rejected: reads as a hat at icon size"
is a design decision; "next one" is a discard that teaches nothing and makes
the next round weaker.

## What a delivery names

The closing report is a design handover, and a handover a person can act on
says:

- what was designed and why — the brief as received, the intent as set;
- which file is the primary mark and which the variants;
- the sizes it was made to work at, and the one check that did not happen
  (no real brand colour supplied, no small-size render checked) — named, so
  the person knows what they are still owning;
- the palette, as actual values where the work produced them — hex codes, not
  adjectives.
