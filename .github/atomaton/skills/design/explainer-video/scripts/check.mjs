#!/usr/bin/env bun
/**
 * check.mjs — render every frame, then look at what would be shipped.
 *
 * Three things this catches, in the order they cost money: a page that throws at
 * frame 640, a timeline whose narration does not fit the beat it describes, and a
 * box with no font for the script the narration is written in (which renders as
 * empty boxes everywhere, silently, and is invisible to every other check).
 *
 * It does not check whether the video is true. A number, a version or a price on
 * screen is the writer's to source — see SKILL.md.
 *
 *   bun .../scripts/check.mjs out/page.html            # previews into out/preview/
 *   bun .../scripts/check.mjs out/page.html --sheet    # ...plus one contact sheet
 *   bun .../scripts/check.mjs out/page.html --preview where
 *
 * A non-zero exit code means the video would be wrong: fix it, do not ship it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { previewPlan } from "./preview-plan.mjs";
import { FONT_STACK, cjkFontWorks, launchBrowser, loadPackage, resolvePackage } from "./deps.mjs";

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/g;
/**
 * How long a narration line takes, from a measurement rather than a guess.
 *
 * Five Japanese lines were synthesized with `ja-JP-NanamiNeural` and measured with
 * ffprobe and silencedetect: every file carries about 0.2s of silence before the
 * voice and 0.9s after it, so the window has to cover a second that nobody speaks.
 * That padding is the part a character count alone gets wrong — a short line in a
 * short window overruns on it. Japanese narration runs at about 5.2 characters a
 * second, and an acronym is spelled out letter by letter, which is why Latin text
 * is counted in letters at 4 a second.
 */
const RATE = { pad: 1.0, cjk: 5.2, latin: 4.0 };
const PARALLEL = 4;

const args = process.argv.slice(2);
const pagePath = args.find(a => !a.startsWith("--"));
const flag = name => args.includes(name);
const option = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!pagePath) {
  console.error("usage: check.mjs <page.html> [--preview <dir>] [--sheet]");
  process.exit(2);
}

const page = resolve(pagePath);
const previewDir = resolve(option("--preview") ?? join(dirname(page), "preview"));
const problems = [];
const notes = [];
const fail = message => problems.push(message);

// ── the browser ────────────────────────────────────────────────────────────────
const playground = resolvePackage("playwright-core");
if (!playground) {
  console.error("playwright-core is not installed where this script can find it. Run doctor.mjs.");
  process.exit(2);
}
const { chromium } = loadPackage(playground);

const { browser, via } = await launchBrowser(chromium);
const url = `${pathToFileURL(page).href}?capture=1`;

async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const p = await context.newPage();
  const errors = [];
  p.on("pageerror", error => errors.push(String(error.message ?? error)));
  p.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await p.goto(url, { waitUntil: "load" });
  return { page: p, errors };
}

let meta;
const main = await newPage();
if ((await main.page.evaluate(() => typeof window.renderFrame)) !== "function") {
  console.error(`${pagePath}: window.renderFrame is not defined. This is not a template page, or the CONTENT section broke the script.`);
  await browser.close();
  process.exit(1);
}
meta = await main.page.evaluate(() => window.VIDEO_META);
if (!meta) {
  console.error(`${pagePath}: window.VIDEO_META is not defined.`);
  await browser.close();
  process.exit(1);
}

// ── the timeline ───────────────────────────────────────────────────────────────
const timeline = meta.duration / meta.scale;   // the animation timeline the SEG/NARRATION numbers are on
const near = (a, b) => Math.abs(a - b) < 1e-6;

if (!(meta.frames > 0) || !(meta.fps > 0) || !(meta.duration > 0)) {
  fail(`VIDEO_META is unusable: frames=${meta.frames} fps=${meta.fps} duration=${meta.duration}`);
}
if (meta.duration < 15) notes.push(`duration ${meta.duration}s is under the 15s an explainer usually needs`);
if (meta.duration > 90) notes.push(`duration ${meta.duration}s is over 90s; split it into episodes`);

