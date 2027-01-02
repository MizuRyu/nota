#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/rescue-work-tree.ts
import { appendFileSync } from "fs";
import { parseArgs } from "util";

// src/domain/work/rescue.ts
var RESCUE_PREFIX = "atomaton/rescue/";
function rescueBranch(number, agent) {
  return `${RESCUE_PREFIX}${number}/${agent}`;
}
function endedNormally(endedBecause) {
  return endedBecause === "completed";
}
var META_PREFIX = "atomaton-rescue: ";
function snapshotMessage(meta) {
  return `Work of a run that has not finished

${META_PREFIX}${JSON.stringify(meta)}
`;
}
function parseSnapshotMessage(message) {
  const line = message.split(`
`).find((l) => l.startsWith(META_PREFIX));
  if (line === undefined)
    return;
  try {
    const raw = JSON.parse(line.slice(META_PREFIX.length));
    const sha = (value) => typeof value === "string" && /^[0-9a-f]{40,64}$/.test(value);
    const strings = (value) => Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
    if (!sha(raw.head))
      return;
    return {
      head: raw.head,
      mergeHeads: strings(raw.mergeHeads).filter(sha),
      unmerged: strings(raw.unmerged),
      skipped: strings(raw.skipped),
      runId: typeof raw.runId === "string" ? raw.runId.replace(/\D/g, "") : ""
    };
  } catch {
    return;
  }
}
function quotedPath(path) {
  return `\`${path.replace(/[`<>\r\n]/g, "?")}\``;
}
function pathList(paths, limit = 10) {
  const shown = paths.slice(0, limit).map(quotedPath).join(", ");
  return paths.length > limit ? `${shown} and ${paths.length - limit} more` : shown;
}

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

// src/adapters/github/git-network.ts
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";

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
function gitLsRemote(...args) {
  const repo = openPrivateRepo();
  try {
    return retryGitRemoteRead("ls-remote", () => repo.git([
      "ls-remote",
      ...args.filter((arg) => arg.startsWith("-")),
      remoteUrl(),
      ...args.filter((arg) => !arg.startsWith("-"))
    ]));
  } finally {
    repo.dispose();
  }
}

// src/entrypoints/machinery/lib/rescue.ts
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync as readFileSync2,
  readSync,
  realpathSync,
  lstatSync,
  rmdirSync,
  rmSync as rmSync2,
  writeFileSync as writeFileSync2
} from "fs";
import { dirname, join as join2, resolve as resolve2 } from "path";
var MAX_BLOB_BYTES = 90 * 1024 * 1024;
var GIT_TIMEOUT_MS = 180000;
var ZERO = "0".repeat(40);
var GITLINK = "160000";
var WORKFLOWS_DIR = ".github/workflows/";
var statePath = (dir) => join2(dir, "state.json");
var savedPath = (dir) => join2(dir, "saved.json");
var notePath = (dir) => join2(dir, "note.md");
function readJson(path) {
  try {
    return JSON.parse(readFileSync2(path, "utf8"));
  } catch {
    return;
  }
}
function rescueState(dir) {
  return readJson(statePath(dir));
}
function git(args, options) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith("GIT_"))
      env[name] = value;
  }
  const proc = Bun.spawnSync(["git", ...args], {
    cwd: options.cwd,
    env: { ...env, GIT_TERMINAL_PROMPT: "0", ...options.env },
    stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin),
    timeout: GIT_TIMEOUT_MS
  });
  return { code: proc.exitCode ?? 1, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}
function treeGit(args, options) {
  const { cmd, env } = workTreeGit(args, { GIT_TERMINAL_PROMPT: "0", ...options.env });
  const proc = Bun.spawnSync(cmd, {
    cwd: options.cwd,
    env,
    stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin),
    timeout: GIT_TIMEOUT_MS
  });
  return { code: proc.exitCode ?? 1, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}
