#!/usr/bin/env bun
// @bun

// src/domain/machinery/bun-isolation.ts
var BUN_ISOLATION_FLAGS = ["--config=/dev/null", "--no-env-file"];
var ISOLATED_BUN = ["bun", ...BUN_ISOLATION_FLAGS].join(" ");

// src/entrypoints/machinery/verify-followed-definitions.ts
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, relative, resolve } from "path";
import { parseArgs } from "util";

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";

// src/domain/machinery/machinery-layout.ts
var USER_ROOT = ".github/atomaton";
var RUNTIME_ROOT = ".github/atomaton-runtime";
var CONFIG_FILE = `${USER_ROOT}/config.yaml`;
var MODELS_FILE = `${USER_ROOT}/models.yaml`;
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
var LOCAL_SCRIPTS_DIR = `${RUNTIME_ROOT}/local-scripts`;
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/script-ref.ts
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/verify-followed-definitions.ts
var ref = defineScript(import.meta.url);
function lines(text) {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}
var readOrNull = (path) => existsSync(path) ? readFileSync(path, "utf8") : null;
function followedDefinitions(root, entry, releaseDir, run) {
  if (entry === "") {
    return {
      problems: ["no verification entry was named for this tree, so the definitions it carries were not judged"]
    };
  }
  if (releaseDir === "") {
    return {
      problems: ["no directory holding the release's program was named, so the release's verifier was not run"]
    };
  }
  const ran = run(entry, root, releaseDir);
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
function spawnFromRelease(entry, root, releaseDir) {
  const refuse = (refused) => ({ refused, status: null, stdout: "", stderr: "", reported: null, cannotCheck: null });
  const program = resolve(releaseDir, entry);
  if (relative(resolve(releaseDir), program).startsWith("..")) {
    return refuse(`the verification entry ${entry} is outside the release directory, so it is not the release's program`);
  }
  if (!existsSync(program)) {
    return refuse(`the release directory does not carry ${entry}, so the release's verifier cannot be run`);
  }
  const out = mkdtempSync(join(tmpdir(), "atomaton-followed-"));
  try {
    const report = join(out, "report.txt");
    const cannotCheck = join(out, "cannot-check.txt");
    const proc = Bun.spawnSync({
      cmd: ["bun", ...BUN_ISOLATION_FLAGS, "run", program, "--root", resolve(root), "--report", report, "--cannot-check", cannotCheck],
      cwd: resolve(releaseDir),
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
      rmSync(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  }
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      root: { type: "string" },
      entry: { type: "string" },
      "release-dir": { type: "string" },
      report: { type: "string" }
    }
  });
  const root = values.root?.trim() ?? "";
  const report = values.report?.trim() ?? "";
  if (!root || !report) {
    console.error("usage: verify-followed-definitions.ts --root <tree> --entry <path> --release-dir <dir> --report <file>");
    process.exit(1);
  }
  const found = followedDefinitions(root, values.entry?.trim() ?? "", values["release-dir"]?.trim() ?? "", spawnFromRelease);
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
