#!/usr/bin/env bun
/**
 * deps.mjs — where the four things this skill drives are found.
 *
 * The scripts live in the shipped tree, which is not where a package installed for
 * a run necessarily sits: `tools.packages.bun` in a project's `config.yaml` puts
 * libraries beside the machinery, and a skill directory is a long walk away from
 * there. So resolution asks each place a dependency plausibly is, in order, and
 * reports which one answered — `doctor.mjs` prints that, and every check starts
 * from the same answer.
 *
 * Nothing here installs anything. What is missing is named with the command that
 * supplies it, because an install this skill chose for you is one you did not
 * choose.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

/** Every directory whose `node_modules` a dependency could be under, nearest first. */
export function moduleRoots(extra = []) {
  const roots = [...extra];
  if (process.env.NODE_PATH) roots.push(...process.env.NODE_PATH.split(delimiter));
  const run = process.env.RUNNER_TEMP;
  if (run) roots.push(run);                                   // where tools.packages.bun installs
  const machinery = process.env.ATOMATON_MACHINERY_ROOT;
  if (machinery) roots.push(dirname(resolve(machinery)));      // ...and one level above it
  roots.push(process.cwd(), homedir());
  // Walk up from this file too, so a plain `npm i playwright-core` at a project root works.
  for (let dir = dirname(fileURLToPath(import.meta.url)); dir !== dirname(dir); dir = dirname(dir)) roots.push(dir);
  return [...new Set(roots)];
}

/**
 * A package's directory, or undefined.
 *
 * Resolving `package.json` rather than the entry point keeps this one lookup for a
 * package whose `main` the caller does not know, and a package that has no
 * `package.json` (some installers ship a bare binary) is found by the second pass.
 */
export function resolvePackage(name, roots = moduleRoots()) {
  try {
    return dirname(require.resolve(`${name}/package.json`, { paths: roots }));
  } catch {
    /* not resolvable from any of those roots */
  }
  for (const root of roots) {
    const direct = join(root, "node_modules", name);
    if (existsSync(join(direct, "package.json"))) return direct;
  }
  return undefined;
}

/** `require` a resolved package directory — its own entry point, whatever that is. */
export function loadPackage(dir) {
  return require(dir);
}

export function onPath(command) {
  const exts = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    for (const ext of exts) {
      const candidate = join(dir, command + ext);
      if (dir && existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

/**
 * ffmpeg / ffprobe: PATH first, then the static binaries an installer package ships.
 *
 * PATH wins because a machine with ffmpeg already on it should use the build
 * someone put there — one with the codecs they chose — and the packaged binary is
 * the fallback for a box that has none.
 */
export function findMediaTool(tool) {
  const found = onPath(tool);
  if (found) return { path: found, via: "PATH" };
  const candidates = [`@${tool}-installer/${tool}`, `@${tool}-installer/${process.platform}-${process.arch}`];
  for (const name of candidates) {
    const dir = resolvePackage(name);
    if (!dir) continue;
    // The platform packages are a binary and a manifest with no `main` at all — the
    // wrapper above them is what turns the manifest into a path — so the binary is
    // looked for by name before anything is required.
    const binary = join(dir, process.platform === "win32" ? `${tool}.exe` : tool);
    if (existsSync(binary)) return { path: binary, via: name };
    try {
      const { path } = loadPackage(dir);
      if (path && existsSync(path)) return { path, via: name };
    } catch {
      /* a broken install is reported as missing; doctor.mjs prints which package */
    }
  }
  return undefined;
}

/** `python3`, then `python` — whichever answers `-c` with the code given. */
export function findPython() {
  for (const command of ["python3", "python"]) {
    if (!onPath(command)) continue;
    const run = spawnSync(command, ["-c", "print('ok')"], { encoding: "utf8" });
    if (run.status === 0) return command;
  }
  return undefined;
}

/**
 * edge-tts, through the interpreter that can import it.
 *
 * `PYTHONPATH` is inherited rather than set: where the package was installed is the
 * environment's decision (`environment.system_commands` for a run, `pip --target`
 * for a person), and a skill that guessed would be right on one machine only.
 */
export function findEdgeTts() {
  const python = findPython();
  if (!python) return { ok: false, why: "no python3 or python on PATH" };
  const run = spawnSync(python, ["-c", "import edge_tts; print(edge_tts.__version__)"], { encoding: "utf8" });
  if (run.status !== 0) {
    const hint = (run.stderr ?? "").includes("No module named")
      ? "pip install edge-tts (or --target=<dir> plus PYTHONPATH=<dir>)"
      : "import edge_tts failed — run `python3 -c 'import edge_tts'` to see why";
    return { ok: false, why: hint };
  }
  return { ok: true, python, version: (run.stdout ?? "").trim() };
}

/**
 * The stack the template draws with — not `sans-serif`.
 *
 * A box with no font for a script does not fail: it paints the same empty box for
 * every character of it. The check is two different characters of one script: a
 * font that has them paints two shapes, the fallback paints one. The stack is named
 * because that is the stack the video is drawn with, and measuring a font the
 * template never asks for answers a different question.
 */
export const FONT_STACK = '"Noto Sans JP", "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, "IPAGothic", sans-serif';

/** Does `stack` paint あ and 漢 as different shapes? False means the box cannot draw Japanese. */
export async function cjkFontWorks(page, stack = FONT_STACK) {
  return page.evaluate(font => {
    const paint = character => {
      const canvas = document.createElement("canvas");
      canvas.width = 64; canvas.height = 64;
      const x = canvas.getContext("2d");
      x.fillStyle = "#000"; x.fillRect(0, 0, 64, 64);
      x.fillStyle = "#fff"; x.font = `48px ${font}`;
      x.textBaseline = "middle"; x.textAlign = "center";
      x.fillText(character, 32, 32);
      return Array.from(x.getImageData(0, 0, 64, 64).data).join(",");
    };
    return paint("あ") !== paint("漢");
  }, stack);
}

/**
 * A Chromium that will actually start.
 *
 * `playwright-core` ships no browser, so the order is: what the caller asked for,
 * the installed Chrome channels, then the executables a Linux image commonly has.
 * This is why no `playwright install` is needed, and why the answer is measured
 * rather than assumed — a channel name that resolves to a missing binary fails at
 * `launch`, not at import.
 */
export const BROWSER_JOINS = [
  { channel: "chrome" },
  { channel: "msedge" },
  { executablePath: "/usr/bin/google-chrome" },
  { executablePath: "/usr/bin/chromium" },
  { executablePath: "/usr/bin/chromium-browser" },
  { executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
];

export async function launchBrowser(chromium, attempts = BROWSER_JOINS) {
  const failures = [];
  for (const options of attempts) {
    const label = options.channel ? `channel ${options.channel}` : options.executablePath;
    if (options.executablePath && !existsSync(options.executablePath)) {
      failures.push(`${label}: not present`);
      continue;
    }
    try {
      return { browser: await chromium.launch({ ...options, args: ["--no-sandbox"] }), via: label };
    } catch (error) {
      failures.push(`${label}: ${String(error.message ?? error).split("\n")[0]}`);
    }
  }
  const error = new Error(`no Chromium would start (${failures.join("; ")})`);
  error.failures = failures;
  throw error;
}
