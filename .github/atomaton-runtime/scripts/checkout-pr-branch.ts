#!/usr/bin/env bun
// @bun

// src/adapters/github/gh.ts
function run(cmd, env) {
  const proc = Bun.spawnSync({
    cmd,
    stdout: "pipe",
    stderr: "pipe",
    ...env === undefined ? {} : { env }
  });
  return {
    code: proc.exitCode ?? 1,
    stdout: proc.stdout ? proc.stdout.toString("utf8").trim() : "",
    stderr: proc.stderr ? proc.stderr.toString("utf8").trim() : ""
  };
}
function gitRun(...args) {
  return run(["git", ...args]);
}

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
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/script-ref.ts
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/lib/step-output.ts
import { appendFileSync } from "fs";
function writeGitHubEnv(variables) {
  const path = process.env.GITHUB_ENV;
  if (!path)
    return;
  appendFileSync(path, Object.entries(variables).map(([name, value]) => `${name}=${value}
`).join(""));
}

// src/entrypoints/machinery/checkout-pr-branch.ts
var ref = defineScript(import.meta.url);
function main() {
  const branch = (process.env.BRANCH_NAME ?? "").trim();
  if (branch === "") {
    console.log("no pull request head branch to check out; this run stays on the detached checkout");
    return 0;
  }
  const fetched = gitRun("fetch", "origin", `refs/heads/${branch}:refs/remotes/origin/${branch}`);
  if (fetched.code !== 0) {
    console.log(`::warning::could not fetch ${branch} from origin; this run stays on the detached checkout`);
    return 0;
  }
  const labelled = gitRun("checkout", "-B", branch, `refs/remotes/origin/${branch}`);
  if (labelled.code !== 0) {
    console.log(`::warning::could not check out ${branch}; this run stays on the detached checkout`);
    return 0;
  }
  writeGitHubEnv({ BRANCH: branch });
  console.log(`on the pull request's head branch: ${branch}`);
  return 0;
}
if (import.meta.main)
  process.exit(main());
export {
  ref
};
