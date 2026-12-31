// @bun
// src/entrypoints/machinery/record-gh-calls.ts
import { rmSync as rmSync2, writeFileSync as writeFileSync2 } from "fs";
import { join as join2 } from "path";
import { parseArgs } from "util";

// src/adapters/github/gh-call-file.ts
import { AsyncLocalStorage } from "async_hooks";
import { appendFileSync, existsSync, readFileSync } from "fs";

// src/domain/record/gh-calls.ts
var LIMIT_BUCKETS = ["core", "graphql", "search", "code_search"];
var UNTRUSTED_SUFFIX = "@untrusted";
var TOOL_NAME = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
var GH_CALLS_FILE_ENV = "ATOMATON_GH_CALLS_FILE";
function untrustedCallsFile(file) {
  return `${file}.untrusted`;
}
function buildGhCallRecord(lines, env, at, untrustedLines = []) {
  const counts = {};
  const coreUsed = {};
  const graphqlUsed = {};
  const limits = new Map;
  let notModified = 0;
  const tools = {};
  const toolUsage = (name) => tools[name] ??= { calls: 0, counts: {} };
  for (const line of parseLines(lines)) {
    if (line.toolCall !== undefined)
      toolUsage(line.toolCall).calls += 1;
    if (line.tool !== undefined)
      add(toolUsage(line.tool).counts, line.counts ?? {});
    for (const reading of line.limits ?? []) {
      const key = `${reading.token} ${reading.bucket} ${reading.at.slice(0, "YYYY-MM-DDTHH".length)}`;
      const kept = limits.get(key);
      if (!kept || reading.remaining < kept.remaining)
        limits.set(key, reading);
    }
    for (const [key, n] of Object.entries(line.counts ?? {}))
      counts[key] = (counts[key] ?? 0) + n;
    if (typeof line.notModified === "number")
      notModified += line.notModified;
    if (line.coreUsed?.start !== undefined)
      coreUsed.start = line.coreUsed.start;
    if (line.coreUsed?.end !== undefined)
      coreUsed.end = line.coreUsed.end;
    if (line.graphqlUsed?.start !== undefined)
      graphqlUsed.start = line.graphqlUsed.start;
    if (line.graphqlUsed?.end !== undefined)
      graphqlUsed.end = line.graphqlUsed.end;
  }
  for (const { toolCall } of parseLines(untrustedLines)) {
    if (typeof toolCall === "string" && TOOL_NAME.test(toolCall))
      toolUsage(`${toolCall}${UNTRUSTED_SUFFIX}`).calls += 1;
  }
  return {
    runId: env.GITHUB_RUN_ID ?? "",
    attempt: env.GITHUB_RUN_ATTEMPT ?? "",
    workflow: env.GITHUB_WORKFLOW ?? "",
    job: env.GITHUB_JOB ?? "",
    at,
    counts,
    ...Object.keys(coreUsed).length > 0 ? { coreUsed } : {},
    ...limits.size > 0 ? { limits: [...limits.values()] } : {},
    ...notModified > 0 ? { notModified } : {},
    ...Object.keys(graphqlUsed).length > 0 ? { graphqlUsed } : {},
    ...Object.keys(tools).length > 0 ? { tools } : {}
  };
}
function parseLines(lines) {
  return lines.flatMap((text) => {
    try {
      const line = JSON.parse(text);
      return line !== null && typeof line === "object" ? [line] : [];
    } catch {
      return [];
    }
  });
}
function ghCallTotal(record) {
  return Object.values(record.counts).reduce((a, b) => a + b, 0);
}
function ghCallRecordLine(record) {
  const free = record.notModified ? ` not-modified=${record.notModified}` : "";
  const { start, end } = record.graphqlUsed ?? {};
  const graphql = start !== undefined && end !== undefined ? ` graphql=${end - start}` : "";
  return `[gh-calls] workflow=${record.workflow} job=${record.job} total=${ghCallTotal(record)}${free}${graphql}`;
}
function add(into, from) {
  for (const [key, n] of Object.entries(from))
    into[key] = (into[key] ?? 0) + n;
}
var QUOTA_COLUMNS = [
  ...LIMIT_BUCKETS.map((bucket) => ["github.token", bucket]),
  ["ATOMATON_UPDATE_TOKEN", "core"],
  ["ATOMATON_UPDATE_TOKEN", "graphql"]
];

// src/adapters/github/gh-call-file.ts
var toolCall = new AsyncLocalStorage;
function readGhCallLines(file) {
  return existsSync(file) ? readFileSync(file, "utf8").split(`
`) : [];
}

