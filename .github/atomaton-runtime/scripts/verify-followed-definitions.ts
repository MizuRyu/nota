#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/verify-followed-definitions.ts
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { parseArgs } from "util";

// src/domain/machinery/machinery-layout.ts
var USER_ROOT = ".github/atomaton";
var RUNTIME_ROOT = ".github/atomaton-runtime";
var CONFIG_FILE = `${USER_ROOT}/config.yaml`;
var AGENT_DEFINITIONS_DIR = `${USER_ROOT}/agent-definitions`;
var PROMPT_TEMPLATE = `${USER_ROOT}/prompt-template.md`;
var SKILLS_DIR = `${USER_ROOT}/skills`;
var USER_README = `${USER_ROOT}/README.md`;
var TOOLS_DIR = `${RUNTIME_ROOT}/tools`;
var DEFAULTS_FILE = `${RUNTIME_ROOT}/defaults.yaml`;
var DELEGATES_DIR = `${USER_ROOT}/delegates`;
var DELEGATES_FILE = `${DELEGATES_DIR}/delegates.yaml`;
var TOOL_HOOKS_DIR = `${TOOLS_DIR}/hooks`;
var TOOL_PACKAGES_FILE = `${TOOLS_DIR}/packages.json`;
var RULESETS_DIR = `${USER_ROOT}/rulesets`;
var SCRIPTS_DIR = `${RUNTIME_ROOT}/scripts`;
var RELEASE_MANIFEST = ".github/atomaton-release.json";
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/verify-followed-definitions.ts
var ref = defineScript(import.meta.url);
function lines(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}
var readOrNull = (path) => existsSync(path) ? readFileSync(path, "utf8") : null;
function followedDefinitions(root, entry, overwrite, run) {
  if (entry === "") {
    return {
      problems: ["no verification entry was named for this tree, so the definitions it carries were not judged"]
    };
  }
  if (overwrite === "") {
    return {
      problems: [
        "no overwrite commit was named, so there are no bytes this tree's machinery was proved to be: " + "the release's verifier was not run"
      ]
    };
  }
  const ran = run(entry, root, overwrite);
  if (ran.refused !== undefined)
    return { problems: [ran.refused] };
  const said = lines(ran.reported ?? "");
  if (ran.status === 0) {
    return ran.reported === null ? {
      problems: [
        "the release's verification entry exited 0 without writing its answer, so nothing says the definitions were judged"
      ]
    } : { problems: said };
  }
  if (ran.status === 1) {
    const found = said.length > 0 ? said : lines(ran.stderr).map((line) => `the release's check reports: ${line}`);
    return { problems: found.length > 0 ? found : ["the release's check exited 1 without saying what it found"] };
  }
  if (ran.status === 2) {
    const reason = lines(ran.cannotCheck ?? "").join(" ") || lines(ran.stderr).join(" ") || "no reason given";
    return { problems: [`the release's own check could not judge this tree: ${reason}`] };
  }
  const detail = lines(`${ran.stderr}
${ran.stdout}`).slice(0, 5).join(" / ");
  return {
    problems: [
      `the release's verification entry exited ${ran.status ?? "on a signal"} without a verdict` + `${detail ? `: ${detail}` : ""}`
    ]
  };
}
function git(root, args) {
  const proc = Bun.spawnSync({ cmd: ["git", "-C", root, ...args], stdout: "pipe", stderr: "pipe" });
  return {
    code: proc.exitCode,
    out: proc.stdout ? proc.stdout.toString("utf8") : "",
    err: proc.stderr ? proc.stderr.toString("utf8") : ""
  };
}
function extractProved(overwrite, root, dir) {
  if (!/^[0-9a-f]{7,40}$/.test(overwrite)) {
    return { refused: `the overwrite commit ${JSON.stringify(overwrite)} is not a commit id, so nothing can be run from it` };
  }
  const known = git(root, ["cat-file", "-e", `${overwrite}^{commit}`]);
  if (known.code !== 0) {
    return {
      refused: `the overwrite commit ${overwrite} is not in this clone, so the bytes the first stage compared cannot be run: ` + `${lines(known.err).join(" ") || "git could not read it"}`
    };
  }
  const archive = join(dir, "proved.tar");
  const made = git(root, ["archive", "--format=tar", "-o", archive, overwrite, RUNTIME_ROOT, RELEASE_MANIFEST]);
  if (made.code !== 0) {
    return { refused: `the overwrite commit's runtime could not be extracted: ${lines(made.err).join(" ") || `git exited ${made.code}`}` };
  }
  const untar = Bun.spawnSync({ cmd: ["tar", "-xf", archive, "-C", dir], stdout: "pipe", stderr: "pipe" });
  if (untar.exitCode !== 0) {
    const err = untar.stderr ? untar.stderr.toString("utf8") : "";
    return { refused: `the overwrite commit's runtime could not be unpacked: ${lines(err).join(" ") || `tar exited ${untar.exitCode}`}` };
  }
  return { dir };
}
function spawnProved(entry, root, overwrite) {
  const dir = mkdtempSync(join(tmpdir(), "atomaton-proved-"));
  try {
    const proved = extractProved(overwrite, root, dir);
    if ("refused" in proved)
      return { refused: proved.refused, status: null, stdout: "", stderr: "", reported: null, cannotCheck: null };
    const program = join(proved.dir, entry);
    if (!existsSync(program)) {
      return {
        refused: `the overwrite commit ${overwrite} does not carry ${entry}, so the release's verifier is not in the tree that was proved`,
        status: null,
        stdout: "",
        stderr: "",
        reported: null,
        cannotCheck: null
      };
    }
    const report = join(proved.dir, "report.txt");
    const cannotCheck = join(proved.dir, "cannot-check.txt");
    const proc = Bun.spawnSync({
      cmd: ["bun", "run", program, "--root", resolve(root), "--report", report, "--cannot-check", cannotCheck],
      cwd: proved.dir,
      stdout: "pipe",
      stderr: "pipe"
    });
    return {
      status: proc.exitCode,
      stdout: proc.stdout ? proc.stdout.toString("utf8") : "",
      stderr: proc.stderr ? proc.stderr.toString("utf8") : "",
      reported: readOrNull(report),
      cannotCheck: readOrNull(cannotCheck)
    };
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  }
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      root: { type: "string" },
      entry: { type: "string" },
      overwrite: { type: "string" },
      report: { type: "string" }
    }
  });
  const root = values.root?.trim() ?? "";
  const report = values.report?.trim() ?? "";
  if (!root || !report) {
    console.error("usage: verify-followed-definitions.ts --root <tree> --entry <path> --overwrite <sha> --report <file>");
    process.exit(1);
  }
  const found = followedDefinitions(root, values.entry?.trim() ?? "", values.overwrite?.trim() ?? "", spawnProved);
  writeFileSync(report, found.problems.map((problem) => `${problem}
`).join(""));
  if (found.problems.length === 0) {
    console.log(`[atomaton-verify-followed-definitions] the definitions in ${root} are consistent.`);
    return;
  }
  console.error(`[atomaton-verify-followed-definitions] ${found.problems.length} problem(s) in ${root}:`);
  for (const problem of found.problems)
    console.error(`  - ${problem}`);
  process.exit(1);
}
if (import.meta.main)
  main();
export {
  followedDefinitions,
  ref
};
