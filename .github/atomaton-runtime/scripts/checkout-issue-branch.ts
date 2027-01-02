#!/usr/bin/env bun
// @bun

// src/adapters/github/work-tree-git.ts
var PASSED = new Set([
  "PATH",
  "HOME",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "TMPDIR",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "BUN_INSTALL_CACHE_DIR",
  "npm_config_cache",
  "PIP_CACHE_DIR",
  "CARGO_HOME"
]);
function passes(name) {
  if (PASSED.has(name))
    return true;
  if (name === "GIT_CONFIG_GLOBAL" || name === "GIT_CONFIG_NOSYSTEM")
    return true;
  return name.startsWith("GIT_") && !name.startsWith("GIT_CONFIG");
}
function workTreeGit(args, added = {}) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && passes(name))
      env[name] = value;
  }
  const user = process.env.ATOMATON_UNTRUSTED_USER ?? "";
  if (user === "")
    return { cmd: ["git", ...args], env: { ...env, ...added } };
  if (process.env.ATOMATON_UNTRUSTED_BUN_CACHE)
    env.BUN_INSTALL_CACHE_DIR = process.env.ATOMATON_UNTRUSTED_BUN_CACHE;
  const carried = Object.entries({ ...env, ...added, USER: user, LOGNAME: user }).map(([name, value]) => `${name}=${value}`);
  return { cmd: ["sudo", "-n", "-u", user, "--", "env", "-i", ...carried, "git", ...args], env: { ...env, ...added } };
}

// src/domain/machinery/bun-isolation.ts
var BUN_ISOLATION_FLAGS = ["--config=/dev/null", "--no-env-file"];
var ISOLATED_BUN = ["bun", ...BUN_ISOLATION_FLAGS].join(" ");

// src/domain/work/mention.ts
var LOGIN_PATTERN = "[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}";
var MENTION = new RegExp(`(^|[^\\w@/-])@(${LOGIN_PATTERN})\\b(?!\\/)`, "g");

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
  notModified = 0;
  record(args, requests = 1) {
    const key = endpointKey(args);
    this.counts.set(key, (this.counts.get(key) ?? 0) + requests);
  }
  recordNotModified() {
    this.notModified++;
  }
  snapshot() {
    return Object.fromEntries(this.counts);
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
    const free = this.notModified > 0 ? ` not-modified=${this.notModified}` : "";
    return `[gh-calls] total=${this.total}${free} ${rows.map(([key, n]) => `${key}=${n}`).join(" ")}`;
  }
}

// src/domain/record/gh-calls.ts
var LIMIT_BUCKETS = ["core", "graphql", "search", "code_search"];
var QUOTA_COLUMNS = [
  ...LIMIT_BUCKETS.map((bucket) => ["github.token", bucket]),
  ["ATOMATON_UPDATE_TOKEN", "core"],
  ["ATOMATON_UPDATE_TOKEN", "graphql"]
];

// src/adapters/github/gh-call-file.ts
import { AsyncLocalStorage } from "async_hooks";
var toolCall = new AsyncLocalStorage;

// src/adapters/github/gh-conditional.ts
var VALUE_FLAGS2 = new Set(["--jq", "-q", "-H", "--header"]);

// src/adapters/runner/pause.ts
var PAUSE_CAP_VAR = "ATOMATON_PAUSE_CAP_MS";
function capped(ms) {
  const raw = (process.env[PAUSE_CAP_VAR] ?? "").trim();
  const cap = raw === "" ? NaN : Number(raw);
  return cap >= 0 ? Math.min(ms, cap) : ms;
}
function pause(ms) {
  Bun.sleepSync(capped(ms));
}

