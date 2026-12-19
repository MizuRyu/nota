#!/usr/bin/env bun
// @bun

// src/domain/delivery/api-usage.ts
var VALUE_FLAGS = new Set([
  "-X",
  "--method",
  "-f",
  "--raw-field",
  "-F",
  "--field",
  "-H",
  "--header",
  "-q",
  "--jq",
  "-t",
  "--template",
  "--input",
  "-R",
  "--repo",
  "--cache",
  "--hostname"
]);
function endpointKey(args) {
  const positional = [];
  for (let i = 0;i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("-")) {
      if (VALUE_FLAGS.has(arg))
        i++;
      continue;
    }
    positional.push(arg);
  }
  if (positional[0] !== "api")
    return positional.slice(0, 2).join(" ") || "(none)";
  const path = (positional[1] ?? "(none)").split(/[?#]/)[0].replace(/^\//, "");
  return `api ${path.replace(/^repos\/[^/]+\/[^/]+/, "repos/:repo").replace(/\/\d+(?=\/|$)/g, "/:n")}`;
}

class CallCounter {
  counts = new Map;
  record(args) {
    const key = endpointKey(args);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }
  get total() {
    let sum = 0;
    for (const n of this.counts.values())
      sum += n;
    return sum;
  }
  summary() {
    if (this.total === 0)
      return "";
    const rows = [...this.counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return `[gh-calls] total=${this.total} ${rows.map(([key, n]) => `${key}=${n}`).join(" ")}`;
  }
}

// src/adapters/github/gh.ts
var calls = new CallCounter;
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

// src/entrypoints/machinery/checkout-issue-branch.ts
var ref = defineScript(import.meta.url);
function main() {
  const resumed = (process.env.BRANCH_NAME ?? "").trim();
  const stack = (process.env.STACK_BRANCH ?? "").trim();
  const base = (process.env.BASE_BRANCH ?? "").trim();
  if (resumed !== "")
    writeGitHubEnv({ BRANCH: resumed });
  const detach = resumed === "" && stack !== "";
  const branch = resumed !== "" ? resumed : detach ? stack : base;
  if (branch === "") {
    console.log("no branch to start from; this run stays on the checkout it has");
    return 0;
  }
  const fetched = gitRun("fetch", "origin", `refs/heads/${branch}:refs/remotes/origin/${branch}`);
  if (fetched.code !== 0) {
    console.error(`::error::could not fetch ${branch} from origin: ${fetched.stderr || fetched.stdout}`);
    return 1;
  }
  const tip = `refs/remotes/origin/${branch}`;
  const checkedOut = detach ? gitRun("checkout", "--detach", tip) : gitRun("checkout", "-B", branch, tip);
  if (checkedOut.code !== 0) {
    console.error(`::error::could not check out ${branch}: ${checkedOut.stderr || checkedOut.stdout}`);
    return 1;
  }
  console.log(`${detach ? "detached on" : "on"} the branch this run starts from: ${branch}`);
  return 0;
}
if (import.meta.main)
  process.exit(main());
export {
  ref
};