function must(result, what) {
  if (result.code !== 0)
    throw new Error(`${what}: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout;
}
var fields = (output) => output.split("\x00").filter((part) => part !== "");
function entriesOf(output) {
  return new Map(fields(output).map((line) => {
    const tab = line.indexOf("\t");
    const [mode, second, third] = line.slice(0, tab).split(" ");
    return [line.slice(tab + 1), { mode, sha: second === "blob" || second === "commit" ? third : second }];
  }));
}
function indexInfo(paths, entries) {
  return [...paths].map((path) => {
    const entry = entries.get(path);
    return entry === undefined ? `0 ${ZERO}	${path}\x00` : `${entry.mode} ${entry.sha} 0	${path}\x00`;
  }).join("");
}
var pathOfStage = (line) => line.slice(line.indexOf("\t") + 1);
function readRepoFile(worktree, relative) {
  const expected = join2(realpathSync(worktree), ".git", relative);
  try {
    if (realpathSync(expected) !== expected)
      return;
    const fd = openSync(expected, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile())
        return;
      const bytes = new Uint8Array(stat.size);
      let offset = 0;
      while (offset < stat.size) {
        const read = readSync(fd, bytes, offset, stat.size - offset, offset);
        if (read <= 0)
          break;
        offset += read;
      }
      return bytes.subarray(0, offset);
    } finally {
      closeSync(fd);
    }
  } catch {
    return;
  }
}
var readRepoText = (worktree, relative) => {
  const bytes = readRepoFile(worktree, relative);
  return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
};
var shaLines = (text) => (text ?? "").split(`
`).map((line) => line.trim()).filter((line) => /^[0-9a-f]{40}$/.test(line));
function readHead(worktree) {
  const head = (readRepoText(worktree, "HEAD") ?? "").trim();
  if (/^[0-9a-f]{40}$/.test(head))
    return head;
  const ref = /^ref: (refs\/[^\s]+)$/.exec(head)?.[1];
  if (ref !== undefined && !ref.split("/").includes("..")) {
    const loose = shaLines(readRepoText(worktree, ref))[0];
    if (loose !== undefined)
      return loose;
    const packed = (readRepoText(worktree, "packed-refs") ?? "").split(`
`).find((line) => line.endsWith(` ${ref}`));
    const sha = shaLines(packed?.split(" ")[0])[0];
    if (sha !== undefined)
      return sha;
  }
  throw new Error("could not read HEAD of the work tree");
}
function privateGit(dir, state) {
  const gitDir = join2(dir, "repo", ".git");
  const env = {
    ...isolatedGitEnv(gitDir, remoteUrl()),
    GIT_WORK_TREE: state.worktree,
    GIT_AUTHOR_NAME: "atomaton",
    GIT_AUTHOR_EMAIL: "atomaton@users.noreply.github.com",
    GIT_COMMITTER_NAME: "atomaton",
    GIT_COMMITTER_EMAIL: "atomaton@users.noreply.github.com"
  };
  return (args, options = {}) => git(["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: dir,
    env: { ...env, GIT_INDEX_FILE: options.index ?? join2(dir, "index") },
    stdin: options.stdin
  });
}
function preparePrivateRepo(dir, state) {
  const gitDir = join2(dir, "repo", ".git");
  if (!existsSync(gitDir)) {
    must(git(["init", "--quiet", "--template=", join2(dir, "repo")], { cwd: dir }), "git init");
  }
  mkdirSync(join2(gitDir, "objects", "info"), { recursive: true });
  mkdirSync(join2(gitDir, "info"), { recursive: true });
  writeFileSync2(join2(gitDir, "objects", "info", "alternates"), `${join2(state.worktree, ".git", "objects")}
`);
  const shallow = shaLines(readRepoText(state.worktree, "shallow"));
  if (shallow.length > 0)
    writeFileSync2(join2(gitDir, "shallow"), `${shallow.join(`
`)}
`);
  writeFileSync2(join2(gitDir, "info", "exclude"), readRepoText(state.worktree, "info/exclude") ?? "");
  return privateGit(dir, state);
}
function unmergedEntries(dir, worktree, run) {
  const bytes = readRepoFile(worktree, "index");
  if (bytes === undefined)
    return [];
  const copy = join2(dir, "worktree-index");
  writeFileSync2(copy, bytes);
  return fields(must(run(["ls-files", "-u", "-z"], { index: copy }), "reading unmerged entries"));
}
function changesIn(run, head, index) {
  const parts = fields(must(run(["diff-index", "--cached", "--raw", "-z", "--no-renames", "--no-abbrev", head], { index }), "git diff-index"));
  const changes = [];
  for (let i = 0;i + 1 < parts.length; i += 2) {
    const [oldMode, newMode, oldSha, newSha] = parts[i].slice(1).split(" ");
    changes.push({ oldMode, newMode, oldSha, newSha, path: parts[i + 1] });
  }
  return changes;
}
function revertInIndex(run, index, changes) {
  if (changes.length === 0)
    return;
  const info = changes.map((c) => c.oldMode === "000000" ? `0 ${ZERO}	${c.path}\x00` : `${c.oldMode} ${c.oldSha} 0	${c.path}\x00`).join("");
  must(run(["update-index", "-z", "--index-info"], { index, stdin: info }), "git update-index");
}
function unpushable(run, changes) {
  const nested = changes.filter((c) => c.oldMode === "000000" && c.newMode === GITLINK);
  const files = changes.filter((c) => c.newMode !== "000000" && c.newMode !== GITLINK);
  if (files.length === 0)
    return nested;
  const sizes = must(run(["cat-file", "--batch-check=%(objectsize)"], { stdin: `${files.map((c) => c.newSha).join(`
`)}
` }), "git cat-file").split(`
`);
  return [...nested, ...files.filter((_, i) => Number(sizes[i]) > MAX_BLOB_BYTES)];
}
function remoteTips(run, ...refs) {
  const out = must(run(["ls-remote", remoteUrl(), ...refs]), "git ls-remote");
  return new Map(out.split(`
`).filter(Boolean).map((line) => {
    const [sha, ref] = line.split("\t");
    return [ref, sha];
  }));
}
function deleteBranch(run, state) {
  const ref = `refs/heads/${state.branch}`;
  if (!remoteTips(run, ref).has(ref))
    return;
  must(run(["push", "--quiet", remoteUrl(), `:${ref}`]), `deleting ${state.branch}`);
}
function syncRescue(dir) {
  const state = readJson(statePath(dir));
  if (state === undefined || state.disabled)
    return { outcome: "off" };
  try {
    return sync(dir, state);
  } catch (error) {
    return { outcome: "failed", why: error instanceof Error ? error.message : String(error) };
  }
}
function sync(dir, state) {
  const run = preparePrivateRepo(dir, state);
  const head = readHead(state.worktree);
  const mergeHeads = shaLines(readRepoText(state.worktree, "MERGE_HEAD"));
  for (const lock of ["index.lock", "snapshot-index.lock"])
    rmSync2(join2(dir, lock), { force: true });
  const headMarker = join2(dir, "index-head");
  if (!existsSync(headMarker) || readFileSync2(headMarker, "utf8") !== head) {
    must(run(["read-tree", head]), "git read-tree");
    writeFileSync2(headMarker, head);
  }
  const gitlinks = [...entriesOf(must(run(["ls-files", "-s", "-z"]), "git ls-files"))].filter(([, entry]) => entry.mode === GITLINK).map(([path]) => `:(exclude,literal)${path}`);
  const added = run(["add", "-A", "--ignore-errors", "--pathspec-from-file=-", "--pathspec-file-nul"], {
    stdin: [".", ...gitlinks].map((spec) => `${spec}\x00`).join("")
  });
  const unreadable = [...added.stderr.matchAll(/unable to index file '?(.+?)'?$/gm)].map((m) => m[1]);
  if (added.code !== 0 && unreadable.length === 0)
    must(added, "git add");
  const index = join2(dir, "snapshot-index");
  writeFileSync2(index, readFileSync2(join2(dir, "index")));
  const excluded = unpushable(run, changesIn(run, head, index));
  revertInIndex(run, index, excluded);
  revertInIndex(run, join2(dir, "index"), excluded.filter((c) => c.newMode === GITLINK));
  const skipped = [...unreadable, ...excluded.map((c) => c.path)];
  const tree = must(run(["write-tree"], { index }), "git write-tree").trim();
  const unmerged = mergeHeads.length > 0 ? unmergedEntries(dir, state.worktree, run) : [];
  const key = JSON.stringify([head, tree, mergeHeads, unmerged, skipped]);
  const last = readJson(savedPath(dir));
  if (last?.key === key) {
    return last.outcome === "saved" ? { outcome: "saved", skipped: last.skipped } : { outcome: "cleared" };
  }
  const headTree = must(run(["rev-parse", `${head}^{tree}`]), "git rev-parse").trim();
  const dirty = tree !== headTree || mergeHeads.length > 0 || skipped.length > 0 || head !== state.startHead && ![...remoteTips(run).values()].includes(head);
  if (!dirty) {
    deleteBranch(run, state);
    writeFileSync2(savedPath(dir), JSON.stringify({ key, outcome: "cleared", skipped }));
    return { outcome: "cleared" };
  }
  const push = (snapshotTree, notSaved) => {
    const meta = { head, mergeHeads, unmerged, skipped: notSaved, runId: state.runId };
    const parents = [head, ...mergeHeads].flatMap((p) => ["-p", p]);
    const commit = must(run(["commit-tree", snapshotTree, ...parents, "-F", "-"], { stdin: snapshotMessage(meta) }), "git commit-tree").trim();
    return run(["push", "--quiet", "--force", remoteUrl(), `${commit}:refs/heads/${state.branch}`]);
  };
  let notSaved = skipped;
  let pushed = push(tree, notSaved);
  if (pushed.code !== 0 && /workflow/i.test(pushed.stderr)) {
    const workflows = changesIn(run, head, index).filter((c) => c.path.startsWith(WORKFLOWS_DIR));
    if (workflows.length > 0) {
      revertInIndex(run, index, workflows);
      notSaved = [...skipped, ...workflows.map((c) => c.path)];
      pushed = push(must(run(["write-tree"], { index }), "git write-tree").trim(), notSaved);
    }
  }
  must(pushed, `pushing ${state.branch}`);
  writeFileSync2(savedPath(dir), JSON.stringify({ key, outcome: "saved", skipped: notSaved }));
  return { outcome: "saved", skipped: notSaved };
}
function discardRescue(dir) {
  const state = readJson(statePath(dir));
  if (state === undefined || state.disabled)
    return { outcome: "off" };
  try {
    deleteBranch(preparePrivateRepo(dir, state), state);
    return { outcome: "cleared" };
  } catch (error) {
    return { outcome: "failed", why: error instanceof Error ? error.message : String(error) };
  }
}
function restoreRescue(args) {
  const { dir, branch, runId } = args;
  const worktree = resolve2(args.worktree);
  mkdirSync(dir, { recursive: true, mode: 448 });
  const at = (...a) => treeGit(a, { cwd: worktree });
  process.chdir(worktree);
  const state = {
    worktree,
    branch,
    runId,
    startHead: must(at("rev-parse", "HEAD"), "git rev-parse HEAD").trim(),
    disabled: false
  };
  let result;
  try {
    result = apply(dir, worktree, branch, state.startHead);
  } catch (error) {
    result = { outcome: "failed", why: error instanceof Error ? error.message : String(error) };
    state.disabled = true;
  }
  writeFileSync2(statePath(dir), JSON.stringify(state));
  return result;
}
function fillFromMerge(dir, worktree, snapshot, meta) {
  const at = (...a) => treeGit(a, { cwd: worktree });
  const [incoming, ...more] = meta.mergeHeads;
  if (incoming === undefined)
    return { tree: `${snapshot}^{tree}`, unmerged: meta.unmerged, conflicts: [] };
  if (more.length > 0)
    throw new Error("the run ended merging more than one commit");
  const auto = at("merge-tree", "--write-tree", "--no-messages", "-z", meta.head, incoming);
  if (auto.code !== 0 && auto.code !== 1)
    must(auto, "git merge-tree");
  const [autoTree, ...stages] = fields(auto.stdout);
  const listed = (tree) => entriesOf(must(at("ls-tree", "-r", "-z", tree), "git ls-tree"));
  const merged = listed(autoTree);
  const paths = new Set(meta.skipped);
  for (const [path, entry] of [...listed(meta.head), ...merged])
    if (entry.mode === GITLINK)
      paths.add(path);
  const env = { GIT_INDEX_FILE: join2(worktree, ".git", "atomaton-restore-index") };
  const onIndex = (args, stdin) => must(treeGit(args, { cwd: worktree, env, stdin }), `git ${args[0]}`);
  onIndex(["read-tree", snapshot]);
  if (paths.size > 0)
    onIndex(["update-index", "-z", "--index-info"], indexInfo(paths, merged));
  const conflicted = stages.filter((line) => paths.has(pathOfStage(line)));
  return {
    tree: onIndex(["write-tree"]).trim(),
    unmerged: [...meta.unmerged.filter((line) => !paths.has(pathOfStage(line))), ...conflicted],
    conflicts: [...new Set(conflicted.map(pathOfStage))]
  };
}
function apply(dir, worktree, branch, head) {
  const at = (...a) => treeGit(a, { cwd: worktree });
  const ref = `refs/heads/${branch}`;
  const listed = gitLsRemote("--exit-code", ref);
  if (listed.code === 2)
    return { outcome: "nothing" };
  must(listed, "git ls-remote");
  const local = "refs/atomaton/rescue";
  must(gitFetch("--quiet", `+${ref}:${local}`), `fetching ${branch}`);
  const meta = parseSnapshotMessage(must(at("log", "-1", "--format=%B", local), "git log"));
  if (meta === undefined)
    throw new Error(`the tip of ${branch} is not a snapshot`);
  const unrelated = [head, ...meta.mergeHeads].some((other) => at("merge-base", other, meta.head).code !== 0);
  if (unrelated && at("rev-parse", "--is-shallow-repository").stdout.trim() === "true") {
    must(gitFetch("--quiet", "--unshallow", `${head}:refs/atomaton/rescue-head`, `+${ref}:${local}`), "deepening the checkout");
  }
  const filled = fillFromMerge(dir, worktree, local, meta);
  const side = must(treeGit(["commit-tree", filled.tree, "-p", meta.head, "-m", "rescue"], {
    cwd: worktree,
    env: {
      GIT_AUTHOR_NAME: "atomaton",
      GIT_AUTHOR_EMAIL: "atomaton@users.noreply.github.com",
      GIT_COMMITTER_NAME: "atomaton",
      GIT_COMMITTER_EMAIL: "atomaton@users.noreply.github.com"
    }
  }), "git commit-tree").trim();
  const merged = at("merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", head, side);
  if (merged.code !== 0 && merged.code !== 1)
    must(merged, "git merge-tree");
  const [tree, ...conflicts] = fields(merged.stdout);
  const parts = fields(must(at("diff-tree", "-r", "-z", "--no-renames", "--name-status", head, tree), "git diff-tree"));
  const removed = [];
  const written = [];
  for (let i = 0;i + 1 < parts.length; i += 2)
    (parts[i] === "D" ? removed : written).push(parts[i + 1]);
  for (const path of removed)
    removePath(join2(worktree, path));
  if (written.length > 0) {
    must(treeGit(["--literal-pathspecs", "checkout", tree, "--pathspec-from-file=-", "--pathspec-file-nul"], {
      cwd: worktree,
      stdin: written.map((path) => `${path}\x00`).join("")
    }), "git checkout");
  }
  must(at("reset", "--quiet"), "git reset");
  const merging = restoreMerge(worktree, head, { ...meta, unmerged: filled.unmerged }, tree, [...removed, ...written]);
  return {
    outcome: "restored",
    runId: meta.runId,
    files: removed.length + written.length,
    conflicts: [...new Set([...conflicts, ...filled.conflicts])],
    merging,
    skipped: meta.skipped
  };
}
function removePath(path) {
  try {
    if (lstatSync(path).isDirectory())
      rmdirSync(path);
    else
      rmSync2(path);
  } catch {}
}
function restoreMerge(worktree, head, meta, tree, changed) {
  const at = (...a) => treeGit(a, { cwd: worktree });
  const open = meta.mergeHeads.filter((sha) => at("merge-base", "--is-ancestor", sha, head).code !== 0);
  if (open.length === 0)
    return false;
  for (const sha of open)
    must(at("cat-file", "-e", `${sha}^{commit}`), `the merged commit ${sha}`);
  const gitDir = join2(worktree, ".git");
  mkdirSync(dirname(join2(gitDir, "MERGE_HEAD")), { recursive: true });
  writeFileSync2(join2(gitDir, "MERGE_HEAD"), `${open.join(`
`)}
`);
  writeFileSync2(join2(gitDir, "MERGE_MSG"), `Merge the base branch
`);
  writeFileSync2(join2(gitDir, "MERGE_MODE"), "");
  const after = entriesOf(must(at("ls-tree", "-r", "-z", tree), "git ls-tree"));
  const before = entriesOf(must(at("ls-tree", "-r", "-z", head), "git ls-tree"));
  const gitlinks = changed.filter((path) => (after.get(path) ?? before.get(path))?.mode === GITLINK);
  if (gitlinks.length > 0) {
    must(treeGit(["update-index", "-z", "--index-info"], { cwd: worktree, stdin: indexInfo(gitlinks, after) }), "git update-index");
  }
  const added = changed.filter((path) => !before.has(path) && after.has(path) && !gitlinks.includes(path));
  if (added.length > 0) {
    must(treeGit(["--literal-pathspecs", "add", "--intent-to-add", "--force", "--pathspec-from-file=-", "--pathspec-file-nul"], {
      cwd: worktree,
      stdin: added.map((path) => `${path}\x00`).join("")
    }), "git add");
  }
  const entries = new Map;
  for (const entry of meta.unmerged) {
    const match = /^(\d{6}) ([0-9a-f]{40}) ([123])\t([\s\S]+)$/.exec(entry);
    if (match === null || at("cat-file", "-e", match[2]).code !== 0)
      continue;
    entries.set(match[4], [...entries.get(match[4]) ?? [], entry]);
  }
  if (entries.size > 0) {
    const info = [...entries].flatMap(([path, stages]) => [`0 ${ZERO}	${path}`, ...stages]).map((line) => `${line}\x00`);
    must(treeGit(["update-index", "-z", "--index-info"], { cwd: worktree, stdin: info.join("") }), "git update-index");
  }
  return true;
}
var runName = (runId) => runId === "" ? "an earlier run" : `run ${runId}`;
function restoreNote(result, branch) {
  if (result.outcome === "nothing")
    return "";
  if (result.outcome === "failed") {
    return `\u26A0\uFE0F _The work saved on \`${branch}\` could not be put back into the work tree. The branch is left as it is, and this run's uncommitted work is not being saved._`;
  }
  const conflicts = result.conflicts.length > 0 ? ` Conflicts: ${pathList(result.conflicts)}.` : "";
  return `\u267B\uFE0F _This run started with the uncommitted work of ${runName(result.runId)}, restored from \`${branch}\` (${result.files} files).${conflicts}_`;
}
function restoreNotice(result, branch) {
  if (result.outcome === "nothing")
    return;
  if (result.outcome === "failed") {
    return `An earlier run left uncommitted work on \`${branch}\`, and it could not be put into the work tree ` + `(${result.why.slice(0, 500)}). Your own uncommitted work is not being saved this run, so commit early. ` + "Say in your report that the branch is still there.";
  }
  const lines = [
    `The work tree already holds the uncommitted work of ${runName(result.runId)}, which ended before it finished ` + `(${result.files} files, restored as uncommitted changes). Read \`git status\` and \`git diff\` before writing anything.`
  ];
  if (result.conflicts.length > 0) {
    lines.push(`The branch had moved on, and these conflict: ${pathList(result.conflicts, 50)}. Resolve the markers ` + "(a binary file holds this branch's version, without markers).");
  }
  if (result.merging)
    lines.push("A merge was under way and still is: `commit_and_push` closes it.");
  if (result.skipped.length > 0) {
    const held = result.merging ? " They hold what the merge itself gives, without the earlier run's edits." : "";
    lines.push(`Not saved, so not restored: ${pathList(result.skipped, 50)}.${held}`);
  }
  return lines.join(`
`);
}
function saveNote(result, branch) {
  if (result.outcome === "saved") {
    const skipped = result.skipped.length > 0 ? ` Not saved: ${pathList(result.skipped)}.` : "";
    return `\uD83D\uDCBE _This run did not finish. Its uncommitted work is saved on \`${branch}\`, and the next run of this agent here starts with it.${skipped}_`;
  }
  if (result.outcome === "failed") {
    return `\u26A0\uFE0F _This run's uncommitted work could not be saved at the end. \`${branch}\` holds the last snapshot taken while it ran, if there was one._`;
  }
  return "";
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

// src/entrypoints/machinery/lib/session-append.ts
import { existsSync as existsSync2, readFileSync as readFileSync3, writeFileSync as writeFileSync3 } from "fs";
function appendSessionMessage(script, path, decide) {
  if (!existsSync2(path)) {
    console.error(`${script}: ${path} does not exist; nothing to do`);
    return;
  }
  const session = JSON.parse(readFileSync3(path, "utf8"));
  const append = decide(session);
  if (append === undefined)
    return;
  session.messages = [...session.messages ?? [], { role: "user", content: append.content }];
  const serialized = JSON.stringify(session, null, 2);
  writeFileSync3(path, serialized);
  const readBack = readFileSync3(path, "utf8");
  if (readBack !== serialized) {
    throw new Error(`${script}: ${path} does not hold the message just appended (wrote ${serialized.length} bytes, read back ${readBack.length})`);
  }
  console.error(`${script}: ${append.done}`);
}

// src/entrypoints/machinery/rescue-work-tree.ts
var ref = defineScript(import.meta.url);
var DEFAULT_INTERVAL_SECONDS = 60;
function note(dir, line) {
  if (line !== "")
    appendFileSync(notePath(dir), `${line}
`);
}
async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      mode: { type: "string" },
      dir: { type: "string" },
      worktree: { type: "string" },
      number: { type: "string" },
      agent: { type: "string" },
      "run-id": { type: "string" },
      session: { type: "string" },
      "interval-seconds": { type: "string" },
      "ended-because": { type: "string" }
    }
  });
  const dir = values.dir ?? "";
  const mode = values.mode;
  if (mode === "restore" && dir && values.worktree && values.number && values.agent && values.session) {
    const branch = rescueBranch(values.number, values.agent);
    const result = restoreRescue({ dir, worktree: values.worktree, branch, runId: values["run-id"] ?? "" });
    note(dir, restoreNote(result, branch));
    const notice = restoreNotice(result, branch);
    if (notice !== undefined) {
      appendSessionMessage("rescue-work-tree", values.session, () => ({ content: notice, done: `told the agent about ${branch}` }));
    }
    if (result.outcome === "failed")
      console.log(`::warning::could not restore ${branch}: ${result.why}`);
    else
      console.error(`rescue-work-tree: ${result.outcome} (${branch})`);
    return;
  }
  if (mode === "watch" && dir) {
    const interval = Number(values["interval-seconds"] ?? DEFAULT_INTERVAL_SECONDS) * 1000;
    for (;; ) {
      await Bun.sleep(interval);
      const result = syncRescue(dir);
      if (result.outcome === "off")
        return;
      if (result.outcome === "failed")
        console.error(`rescue-work-tree: ${result.why}`);
    }
  }
  if (mode === "finish" && dir) {
    const state = rescueState(dir);
    if (state === undefined)
      return;
    const normal = endedNormally(values["ended-because"]);
    const result = normal ? discardRescue(dir) : syncRescue(dir);
    if (result.outcome === "failed")
      console.log(`::warning::rescue of the work tree: ${result.why}`);
    if (!normal)
      note(dir, saveNote(result, state.branch));
    return;
  }
  console.error("usage: rescue-work-tree.ts --mode restore|watch|finish --dir DIR [...]");
  process.exit(2);
}
if (import.meta.main)
  await main();
export {
  ref
};