const segs = meta.segs ?? [];
if (segs.length === 0) fail("SEG is empty");
segs.forEach((seg, i) => {
  if (!(seg.e > seg.s)) fail(`SEG ${i + 1}: e (${seg.e}) is not after s (${seg.s})`);
  if (i === 0 && !near(seg.s, 0)) fail(`SEG 1 starts at ${seg.s}s; it must start at 0`);
  if (i > 0 && !near(segs[i - 1].e, seg.s)) fail(`SEG ${i} ends at ${segs[i - 1].e}s but SEG ${i + 1} starts at ${seg.s}s — the timeline has a gap or an overlap`);
  if (i === segs.length - 1 && !near(seg.e, timeline)) fail(`the last SEG ends at ${seg.e}s but the timeline is ${timeline}s`);
});

const narration = meta.narration ?? [];
if (narration.length === 0) notes.push("NARRATION is empty — this will be a silent video");
narration.forEach((line, i) => {
  const started = line.start - (meta.narrationLead ?? 0);
  if (!segs.some(seg => started >= seg.s * meta.scale - 1e-6 && started < seg.e * meta.scale)) {
    fail(`NARRATION ${i + 1} starts at ${line.start}s, which is outside every SEG — a line is spoken over the beat it describes`);
  }
  if (i > 0 && line.start <= narration[i - 1].start) fail(`NARRATION ${i + 1} starts at ${line.start}s, at or before line ${i}`);
  if (line.start < 0) fail(`NARRATION ${i + 1} starts before 0`);
});

