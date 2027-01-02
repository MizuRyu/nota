// @bun
// src/entrypoints/machinery/collect-metrics.ts
import { mkdtempSync as mkdtempSync3, rmSync as rmSync4, writeFileSync as writeFileSync4 } from "fs";
import { tmpdir as tmpdir3 } from "os";
import { join as join4 } from "path";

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
var LIMIT_TOKENS = ["github.token", "ATOMATON_UPDATE_TOKEN"];
var LIMIT_BUCKETS = ["core", "graphql", "search", "code_search"];
function limitReadings(buckets, token, at) {
  return LIMIT_BUCKETS.flatMap((bucket) => buckets.filter((b) => b.name === bucket).map(({ limit, remaining }) => ({ token, bucket, at, limit, remaining })));
}
var UNTRUSTED_SUFFIX = "@untrusted";
var TOOL_NAME = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;
var GH_CALLS_FILE_ENV = "ATOMATON_GH_CALLS_FILE";
function ghCallLine(line) {
  return JSON.stringify(line);
}
var GH_CALLS_HOURS_SHOWN = 6;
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
function ghBytes(...args) {
  refuseWriteInRead(args);
  refuseDispatch(args);
  countCall(args);
  const proc = Bun.spawnSync({ cmd: [...ghCommand(), ...args], stdout: "pipe", stderr: "pipe" });
  const code = proc.exitCode ?? 1;
  explainRefusal({ code, text: proc.stderr ? proc.stderr.toString("utf8") : "" });
  return { code, bytes: proc.stdout ?? new Uint8Array };
}
function ghJson(...args) {
  refuseWriteInRead(args);
  const { code, stdout, stderr } = gh(...args);
  if (code !== 0) {
    throw new Error(`gh ${args.join(" ")}: ${stderr || stdout}`);
  }
  return stdout ? JSON.parse(stdout) : null;
}
function splitConcatenatedJson(text) {
  const results = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0;i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped)
        escaped = false;
      else if (c === "\\")
        escaped = true;
      else if (c === '"')
        inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      continue;
    }
    if (c === "{" || c === "[") {
      if (depth === 0)
        start = i;
      depth++;
    } else if (c === "}" || c === "]") {
      depth--;
      if (depth === 0 && start !== -1) {
        results.push(JSON.parse(text.slice(start, i + 1)));
        start = -1;
      }
    }
  }
  return results;
}
function ghPaginated(...args) {
  refuseWriteInRead(args);
  const { code, stdout, stderr } = gh(...args, "--paginate");
  if (code !== 0) {
    throw new Error(`gh ${args.join(" ")} --paginate: ${stderr || stdout}`);
  }
  if (!stdout.trim())
    return [];
  const flat = [];
  for (const page of splitConcatenatedJson(stdout)) {
    if (Array.isArray(page))
      flat.push(...page);
  }
  return flat;
}

// src/adapters/github/artifacts.ts
var PER_PAGE = 100;
function listArtifactPage(page) {
  const read = ghJson("api", `repos/{owner}/{repo}/actions/artifacts?per_page=${PER_PAGE}&page=${page}`, "--jq", "{count: (.artifacts | length), artifacts: [.artifacts[] | select(.expired | not) | {id, name, createdAt: .created_at, runId: .workflow_run.id}]}");
  return { artifacts: read?.artifacts ?? [], last: (read?.count ?? 0) < PER_PAGE };
}
function downloadArtifact(id) {
  const { code, bytes } = ghBytes("api", `repos/{owner}/{repo}/actions/artifacts/${id}/zip`);
  return code === 0 ? bytes : null;
}

// src/adapters/github/repo-comments.ts
function commentsUpdatedSince(since) {
  const query = `per_page=100${since === undefined ? "" : `&since=${encodeURIComponent(since)}`}`;
  return ghPaginated("api", `repos/{owner}/{repo}/issues/comments?${query}`, "--jq", '[.[] | select((.body // "") | test("_Tokens:")) | {id, body, issue: (.issue_url | split("/") | last | tonumber), createdAt: .created_at}]');
}

