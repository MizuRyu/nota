#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/verify-update-overwrite.ts
import { existsSync as existsSync4, readFileSync as readFileSync5, writeFileSync as writeFileSync2 } from "fs";
import { join as join3 } from "path";
import { parseArgs } from "util";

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

// src/domain/machinery/bun-isolation.ts
var BUN_ISOLATION_FLAGS = ["--config=/dev/null", "--no-env-file"];
var ISOLATED_BUN = ["bun", ...BUN_ISOLATION_FLAGS].join(" ");

// src/domain/work/mention.ts
var LOGIN_PATTERN = "[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}";
var MENTION = new RegExp(`(^|[^\\w@/-])@(${LOGIN_PATTERN})\\b(?!\\/)`, "g");

// src/domain/delivery/api-usage.ts
function isSearchCall(args) {
  const key = endpointKey(args);
  return key.startsWith("api search/") || key.startsWith("search ");
}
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
var DEBUG_LINE = /^(?:\* Request (?:at|to|took) |\[git(?:\.exe)? .*\]$)/;
var REQUEST_LINE = /^\* Request to /;
function splitDebugStderr(stderr) {
  let requests = 0;
  const kept = [];
  for (const line of stderr.split(/\r?\n/)) {
    if (REQUEST_LINE.test(line))
      requests++;
    if (!DEBUG_LINE.test(line))
      kept.push(line);
  }
  return { requests, stderr: kept.join(`
`).trim() };
}
function looksRateLimited(text) {
  return /rate limit|HTTP 429/i.test(text);
}
function parseRateBuckets(response) {
  const resources = response?.resources;
  if (resources === null || typeof resources !== "object")
    return [];
  const buckets = [];
  for (const [name, value] of Object.entries(resources)) {
    const { limit, used, remaining, reset } = value ?? {};
    if ([limit, used, remaining, reset].some((v) => typeof v !== "number"))
      continue;
    buckets.push({ name, limit, used, remaining, reset });
  }
  return buckets;
}
function refusalLine(error, buckets, resetAt) {
  const said = error.split(/\r?\n/).find((line) => line.trim() !== "")?.trim() ?? "";
  if (buckets.length === 0)
    return `[rate-limit] refused: ${said} -- buckets unknown`;
  const empty = buckets.filter((b) => b.remaining === 0);
  const which = empty.length > 0 ? `empty: ${empty.map((b) => b.name).join(", ")}` : "no bucket empty, so a secondary limit";
  const shown = buckets.filter((b) => b.name === "core" || b.name === "graphql" || b.remaining === 0);
  const rows = shown.map((b) => `${b.name} used=${b.used}/${b.limit} reset=${resetAt(b.reset)}`);
  return `[rate-limit] refused: ${said} -- ${which} -- ${rows.join(", ")}`;
}

// src/domain/record/gh-calls.ts
var LIMIT_BUCKETS = ["core", "graphql", "search", "code_search"];
function limitReadings(buckets, token, at) {
  return LIMIT_BUCKETS.flatMap((bucket) => buckets.filter((b) => b.name === bucket).map(({ limit, remaining }) => ({ token, bucket, at, limit, remaining })));
}
var GH_CALLS_FILE_ENV = "ATOMATON_GH_CALLS_FILE";
function ghCallLine(line) {
  return JSON.stringify(line);
}
var QUOTA_COLUMNS = [
  ...LIMIT_BUCKETS.map((bucket) => ["github.token", bucket]),
  ["ATOMATON_UPDATE_TOKEN", "core"],
  ["ATOMATON_UPDATE_TOKEN", "graphql"]
];

// src/adapters/github/gh-call-file.ts
import { AsyncLocalStorage } from "async_hooks";
import { appendFileSync, existsSync, readFileSync } from "fs";
function appendGhCallLine(line, env = process.env) {
  const file = env[GH_CALLS_FILE_ENV];
  if (file)
    tryAppend(file, line);
}
function tryAppend(file, line) {
  try {
    appendFileSync(file, `${line}
`);
    return true;
  } catch {
    return false;
  }
}
var toolCall = new AsyncLocalStorage;
function currentTool() {
  return toolCall.getStore();
}