// ── does each line fit the window it is spoken in? ─────────────────────────────
const rateRows = narration.map((line, i) => {
  const next = narration[i + 1];
  const window = (next ? next.start : meta.duration) - line.start;
  const cjk = (line.text.match(CJK) ?? []).length;
  const latin = (line.text.replace(CJK, " ").match(/[A-Za-z\u00c0-\u024f]+(?:['’-][A-Za-z]+)*/g) ?? []).join("").length;
  const estimate = RATE.pad + cjk / RATE.cjk + latin / RATE.latin;
  if (estimate > window) {
    fail(
      `NARRATION ${i + 1} needs about ${estimate.toFixed(1)}s in a ${window.toFixed(1)}s window ` +
        `(${cjk} characters${latin ? `, ${latin} letters` : ""}, plus the voice's own silence). ` +
        `Shorten the line, lengthen its SEG, or raise SCALE.`,
    );
  }
  return { index: i + 1, window, estimate, text: line.text };
});

// ── can this box draw the script the narration is written in? ──────────────────
const script = (narration.map(l => l.text).join("").match(CJK) ?? []).length > 0 ? "cjk" : "latin";
if (script === "cjk" && !(await cjkFontWorks(main.page))) {
  fail(
    "the narration is Japanese (or another CJK script) but this box has no font that can draw it — " +
      "every character renders as an empty box. Install one: `apt-get install fonts-noto-cjk` (Debian/Ubuntu), " +
      "`brew install --cask font-noto-sans-cjk-jp` (macOS), or the Noto Sans JP package on Windows.",
  );
}

// ── render every frame ────────────────────────────────────────────────────────
// The preview frames are decided first so a worker knows what to keep; everything
// else is rendered and thrown away, because an error at frame 641 is the point.
const plan = previewPlan(segs, meta);
const wanted = new Set(plan.map(entry => entry.frame));

const images = new Map();
const workers = await Promise.all(Array.from({ length: Math.min(PARALLEL, meta.frames) }, () => newPage()));
await Promise.all(workers.map(async ({ page: worker, errors }, index) => {
  for (let frame = index; frame < meta.frames; frame += workers.length) {
    const isWanted = wanted.has(frame);
    try {
      const data = await worker.evaluate(([f, keep]) => {
        window.renderFrame(f);
        return keep ? document.getElementById("stage").toDataURL("image/png") : null;
      }, [frame, isWanted]);
      if (isWanted && data) images.set(frame, data);
    } catch (error) {
      fail(`frame ${frame} threw: ${String(error.message ?? error).split("\n")[0]}`);
      return;
    }
    if (errors.length > 0) {
      // Reported once and cleared: the page's console keeps answering, and every
      // later frame on this worker would file the same line again.
      fail(`frame ${frame}: the page reported ${errors[0]}`);
      errors.length = 0;
    }
  }
}));

// ── previews ──────────────────────────────────────────────────────────────────
mkdirSync(previewDir, { recursive: true });
const written = [];
for (const { frame, which } of plan) {
  const data = images.get(frame);
  if (!data) { fail(`no preview frame was produced for ${which === "last" ? "the last frame" : `segment ${which + 1}`}`); continue; }
  const name = which === "last" ? "last.png" : `seg-${String(which + 1).padStart(2, "0")}.png`;
  const path = join(previewDir, name);
  writeFileSync(path, Buffer.from(data.split(",")[1], "base64"));
  written.push(path);
}

if (flag("--sheet") && images.size > 0) {
  const sheetPage = await newPage();
  const shown = plan.filter(entry => images.has(entry.frame));
  const sheet = await sheetPage.page.evaluate(([captions, frames, font]) => {
    const cols = 2, rows = Math.ceil(frames.length / cols), cw = 620, ch = 349;
    const c = document.createElement("canvas");
    c.width = cols * cw; c.height = rows * (ch + 54);
    const x = c.getContext("2d");
    x.fillStyle = "#0b1020"; x.fillRect(0, 0, c.width, c.height);
    return Promise.all(frames.map((data, i) => new Promise(done => {
      const img = new Image();
      img.onload = () => {
        const col = i % cols, row = Math.floor(i / cols);
        const ox = col * cw + 10, oy = row * (ch + 54) + 10;
        x.drawImage(img, ox, oy, cw - 20, ch - 20);
        x.fillStyle = "#dbe7ff"; x.font = `bold 20px ${font}`;
        x.fillText(captions[i] ?? "", ox, oy + ch - 2);
        done();
      };
      img.src = data;
    }))).then(() => c.toDataURL("image/png"));
  }, [
    shown.map(({ frame, which }) => (which === "last" ? `last frame (${frame})` : `${which + 1}. ${segs[which].cap || "(intro)"}`)),
    shown.map(({ frame }) => images.get(frame)),
    FONT_STACK,
  ]);
  const path = join(previewDir, "sheet.png");
  writeFileSync(path, Buffer.from(sheet.split(",")[1], "base64"));
  written.push(path);
  await sheetPage.page.context().close();
}

await Promise.all(workers.map(({ page: worker }) => worker.context().close()));
await browser.close();

// ── the report ────────────────────────────────────────────────────────────────
const pad = (s, n) => String(s).padEnd(n);
console.log(`${pagePath} · ${meta.width}×${meta.height} · ${meta.fps}fps · ${meta.duration}s · ${meta.frames} frames · browser via ${via}`);
console.log("");
console.log(pad("SEG", 5) + pad("window", 12) + "caption");
for (const seg of segs) {
  console.log(pad("", 5) + pad(`${(seg.s * meta.scale).toFixed(1)}–${(seg.e * meta.scale).toFixed(1)}s`, 12) + (seg.cap || "(intro)"));
}
console.log("");
console.log(pad("LINE", 6) + pad("at", 8) + pad("window", 9) + pad("needs", 10) + "text");
for (const row of rateRows) {
  const mark = row.estimate > row.window ? "✗" : row.estimate > row.window * 0.85 ? "~" : "✓";
  console.log(
    pad(row.index, 6) + pad(`${narration[row.index - 1].start.toFixed(1)}s`, 8) + pad(`${row.window.toFixed(1)}s`, 9) +
      pad(`${mark} ${row.estimate.toFixed(1)}s`, 10) + row.text,
  );
}
console.log("");
for (const note of notes) console.log(`note: ${note}`);
if (problems.length > 0) {
  console.log("");
  for (const problem of problems) console.error(`✗ ${problem}`);
  console.error(`\n${problems.length} problem(s). The video is not ready.`);
  process.exit(1);
}
console.log(`✓ every frame rendered, the timeline tiles, every line fits. Look at these before shipping:`);
for (const path of written) console.log(`  ${path}`);