// src/domain/record/metric-records.ts
var LEDGER_DIR = "metrics/ledger";
var COLLECT_STATE_PATH = "metrics/collect-state.json";
var ROWS_PATH = "metrics/rows.json";
var TOKEN_RECORDS_DIR = "metrics/records/tokens";
var CALL_RECORDS_DIR = "metrics/records/calls";
var GH_CALLS_ARTIFACT_PREFIX = "gh-calls-";
var emptyLedger = () => ({ tokens: {}, calls: {} });
function ledgerDay(ms) {
  const z = Math.floor(ms / 86400000) + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
var ledgerPath = (day) => `${LEDGER_DIR}/${day}.json`;
function tokenKey(commentId) {
  return /^\d+$/.test(commentId) ? commentId : undefined;
}
var CALL_KEY = /^(\d+)-(\d+)-[A-Za-z_][A-Za-z0-9_-]*$/;
function parseCallKey(key) {
  const match = CALL_KEY.exec(key);
  return match ? { key, runId: match[1], attempt: match[2] } : undefined;
}
function callKey(job) {
  const suffix = job.index === undefined || job.index === "" ? "" : `-${job.index}`;
  return parseCallKey(`${job.runId}-${job.attempt}-${job.job}${suffix}`)?.key;
}
function parseCallsArtifactName(name) {
  return name.startsWith(GH_CALLS_ARTIFACT_PREFIX) ? parseCallKey(name.slice(GH_CALLS_ARTIFACT_PREFIX.length)) : undefined;
}
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isCount = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
function jsonObject(text) {
  try {
    const value = JSON.parse(text);
    return isObject(value) ? value : undefined;
  } catch {
    return;
  }
}
function parseTokenRecord(text) {
  const v = jsonObject(text);
  if (!v)
    return;
  const { issue, total, prompt, completion, cached, at } = v;
  if (!isCount(issue) || !isCount(total) || !isCount(prompt) || !isCount(completion))
    return;
  if (cached !== undefined && !isCount(cached))
    return;
  if (at !== undefined && typeof at !== "string")
    return;
  return { issue, total, prompt, completion, ...cached === undefined ? {} : { cached }, ...at === undefined ? {} : { at } };
}
function parseCallRecord(key, text) {
  const id = parseCallKey(key);
  const v = jsonObject(text);
  if (!id || !v)
    return;
  const { workflow, job, at, counts, coreUsed, notModified, graphqlUsed, limits } = v;
  if (typeof workflow !== "string" || typeof job !== "string" || typeof at !== "string")
    return;
  if (!isObject(counts) || !Object.values(counts).every(isCount))
    return;
  const record = { runId: id.runId, attempt: id.attempt, workflow, job, at, counts };
  if (isObject(coreUsed))
    record.coreUsed = startEnd(coreUsed);
  if (isCount(notModified) && notModified > 0)
    record.notModified = notModified;
  if (isObject(graphqlUsed))
    record.graphqlUsed = startEnd(graphqlUsed);
  const tools = toolUsages(v.tools);
  if (tools)
    record.tools = tools;
  const readings = Array.isArray(limits) ? limits.flatMap(limitReading) : [];
  if (readings.length > 0)
    record.limits = readings;
  return record;
}
function toolUsages(value) {
  if (!isObject(value))
    return;
  const tools = {};
  for (const [name, used] of Object.entries(value)) {
    const bare = name.endsWith(UNTRUSTED_SUFFIX) ? name.slice(0, -UNTRUSTED_SUFFIX.length) : name;
    if (!TOOL_NAME.test(bare) || !isObject(used))
      continue;
    const { calls, counts } = used;
    if (!isCount(calls) || !isObject(counts) || !Object.values(counts).every(isCount))
      continue;
    tools[name] = { calls, counts };
  }
  return Object.keys(tools).length > 0 ? tools : undefined;
}
function limitReading(v) {
  if (!isObject(v))
    return [];
  const token = LIMIT_TOKENS.find((t) => t === v.token);
  const bucket = LIMIT_BUCKETS.find((b) => b === v.bucket);
  const { at, limit, remaining } = v;
  if (!token || !bucket || typeof at !== "string" || Number.isNaN(Date.parse(at)) || !isCount(limit) || !isCount(remaining))
    return [];
  return [{ token, bucket, at, limit, remaining }];
}
function startEnd({ start, end }) {
  return { ...isCount(start) ? { start } : {}, ...isCount(end) ? { end } : {} };
}
function parseLedger(text) {
  const v = jsonObject(text);
  if (!v || !isObject(v.tokens) || !isObject(v.calls))
    return;
  return { tokens: v.tokens, calls: v.calls };
}
function parseCollectState(text) {
  const v = jsonObject(text);
  if (!v || v.since !== undefined && (typeof v.since !== "string" || Number.isNaN(Date.parse(v.since))))
    return;
  return v.since === undefined ? {} : { since: v.since };
}
function reconcile(ledger, files) {
  const tokens = { ...ledger.tokens };
  const calls = { ...ledger.calls };
  const folded = [];
  const rejected = [];
  function fold(into, path, key, read) {
    const record = key === undefined ? undefined : into[key] ?? read(key);
    if (key === undefined || record === undefined) {
      rejected.push(path);
      return;
    }
    into[key] = record;
    folded.push(path);
  }
  for (const { path, content } of files) {
    const slash = path.lastIndexOf("/");
    const dir = path.slice(0, slash);
    const name = path.slice(slash + 1);
    const stem = name.endsWith(".json") ? name.slice(0, -".json".length) : undefined;
    if (dir === TOKEN_RECORDS_DIR) {
      fold(tokens, path, stem && tokenKey(stem), () => parseTokenRecord(content));
    } else if (dir === CALL_RECORDS_DIR) {
      fold(calls, path, stem && parseCallKey(stem)?.key, (key) => parseCallRecord(key, content));
    }
  }
  return { ledger: { ...ledger, tokens, calls }, folded, rejected };
}

// src/domain/record/token-line.ts
var PATTERN = /_Tokens:\s*([\d,]+)\s*total\s*\(([\d,]+)\s*prompt\s*\+\s*([\d,]+)\s*completion(?:,\s*([\d,]+)\s*of the prompt cached)?\)_/;
function parseTokenLine(body) {
  const match = PATTERN.exec(body);
  if (!match)
    return;
  const toNumber = (s) => Number(s.replace(/,/g, ""));
  return {
    total: toNumber(match[1]),
    prompt: toNumber(match[2]),
    completion: toNumber(match[3]),
    cached: match[4] === undefined ? undefined : toNumber(match[4])
  };
}

// src/domain/record/collect.ts
var MINUTE_MS = 60000;
var HOUR_MS = 60 * MINUTE_MS;
var LISTING_SLACK_MS = HOUR_MS;
var SINCE_MARGIN_MS = 5 * MINUTE_MS;
var LOOKBACK_LIMIT_MS = 24 * HOUR_MS;
var MAX_DOWNLOADS = 150;
var MAX_LIST_PAGES = 30;
function readStart(since, t0) {
  if (since === undefined)
    return { clamped: false };
  const limit = t0 - LOOKBACK_LIMIT_MS;
  const at = Date.parse(since);
  return at < limit ? { since: limit, clamped: true } : { since: at, clamped: false };
}
function listingFrom(start, t0) {
  return (start ?? t0 - GH_CALLS_HOURS_SHOWN * HOUR_MS) - LISTING_SLACK_MS;
}
function listingEnds(page, last, from) {
  if (last || page.length === 0)
    return true;
  return Math.max(...page.map((a) => Date.parse(a.createdAt))) < from;
}
function heldDays(t0) {
  const days = new Set;
  for (let t = t0 - LOOKBACK_LIMIT_MS - LISTING_SLACK_MS;t < t0; t += HOUR_MS)
    days.add(ledgerDay(t));
  days.add(ledgerDay(t0));
  return [...days];
}
function heldKeys(ledgers) {
  const held = { tokens: {}, calls: {} };
  for (const l of ledgers) {
    Object.assign(held.tokens, l.tokens);
    Object.assign(held.calls, l.calls);
  }
  return held;
}
function add(today, held, key, record) {
  if (key in held || key in today)
    return false;
  today[key] = record;
  return true;
}
function absorbFiles(today, held, files) {
  const all = heldKeys([held, today]);
  const out = reconcile(all, files);
  let added = 0;
  for (const [key, record] of Object.entries(out.ledger.tokens))
    if (add(today.tokens, all.tokens, key, record))
      added++;
  for (const [key, record] of Object.entries(out.ledger.calls))
    if (add(today.calls, all.calls, key, record))
      added++;
  return { added, folded: out.folded, rejected: out.rejected };
}
function absorbComments(today, held, comments) {
  let added = 0;
  for (const comment of comments) {
    const key = tokenKey(String(comment.id));
    const figures = parseTokenLine(comment.body);
    if (key === undefined || figures === undefined)
      continue;
    const record = {
      issue: comment.issue,
      total: figures.total,
      prompt: figures.prompt,
      completion: figures.completion,
      ...figures.cached === undefined ? {} : { cached: figures.cached },
      at: comment.createdAt
    };
    if (add(today.tokens, held.tokens, key, record))
      added++;
  }
  return added;
}
function absorbCachedCalls(today, held, rows) {
  let cached;
  try {
    cached = JSON.parse(rows).ghCalls;
  } catch {
    return { added: 0, dropped: 0 };
  }
  let added = 0;
  let dropped = 0;
  for (const r of Array.isArray(cached) ? cached : []) {
    const { runId, attempt, job, artifactId } = r ?? {};
    const key = typeof runId === "string" && typeof attempt === "string" && typeof job === "string" && typeof artifactId === "number" ? callKey({ runId, attempt, job: `${job}-a${artifactId}` }) : undefined;
    const record = key === undefined ? undefined : parseCallRecord(key, JSON.stringify(r));
    if (key === undefined || record === undefined) {
      dropped++;
      continue;
    }
    if (add(today.calls, held.calls, key, record))
      added++;
  }
  return { added, dropped };
}
var CACHED_ARTIFACT = /-a(\d+)$/;
function pickArtifacts(held, listed, from, max = MAX_DOWNLOADS) {
  const picked = { take: [], unread: [], refused: [] };
  const seen = new Set;
  const cachedIds = new Set(Object.keys(held.calls).map((key) => CACHED_ARTIFACT.exec(key)?.[1]));
  for (const artifact of listed) {
    if (Date.parse(artifact.createdAt) < from || cachedIds.has(String(artifact.id)))
      continue;
    const id = parseCallsArtifactName(artifact.name);
    if (id === undefined)
      continue;
    if (String(artifact.runId) !== id.runId) {
      picked.refused.push(artifact);
      continue;
    }
    if (id.key in held.calls || seen.has(id.key))
      continue;
    seen.add(id.key);
    if (picked.take.length < max)
      picked.take.push({ key: id.key, artifact });
    else
      picked.unread.push(artifact);
  }
  return picked;
}
function artifactRecord(key, texts) {
  return texts.length === 1 ? parseCallRecord(key, texts[0]) : undefined;
}
function nextSince(input) {
  if (!input.complete)
    return { since: input.since, givenUp: [] };
  const limit = input.t0 - LOOKBACK_LIMIT_MS;
  let next = input.t0 - SINCE_MARGIN_MS;
  const givenUp = [];
  for (const a of input.unread) {
    const at = Date.parse(a.createdAt);
    if (at < limit)
      givenUp.push(a);
    else
      next = Math.min(next, at);
  }
  return { since: next, givenUp };
}

// src/entrypoints/machinery/lib/atomaton-data.ts
import {
  chmodSync as chmodSync2,
  copyFileSync,
  existsSync as existsSync3,
  mkdirSync,
  mkdtempSync as mkdtempSync2,
  readdirSync,
  readlinkSync,
  rmSync as rmSync3,
  statSync as statSync2,
  symlinkSync,
  writeFileSync as writeFileSync3
} from "fs";
import { tmpdir as tmpdir2 } from "os";
import { dirname, join as join3, relative } from "path";

// src/adapters/github/git-network.ts
import { chmodSync, mkdtempSync, readFileSync as readFileSync3, rmSync as rmSync2, statSync, writeFileSync as writeFileSync2 } from "fs";
import { tmpdir } from "os";
import { join as join2, resolve } from "path";
var TIMEOUT_MS = 10 * 60 * 1000;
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
function openPrivateRepo() {
  const url = remoteUrl();
  const dir = mkdtempSync(join2(tmpdir(), "atomaton-git-"));
  const remove = () => rmSync2(dir, { recursive: true, force: true });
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
var data;
function dataRepo() {
  const url = remoteUrl();
  if (data?.url !== url)
    data = { url, repo: openPrivateRepo() };
  return data.repo;
}

// src/entrypoints/machinery/lib/atomaton-data.ts
var DATA_BRANCH = "atomaton-data";
function dataGit(...args) {
  return dataRepo().git(args);
}
function dataGitWith(options, ...args) {
  return dataRepo().git(args, options);
}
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
  if (dataGit("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${DATA_BRANCH}`).code === 0) {
    return () => dataGit("fetch", "origin", DATA_REFSPEC);
  }
  return () => {
    const fetched = dataGit("fetch", "--depth=1", "--filter=blob:none", "origin", DATA_REFSPEC);
    dataGit("config", "--unset", "remote.origin.partialclonefilter");
    return fetched;
  };
}
function commitDataChanges(changes, commitMessage) {
  const exists = () => dataGit("ls-remote", "--exit-code", "origin", DATA_BRANCH).code === 0;
  if (!exists()) {
    const commit = dataGitWith({ env: DATA_IDENTITY }, "commit-tree", "4b825dc642cb6eb9a060e54bf8d69288fbee4904", "-m", `init: ${DATA_BRANCH} session store`);
    if (commit.code !== 0 || commit.stdout === "") {
      return `could not commit-tree: ${commit.stderr || commit.stdout || "(no output)"}`;
    }
    const created = dataGit("push", "origin", `${commit.stdout}:refs/heads/${DATA_BRANCH}`);
    if (created.code !== 0 && !exists()) {
      return `could not create ${DATA_BRANCH}: ${created.stderr || created.stdout || "(no output)"}`;
    }
  }
  const fetchTip = dataFetcher();
  const indexDir = mkdtempSync2(join3(tmpdir2(), "atomaton-data-index-"));
  const index = { env: { ...DATA_IDENTITY, GIT_INDEX_FILE: join3(indexDir, "index") } };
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
      const read = dataGitWith(index, "read-tree", tip);
      if (read.code !== 0)
        return `could not read ${DATA_BRANCH}: ${read.stderr || read.stdout || "(no output)"}`;
      const entries = [];
      for (const { path, content } of changes.writes ?? []) {
        const blob = dataGitWith({ env: {}, stdin: content }, "hash-object", "-w", "--stdin");
        if (blob.code !== 0)
          return `could not hash-object ${path}: ${blob.stderr || blob.stdout || "(no output)"}`;
        entries.push(`100644 ${blob.stdout}	${path}`);
      }
      for (const path of changes.deletes ?? [])
        entries.push(`0 ${"0".repeat(40)}	${path}`);
      if (entries.length > 0) {
        const staged = dataGitWith({ ...index, stdin: `${entries.join(`
`)}
` }, "update-index", "--index-info");
        if (staged.code !== 0)
          return `could not stage the changes: ${staged.stderr || staged.stdout || "(no output)"}`;
      }
      const tree = dataGitWith(index, "write-tree", "--missing-ok");
      if (tree.code !== 0)
        return `could not write-tree: ${tree.stderr || tree.stdout || "(no output)"}`;
      if (tree.stdout === dataGit("rev-parse", `${tip}^{tree}`).stdout)
        return;
      const commit = dataGitWith(index, "commit-tree", tree.stdout, "-p", tip, "-m", commitMessage);
      if (commit.code !== 0 || commit.stdout === "")
        return `could not commit-tree: ${commit.stderr || commit.stdout || "(no output)"}`;
      const pushed = dataGit("push", "origin", `${commit.stdout}:refs/heads/${DATA_BRANCH}`);
      if (pushed.code === 0)
        return;
      why = `could not push to ${DATA_BRANCH}: ${pushed.stderr || pushed.stdout || "(no output)"}`;
      console.error(`Push attempt ${attempt} failed (concurrent push) -- refetching and retrying...`);
      pushBackoff(attempt);
    }
  } finally {
    try {
      rmSync3(indexDir, { recursive: true, force: true });
    } catch {}
  }
  return why ?? `could not commit to ${DATA_BRANCH}`;
}
function fetchDataTip() {
  const fetched = dataFetcher()();
  if (fetched.code === 0)
    return { kind: "fetched" };
  if (dataGit("ls-remote", "--exit-code", "origin", DATA_BRANCH).code === 2)
    return { kind: "absent" };
  return { kind: "failed", why: `could not fetch ${DATA_BRANCH}: ${fetched.stderr || fetched.stdout || "(no output)"}` };
}
function gitBytes(args, stdin, env = {}) {
  const run = dataGitWith({ stdin, env }, ...args);
  return { code: run.code, stdout: run.bytes, stderr: run.stderr };
}
var FETCH_BATCH = 500;
function readDataFiles(pathspecs) {
  const tip = `refs/remotes/origin/${DATA_BRANCH}`;
  const listed = dataGit("ls-tree", "-r", "-z", tip, "--", ...pathspecs);
  if (listed.code !== 0)
    return { why: `could not list ${pathspecs.join(" ")}: ${listed.stderr || listed.stdout || "(no output)"}` };
  const entries = listed.stdout.split("\x00").filter((line) => line !== "").map((line) => {
    const [meta = "", path = ""] = line.split("\t");
    return { oid: meta.split(" ")[2] ?? "", type: meta.split(" ")[1], path };
  }).filter((e) => e.type === "blob");
  if (entries.length === 0)
    return { files: [] };
  const oids = entries.map((e) => e.oid);
  const check = gitBytes(["cat-file", "--batch-check"], `${oids.join(`
`)}
`, { GIT_NO_LAZY_FETCH: "1" });
  const missing = check.stdout.toString("utf8").split(`
`).filter((line) => line.endsWith(" missing")).map((line) => line.split(" ")[0]);
  for (let i = 0;i < missing.length; i += FETCH_BATCH) {
    const fetched = dataGit("-c", "fetch.negotiationAlgorithm=noop", "fetch", "--no-tags", "--no-write-fetch-head", "--recurse-submodules=no", "origin", ...missing.slice(i, i + FETCH_BATCH));
    if (fetched.code !== 0)
      console.error(`Could not fetch ${DATA_BRANCH}'s files in one batch; reading them one by one: ${fetched.stderr || fetched.stdout}`);
  }
  const read = gitBytes(["cat-file", "--batch"], `${oids.join(`
`)}
`);
  if (read.code !== 0)
    return { why: `could not read ${pathspecs.join(" ")}: ${read.stderr || "(no output)"}` };
  const files = [];
  let at = 0;
  for (const { oid, path } of entries) {
    const eol = read.stdout.indexOf(10, at);
    const header = read.stdout.subarray(at, eol).toString("utf8").split(" ");
    if (eol < 0 || header[0] !== oid || header[1] !== "blob")
      return { why: `could not read ${path}: ${header.join(" ")}` };
    const size = Number(header[2]);
    files.push({ path, content: read.stdout.subarray(eol + 1, eol + 1 + size).toString("utf8") });
    at = eol + 1 + size + 1;
  }
  return { files };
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

// src/entrypoints/machinery/lib/zip-read.ts
import { readFileSync as readFileSync4 } from "fs";
import { inflateRawSync } from "zlib";
var EOCD_SIG = 101010256;
var CENTRAL_SIG = 33639248;
var LOCAL_SIG = 67324752;
var EOCD_MAX_SEARCH = 22 + 65535;
function readFileEntries(path) {
  let buf;
  try {
    buf = readFileSync4(path);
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
function zipRawEntries(path) {
  const read = readFileEntries(path);
  if ("why" in read)
    return read;
  return expanded(path, read.entries, (bytes) => bytes);
}

// src/entrypoints/machinery/collect-metrics.ts
var ref = defineScript(import.meta.url);
var io = {
  now: () => Date.now(),
  fetchTip: fetchDataTip,
  readFiles: readDataFiles,
  comments: commentsUpdatedSince,
  listPage: listArtifactPage,
  download: downloadArtifact,
  commit: commitDataChanges,
  log: (message) => console.log(`[collect-metrics] ${message}`)
};
function zipTexts(bytes) {
  const dir = mkdtempSync3(join4(tmpdir3(), "gh-calls-"));
  try {
    const zip = join4(dir, "artifact.zip");
    writeFileSync4(zip, bytes);
    const read = zipRawEntries(zip);
    if ("why" in read)
      return;
    return [...read.entries].filter(([name]) => name.endsWith(".json")).map(([, content]) => new TextDecoder().decode(content));
  } finally {
    rmSync4(dir, { recursive: true, force: true });
  }
}
var message = (error) => error.message.split(`
`)[0];
function collect(io) {
  const t0 = io.now();
  const tip = io.fetchTip();
  if (tip.kind === "failed") {
    io.log(tip.why);
    return 1;
  }
  const today = ledgerDay(t0);
  const days = heldDays(t0);
  const read = tip.kind === "absent" ? { files: [] } : io.readFiles([TOKEN_RECORDS_DIR, CALL_RECORDS_DIR, COLLECT_STATE_PATH, ...days.map(ledgerPath)]);
  if ("why" in read) {
    io.log(read.why);
    return 1;
  }
  const byPath = new Map(read.files.map((f) => [f.path, f.content]));
  const earlier = [];
  let ledger = emptyLedger();
  for (const day of days) {
    const text = byPath.get(ledgerPath(day));
    if (text === undefined)
      continue;
    const parsed = parseLedger(text);
    if (parsed === undefined && day === today) {
      io.log(`${ledgerPath(day)} cannot be read as a ledger; not writing over it.`);
      return 1;
    }
    if (parsed === undefined)
      io.log(`${ledgerPath(day)} cannot be read as a ledger; its keys are not known to this collection.`);
    else if (day === today)
      ledger = parsed;
    else
      earlier.push(parsed);
  }
  const held = heldKeys(earlier);
  const stateText = byPath.get(COLLECT_STATE_PATH);
  const first = stateText === undefined;
  const state = first ? {} : parseCollectState(stateText);
  if (state === undefined)
    io.log(`${COLLECT_STATE_PATH} cannot be read; reading from a day back.`);
  const since = state === undefined ? new Date(0).toISOString() : state.since;
  const start = readStart(since, t0);
  const startIso = start.since === undefined ? undefined : new Date(start.since).toISOString();
  if (start.clamped && state !== undefined)
    io.log(`since ${since} is more than a day back; reading from ${startIso}.`);
  let added = 0;
  if (first) {
    const rows = tip.kind === "absent" ? { files: [] } : io.readFiles([ROWS_PATH]);
    if ("why" in rows) {
      io.log(`the report's cache could not be read; the next collection is the first again: ${rows.why}`);
      return 1;
    }
    const text = rows.files[0]?.content;
    if (text !== undefined) {
      const cached = absorbCachedCalls(ledger, held, text);
      added += cached.added;
      io.log(`first collection: ${cached.added} call records from the report's cache${cached.dropped > 0 ? `, ${cached.dropped} dropped` : ""}.`);
    }
  }
  const files = read.files.filter((f) => f.path.startsWith(`${TOKEN_RECORDS_DIR}/`) || f.path.startsWith(`${CALL_RECORDS_DIR}/`));
  const absorbed = absorbFiles(ledger, held, files);
  added += absorbed.added;
  for (const path of absorbed.rejected)
    io.log(`${path} is not a record; left where it is.`);
  let complete = true;
  try {
    added += absorbComments(ledger, held, io.comments(startIso));
  } catch (error) {
    complete = false;
    io.log(`the comments could not be read; the next collection reads them again: ${message(error)}`);
  }
  const from = listingFrom(start.since, t0);
  const listed = [];
  let ended = false;
  for (let page = 1;page <= MAX_LIST_PAGES && !ended; page++) {
    try {
      const got = io.listPage(page);
      listed.push(...got.artifacts);
      ended = listingEnds(got.artifacts, got.last, from);
    } catch (error) {
      io.log(`the artifacts could not be listed past page ${page - 1}: ${message(error)}`);
      break;
    }
  }
  if (!ended) {
    complete = false;
    io.log(`the artifact listing did not reach ${new Date(from).toISOString()}; the next collection lists from the same point.`);
  }
  const picked = pickArtifacts(heldKeys([held, ledger]), listed, from);
  for (const a of picked.refused)
    io.log(`${a.name} (artifact ${a.id}) was uploaded by run ${a.runId}, not the run its name says; not read.`);
  const unread = [...picked.unread];
  for (const { key, artifact } of picked.take) {
    const bytes = io.download(artifact.id);
    if (bytes === null) {
      unread.push(artifact);
      continue;
    }
    const texts = zipTexts(bytes);
    const record = texts === undefined ? undefined : artifactRecord(key, texts);
    if (record === undefined) {
      io.log(`${artifact.name} (artifact ${artifact.id}) does not hold one call record; dropped.`);
      continue;
    }
    ledger.calls[key] = record;
    added++;
  }
  const next = nextSince({ since: start.since, t0, complete, unread });
  const nextIso = next.since === undefined ? undefined : new Date(next.since).toISOString();
  for (const a of next.givenUp)
    io.log(`${a.name} (artifact ${a.id}) could not be downloaded for a day; given up.`);
  const writes = [];
  if (added > 0)
    writes.push({ path: ledgerPath(today), content: `${JSON.stringify(ledger)}
` });
  if (first || nextIso !== since)
    writes.push({ path: COLLECT_STATE_PATH, content: `${JSON.stringify(nextIso === undefined ? {} : { since: nextIso })}
` });
  if (writes.length === 0 && absorbed.folded.length === 0) {
    io.log("nothing new.");
    return 0;
  }
  const why = io.commit({ writes, deletes: absorbed.folded }, `atomaton: collect ${added} metric records, fold ${absorbed.folded.length} record files`);
  if (why !== undefined) {
    io.log(`could not commit the collection; the next one reads the same again: ${why}`);
    return 1;
  }
  io.log(`${added} records into ${ledgerPath(today)}, ${absorbed.folded.length} record files folded, ${unread.length} artifacts left for later; next from ${nextIso ?? "the beginning"}.`);
  return 0;
}
if (import.meta.main)
  process.exit(collect(io));
export {
  collect,
  ref
};
