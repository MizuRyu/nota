/**
 * Which frames check.mjs keeps as preview images, and what each one is for.
 *
 * 0.65 into the segment: far enough in that a typewriter has finished, early enough
 * that a label in flight is still over empty space rather than on the box it is
 * travelling to — a preview is a picture to judge, and a moment chosen badly reads
 * as a layout defect that is not there.
 *
 * One entry per purpose, not per frame: on a short video the last segment's
 * preview and the last frame can be the same frame, and both still get their file.
 *
 * @returns {{ frame: number, which: number | "last" }[]}  `which` is a segment index or "last"
 */
export function previewPlan(segs, { scale, fps, frames }) {
  const clamp = frame => Math.max(0, Math.min(frames - 1, frame));
  return [
    ...segs.map((seg, which) => ({ frame: clamp(Math.round((seg.s + (seg.e - seg.s) * 0.65) * scale * fps)), which })),
    { frame: frames - 1, which: "last" },
  ];
}