// src/domain/record/metric-records.ts
var CALL_RECORDS_DIR = "metrics/records/calls";
var CALL_KEY = /^(\d+)-(\d+)-[A-Za-z_][A-Za-z0-9_-]*$/;
function parseCallKey(key) {
  const match = CALL_KEY.exec(key);
  return match ? { key, runId: match[1], attempt: match[2] } : undefined;
}
function callKey(job) {
  const suffix = job.index === undefined || job.index === "" ? "" : `-${job.index}`;
  return parseCallKey(`${job.runId}-${job.attempt}-${job.job}${suffix}`)?.key;
}
var callRecordPath = (key) => `${CALL_RECORDS_DIR}/${key}.json`;

// src/entrypoints/machinery/lib/atomaton-data.ts
import {
  chmodSync,
  copyFileSync,
  existsSync as existsSync2,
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

// src/adapters/github/gh-conditional.ts
var VALUE_FLAGS2 = new Set(["--jq", "-q", "-H", "--header"]);

// src/adapters/github/gh.ts
var calls = new CallCounter;
var RUN_TIMEOUT_MS = 10 * 60000;
function run(cmd, env) {
  const proc = Bun.spawnSync({
    cmd,
    stdout: "pipe",
    stderr: "pipe",
    timeout: RUN_TIMEOUT_MS,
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
function gitRun(...args) {
  return run(["git", ...args]);
}
function gitRunWith(options, ...args) {
  const proc = Bun.spawnSync({
    cmd: ["git", ...args],
    stdout: "pipe",
    stderr: "pipe",
    ...options.stdin !== undefined ? { stdin: Buffer.from(options.stdin) } : {},
    env: { ...process.env, ...options.env }
  });
  return {
    code: proc.exitCode ?? 1,
    stdout: proc.stdout ? proc.stdout.toString("utf8").trim() : "",
    stderr: proc.stderr ? proc.stderr.toString("utf8").trim() : ""
  };
}

// src/entrypoints/machinery/lib/atomaton-data.ts
var DATA_BRANCH = "atomaton-data";
var PUSH_ATTEMPTS = 10;
function pushBackoff(attempt) {
  if (attempt < PUSH_ATTEMPTS)
    Bun.sleepSync(Math.random() * Math.min(attempt, 5) * 1000);
}
var DATA_IDENTITY = {
  GIT_AUTHOR_NAME: "GitHub Actions",
  GIT_AUTHOR_EMAIL: "action@github.com",
  GIT_COMMITTER_NAME: "GitHub Actions",
  GIT_COMMITTER_EMAIL: "action@github.com"
};
var DATA_REFSPEC = `+refs/heads/${DATA_BRANCH}:refs/remotes/origin/${DATA_BRANCH}`;
function dataFetcher() {
  if (gitRun("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${DATA_BRANCH}`).code === 0) {
    return () => gitRun("fetch", "origin", DATA_REFSPEC);
  }
  return () => {
    const fetched = gitRun("fetch", "--depth=1", "--filter=blob:none", "origin", DATA_REFSPEC);
    gitRun("config", "--unset", "remote.origin.partialclonefilter");
    return fetched;
  };
}
function commitDataChanges(changes, commitMessage) {
  const exists = () => gitRun("ls-remote", "--exit-code", "origin", DATA_BRANCH).code === 0;
  if (!exists()) {
    const commit = gitRunWith({ env: DATA_IDENTITY }, "commit-tree", "4b825dc642cb6eb9a060e54bf8d69288fbee4904", "-m", `init: ${DATA_BRANCH} session store`);
    if (commit.code !== 0 || commit.stdout === "") {
      return `could not commit-tree: ${commit.stderr || commit.stdout || "(no output)"}`;
    }
    const created = gitRun("push", "origin", `${commit.stdout}:refs/heads/${DATA_BRANCH}`);
    if (created.code !== 0 && !exists()) {
      return `could not create ${DATA_BRANCH}: ${created.stderr || created.stdout || "(no output)"}`;
    }
  }
  const fetchTip = dataFetcher();
  const indexDir = mkdtempSync(join(tmpdir(), "atomaton-data-index-"));
  const index = { env: { ...DATA_IDENTITY, GIT_INDEX_FILE: join(indexDir, "index") } };
  const tip = `refs/remotes/origin/${DATA_BRANCH}`;
  let why;
  try {
    for (let attempt = 1;attempt <= PUSH_ATTEMPTS; attempt++) {
      const fetched = fetchTip();
      if (fetched.code !== 0) {
        why = `could not fetch ${DATA_BRANCH}: ${fetched.stderr || fetched.stdout || "(no output)"}`;
        if (attempt === 1)
          return why;
        console.error(`Fetch attempt ${attempt} failed -- retrying...`);
        pushBackoff(attempt);
        continue;
      }
      const read = gitRunWith(index, "read-tree", tip);
      if (read.code !== 0)
        return `could not read ${DATA_BRANCH}: ${read.stderr || read.stdout || "(no output)"}`;
      const entries = [];
      for (const { path, content } of changes.writes ?? []) {
        const blob = gitRunWith({ env: {}, stdin: content }, "hash-object", "-w", "--stdin");
        if (blob.code !== 0)
          return `could not hash-object ${path}: ${blob.stderr || blob.stdout || "(no output)"}`;
        entries.push(`100644 ${blob.stdout}	${path}`);
      }
      for (const path of changes.deletes ?? [])
        entries.push(`0 ${"0".repeat(40)}	${path}`);
      if (entries.length > 0) {
        const staged = gitRunWith({ ...index, stdin: `${entries.join(`
`)}
` }, "update-index", "--index-info");
        if (staged.code !== 0)
          return `could not stage the changes: ${staged.stderr || staged.stdout || "(no output)"}`;
      }
      const tree = gitRunWith(index, "write-tree", "--missing-ok");
      if (tree.code !== 0)
        return `could not write-tree: ${tree.stderr || tree.stdout || "(no output)"}`;
      if (tree.stdout === gitRun("rev-parse", `${tip}^{tree}`).stdout)
        return;
      const commit = gitRunWith(index, "commit-tree", tree.stdout, "-p", tip, "-m", commitMessage);
      if (commit.code !== 0 || commit.stdout === "")
        return `could not commit-tree: ${commit.stderr || commit.stdout || "(no output)"}`;
      const pushed = gitRun("push", "origin", `${commit.stdout}:refs/heads/${DATA_BRANCH}`);
      if (pushed.code === 0)
        return;
      why = `could not push to ${DATA_BRANCH}: ${pushed.stderr || pushed.stdout || "(no output)"}`;
      console.error(`Push attempt ${attempt} failed (concurrent push) -- refetching and retrying...`);
      pushBackoff(attempt);
    }
  } finally {
    try {
      rmSync(indexDir, { recursive: true, force: true });
    } catch {}
  }
  return why ?? `could not commit to ${DATA_BRANCH}`;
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

// src/entrypoints/machinery/record-gh-calls.ts
var ref = defineScript(import.meta.url);
function recordFileName(record) {
  return `gh-calls-${record.job}.json`;
}
function failureLine(why) {
  const lines = why.split(`
`);
  const first = lines[0] ?? "";
  const telling = lines.find((line) => /^\s*(!|error:|fatal:)/.test(line));
  return telling === undefined || telling === first ? first : `${first} / ${telling.trim()}`;
}
function keepGhCallRecord(record, options, deps) {
  const content = `${JSON.stringify(record)}
`;
  const key = callKey({ runId: record.runId, attempt: record.attempt, job: record.job, index: options.index });
  const file = join2(options.outDir, recordFileName(record));
  deps.write(file, content);
  if (options.push) {
    if (key === undefined) {
      deps.log(`[gh-calls] not pushed: no record key for run=${record.runId} attempt=${record.attempt} job=${record.job}; keeping an artifact`);
    } else {
      let why;
      try {
        why = deps.commit({ writes: [{ path: callRecordPath(key), content }] }, `atomaton: gh calls of ${key}`);
      } catch (error) {
        why = error.message || "commit threw";
      }
      if (why === undefined) {
        deps.log(`[gh-calls] pushed ${callRecordPath(key)}`);
        try {
          deps.remove(file);
        } catch (error) {
          deps.log(`[gh-calls] could not remove the artifact's file; the collection counts it once: ${error.message}`);
        }
        return "pushed";
      }
      deps.log(`[gh-calls] push failed, keeping an artifact: ${failureLine(why)}`);
    }
  }
  return "artifact";
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { "out-dir": { type: "string" }, index: { type: "string" }, push: { type: "string" } }
  });
  try {
    const file = process.env[GH_CALLS_FILE_ENV];
    const lines = file ? readGhCallLines(file) : [];
    const untrusted = file ? readGhCallLines(untrustedCallsFile(file)) : [];
    const record = buildGhCallRecord(lines, process.env, new Date().toISOString(), untrusted);
    console.log(ghCallRecordLine(record));
    keepGhCallRecord(record, { push: values.push === "true", index: values.index, outDir: values["out-dir"] ?? "." }, {
      commit: commitDataChanges,
      write: (path, content) => writeFileSync2(path, content),
      remove: (path) => rmSync2(path, { force: true }),
      log: (line) => console.log(line)
    });
  } catch (error) {
    console.log(`[gh-calls] could not be recorded: ${error.message.split(`
`)[0]}`);
  }
}
if (import.meta.main)
  main();
export {
  failureLine,
  keepGhCallRecord,
  recordFileName,
  ref
};