// src/adapters/github/gh.ts
var calls = new CallCounter;
var RUN_TIMEOUT_MS = 10 * 60000;
function run(cmd, env, stdin) {
  const proc = Bun.spawnSync({
    cmd,
    stdout: "pipe",
    stderr: "pipe",
    timeout: RUN_TIMEOUT_MS,
    ...stdin === undefined ? {} : { stdin: Buffer.from(stdin) },
    ...env === undefined ? {} : { env }
  });
  const stdout = proc.stdout ? proc.stdout.toString("utf8").trim() : "";
  const stderr = proc.stderr ? proc.stderr.toString("utf8").trim() : "";
  if (!proc.exitedDueToTimeout)
    return { code: proc.exitCode ?? 1, stdout, stderr };
  const reason = `${cmd[0]} timed out after ${RUN_TIMEOUT_MS / 1000}s and was stopped`;
  return { code: 1, stdout, stderr: stderr ? `${stderr}
${reason}` : reason };
}
var METHOD_FLAGS = ["-X", "--method"];
var BODY_FLAGS = ["-f", "--raw-field", "-F", "--field", "--input", "--field-file"];
var API_WRITE_FLAGS = [...METHOD_FLAGS, ...BODY_FLAGS];
var READ_COMMANDS = new Set([
  "auth token",
  "issue list",
  "issue view",
  "label list",
  "pr checks",
  "pr diff",
  "pr list",
  "pr view",
  "release download",
  "release list",
  "release view",
  "repo view",
  "run download",
  "run list",
  "run view",
  "workflow list",
  "workflow view"
]);
var READ_RETRY_DELAY_MS = [2000, 6000];
function retryRead(what, attempt, transient) {
  let result = attempt();
  for (const delay of READ_RETRY_DELAY_MS) {
    if (result.code === 0 || !transient(result))
      return result;
    console.error(`::warning::${what} failed transiently, retrying: ${result.stderr || result.stdout}`);
    pause(delay);
    result = attempt();
  }
  return result;
}
function looksTransient(result) {
  const text = `${result.stderr} ${result.stdout}`;
  if (/HTTP (429|5[0-9][0-9])(?![0-9])/.test(text))
    return true;
  return /(timeout|timed out|connection reset|unexpected EOF|TLS handshake|temporary failure)/i.test(text);
}
function gitRun(...args) {
  const { cmd, env } = workTreeGit(args);
  return run(cmd, env);
}
function retryGitRemoteRead(command, run) {
  return retryRead(`git ${command}`, run, (result) => looksTransient(result) || /(could not resolve host|failed to connect|couldn't connect|connection (refused|timed out)|returned error: (429|5[0-9][0-9])|early EOF|RPC failed|hung up unexpectedly|GnuTLS|SSL_ERROR|HTTP\/2 stream)/i.test(result.stderr));
}

// src/adapters/github/git-network.ts
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
var TIMEOUT_MS = 10 * 60 * 1000;
var SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
function remoteUrl() {
  const repo = process.env.GITHUB_REPOSITORY ?? "";
  if (repo === "")
    throw new Error("GITHUB_REPOSITORY is not set, so there is no remote git may be handed the token for.");
  return `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${repo}`;
}
function isolatedGitEnv(gitDir, remote) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith("GIT_"))
      env[name] = value;
  }
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_DIR: gitDir,
    GIT_TERMINAL_PROMPT: "0"
  });
  const token = process.env.ATOMATON_GIT_TOKEN || process.env.GH_TOKEN || "";
  if (token !== "" && remote.startsWith("https://")) {
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = `http.${new URL(remote).origin}/.extraheader`;
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  }
  return env;
}
function borrowWorkTree(repo) {
  const common = gitRun("rev-parse", "--git-common-dir");
  if (common.code !== 0)
    return;
  const source = resolve(common.stdout);
  writeFileSync(join(repo.dir, "objects", "info", "alternates"), `${join(source, "objects")}
`);
  try {
    const path = join(source, "shallow");
    if (statSync(path).isFile()) {
      const shallow = readFileSync(path, "utf8").split(`
`).filter((line) => SHA.test(line));
      if (shallow.length > 0)
        writeFileSync(join(repo.dir, "shallow"), `${shallow.join(`
`)}
`);
    }
  } catch {}
  const listed = gitRun("for-each-ref", "--format=%(objectname)");
  const shas = [...new Set(listed.stdout.split(`
`).filter((line) => SHA.test(line)))];
  if (shas.length === 0)
    return;
  const held = repo.git(["cat-file", "--batch-check=%(objectname)"], { stdin: `${shas.join(`
`)}
` });
  const updates = held.stdout.split(`
`).filter((line) => SHA.test(line)).map((sha) => `create refs/have/${sha} ${sha}
`);
  repo.git(["update-ref", "--stdin"], { stdin: updates.join("") });
}
function openPrivateRepo() {
  const url = remoteUrl();
  const dir = mkdtempSync(join(tmpdir(), "atomaton-git-"));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  process.once("exit", remove);
  const repo = {
    dir,
    git(args, options = {}) {
      const env = { ...isolatedGitEnv(dir, url), ...options.env };
      if (options.cwd !== undefined)
        delete env.GIT_DIR;
      const proc = Bun.spawnSync({
        cmd: ["git", ...args],
        cwd: options.cwd ?? dir,
        env,
        stdin: options.stdin === undefined ? "ignore" : Buffer.from(options.stdin),
        stdout: "pipe",
        stderr: "pipe",
        timeout: TIMEOUT_MS
      });
      const stdout = proc.stdout?.toString("utf8") ?? "";
      const stderr = proc.stderr?.toString("utf8").trim() ?? "";
      return {
        bytes: proc.stdout ?? Buffer.alloc(0),
        code: proc.exitedDueToTimeout ? 1 : proc.exitCode ?? 1,
        stdout: options.raw ? stdout : stdout.trim(),
        stderr: proc.exitedDueToTimeout ? `${stderr}
git timed out after ${TIMEOUT_MS / 1000}s and was stopped`.trim() : stderr
      };
    },
    dispose() {
      process.off("exit", remove);
      remove();
    }
  };
  const init = repo.git(["init", "--quiet", "--bare", "--template=", "--shared=0644", dir]);
  if (init.code !== 0)
    throw new Error(`could not create a private git directory: ${init.stderr}`);
  chmodSync(dir, 493);
  for (const [name, value] of [
    ["core.hooksPath", "/dev/null"],
    ["core.alternateRefsCommand", "true"],
    ["remote.origin.url", url],
    ["remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"]
  ]) {
    repo.git(["config", name, value]);
  }
  return repo;
}
function openBorrowingRepo() {
  const repo = openPrivateRepo();
  borrowWorkTree(repo);
  return repo;
}
function split(args) {
  return {
    flags: args.filter((arg) => arg.startsWith("-")),
    specs: args.filter((arg) => !arg.startsWith("-")).map((spec) => {
      const [src = "", dst] = spec.replace(/^\+/, "").split(":");
      return { force: spec.startsWith("+"), src, dst };
    })
  };
}
function gitFetch(...args) {
  const { flags, specs } = split(args);
  const repo = openBorrowingRepo();
  try {
    const fetched = retryGitRemoteRead("fetch", () => repo.git([
      "fetch",
      "--no-tags",
      ...flags,
      "origin",
      ...specs.map((spec, i) => `+${spec.src}:refs/fetched/${i}`)
    ]));
    if (fetched.code !== 0)
      return fetched;
    const safe = `safe.directory=${repo.dir}`.replaceAll("'", `'\\''`);
    return gitRun("fetch", "--no-tags", "--update-shallow", `--upload-pack=git -c '${safe}' upload-pack`, ...flags, repo.dir, ...specs.map((spec, i) => {
      const dst = spec.dst ?? `refs/remotes/origin/${spec.src.replace(/^refs\/heads\//, "")}`;
      return `${spec.force || spec.dst === undefined ? "+" : ""}refs/fetched/${i}:${dst}`;
    }));
  } finally {
    repo.dispose();
  }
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
var LOCAL_SCRIPTS_DIR = `${RUNTIME_ROOT}/local-scripts`;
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
  const fetched = gitFetch(`refs/heads/${branch}:refs/remotes/origin/${branch}`);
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
