#!/usr/bin/env bun
/**
 * make-video.mjs — frames, edge-tts narration, one MP4.
 *
 * The voice is chosen from the narration's own script unless `--voice` names one:
 * `ja-JP-NanamiNeural` for Japanese, `en-US-AriaNeural` for Latin text. Both are
 * `edge-tts` voices, which needs the network; without it this stops rather than
 * falling back to a system voice, because a voice nobody chose is a video nobody
 * checked.
 *
 *   bun .../scripts/make-video.mjs out/page.html                 # out/page.mp4
 *   bun .../scripts/make-video.mjs out/page.html --voice ja-JP-KeitaNeural
 *   bun .../scripts/make-video.mjs out/page.html --reuse         # re-mux the frames already rendered
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { findEdgeTts, findMediaTool, launchBrowser, loadPackage, resolvePackage } from "./deps.mjs";

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/g;
const VOICES = { cjk: "ja-JP-NanamiNeural", latin: "en-US-AriaNeural" };
const PARALLEL = 3;
const JPEG_QUALITY = 0.94;

const args = process.argv.slice(2);
const pagePath = args.find(a => !a.startsWith("--"));
const flag = name => args.includes(name);
const option = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!pagePath) {
  console.error("usage: make-video.mjs <page.html> [--out <file.mp4>] [--voice <edge-tts voice>] [--reuse] [--no-audio]");
  process.exit(2);
}

const page = resolve(pagePath);
const stem = page.replace(/\.[^.]+$/, "");
const outFile = resolve(option("--out") ?? `${stem}.mp4`);
const workDir = join(dirname(page), "build");
const framesDir = join(workDir, "frames");
const audioDir = join(workDir, "audio");

const die = message => {
  console.error(`✗ ${message}`);
  process.exit(1);
};
const hhmmss = seconds => {
  const m = Math.floor(seconds / 60);
  return `${String(m).padStart(2, "0")}:${(seconds - m * 60).toFixed(3).padStart(6, "0")}`;
};

// ── the tools ─────────────────────────────────────────────────────────────────
const ffmpeg = findMediaTool("ffmpeg") ?? die("ffmpeg is not installed. Run doctor.mjs — it prints the command for this platform.");
const ffprobe = findMediaTool("ffprobe");
const playwrightDir = resolvePackage("playwright-core") ?? die("playwright-core is not installed where this script can find it. Run doctor.mjs.");
const { chromium } = loadPackage(playwrightDir);

// ── the page, and what it says about itself ───────────────────────────────────
const { browser, via } = await launchBrowser(chromium);
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const sheet = await context.newPage();
const pageErrors = [];
sheet.on("pageerror", error => pageErrors.push(String(error.message ?? error)));
await sheet.goto(`${pathToFileURL(page).href}?capture=1`, { waitUntil: "load" });
const meta = await sheet.evaluate(() => window.VIDEO_META);
if (!meta) die(`${pagePath}: window.VIDEO_META is not defined — this is not a template page.`);

const narrationIsCjk = (meta.narration.map(l => l.text).join("").match(CJK) ?? []).length > 0;
const voice = option("--voice") ?? (narrationIsCjk ? VOICES.cjk : VOICES.latin);
const withAudio = !flag("--no-audio") && meta.narration.length > 0;

// ── frames ────────────────────────────────────────────────────────────────────
const frameCount = meta.frames;
const framePath = index => join(framesDir, `${String(index + 1).padStart(5, "0")}.jpg`);
const alreadyRendered = () =>
  existsSync(framesDir) && readdirSync(framesDir).filter(name => name.endsWith(".jpg")).length === frameCount;

if (flag("--reuse") && alreadyRendered()) {
  console.log(`frames: reusing ${frameCount} in ${framesDir}`);
} else {
  mkdirSync(framesDir, { recursive: true });
  // A shorter video than the last build would otherwise keep the old tail, and
  // ffmpeg reads every numbered frame it finds.
  for (const name of readdirSync(framesDir)) if (name.endsWith(".jpg")) rmSync(join(framesDir, name));
  const started = Date.now();
  const workers = [];
  for (let i = 0; i < Math.min(PARALLEL, frameCount); i++) {
    const worker = await context.newPage();
    worker.on("pageerror", error => pageErrors.push(String(error.message ?? error)));
    await worker.goto(`${pathToFileURL(page).href}?capture=1`, { waitUntil: "load" });
    workers.push(worker);
  }
  await Promise.all(workers.map(async (worker, index) => {
    for (let frame = index; frame < frameCount; frame += workers.length) {
      const data = await worker.evaluate(([f, quality]) => {
        window.renderFrame(f);
        return document.getElementById("stage").toDataURL("image/jpeg", quality);
      }, [frame, JPEG_QUALITY]);
      writeFileSync(framePath(frame), Buffer.from(data.split(",")[1], "base64"));
    }
  }));
  for (const worker of workers) await worker.close();
  const seconds = (Date.now() - started) / 1000;
  console.log(`frames: ${frameCount} rendered in ${seconds.toFixed(1)}s (${(frameCount / seconds).toFixed(1)}/s) · browser via ${via}`);
  if (pageErrors.length > 0) die(`the page threw while rendering: ${pageErrors[0]}`);
}
await browser.close();

// ── narration ─────────────────────────────────────────────────────────────────
/** Each line as its own file, timed on the real timeline, in milliseconds. */
const lines = [];
if (withAudio) {
  const edge = findEdgeTts();
  if (!edge.ok) die(`edge-tts: ${edge.why}\n  run doctor.mjs for the full picture, or --no-audio for a silent video.`);
  if (!ffprobe) die("ffprobe is needed to measure each narration line before it is placed (it ships with ffmpeg). Run doctor.mjs.");
  mkdirSync(audioDir, { recursive: true });
  const calls = meta.narration.map((line, i) => ({ ...line, index: i, path: join(audioDir, `line-${String(i + 1).padStart(2, "0")}.mp3`) }));
  for (const line of calls) {
    const started = Date.now();
    const run = spawnSync(edge.python, ["-m", "edge_tts", "--voice", voice, "--text", line.text, "--write-media", line.path], { encoding: "utf8" });
    if (run.status !== 0) die(`edge_tts failed on line ${line.index + 1}: ${(run.stderr ?? "").trim().split("\n").slice(-1)[0]}`);
    console.log(`voice: line ${line.index + 1} → ${((Date.now() - started) / 1000).toFixed(1)}s of synthesis`);
  }

  // A line that runs into the next one is the failure this measures: check.mjs
  // estimates it from character counts, and these are the real files.
  for (const [i, line] of calls.entries()) {
    const next = calls[i + 1];
    const probe = ffprobe ? spawnSync(ffprobe.path, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", line.path], { encoding: "utf8" }) : undefined;
    const length = probe && probe.status === 0 ? Number.parseFloat(probe.stdout.trim()) : undefined;
    if (length === undefined) {
      console.log(`  line ${i + 1}: length unmeasured (no ffprobe)`);
      continue;
    }
    if (!Number.isFinite(length)) die(`ffprobe gave no duration for line ${i + 1} (${line.path}): "${probe.stdout.trim()}". The file is probably not valid audio.`);
    const ends = line.start + length;
    const limit = next ? next.start : meta.duration;
    const mark = ends > limit ? "✗" : "✓";
    console.log(`  line ${i + 1}: ${hhmmss(line.start)} + ${length.toFixed(2)}s = ${hhmmss(ends)} / ${hhmmss(limit)} ${mark}`);
    if (ends > limit) die(`line ${i + 1} runs ${(ends - limit).toFixed(2)}s past where the next one starts — shorten it or lengthen its SEG.`);
    lines.push({ ...line, length });
  }
  // Silent MP4 is a valid deliverable, but a video whose narration stops early is not.
  if (lines.length > 0 && lines[lines.length - 1].start + lines[lines.length - 1].length > meta.duration) die("the last line runs past the end of the video");
}

// ── mux ───────────────────────────────────────────────────────────────────────
const ffArgs = ["-y", "-hide_banner", "-loglevel", "error", "-framerate", String(meta.fps), "-i", join(framesDir, "%05d.jpg")];
for (const line of lines) ffArgs.push("-i", line.path);

if (lines.length > 0) {
  // Placed as silence-line-silence-line… and concatenated, not mixed.
  //
  // A mix would be shorter to write and wrong twice over: `amix` divides by the
  // number of inputs, and the option that stops it (`normalize=0`) is newer than the
  // static ffmpeg many boxes have — so a one-line-at-a-time track comes out at a
  // different level depending on which ffmpeg you have, and loud enough to clip.
  // Concatenation also gives the muxed audio the video's own length, which is what
  // keeps a player from reporting a shorter file than it shows.
  const filters = [];
  const parts = [];
  let cursor = 0;
  const silence = (duration, label) => {
    if (duration <= 0.001) return;
    filters.push(`aevalsrc=0:d=${duration.toFixed(3)}:s=24000[${label}]`);
    parts.push(`[${label}]`);
  };
  lines.forEach((line, i) => {
    silence(line.start - cursor, `gap${i}`);
    filters.push(`[${i + 1}:a]aformat=sample_rates=24000:channel_layouts=mono[voice${i}]`);
    parts.push(`[voice${i}]`);
    cursor = line.start + line.length;
  });
  silence(meta.duration - cursor, "tail");
  filters.push(`${parts.join("")}concat=n=${parts.length}:v=0:a=1[a]`);
  ffArgs.push("-filter_complex", filters.join(";"), "-map", "0:v", "-map", "[a]");
}

ffArgs.push(
  "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
  "-t", String(meta.duration),
  "-movflags", "+faststart",
);
if (lines.length > 0) ffArgs.push("-c:a", "aac", "-b:a", "128k", "-ac", "1");
ffArgs.push(outFile);

const started = Date.now();
const encoded = spawnSync(ffmpeg.path, ffArgs, { encoding: "utf8" });
if (encoded.status !== 0) die(`ffmpeg failed:\n${(encoded.stderr ?? "").trim().split("\n").slice(-8).join("\n")}`);
console.log(`mux: ${((Date.now() - started) / 1000).toFixed(1)}s → ${outFile}`);

// ── what came out ─────────────────────────────────────────────────────────────
if (ffprobe) {
  const probe = spawnSync(ffprobe.path, [
    "-v", "error", "-show_entries", "format=duration,size:stream=codec_name,width,height,r_frame_rate",
    "-of", "json", outFile,
  ], { encoding: "utf8" });
  if (probe.status === 0) {
    const facts = JSON.parse(probe.stdout);
    const video = facts.streams.find(s => s.codec_name && s.width);
    const audio = facts.streams.find(s => s.codec_name === "aac");
    const size = (Number(facts.format.size) / 1024 / 1024).toFixed(1);
    console.log(`out: ${Number(facts.format.duration).toFixed(2)}s · ${video ? `${video.codec_name} ${video.width}×${video.height} ${video.r_frame_rate}` : "no video"} · ${audio ? "aac audio" : "no audio"} · ${size} MB`);
  }
}
