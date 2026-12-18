#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/save-workspace.ts
import { existsSync as existsSync2, readdirSync as readdirSync2 } from "fs";
import { parseArgs } from "util";

// src/entrypoints/machinery/lib/atomaton-data.ts
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "fs";
import { tmpdir } from "os";
import { dirname, join, relative } from "path";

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

// src/domain/machinery/data-layout.ts
var WORKSPACE_TREE = "workspace/";
function workspaceDir(rootIssue) {
  return `${WORKSPACE_TREE}issue-${rootIssue}`;
}

// src/entrypoints/machinery/lib/atomaton-data.ts
var DATA_BRANCH = "atomaton-data";
function gitIn(cwd, ...args) {
  const proc = Bun.spawnSync({ cmd: ["git", ...args], cwd, stdout: "pipe", stderr: "pipe" });
  return {
    code: proc.exitCode ?? 1,
    stdout: proc.stdout ? proc.stdout.toString("utf8").trim() : "",
    stderr: proc.stderr ? proc.stderr.toString("utf8").trim() : ""
  };
}
function workspaceTargetPrefix(rootIssue) {
  return workspaceDir(rootIssue);
}
var DIRECTORY_MODE = 493;
var FILE_MODE = 420;
var EXECUTABLE_FILE_MODE = 493;
function copyWorkspace(source, destination) {
  const skipped = [];
  const copy = (from, to) => {
    let entries;
    try {
      entries = readdirSync(from, { withFileTypes: true });
    } catch {
      skipped.push(relative(source, from) || ".");
      return false;
    }
    mkdirSync(to, { recursive: true });
    chmodSync(to, DIRECTORY_MODE);
    for (const entry of entries) {
      if (entry.name === ".git")
        continue;
      const sourcePath = join(from, entry.name);
      const targetPath = join(to, entry.name);
      try {
        if (entry.isDirectory()) {
          copy(sourcePath, targetPath);
        } else if (entry.isSymbolicLink()) {
          symlinkSync(readlinkSync(sourcePath), targetPath);
        } else if (entry.isFile()) {
          copyFileSync(sourcePath, targetPath);
          const executable = (statSync(sourcePath).mode & 73) !== 0;
          chmodSync(targetPath, executable ? EXECUTABLE_FILE_MODE : FILE_MODE);
        } else {
          skipped.push(relative(source, sourcePath));
        }
      } catch {
        rmSync(targetPath, { recursive: true, force: true });
        skipped.push(relative(source, sourcePath));
      }
    }
    return true;
  };
  return copy(source, destination) ? skipped : undefined;
}
function saveWorkspace(prefix, sourceDir, commitMessage, restoredTree) {
  if (!existsSync(sourceDir))
    return true;
  if (gitRun("ls-remote", "--exit-code", "origin", DATA_BRANCH).code !== 0) {
    console.error(`[${DATA_BRANCH}] ${DATA_BRANCH} does not exist yet; skipping workspace save`);
    return false;
  }
  gitRun("fetch", "origin", DATA_BRANCH);
  const worktreeDir = mkdtempSync(join(tmpdir(), "atomaton-data-ws-"));
  gitRun("worktree", "add", worktreeDir, `origin/${DATA_BRANCH}`);
  let saved = false;
  try {
    gitIn(worktreeDir, "config", "user.email", "action@github.com");
    gitIn(worktreeDir, "config", "user.name", "GitHub Actions");
    for (let attempt = 1;attempt <= 5; attempt++) {
      gitIn(worktreeDir, "fetch", "origin", DATA_BRANCH);
      gitIn(worktreeDir, "reset", "--hard", `origin/${DATA_BRANCH}`);
      const target = join(worktreeDir, prefix);
      rmSync(target, { recursive: true, force: true });
      mkdirSync(dirname(target), { recursive: true });
      const skipped = copyWorkspace(sourceDir, target);
      if (skipped === undefined) {
        console.error(`[${DATA_BRANCH}] cannot read ${sourceDir}; leaving the previous workspace snapshot alone`);
        break;
      }
      for (const path of skipped) {
        console.error(`::warning::workspace snapshot: left ${path} out, because the user saving it cannot read it`);
      }
      const currentTree = gitIn(worktreeDir, "rev-parse", `HEAD:${prefix}`);
      if (restoredTree !== undefined && currentTree.code === 0 && currentTree.stdout !== restoredTree) {
        console.error(`[${DATA_BRANCH}] the workspace moved while this run worked (a sibling saved); merging its files in`);
        const listed = gitIn(worktreeDir, "ls-tree", "-r", "-z", "--name-only", "HEAD", "--", prefix);
        for (const stored of listed.stdout.split("\x00").filter(Boolean)) {
          if (existsSync(join(worktreeDir, stored)))
            continue;
          const back = gitIn(worktreeDir, "checkout", "HEAD", "--", stored);
          if (back.code !== 0) {
            console.error(`::warning::workspace snapshot: could not bring back ${stored}: ${back.stderr || back.stdout || "(no output)"}`);
          }
        }
      }
      gitIn(worktreeDir, "rm", "-r", "--cached", "--quiet", "--ignore-unmatch", "--", prefix);
      gitIn(worktreeDir, "add", "--all", "--", prefix);
      if (gitIn(worktreeDir, "diff", "--cached", "--quiet").code === 0) {
        saved = true;
        break;
      }
      gitIn(worktreeDir, "commit", "-m", commitMessage);
      if (gitIn(worktreeDir, "push", "origin", `HEAD:${DATA_BRANCH}`).code === 0) {
        saved = true;
        break;
      }
      console.error(`[${DATA_BRANCH}] workspace push attempt ${attempt} failed (concurrent push) -- retrying`);
      Bun.sleepSync(attempt * 2000);
    }
  } finally {
    gitRun("worktree", "remove", "--force", worktreeDir);
    rmSync(worktreeDir, { recursive: true, force: true });
  }
  return saved;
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

// src/entrypoints/machinery/save-workspace.ts
var ref = defineScript(import.meta.url);
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      "root-issue": { type: "string" },
      source: { type: "string" },
      agent: { type: "string" },
      "restored-tree": { type: "string" }
    }
  });
  const root = values["root-issue"];
  const source = values.source;
  if (!root || !source) {
    console.error("usage: save-workspace.ts --root-issue N --source PATH [--agent NAME]");
    process.exit(2);
  }
  if (!existsSync2(source)) {
    console.error(`[atomaton-workspace] ${source} does not exist; nothing to save`);
    return;
  }
  const prefix = workspaceTargetPrefix(root);
  let count = 0;
  let saved = false;
  try {
    count = readdirSync2(source).length;
    saved = saveWorkspace(prefix, source, `atomaton: workspace for issue #${root}${values.agent ? ` (${values.agent})` : ""} \u2014 ${count} entries`, values["restored-tree"] || undefined);
  } catch (error) {
    console.error(`[atomaton-workspace] could not save ${prefix}: ${error.message}`);
  }
  console.error(saved ? `[atomaton-workspace] saved ${count} entries to ${prefix}` : `[atomaton-workspace] WARN could not save ${prefix}; the next run on this issue starts without these files`);
}
if (import.meta.main)
  main();
export {
  ref
};