// src/adapters/github/gh-conditional.ts
import { createHash, randomBytes } from "crypto";
import { existsSync as existsSync2, lstatSync, readFileSync as readFileSync2, renameSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
var GH_ETAG_DIR_ENV = "ATOMATON_GH_ETAG_DIR";
var PAGE_SIZE = 100;
var VALUE_FLAGS2 = new Set(["--jq", "-q", "-H", "--header"]);
function planRead(args, store, identity) {
  if (store === null || args[0] !== "api")
    return { kind: "plain" };
  let path;
  let paginate = false;
  let jq = false;
  const kept = [];
  for (let i = 1;i < args.length; i++) {
    const arg = args[i];
    if (arg === "--paginate") {
      paginate = true;
      continue;
    }
    if (VALUE_FLAGS2.has(arg)) {
      const value = args[i + 1];
      if (value === undefined)
        return { kind: "plain" };
      if ((arg === "-H" || arg === "--header") && /^\s*if-(none-match|modified-since)\s*:/i.test(value)) {
        return { kind: "plain" };
      }
      if (arg === "--jq" || arg === "-q")
        jq = true;
      kept.push(arg, value);
      i++;
      continue;
    }
    if (arg.startsWith("-"))
      return { kind: "plain" };
    if (path !== undefined)
      return { kind: "plain" };
    path = arg;
  }
  if (path === undefined)
    return { kind: "plain" };
  const bare = path.replace(/^\//, "").split(/[?#]/)[0];
  if (bare === "graphql" || bare === "rate_limit")
    return { kind: "plain" };
  if (paginate && jq)
    return { kind: "plain" };
  if (paginate && !asksPageSizeOrNone(path))
    return { kind: "plain" };
  const key = createHash("sha256").update(JSON.stringify([args, identity.repo, identity.token])).digest("hex");
  if (paginate && store.isPlain(key))
    return { kind: "plain" };
  const askedPath = paginate ? withPageSize(path) : path;
  const read = store.get(key);
  const argv = ["api", askedPath, ...kept, "-i"];
  if (read !== null)
    argv.push("-H", `If-None-Match: ${read.etag}`);
  return { kind: "conditional", key, argv, kept: read, paginate };
}
function withPageSize(path) {
  const [base, query = ""] = splitQuery(path);
  if (pageSizes(query).length > 0)
    return path;
  return `${base}?${query === "" ? "" : `${query}&`}per_page=${PAGE_SIZE}`;
}
function asksPageSizeOrNone(path) {
  return pageSizes(splitQuery(path)[1] ?? "").every((size) => size === String(PAGE_SIZE));
}
function pageSizes(query) {
  return query === "" ? [] : query.split("&").filter((part) => part.startsWith("per_page=")).map((part) => part.slice("per_page=".length));
}
function splitQuery(path) {
  const at = path.indexOf("?");
  return at === -1 ? [path] : [path.slice(0, at), path.slice(at + 1)];
}
function splitIncluded(stdout) {
  const status = /^HTTP\/[0-9.]+ ([0-9]{3})\b/.exec(stdout);
  if (status === null)
    return null;
  const end = /\r?\n\r?\n/.exec(stdout);
  const head = end === null ? stdout : stdout.slice(0, end.index);
  const body = end === null ? "" : stdout.slice(end.index + end[0].length);
  const headers = new Map;
  for (const line of head.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(":");
    if (colon <= 0)
      continue;
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return { status: Number(status[1]), headers, body: body.trim() };
}
function hasNextPage(link) {
  return link !== undefined && /rel="next"/.test(link);
}
function settleRead(plan, result, store) {
  const included = splitIncluded(result.stdout) ?? (/\bHTTP 304\b/.test(result.stderr) ? notModified() : null);
  if (included === null) {
    if (plan.paginate && result.code === 0) {
      store.markPlain(plan.key);
      return { kind: "reread" };
    }
    return { kind: "done", result };
  }
  if (included.status === 304) {
    if (plan.kept === null)
      return { kind: "reread" };
    return { kind: "done", result: { code: 0, stdout: plan.kept.stdout, stderr: "" }, notModified: true };
  }
  const answered = { code: result.code, stdout: included.body, stderr: result.stderr };
  if (included.status !== 200)
    return { kind: "done", result: answered };
  if (result.code !== 0) {
    if (!plan.paginate)
      return { kind: "done", result: answered };
    store.markPlain(plan.key);
    return { kind: "reread" };
  }
  if (plan.paginate && !isShortPage(included)) {
    store.markPlain(plan.key);
    store.drop(plan.key);
    return { kind: "reread" };
  }
  const etag = included.headers.get("etag");
  if (etag === undefined || etag === "")
    store.drop(plan.key);
  else
    store.put(plan.key, { etag, stdout: included.body });
  return { kind: "done", result: answered };
}
function notModified() {
  return { status: 304, headers: new Map, body: "" };
}
function isShortPage(included) {
  if (hasNextPage(included.headers.get("link")))
    return false;
  let parsed;
  try {
    parsed = JSON.parse(included.body === "" ? "null" : included.body);
  } catch {
    return false;
  }
  return Array.isArray(parsed) && parsed.length < PAGE_SIZE;
}
function openStore(env = process.env, uid = process.getuid?.() ?? null) {
  const dir = (env[GH_ETAG_DIR_ENV] ?? "").trim();
  if (dir === "")
    return null;
  try {
    const stat = lstatSync(dir);
    if (stat.isSymbolicLink() || !stat.isDirectory())
      return null;
    if (stat.uid !== uid)
      return null;
    if ((stat.mode & 511) !== 448)
      return null;
  } catch {
    return null;
  }
  return fileStore(dir);
}
function fileStore(dir) {
  const file = (key) => join(dir, `${key}.json`);
  const plain = (key) => join(dir, `${key}.plain`);
  return {
    get(key) {
      try {
        const read = JSON.parse(readFileSync2(file(key), "utf8"));
        return typeof read.etag === "string" && typeof read.stdout === "string" ? { etag: read.etag, stdout: read.stdout } : null;
      } catch {
        return null;
      }
    },
    put(key, read) {
      const aside = join(dir, `${key}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
      try {
        writeFileSync(aside, JSON.stringify(read), { mode: 384 });
        renameSync(aside, file(key));
      } catch {
        try {
          rmSync(aside, { force: true });
        } catch {}
      }
    },
    drop(key) {
      try {
        rmSync(file(key), { force: true });
      } catch {}
    },
    isPlain(key) {
      return existsSync2(plain(key));
    },
    markPlain(key) {
      try {
        writeFileSync(plain(key), "", { mode: 384 });
      } catch {}
    }
  };
}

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
var exitHookRegistered = false;
function countCall(args, requests = 1) {
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.on("exit", () => {
      const line = calls.summary();
      if (line !== "")
        console.error(line);
    });
  }
  calls.record(args, requests);
  appendGhCallLine(ghCallLine({ counts: { [endpointKey(args)]: requests }, tool: currentTool() }));
}
function readRateLimit(env) {
  const argv = ["api", "rate_limit"];
  countCall(argv);
  const read = run([...ghCommand(), ...argv], env);
  if (read.code !== 0)
    return [];
  let response;
  try {
    response = JSON.parse(read.stdout);
  } catch {
    return [];
  }
  const token = env === undefined ? "github.token" : "ATOMATON_UPDATE_TOKEN";
  const buckets = parseRateBuckets(response);
  const limits = limitReadings(buckets, token, new Date().toISOString());
  if (limits.length > 0)
    appendGhCallLine(ghCallLine({ limits }));
  return buckets;
}
function sampleRateLimit(env) {
  if (process.env[GH_CALLS_FILE_ENV])
    readRateLimit(env);
}
var refusalExplained = false;
function explainRefusal(result, env) {
  if (result.code === 0 || refusalExplained || !looksRateLimited(result.text))
    return;
  refusalExplained = true;
  const buckets = readRateLimit(env);
  console.error(refusalLine(result.text, buckets, (seconds) => new Date(seconds * 1000).toISOString()));
}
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
function ghCommand() {
  const fake = (process.env.ATOMATON_FAKE_GH ?? "").trim();
  return fake ? [process.execPath, ...BUN_ISOLATION_FLAGS, fake] : ["gh"];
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
function writeRefusal(args) {
  const [command, subcommand] = args;
  if (command === "api")
    return apiWriteRefusal(args);
  if (command === "search" || READ_COMMANDS.has(`${command} ${subcommand}`))
    return null;
  return `\`gh ${command} ${subcommand}\` is not one of the subcommands known to read`;
}
function apiWriteRefusal(args) {
  let method;
  let body;
  for (const [index, arg] of args.entries()) {
    const short = /^-i*X=?(.*)$/.exec(arg);
    if (arg === "--method" || short?.[1] === "")
      method = args[index + 1];
    else if (short)
      method = short[1];
    else if (arg.startsWith("--method="))
      method = arg.slice("--method=".length);
    else if (BODY_FLAGS.includes(arg.split("=", 1)[0]) || /^-i*[fF]/.test(arg))
      body = arg;
  }
  if (endpointKey(args) === "api graphql") {
    const unreadable = args.some((arg) => arg.startsWith("--input") || /(^|=)query=@/.test(arg));
    if (unreadable)
      return "its GraphQL document is in a file, where it cannot be checked";
    return args.some(isMutation) ? "its GraphQL document is a mutation" : null;
  }
  if (method !== undefined)
    return /^(GET|HEAD)$/i.test(method) ? null : `its method is ${method}`;
  return body === undefined ? null : `${body} makes \`gh api\` send a POST`;
}
function isMutation(arg) {
  const document = /^(?:-i*[fF]=?|--(?:raw-)?field=)?query=([\s\S]*)$/.exec(arg)?.[1];
  if (document === undefined)
    return false;
  const code = document.replace(/"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|#[^\n]*/g, " ");
  let depth = 0;
  let opening = true;
  for (const [token] of code.matchAll(/[{}()]|\w+/g)) {
    if (token === "{" || token === "(")
      depth++;
    else if (token === "}" || token === ")") {
      depth--;
      opening = token === "}" && depth === 0;
    } else if (depth === 0) {
      if (opening && (token === "mutation" || token === "subscription"))
        return true;
      opening = false;
    }
  }
  return false;
}
function refuseWriteInRead(args) {
  const why = writeRefusal(args);
  if (why === null)
    return;
  throw new Error(`Refusing \`gh ${args.join(" ")}\` in a reading call: ${why}. ` + "Writes go through a component in adapters/github/ops/.");
}
function gh(...args) {
  return runGh(args);
}
var REST_DISPATCH = /(?:^|\/)actions\/workflows\/[^/]+\/dispatches(?:[?#]|$)/;
function refuseDispatch(args) {
  const runs = args.some((arg, index) => arg === "workflow" && args[index + 1] === "run");
  const rest = args.find((arg) => REST_DISPATCH.test(arg));
  if (!runs && rest === undefined)
    return;
  const shape = runs ? "`gh workflow run`" : `\`gh api ${rest}\``;
  throw new Error(`${shape} would start a workflow run behind dispatchWorkflow's back. Dispatch through ` + "`dispatchWorkflow` (adapters/github/gh.ts). Its callers are the stand-ins in " + "`adapters/actions/dispatch-targets.ts`, `dispatch.ts` for an agent hand-off and " + "`entrypoints/machinery/validate-pull-request.ts` for CI, and they are what refuse a " + "closed target, write the ops-log entry and stand in for the event GitHub did not deliver. " + "An argv built here does none of that.");
}
function runGh(args, env, stdin) {
  refuseDispatch(args);
  const result = runCounted(args, env, stdin);
  explainRefusal({ code: result.code, text: result.stderr || result.stdout }, env);
  if (isSearchCall(args))
    sampleRateLimit(env);
  return result;
}
function runCounted(args, env, stdin) {
  const plan = env === undefined && stdin === undefined ? planRead(args, readStore(), ambientIdentity()) : { kind: "plain" };
  if (plan.kind === "plain")
    return runPlain(args, env, stdin);
  countCall(args);
  const settled = settleRead(plan, run([...ghCommand(), ...plan.argv]), readStore());
  if (settled.kind === "done") {
    if (settled.notModified)
      countNotModified();
    return settled.result;
  }
  return runPlain(args);
}
function runPlain(args, env, stdin) {
  if (args.includes("--paginate"))
    return runPaginated(args, env);
  countCall(args);
  return run([...ghCommand(), ...args], env, stdin);
}
function countNotModified() {
  calls.recordNotModified();
  appendGhCallLine(ghCallLine({ notModified: 1 }));
}
var store;
function readStore() {
  if (store === undefined)
    store = openStore();
  return store;
}
function ambientIdentity() {
  return { repo: `cwd:${process.cwd()}`, token: process.env.GH_TOKEN ?? "" };
}
function runPaginated(args, env) {
  const result = run([...ghCommand(), ...args], { ...env ?? process.env, GH_DEBUG: "1" });
  const { requests, stderr } = splitDebugStderr(result.stderr);
  countCall(args, Math.max(1, requests));
  return { ...result, stderr };
}
function ghRead(...args) {
  refuseWriteInRead(args);
  return retryRead(`gh ${args.slice(0, 2).join(" ")}`, () => gh(...args), looksTransient);
}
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

// src/adapters/github/pull-request.ts
function viewArgs(repo, number, fields) {
  const json = typeof fields === "string" ? fields : fields.join(",");
  return ["pr", "view", String(number), "--repo", repo, "--json", json];
}
function whyNot(what, result) {
  return `${what}: ${result.stderr || result.stdout || `gh exited ${result.code}`}`;
}
function readPullRequest(repo, number, fields) {
  const what = `gh pr view ${number} --repo ${repo}`;
  const result = ghRead(...viewArgs(repo, number, fields));
  if (result.code !== 0)
    return { known: false, why: whyNot(what, result) };
  if (!result.stdout.trim())
    return { known: false, why: `${what}: gh printed nothing` };
  try {
    return { known: true, value: JSON.parse(result.stdout) };
  } catch {
    return { known: false, why: `${what}: the answer was not JSON` };
  }
}
var NO_PATCH = "[diff not shown: GitHub sent no patch for this file, which it does for a binary " + "and for a diff too large to render]";
var UNREADABLE_ENTRY = "[diff not shown: an entry of the file list could not be read, so at least one " + "file is missing from this diff]";

// src/domain/delivery/workflow-contexts.ts
var JOB_PRE_RUNNER = ["github", "needs", "strategy", "matrix", "vars", "inputs"];
var WORKFLOW_KEY_CONTEXTS = {
  "run-name": ["github", "inputs", "vars"],
  env: ["github", "secrets", "inputs", "vars"],
  concurrency: ["github", "inputs", "vars"]
};
var JOB_KEY_CONTEXTS = {
  if: ["github", "needs", "vars", "inputs"],
  "runs-on": JOB_PRE_RUNNER,
  env: [...JOB_PRE_RUNNER, "secrets"],
  container: [...JOB_PRE_RUNNER, "secrets"],
  environment: JOB_PRE_RUNNER,
  concurrency: JOB_PRE_RUNNER,
  "timeout-minutes": JOB_PRE_RUNNER,
  "continue-on-error": JOB_PRE_RUNNER,
  strategy: ["github", "needs", "vars", "inputs"],
  name: JOB_PRE_RUNNER,
  with: ["github", "needs", "strategy", "matrix", "inputs", "vars"]
};
var CONTEXT_REFERENCE = /(?<![\w.-])(github|needs|strategy|matrix|vars|secrets|inputs|runner|env|job|steps)\s*[.[]/g;
function contextsUsed(value) {
  const used = new Set;
  const text = JSON.stringify(value) ?? "";
  for (const [, body] of text.matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
    const bare = (body ?? "").replace(/'(?:[^']|'')*'/g, "''");
    for (const m of bare.matchAll(CONTEXT_REFERENCE))
      used.add(m[1]);
  }
  return used;
}
function check(where, key, value, allowed) {
  return [...contextsUsed(value)].filter((context) => !allowed.includes(context)).map((context) => `${where}: \`${key}\` reads the \`${context}\` context, which GitHub does not offer there (allowed: ${allowed.join(", ")})`);
}
function workflowContextProblems(where, workflow) {
  const doc = workflow ?? {};
  const problems = [];
  for (const [key, allowed] of Object.entries(WORKFLOW_KEY_CONTEXTS)) {
    if (key in doc)
      problems.push(...check(where, key, doc[key], allowed));
  }
  for (const [id, job] of Object.entries(doc.jobs ?? {})) {
    for (const [key, allowed] of Object.entries(JOB_KEY_CONTEXTS)) {
      if (key in job)
        problems.push(...check(`${where} jobs.${id}`, key, job[key], allowed));
    }
  }
  return problems;
}

// src/domain/delivery/workflow-expressions.ts
var EXPRESSION = /\$\{\{([\s\S]*?)\}\}/g;
var PAIRS = new Set(["==", "!=", "<=", ">=", "&&", "||"]);
var SOLO = new Set(["(", ")", "[", "]", ".", ",", "!", "<", ">"]);
var WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/;
function workflowExpressionProblems(where, text) {
  const problems = [];
  let counted = 0;
  let line = 1;
  for (const match of text.matchAll(EXPRESSION)) {
    const start = match.index ?? 0;
    line += text.slice(counted, start).split(`
`).length - 1;
    counted = start;
    const expression = match[1] ?? "";
    for (const problem of expressionProblems(expression)) {
      problems.push(`${where}:${line}: ${problem} in \`${expression.trim()}\``);
    }
  }
  return problems;
}
function expressionProblems(expression) {
  const problems = [];
  let previous = "";
  let i = 0;
  while (i < expression.length) {
    const char = expression[i];
    const rest = expression.slice(i);
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === "'") {
      const end = stringEnd(expression, i);
      if (end === -1)
        return [...problems, `the string literal at column ${i + 1} is never closed`];
      i = end;
      previous = "string";
      continue;
    }
    const number = /^(0[xX][0-9a-fA-F]+|-?\d+(\.\d+)?([eE][+-]?\d+)?)/.exec(rest);
    if (number) {
      i += number[0].length;
      previous = "number";
      continue;
    }
    const identifier = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(rest);
    if (identifier) {
      i += identifier[0].length;
      previous = "identifier";
      continue;
    }
    const pair = rest.slice(0, 2);
    if (PAIRS.has(pair)) {
      i += 2;
      previous = "operator";
      continue;
    }
    if (SOLO.has(char)) {
      i += 1;
      previous = char;
      continue;
    }
    if (char === "*" && previous === ".") {
      i += 1;
      previous = "filter";
      continue;
    }
    problems.push(`\`${char}\` at column ${i + 1} is not a GitHub Actions operator`);
    i += 1;
  }
  return problems;
}
function stringEnd(text, start) {
  for (let i = start + 1;i < text.length; i += 1) {
    if (text[i] !== "'")
      continue;
    if (text[i + 1] === "'") {
      i += 1;
      continue;
    }
    return i + 1;
  }
  return -1;
}

// src/domain/delivery/workflow-load.ts
function workflowLoadProblems(files) {
  return files.filter(({ path }) => WORKFLOW_PATH.test(path)).flatMap(({ path, content }) => problemsIn(path, content));
}
function problemsIn(path, content) {
  let workflow;
  try {
    workflow = Bun.YAML.parse(content);
  } catch (error) {
    return [`${path}: not valid YAML: ${error.message}`];
  }
  const jobs = isMapping(workflow) ? workflow.jobs : undefined;
  if (!isMapping(jobs) || !Object.values(jobs).every(isMapping)) {
    return [`${path}: not a workflow: \`jobs\` must be a mapping of job ids to mappings`];
  }
  return [...workflowContextProblems(path, workflow), ...workflowExpressionProblems(path, content)];
}
function isMapping(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/domain/work/addressee.ts
var resolvedAgainstRoster = Symbol("atomaton.addressee");

// src/domain/work/pr-validation.ts
var PASSING = new Set(["success", "skipped", "neutral"]);
var REFUSED_WORKFLOW = "'s release ships a workflow GitHub would refuse: ";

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
var RELEASE_MANIFEST = ".github/atomaton-release.json";
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;
var MACHINERY_ROOT_VAR = "ATOMATON_MACHINERY_ROOT";

// src/domain/machinery/machinery-code.ts
var MACHINERY_CODE_ROOTS = [RUNTIME_ROOT, ".github/workflows"];
function isMachineryCodePath(path) {
  return MACHINERY_CODE_ROOTS.some((root) => path.startsWith(`${root}/`));
}

// src/entrypoints/machinery/lib/git-read.ts
function git(root, args) {
  const run = Bun.spawnSync({ cmd: ["git", "-C", root, ...args], stdout: "pipe", stderr: "pipe" });
  return {
    code: run.exitCode ?? 1,
    bytes: run.stdout ?? Buffer.alloc(0),
    text: run.stdout?.toString("utf8") ?? "",
    stderr: run.stderr?.toString("utf8") ?? ""
  };
}
function gitOrFail(root, args, what) {
  const result = git(root, args);
  if (result.code !== 0) {
    return { why: `could not ${what}: ${result.stderr.trim() || `git exited ${result.code}`}` };
  }
  return { stdout: result.text };
}

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync as existsSync3, mkdtempSync, readFileSync as readFileSync4, rmSync as rmSync2 } from "fs";
import { tmpdir } from "os";
import { join as join2 } from "path";

// src/adapters/runner/machinery.ts
function machineryRoot() {
  return process.env[MACHINERY_ROOT_VAR]?.trim() || undefined;
}
function machineryPath(relative) {
  const root = machineryRoot();
  return root ? `${root}/${relative}` : relative;
}

// src/entrypoints/machinery/lib/zip-read.ts
import { readFileSync as readFileSync3 } from "fs";
import { inflateRawSync } from "zlib";
var EOCD_SIG = 101010256;
var CENTRAL_SIG = 33639248;
var LOCAL_SIG = 67324752;
var EOCD_MAX_SEARCH = 22 + 65535;
function readFileEntries(path) {
  let buf;
  try {
    buf = readFileSync3(path);
  } catch (error) {
    return { why: `could not read the archive at ${path}: ${error.message}` };
  }
  const floor = Math.max(0, buf.length - EOCD_MAX_SEARCH);
  let eocd = -1;
  for (let at = buf.length - 22;at >= floor; at--) {
    if (buf.readUInt32LE(at) === EOCD_SIG) {
      eocd = at;
      break;
    }
  }
  if (eocd === -1) {
    return { why: `${path} does not end like a zip archive (no end-of-central-directory record)` };
  }
  const entryCount = buf.readUInt16LE(eocd + 10);
  const centralOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let at = centralOffset;
  for (let index = 0;index < entryCount; index++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== CENTRAL_SIG) {
      return { why: `${path}'s central directory ends after ${index} of ${entryCount} entries` };
    }
    const method = buf.readUInt16LE(at + 10);
    const compressedSize = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const extraLength = buf.readUInt16LE(at + 30);
    const commentLength = buf.readUInt16LE(at + 32);
    const localOffset = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    if (commentLength !== 0) {
      return { why: `${path}'s entry ${name} carries a central-directory comment, which this reader does not handle` };
    }
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) {
      return { why: `${path}'s entry ${name} points at a local header that is not one` };
    }
    const localNameLength = buf.readUInt16LE(localOffset + 26);
    const localExtraLength = buf.readUInt16LE(localOffset + 28);
    const dataAt = localOffset + 30 + localNameLength + localExtraLength;
    if (dataAt + compressedSize > buf.length) {
      return { why: `${path}'s entry ${name} claims more bytes than the archive holds` };
    }
    entries.push({ name, method, compressed: buf.subarray(dataAt, dataAt + compressedSize) });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return { entries: entries.filter((entry) => !entry.name.endsWith("/")) };
}
function expand(entry) {
  return entry.method === 0 ? Buffer.from(entry.compressed) : inflateRawSync(entry.compressed);
}
function expanded(path, entries, convert) {
  const out = new Map;
  for (const entry of entries) {
    let value;
    try {
      value = convert(expand(entry));
    } catch (error) {
      return { why: `${path}'s entry ${entry.name} could not be expanded: ${error.message}` };
    }
    if (!out.has(entry.name))
      out.set(entry.name, value);
  }
  return { entries: out };
}
function zipEntries(path) {
  const read = readFileEntries(path);
  if ("why" in read)
    return read;
  return expanded(path, read.entries, (bytes) => bytes.toString("utf8"));
}

// src/entrypoints/machinery/lib/release-files.ts
var UPSTREAM_REPOSITORY = "yuma-seno/atomaton";
var ASSET_NAME = "atomaton-delivery.zip";
var NO_SUCH_ASSET = /release not found|no assets match|HTTP 404/i;
function releaseFiles(tag) {
  const dir = mkdtempSync(join2(tmpdir(), "atomaton-release-"));
  try {
    const downloaded = ghRead("release", "download", tag, "-R", UPSTREAM_REPOSITORY, "-p", ASSET_NAME, "-D", dir);
    if (downloaded.code !== 0) {
      const said = downloaded.stderr.trim() || `gh exited ${downloaded.code}`;
      return { why: `could not download ${tag}'s ${ASSET_NAME}: ${said}`, unfetched: !NO_SUCH_ASSET.test(said) };
    }
    const asset = join2(dir, ASSET_NAME);
    if (!existsSync3(asset)) {
      return { why: `${tag}'s download reported success but left no ${ASSET_NAME}`, unfetched: true };
    }
    const read = zipEntries(asset);
    if ("why" in read) {
      return { why: `could not read ${tag}'s ${ASSET_NAME}: ${read.why}` };
    }
    const manifestJson = read.entries.get(RELEASE_MANIFEST);
    if (manifestJson === undefined) {
      return { why: `${tag}'s ${ASSET_NAME} carries no ${RELEASE_MANIFEST}` };
    }
    let manifest;
    try {
      const parsed = JSON.parse(manifestJson);
      if (!Array.isArray(parsed.files)) {
        return { why: `${RELEASE_MANIFEST} in ${tag}'s ${ASSET_NAME} holds no file list` };
      }
      manifest = { version: String(parsed.version ?? tag), files: parsed.files.map(String) };
      if (typeof parsed.verify === "string" && parsed.verify !== "")
        manifest.verify = parsed.verify;
    } catch (error) {
      return { why: `could not parse the ${RELEASE_MANIFEST} inside ${tag}'s ${ASSET_NAME}: ${error.message}` };
    }
    const files = new Map;
    for (const path of manifest.files) {
      const content = read.entries.get(path);
      if (content !== undefined)
        files.set(path, content);
    }
    return { files: { manifest, files } };
  } finally {
    try {
      rmSync2(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  }
}
function readLocalManifest() {
  const path = machineryPath(RELEASE_MANIFEST);
  if (!existsSync3(path)) {
    return { why: `${path} is missing, so this tree cannot say which release it came from` };
  }
  try {
    const parsed = JSON.parse(readFileSync4(path, "utf8"));
    if (typeof parsed.version !== "string" || !parsed.version || !Array.isArray(parsed.files)) {
      return { why: `${path} does not hold a version and a file list` };
    }
    return { manifest: { version: parsed.version, files: parsed.files.map(String) } };
  } catch (error) {
    return { why: `${path} could not be parsed: ${error.message}` };
  }
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/verify-update-overwrite.ts
var ref = defineScript(import.meta.url);
function log(message) {
  console.error(`[verify-update-overwrite] ${message}`);
}
function downloadRelease(tag) {
  const read = releaseFiles(tag);
  return "why" in read ? read : read.files;
}
function refused(problems) {
  return { kind: "refused", problems };
}
function versionIn(text, from) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { why: `${from} could not be parsed: ${error.message}` };
  }
  const version = typeof parsed === "object" && parsed !== null ? parsed.version : undefined;
  if (typeof version !== "string" || version.trim() === "") {
    return { why: `${from} carries no release version, so whether this pull request is an update cannot be decided` };
  }
  return { version: version.trim() };
}
function versionOf(root) {
  const path = join3(root, RELEASE_MANIFEST);
  if (!existsSync4(path)) {
    return { why: `${path} is missing, so whether this pull request is an update cannot be decided` };
  }
  return versionIn(readFileSync5(path, "utf8"), path);
}
function mergeBaseOf(repo, base, head) {
  const what = `gh api repos/${repo}/compare/${base}...${head} (their merge base)`;
  const read = ghRead("api", `repos/${repo}/compare/${base}...${head}`, "--jq", ".merge_base_commit.sha");
  if (read.code !== 0)
    return { why: `${what}: ${read.stderr || read.stdout || `gh exited ${read.code}`}` };
  const sha = read.stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(sha))
    return { why: `${what}: gh printed no commit` };
  return { sha };
}
function cutFromRelease(root, repo, number) {
  const id = Number(number);
  if (!Number.isInteger(id) || id <= 0)
    return { why: `"${number}" is not a pull request number` };
  const pr = readPullRequest(repo, id, ["baseRefOid"]);
  if (!pr.known)
    return { why: pr.why };
  const base = (pr.value.baseRefOid ?? "").trim();
  if (base === "")
    return { why: `#${id}'s base commit could not be read, so its branch's release is unknown` };
  const head = gitOrFail(root, ["rev-parse", "HEAD"], "read the pull request's head");
  if ("why" in head)
    return head;
  const mergeBase = mergeBaseOf(repo, base, head.stdout.trim());
  if ("why" in mergeBase)
    return mergeBase;
  const at = `${RELEASE_MANIFEST} at the merge base ${mergeBase.sha.slice(0, 12)}`;
  const shown = git(root, ["show", `${mergeBase.sha}:${RELEASE_MANIFEST}`]);
  if (shown.code !== 0) {
    return { why: `${at} could not be read: ${shown.stderr.trim() || `git exited ${shown.code}`}` };
  }
  return versionIn(shown.text, at);
}
function fetchHistory(root) {
  const shallow = gitOrFail(root, ["rev-parse", "--is-shallow-repository"], "tell whether the pull request's clone is shallow");
  if ("why" in shallow)
    return shallow;
  if (shallow.stdout.trim() !== "true")
    return;
  const head = gitOrFail(root, ["rev-parse", "HEAD"], "read the pull request's head");
  if ("why" in head)
    return head;
  const fetched = gitOrFail(root, ["fetch", "--unshallow", "--no-tags", "origin", head.stdout.trim()], "fetch the pull request's history");
  return "why" in fetched ? fetched : undefined;
}
function isNewerRelease(candidate, than) {
  const parse = (tag) => /^v?(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(tag.trim());
  const a = parse(candidate);
  const b = parse(than);
  if (!a || !b)
    return { why: `"${candidate}" and "${than}" are not both release tags of the form vX.Y.Z, so which is newer cannot be told` };
  for (let i = 1;i <= 3; i++) {
    const diff = Number(a[i]) - Number(b[i]);
    if (diff !== 0)
      return diff > 0;
  }
  return a[4] === undefined && b[4] !== undefined;
}
var AMBIENT_CONFIG = /^(\.?bunfig\.toml|package\.json|(ts|js)config(\..+)?\.json|\.npmrc|\.env(\..+)?|bun\.lockb?|node_modules)$/;
var AMBIENT_DIRS = ["", ".github"];
function ambientConfig(root, rev) {
  const entries = new Map;
  for (const dir of AMBIENT_DIRS) {
    const listed = gitOrFail(root, ["ls-tree", "-z", rev, ...dir === "" ? [] : [`${dir}/`]], `list ${dir || "the repository root"} in ${rev.slice(0, 12)}`);
    if ("why" in listed)
      return listed;
    for (const entry of listed.stdout.split("\x00")) {
      const tab = entry.indexOf("\t");
      if (tab < 0)
        continue;
      const path = entry.slice(tab + 1);
      if (AMBIENT_CONFIG.test(path.split("/").pop() ?? ""))
        entries.set(path, entry.slice(0, tab));
    }
  }
  return { entries };
}
function isMachineryOwned(path) {
  return path.startsWith(`${RUNTIME_ROOT}/`) || path.startsWith(".github/workflows/atomaton-");
}
function machineryBlobs(root, commit) {
  const listed = gitOrFail(root, ["ls-tree", "-r", "-z", commit, "--", ...MACHINERY_CODE_ROOTS], `list the machinery in ${commit.slice(0, 12)}'s tree`);
  if ("why" in listed)
    return listed;
  const blobs = new Map;
  for (const entry of listed.stdout.split("\x00")) {
    if (entry === "")
      continue;
    const tab = entry.indexOf("\t");
    if (tab < 0)
      continue;
    const objectId = entry.slice(0, tab).split(" ")[2];
    if (objectId === undefined)
      continue;
    blobs.set(entry.slice(tab + 1), objectId);
  }
  return { blobs };
}
function verifyOverwrite(input) {
  const release = input.release ?? downloadRelease;
  const claimed = versionOf(input.root);
  if ("why" in claimed)
    return refused([claimed.why]);
  if (claimed.version === input.baseVersion)
    return { kind: "ordinary", version: claimed.version };
  const history = fetchHistory(input.root);
  if (history)
    return { kind: "unfetched", why: history.why };
  const cutFrom = input.cutFrom ? input.cutFrom() : { why: "no pull request was named, so its base branch was not read" };
  if ("version" in cutFrom) {
    if (cutFrom.version === claimed.version)
      return { kind: "ordinary", version: claimed.version };
    log(`the branch was cut from ${cutFrom.version}, and the tree names ${claimed.version}`);
  } else {
    log(`the release the branch was cut from was not read, so only the default branch's is compared: ${cutFrom.why}`);
  }
  const tag = claimed.version;
  const newer = isNewerRelease(tag, input.baseVersion);
  if (typeof newer === "object")
    return refused([newer.why]);
  if (!newer) {
    return refused([`${tag} is not newer than the base's ${input.baseVersion}, so this pull request would downgrade the machinery`]);
  }
  const assets = release(tag);
  if ("why" in assets)
    return assets.unfetched ? { kind: "unfetched", why: assets.why } : refused([assets.why]);
  if (assets.manifest.version !== tag) {
    return refused([`${tag}'s release asset says it is ${assets.manifest.version}, so its files are not ${tag}'s`]);
  }
  const listed = [...assets.manifest.files].filter(isMachineryCodePath).sort();
  if (listed.length === 0) {
    return refused([
      `${tag}'s release asset carries no machinery code under ${MACHINERY_CODE_ROOTS.join(" or ")}, ` + "so there is nothing to hold the tree against"
    ]);
  }
  const shipped = [];
  const unreadable = listed.filter((path) => {
    const content = assets.files.get(path);
    if (content === undefined)
      return true;
    shipped.push({ path, content });
    return false;
  });
  if (unreadable.length > 0) {
    return refused(unreadable.map((path) => `${path} is in ${tag}'s release manifest and not in its asset, so there is nothing to compare it with`));
  }
  const head = gitOrFail(input.root, ["rev-parse", "HEAD"], "read the pull request's head");
  if ("why" in head)
    return refused([head.why]);
  const commit = head.stdout.trim();
  const tree = machineryBlobs(input.root, commit);
  if ("why" in tree)
    return refused([tree.why]);
  const differing = [];
  for (const { path, content } of shipped) {
    const objectId = tree.blobs.get(path);
    if (objectId === undefined) {
      differing.push(`${path} is not in the pull request's tree, and ${tag}'s release ships it`);
      continue;
    }
    const blob = git(input.root, ["cat-file", "blob", objectId]);
    if (blob.code !== 0) {
      return refused([`could not read ${path} out of the pull request's tree: ${blob.stderr.trim() || `git exited ${blob.code}`}`]);
    }
    if (!blob.bytes.equals(Buffer.from(content, "utf8"))) {
      differing.push(`${path} differs from ${tag}'s release`);
    }
  }
  const shippedPaths = new Set(listed);
  for (const path of [...tree.blobs.keys()].sort()) {
    if (isMachineryOwned(path) && !shippedPaths.has(path)) {
      differing.push(`${path} is in the pull request's tree, and ${tag}'s release does not ship it`);
    }
  }
  const proposed = ambientConfig(input.root, commit);
  if ("why" in proposed)
    return refused([proposed.why]);
  const baseHead = gitOrFail(input.baseRoot, ["rev-parse", "HEAD"], "read the base branch's head");
  if ("why" in baseHead)
    return refused([baseHead.why]);
  const current = ambientConfig(input.baseRoot, baseHead.stdout.trim());
  if ("why" in current)
    return refused([current.why]);
  for (const path of [...new Set([...proposed.entries.keys(), ...current.entries.keys()])].sort()) {
    if (proposed.entries.get(path) !== current.entries.get(path)) {
      differing.push(`${path} differs from the base's: a runtime reads it from around the machinery, so it is part of what runs`);
    }
  }
  if (differing.length > 0)
    return refused(differing);
  const unloadable = workflowLoadProblems(shipped);
  if (unloadable.length > 0) {
    return refused(unloadable.map((problem) => `${tag}${REFUSED_WORKFLOW}${problem}`));
  }
  return { kind: "exempted", tag, commit, paths: listed.length };
}
function writeReport(path, lines) {
  if (path)
    writeFileSync2(path, lines.map((line) => `${line}
`).join(""));
}
function exemptionSentence(verdict) {
  return `the machinery this pull request carries is ${verdict.tag}'s, byte for byte ` + `(${verdict.paths} path(s), at ${verdict.commit.slice(0, 12)})`;
}
function reportsFor(verdict) {
  const none = { problems: [], exempt: [], unfetched: [] };
  if (verdict.kind === "refused")
    return { ...none, problems: [...verdict.problems] };
  if (verdict.kind === "unfetched")
    return { ...none, unfetched: [verdict.why.replace(/\s+/g, " ")] };
  if (verdict.kind === "ordinary")
    return none;
  return { ...none, exempt: [exemptionSentence(verdict)] };
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      root: { type: "string" },
      base: { type: "string" },
      repo: { type: "string" },
      number: { type: "string" },
      report: { type: "string" },
      exempt: { type: "string" },
      unfetched: { type: "string" }
    }
  });
  const root = values.root?.trim() || ".";
  const baseRoot = values.base?.trim() || ".";
  const repo = values.repo?.trim() ?? "";
  const number = values.number?.trim() ?? "";
  const base = readLocalManifest();
  const verdict = "why" in base ? refused([`the base's own ${RELEASE_MANIFEST} could not be read: ${base.why}`]) : verifyOverwrite({
    root,
    baseRoot,
    baseVersion: base.manifest.version,
    ...repo && number ? { cutFrom: () => cutFromRelease(root, repo, number) } : {}
  });
  const { problems, exempt, unfetched } = reportsFor(verdict);
  writeReport(values.report, problems);
  writeReport(values.exempt, exempt);
  writeReport(values.unfetched, unfetched);
  if (verdict.kind === "refused") {
    log(`refused (${verdict.problems.length} problem(s))`);
    for (const problem of verdict.problems)
      log(`  ${problem}`);
    process.exit(1);
  }
  if (verdict.kind === "unfetched") {
    log(`not judged, a fetch did not finish: ${verdict.why}`);
    process.exit(1);
  }
  if (verdict.kind === "ordinary") {
    log(`ordinary pull request at ${verdict.version}: the deliverable check applies`);
    return;
  }
  log(`exempted: ${exempt[0] ?? ""}`);
}
if (import.meta.main)
  main();
export {
  exemptionSentence,
  isNewerRelease,
  ref,
  reportsFor,
  verifyOverwrite
};
