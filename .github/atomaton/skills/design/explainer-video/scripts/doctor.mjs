#!/usr/bin/env bun
/**
 * doctor.mjs — what is missing before a first video, and the command that fixes it.
 *
 *   bun .../scripts/doctor.mjs                 # everything, including a real browser launch
 *   bun .../scripts/doctor.mjs --no-browser    # skip the launch (it costs a second or so)
 *   bun .../scripts/doctor.mjs --voices ja     # also list edge-tts voices matching a prefix
 *
 * The font check runs whenever a browser started, because that is the only piece of
 * this that fails silently: a box with no font for the narration's script renders
 * every character as an empty box, and the export succeeds.
 *
 * A missing required dependency is a non-zero exit: every one of them is a failure
 * that would otherwise appear at frame 700 of an export.
 */
import { spawnSync } from "node:child_process";
import { cjkFontWorks, findEdgeTts, findMediaTool, findPython, launchBrowser, loadPackage, resolvePackage } from "./deps.mjs";

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const required = [];
const optional = [];
const rows = [];
const row = (name, state, detail) => rows.push({ name, state, detail });
const HINT = {
  playwright: {
    linux: "npm i playwright-core   (in the project, or in $RUNNER_TEMP for a run)",
    darwin: "npm i playwright-core",
    win32: "npm i playwright-core",
  },
  ffmpeg: {
    linux: "apt-get install ffmpeg   ·   or npm i @ffmpeg-installer/linux-x64",
    darwin: "brew install ffmpeg",
    win32: "winget install Gyan.FFmpeg",
  },
  edge: {
    linux: "pip install edge-tts   (add --target=<dir> and PYTHONPATH=<dir> where site-packages is read-only)",
    darwin: "pip install edge-tts",
    win32: "python -m pip install edge-tts",
  },
};
const hint = key => HINT[key][process.platform] ?? HINT[key].linux;

console.log(`node ${process.version} · ${process.platform}-${process.arch}`);

// ── playwright-core, and a browser it can actually start ──────────────────────
const playwrightDir = resolvePackage("playwright-core");
let chromium;
if (!playwrightDir) {
  required.push(`playwright-core — ${hint("playwright")}`);
  row("playwright-core", "missing", hint("playwright"));
} else {
  row("playwright-core", "ok", playwrightDir);
  ({ chromium } = loadPackage(playwrightDir));
}

if (chromium && !flag("--no-browser")) {
  try {
    const { browser, via } = await launchBrowser(chromium);
    row("chromium", "ok", `started via ${via}`);
    // Measured with the stack the template draws with, so this answer and
    // `check.mjs`'s cannot disagree about the same box.
    const page = await browser.newPage();
    const drawsJapanese = await cjkFontWorks(page);
    await page.context().close();
    if (drawsJapanese) {
      row("CJK font", "ok", "Japanese text renders");
    } else {
      required.push(
        "a CJK font — every Japanese character will render as an empty box. " +
          "apt-get install fonts-noto-cjk (Debian/Ubuntu), brew install --cask font-noto-sans-cjk-jp (macOS), " +
          "or the Noto Sans JP package on Windows",
      );
      row("CJK font", "missing", "Japanese text renders as empty boxes");
    }
    await browser.close();
  } catch (error) {
    required.push(`a browser Chromium can launch — ${hint("playwright")} provides the library, not the browser; a box with Chrome or Edge installed needs nothing more`);
    row("chromium", "missing", `${String(error.message).split("\n")[0]} — no installed Chrome/Edge/Chromium found`);
  }
} else if (chromium) {
  row("chromium", "skipped", "--no-browser");
}

// ── ffmpeg / ffprobe ──────────────────────────────────────────────────────────
for (const tool of ["ffmpeg", "ffprobe"]) {
  const found = findMediaTool(tool);
  if (!found) {
    const line = `${tool} — ${hint("ffmpeg")}`;
    if (tool === "ffmpeg") required.push(line); else optional.push(line);
    row(tool, "missing", hint("ffmpeg"));
    continue;
  }
  const version = spawnSync(found.path, ["-version"], { encoding: "utf8" });
  row(tool, "ok", `${found.via}: ${(version.stdout ?? "").split("\n")[0]?.slice(0, 60)}`);
  if (tool === "ffmpeg") {
    // The two encoders a video and its narration are muxed with. A build without
    // them exits 0 on `-version` and fails at the end of a long export.
    const encoders = spawnSync(found.path, ["-hide_banner", "-encoders"], { encoding: "utf8" });
    for (const encoder of ["libx264", "aac"]) {
      if (!(encoders.stdout ?? "").includes(encoder)) required.push(`ffmpeg is built without ${encoder} — install a full build`);
    }
  }
}

// ── python + edge-tts ─────────────────────────────────────────────────────────
const python = findPython();
row("python", python ? "ok" : "missing", python ?? "python3 / python not on PATH");
const edge = findEdgeTts();
if (edge.ok) {
  row("edge-tts", "ok", `${edge.version} via ${edge.python}`);
} else {
  optional.push(`edge-tts — ${hint("edge")} (narration; without it the video is silent)`);
  row("edge-tts", "missing", edge.why);
}

if (option("--voices") && edge.ok) {
  const prefix = option("--voices");
  const list = spawnSync(edge.python, ["-m", "edge_tts", "--list-voices"], { encoding: "utf8" });
  const voices = (list.stdout ?? "").split("\n").filter(l => l.startsWith(prefix));
  console.log(`\nvoices starting with "${prefix}" (${voices.length}):`);
  for (const voice of voices.slice(0, 20)) console.log(`  ${voice}`);
}

// ── the report ────────────────────────────────────────────────────────────────
console.log("");
for (const { name, state, detail } of rows) {
  const mark = state === "ok" ? "✓" : state === "skipped" ? "·" : "✗";
  console.log(`${mark} ${name.padEnd(16)} ${detail}`);
}
console.log("");
if (required.length > 0) {
  console.log("required, missing:");
  for (const line of required) console.log(`  - ${line}`);
}
if (optional.length > 0) {
  console.log("optional, missing:");
  for (const line of optional) console.log(`  - ${line}`);
}
if (required.length === 0) console.log("✓ everything a narrated MP4 needs is here.");
process.exit(required.length > 0 ? 1 : 0);
