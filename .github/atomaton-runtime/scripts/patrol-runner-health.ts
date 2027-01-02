// @bun
// src/entrypoints/machinery/patrol-runner-health.ts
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

// src/shared/fence.ts
function fenceSegments(text) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const segments = [];
  let open = null;
  let current = { text: "", code: false };
  let startsBlock = true;
  let previousDepth = 0;
  const flush = () => {
    if (current.text)
      segments.push(current);
    current = { text: "", code: false };
  };
  for (let index = 0;index < lines.length; index += 1) {
    const line = lines[index];
    const bare = line.replace(/\r?\n$/, "");
    const { depth, rest } = stripQuotes(bare, Number.POSITIVE_INFINITY);
    if (depth > previousDepth)
      startsBlock = true;
    previousDepth = depth;
    if (open !== null && depth < open.depth) {
      flush();
      open = null;
      startsBlock = true;
    }
    if (open === null) {
      const fence = FENCE.exec(rest);
      if (fence !== null && (fence[1][0] !== "`" || !fence[2].includes("`"))) {
        flush();
        open = { char: fence[1][0], length: fence[1].length, depth, indent: null };
        current = { text: line, code: true };
        startsBlock = false;
        continue;
      }
      const indented = INDENTED_FENCE.exec(rest);
      const opensIndented = indented !== null && startsBlock && (indented[2][0] !== "`" || !indented[3].includes("`")) && hasIndentedCloser(lines, index, depth, indented[1].length, indented[2]);
      if (opensIndented) {
        flush();
        open = {
          char: indented[2][0],
          length: indented[2].length,
          depth,
          indent: indented[1].length
        };
        current = { text: line, code: true };
        startsBlock = false;
        continue;
      }
      current.text += line;
      startsBlock = indented !== null && !startsBlock ? false : endsBlock(rest);
      continue;
    }
    current.text += line;
    if (closesFence(stripQuotes(bare, open.depth).rest, open)) {
      flush();
      open = null;
      startsBlock = true;
    }
  }
  flush();
  return segments;
}
var FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
var INDENTED_FENCE = /^( {4,})(`{3,}|~{3,})(.*)$/;
var ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
var THEMATIC_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
var LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/;
function endsBlock(rest) {
  if (rest.trim() === "")
    return true;
  return ATX_HEADING.test(rest) || THEMATIC_BREAK.test(rest) || LIST_ITEM.test(rest) || FENCE.test(rest) || INDENTED_FENCE.test(rest);
}
function closesFence(rest, open) {
  if (open.indent === null) {
    const normal = FENCE.exec(rest);
    return normal !== null && normal[1][0] === open.char && normal[1].length >= open.length && normal[2].trim() === "";
  }
  const indented = INDENTED_FENCE.exec(rest);
  if (indented === null)
    return false;
  const indent = indented[1].length;
  return indent >= 4 && indent <= open.indent + 3 && indented[2][0] === open.char && indented[2].length >= open.length && indented[3].trim() === "";
}
function hasIndentedCloser(lines, opener, depth, indent, marker) {
  for (let index = opener + 1;index < lines.length; index += 1) {
    const bare = lines[index].replace(/\r?\n$/, "");
    const { depth: lineDepth, rest } = stripQuotes(bare, depth);
    if (lineDepth < depth)
      return false;
    if (rest.trim() !== "" && rest.length - rest.trimStart().length < indent)
      return false;
    if (closesFence(rest, { char: marker[0], length: marker.length, depth, indent }))
      return true;
  }
  return false;
}
function stripQuotes(line, limit) {
  let rest = line;
  let depth = 0;
  while (depth < limit) {
    const marker = /^ {0,3}> ?/.exec(rest);
    if (marker === null)
      break;
    rest = rest.slice(marker[0].length);
    depth += 1;
  }
  return { depth, rest };
}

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
function ghJson(...args) {
  refuseWriteInRead(args);
  const { code, stdout, stderr } = gh(...args);
  if (code !== 0) {
    throw new Error(`gh ${args.join(" ")}: ${stderr || stdout}`);
  }
  return stdout ? JSON.parse(stdout) : null;
}

// src/adapters/github/ops/issue.ts
function createIssue(repo, issue) {
  return gh("issue", "create", "--repo", repo, "--title", issue.title, "--body", issue.body, ...(issue.labels ?? []).flatMap((label) => ["--label", label]));
}
function editIssue(repo, number, content) {
  const { title, body } = content;
  return gh("issue", "edit", String(number), "--repo", repo, ...title === undefined ? [] : ["--title", title], "--body", body);
}
function closeIssue(repo, number, options = {}) {
  const { reason, comment } = options;
  return gh("issue", "close", String(number), "--repo", repo, ...reason === undefined ? [] : ["--reason", reason], ...comment === undefined ? [] : ["--comment", comment]);
}

// src/domain/work/agent-name.ts
var AGENT_NAME_PATTERN = "[a-z][a-z0-9-]*";
var AGENT_NAME_RE = new RegExp(`^${AGENT_NAME_PATTERN}$`);

// src/adapters/github/tags.ts
var TAG_PREFIX = `atomaton:`;
var EVERY_TAG_PATTERN = [];
function makeTag(key, valuePattern, parse, render) {
  const pattern = `<!--\\s*${TAG_PREFIX}${key}=(?:${valuePattern})\\s*-->`;
  EVERY_TAG_PATTERN.push(pattern);
  const re = new RegExp(`<!--\\s*${TAG_PREFIX}${key}=(${valuePattern})\\s*-->`);
  const read = (text) => {
    const m = re.exec(text);
    return m ? parse(m[1]) : undefined;
  };
  return {
    marker: `${TAG_PREFIX}${key}`,
    write: (value) => `<!-- ${TAG_PREFIX}${key}=${render(value)} -->`,
    read,
    readProse: (text) => read(proseOnly(text)),
    has: (text) => re.test(text),
    hasProse: (text) => re.test(proseOnly(text)),
    search: (value) => `${TAG_PREFIX}${key}=${render(value)}`
  };
}
function numericTag(key) {
  return makeTag(key, "\\d+", Number, String);
}
function stringTag(key, valuePattern) {
  return makeTag(key, valuePattern, (raw) => raw, (value) => value);
}
function makeCompoundTag(key, valuePattern, parse, render, searchValue) {
  const pattern = `<!--\\s*${TAG_PREFIX}${key}=(?:${valuePattern})\\s*-->`;
  EVERY_TAG_PATTERN.push(pattern);
  const re = new RegExp(`<!--\\s*${TAG_PREFIX}${key}=(?:${valuePattern})\\s*-->`);
  const read = (text) => {
    const m = re.exec(text);
    return m ? parse(m) : undefined;
  };
  return {
    marker: `${TAG_PREFIX}${key}`,
    write: (value) => `<!-- ${TAG_PREFIX}${key}=${render(value)} -->`,
    read,
    readProse: (text) => read(proseOnly(text)),
    has: (text) => re.test(text),
    hasProse: (text) => re.test(proseOnly(text)),
    search: searchValue
  };
}
var STOP_TAG = stringTag("stop", "requested");
var PERSON_ASKED_TAG = numericTag("person-asked");
var STOP_FROM_TAG = numericTag("stop-from");
var STOP_BY_MERGE_TAG = stringTag("stop-by", "merged");
var FREEZE_TAG = stringTag("freeze", "requested");
var UNFREEZE_TAG = stringTag("unfreeze", "requested");
var FREEZE_STOP_TAG = makeCompoundTag("freeze-stop", String.raw`(\d+) agent=([A-Za-z0-9_-]+)`, (match) => {
  const freeze = match[1];
  const agent = match[2];
  return freeze === undefined || agent === undefined ? undefined : { freeze: Number(freeze), agent };
}, ({ freeze, agent }) => `${freeze} agent=${agent}`, () => "atomaton:freeze-stop");
var FROZEN_COMMAND_TAG = numericTag("frozen-command");
var AUTO_MERGE_TAG = stringTag("auto-merge", "[A-Za-z0-9_-]+");
var ENDED_TAG = makeCompoundTag("ended", String.raw`(stopped|limit|done|handoff|launched|waiting|refused) answers=(\d+) run=(\d+)(?: to=(agent|person|subtree))?(?: when=checks@([0-9a-f]{7,64}|unread))?`, (match) => {
  const verb = match[1];
  const answers = match[2];
  const run = match[3];
  if (verb === undefined || answers === undefined || run === undefined)
    return;
  const to = match[4] === "subtree" ? undefined : match[4];
  const checksSha = match[5];
  return {
    verb,
    answers: Number(answers),
    run: Number(run),
    ...to === undefined ? {} : { to },
    ...checksSha === undefined ? {} : { checksSha }
  };
}, ({ verb, answers, run, to, checksSha }) => `${verb} answers=${answers} run=${run}${to === undefined ? "" : ` to=${to}`}${checksSha === undefined ? "" : ` when=checks@${checksSha}`}`, ({ verb }) => `atomaton:ended=${verb}`);
var TOOK_TAG = makeCompoundTag("took", String.raw`(\d+) run=(\d+)(?: head=([0-9a-f]{7,64}))?`, (match) => {
  const ask = match[1];
  const run = match[2];
  if (ask === undefined || run === undefined)
    return;
  const head = match[3];
  return { ask: Number(ask), run: Number(run), ...head === undefined ? {} : { head } };
}, ({ ask, run, head }) => `${ask} run=${run}${head === undefined ? "" : ` head=${head}`}`, ({ ask }) => `atomaton:took=${ask}`);
var LEFT_FOR_PATROL_TAG = makeCompoundTag("left-for-patrol answers", String.raw`(\d+) run=(\d+)`, (match) => ({ answers: Number(match[1]), run: Number(match[2]) }), ({ answers, run }) => `${answers} run=${run}`, () => "atomaton:left-for-patrol");
var QUEUE_TAG = makeCompoundTag("queue", String.raw`left|entered at=(\d+) head=([0-9a-f]{40}) base=(\S+)`, (match) => {
  const [, at, head, base] = match;
  if (at === undefined || head === undefined || base === undefined)
    return { kind: "left" };
  return { kind: "entered", approvedAt: Number(at), head, base };
}, (r) => r.kind === "left" ? "left" : `entered at=${r.approvedAt} head=${r.head} base=${r.base}`, () => "atomaton:queue=");
var HANDOVER_TAG = makeCompoundTag("handover", String.raw`(wrapped-up) ask=(\d+) run=(\d+)`, (match) => {
  const state = match[1];
  const ask = match[2];
  const run = match[3];
  if (state !== "wrapped-up" || ask === undefined || run === undefined)
    return;
  return { state, ask: Number(ask), run: Number(run) };
}, ({ state, ask, run }) => `${state} ask=${ask} run=${run}`, ({ state }) => `atomaton:handover=${state}`);
var SUPERSEDE_TAG = makeCompoundTag("supersede", String.raw`(\d+)(?: by=(\d+) run=(\d+))?`, (match) => {
  const supersede = match[1];
  if (supersede === undefined)
    return;
  const by = match[2];
  const run = match[3];
  return by === undefined || run === undefined ? { supersede: Number(supersede) } : { supersede: Number(supersede), by: Number(by), run: Number(run) };
}, ({ supersede, by, run }) => by === undefined || run === undefined ? `${supersede}` : `${supersede} by=${by} run=${run}`, ({ supersede }) => `atomaton:supersede=${supersede}`);
var PARENT_ISSUE_TAG = numericTag("parent-issue");
var WAITING_ISSUE_TAG = numericTag("waiting-issue");
var AWAITS_TAG = numericTag("awaits");
var UNFINISHED_TAG = numericTag("unfinished");
var UNFINISHED_LIFTED_TAG = stringTag("unfinished-lifted", "reopened|withdrawn");
var DEFECT_TAG = stringTag("defect", "[A-Za-z0-9_.-]+/[a-z_]+");
var RESUMED_BY_TAG = numericTag("resumed-by");
var NOTIFY_TAG = stringTag("notify", LOGIN_PATTERN);
var ORIGIN_AGENT_TAG = stringTag("origin-agent", AGENT_NAME_PATTERN);
var UPDATE_REPAIR_TAG = stringTag("update-repair", "requested");
var UPDATE_ADOPT_TAG = stringTag("update-adopt", "requested");
var DISPATCH_TAG = stringTag("dispatch", AGENT_NAME_PATTERN);
var DISPATCHED_BY_TAG = stringTag("dispatched-by", AGENT_NAME_PATTERN);
var DISPATCHES_TAG = makeTag("dispatches", String.raw`\d+|self`, (raw) => raw === "self" ? { kind: "self" } : Number(raw) === 0 ? { kind: "body" } : { kind: "comment", id: Number(raw) }, (value) => value.kind === "self" ? "self" : value.kind === "body" ? "0" : String(value.id));
var NEXT_TAG = stringTag("next", AGENT_NAME_PATTERN);
var NEXT_ON_RED_TAG = stringTag("next-on-red", AGENT_NAME_PATTERN);
var AGENT_TAG = stringTag("agent", AGENT_NAME_PATTERN);
var EXPIRY_HEAD_TAG = stringTag("expiry-head", "[0-9a-f]{7,40}");
var REPORT_HEAD_TAG = stringTag("report-head", "[0-9a-f]{7,40}");
var CHANGED_TAG = stringTag("changed", "yes|no");
var LLM_CONTEXT_TAG = stringTag("llm-context", "include|exclude");
var AGGREGATED_TAG = numericTag("aggregated");
var LINK_INVALIDATED_TAG = stringTag("link-invalidated", "[A-Za-z0-9_:@.+-]+");
var SUB_RESULT_TAG = numericTag("sub-result");
var HOLD_TAG = makeCompoundTag("hold", String.raw`validation(?: head=(\S+))?(?: ask=(\d+) run=(\d+))?(?: next=([\w.-]+)(?: from=([\w.-]+))?)?`, (match) => {
  const head = match[1];
  const ask = match[2];
  const run = match[3];
  const next = match[4];
  const from = match[5];
  return {
    ...head !== undefined ? { head } : {},
    ...ask !== undefined ? { ask: Number(ask) } : {},
    ...run !== undefined ? { run: Number(run) } : {},
    ...next !== undefined ? { next } : {},
    ...from !== undefined ? { from } : {}
  };
}, (hold) => [
  "validation",
  hold.head !== undefined ? `head=${hold.head}` : "",
  hold.ask !== undefined && hold.run !== undefined ? `ask=${hold.ask} run=${hold.run}` : "",
  hold.next !== undefined ? `next=${hold.next}` : "",
  hold.next !== undefined && hold.from !== undefined ? `from=${hold.from}` : ""
].filter((part) => part !== "").join(" "), () => "atomaton:hold=validation");
var LAUNCH_GATE_TAG = makeCompoundTag("launch-gate", String.raw`([A-Za-z0-9]+) sha=([0-9a-f]{7,64}) by=([a-z0-9_-]+) reds=(\d+) tasks=(\d+:[a-z0-9_-]+(?::[A-Za-z0-9_-]+)?(?:,\d+:[a-z0-9_-]+(?::[A-Za-z0-9_-]+)?)*)`, (m) => ({
  id: m[1],
  sha: m[2],
  by: m[3],
  reds: Number(m[4]),
  tasks: m[5].split(",").map((pair) => {
    const [issue, agent, note] = pair.split(":");
    return {
      issue: Number(issue),
      agent,
      ...note !== undefined ? { reopenNote: Buffer.from(note, "base64url").toString("utf8") } : {}
    };
  })
}), (r) => `${r.id} sha=${r.sha} by=${r.by} reds=${r.reds} tasks=${r.tasks.map((t) => `${t.issue}:${t.agent}${t.reopenNote === undefined ? "" : `:${Buffer.from(t.reopenNote, "utf8").toString("base64url")}`}`).join(",")}`, () => "atomaton:launch-gate=");
var LAUNCH_GATE_DONE_TAG = makeCompoundTag("launch-gate-done", String.raw`([A-Za-z0-9]+) outcome=(launched|red|escalated|refused|no-conclusion|stopped) reds=(\d+)`, (m) => ({ id: m[1], outcome: m[2], reds: Number(m[3]) }), (d) => `${d.id} outcome=${d.outcome} reds=${d.reds}`, () => "atomaton:launch-gate-done=");
var WORKFLOW_NOTICE_TAG = stringTag("workflow-notice", "posted");
var VALIDATION_REFUSED_TAG = stringTag("validation-refused", "[0-9a-f]{7,64}");
var DECLINED_UPDATE_TAG = stringTag("update-declined", "[A-Za-z0-9][A-Za-z0-9._+-]*");
var DEFINITION_DIFF_PART_TAG = numericTag("definition-diff-part");
var DEFINITION_DIFF_TAG = stringTag("definition-diff", "incomplete");
var SESSION_UNSAVED_TAG = stringTag("session", "unsaved");
var PATROL_TAG = stringTag("patrol", "redispatched|escalated");
var QUOTES_TAG = numericTag("quotes");
function proseOnly(text) {
  return fenceSegments(text).map((segment) => segment.code ? `
` : segment.text).join("");
}

// src/domain/delivery/runner-health.ts
var QUEUED_ALERT_MINUTES = 15;
function stalledQueuedRuns(runs, now, thresholdMinutes = QUEUED_ALERT_MINUTES) {
  const stalled = [];
  for (const run of runs) {
    if (run.status !== "queued")
      continue;
    const created = Date.parse(run.created_at ?? "");
    if (Number.isNaN(created))
      continue;
    const minutesQueued = (now.getTime() - created) / 60000;
    if (minutesQueued <= thresholdMinutes)
      continue;
    stalled.push({
      id: run.id,
      name: run.name ?? `run ${run.id}`,
      url: run.html_url ?? "",
      minutesQueued: Math.floor(minutesQueued)
    });
  }
  return stalled.sort((a, b) => b.minutesQueued - a.minutesQueued);
}
function splitStalledRuns(stalled, joblessIds) {
  return {
    waiting: stalled.filter((run) => !joblessIds.has(run.id)),
    jobless: stalled.filter((run) => joblessIds.has(run.id))
  };
}
var RUNNER_STALL_MARKER = "<!-- atomaton:runner-stall -->";
var RUNNER_STALL_TITLE = "Atomaton: workflow runs are stuck in the queue";
function stalledRunsBody(stalled, thresholdMinutes = QUEUED_ALERT_MINUTES, mention) {
  const lines = stalled.map((run) => `- ${run.url ? `[${run.name}](${run.url})` : run.name}: ${run.minutesQueued} min`);
  return [
    RUNNER_STALL_MARKER,
    "",
    `${stalled.length} workflow run(s) have been queued for more than ${thresholdMinutes} minutes. ` + "If the jobs run on a self-hosted pool, it may have no runner registered or none free; " + "GitHub never times a queued job out, so they wait until a runner appears or they are cancelled.",
    "",
    ...lines,
    "",
    ...mention ? [`@${mention} \u2014 only a person can bring up a runner; re-dispatching these runs would only add to the queue.`, ""] : [],
    "The patrol updates this issue while runs stay queued and closes it once none are."
  ].join(`
`);
}
var JOBLESS_RUN_MARKER = "<!-- atomaton:jobless-runs -->";
var JOBLESS_RUN_TITLE = "Atomaton: workflow runs with no jobs are stuck and cannot be cleared";
var KNOWN_IDS_PATTERN = /<!-- atomaton:jobless-run-ids ([\d,]*) -->/;
function knownJoblessRunIds(body) {
  const raw = KNOWN_IDS_PATTERN.exec(body)?.[1] ?? "";
  return new Set(raw.split(",").filter(Boolean).map(Number));
}
var joblessLine = (run) => `- ${run.url ? `[${run.name}](${run.url})` : run.name} (run ID ${run.id})`;
var LISTED_LINE_PATTERN = /^- .*\(run ID (\d+)\)$/;
function joblessRunsBody(jobless, existingBody, recovered = new Set) {
  const known = existingBody === null ? new Set : knownJoblessRunIds(existingBody);
  const listed = new Map;
  for (const line of (existingBody ?? "").split(`
`)) {
    const match = LISTED_LINE_PATTERN.exec(line.trimEnd());
    if (match)
      listed.set(Number(match[1]), line.trimEnd());
  }
  const lines = new Map;
  for (const id of known) {
    if (!recovered.has(id))
      lines.set(id, listed.get(id) ?? `- run ${id} (run ID ${id})`);
  }
  for (const run of jobless) {
    if (!lines.has(run.id))
      lines.set(run.id, joblessLine(run));
  }
  if (existingBody === null && lines.size === 0)
    return null;
  const body = [
    JOBLESS_RUN_MARKER,
    `<!-- atomaton:jobless-run-ids ${[...lines.keys()].join(",")} -->`,
    "",
    "These workflow runs have been queued for more than " + `${QUEUED_ALERT_MINUTES} minutes and have no jobs. ` + "This is not a missing runner: GitHub accepted the run and never created a job for it, so no runner can pick it up.",
    "",
    "They cannot be cleaned up from here. GitHub refuses to cancel them, to force-cancel them, and to delete them.",
    "",
    "What to do: contact GitHub Support (https://support.github.com/contact) and give the run IDs and URLs below, " + "asking them to remove the runs. Nothing else is needed on the repository side.",
    "",
    "The patrol keeps this list up to date: a run that is no longer queued, has jobs, or no longer exists is removed, " + "a listed run it cannot read stays, and the issue is closed when the list is empty.",
    "",
    "Runs:",
    ...lines.values()
  ].join(`
`);
  return body === existingBody ? null : body;
}

// src/domain/work/patrol-restart.ts
var PATROL_STALL_MS = 6 * 3600000;

// src/domain/delivery/shipped-workflows.ts
function dispatchableWorkflow(name) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("a workflow can only be dispatched by a name, and this one is empty");
  }
  return trimmed;
}
var DEFAULT_CI_WORKFLOW = dispatchableWorkflow("atomaton-check.yml");
var DEFAULT_CD_WORKFLOW = dispatchableWorkflow("atomaton-deploy.yml");
var RUNNER_WORKFLOW = dispatchableWorkflow("atomaton-runner.yml");
var PR_VALIDATION_WORKFLOW = dispatchableWorkflow("atomaton-validate-pr.yml");
var ISSUE_CLOSED_WORKFLOW = dispatchableWorkflow("atomaton-sub-issue-closed.yml");
var MERGE_QUEUE_WORKFLOW = dispatchableWorkflow("atomaton-merge-queue.yml");
var UPDATE_WORKFLOW = dispatchableWorkflow("atomaton-update.yml");

// src/adapters/github/run-status.ts
var FINISHED_STATUS = "completed";
function runFinished(status) {
  return status === FINISHED_STATUS;
}
function readRunState(repo, runId) {
  const read = ghRead("api", `repos/${repo}/actions/runs/${runId}`);
  if (read.code !== 0) {
    const why = (read.stderr || read.stdout || `gh exited ${read.code}`).trim().split(`
`)[0] ?? "";
    return { read: false, status: "", conclusion: "", createdAt: "", why };
  }
  let body;
  try {
    body = JSON.parse(read.stdout || "{}");
  } catch {
    return { read: false, status: "", conclusion: "", createdAt: "", why: "the run read did not answer JSON" };
  }
  const status = typeof body.status === "string" ? body.status.trim() : "";
  if (status === "")
    return { read: false, status: "", conclusion: "", createdAt: "", why: "the run read returned no status" };
  const conclusion = typeof body.conclusion === "string" ? body.conclusion.trim() : "";
  const createdAt = typeof body.created_at === "string" ? body.created_at.trim() : "";
  const startedAt = typeof body.run_started_at === "string" ? body.run_started_at.trim() : undefined;
  return { read: true, status, conclusion, createdAt, startedAt, why: "" };
}
function runHasJobs(repo, runId) {
  const read = ghRead("api", `repos/${repo}/actions/runs/${runId}/jobs?per_page=1`);
  if (read.code !== 0) {
    const why = (read.stderr || read.stdout || `gh exited ${read.code}`).trim().split(`
`)[0] ?? "";
    return { read: false, why };
  }
  let body;
  try {
    body = JSON.parse(read.stdout || "{}");
  } catch {
    return { read: false, why: "the jobs read did not answer JSON" };
  }
  const count = body.total_count;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
    return { read: false, why: "the jobs read returned no total_count" };
  }
  return { read: true, hasJobs: count > 0 };
}
var NO_VERDICT_CONCLUSIONS = new Set(["cancelled", "startup_failure"]);
function judgeRun(run, jobs, nowMs = Date.now(), queuedMinutes = QUEUED_ALERT_MINUTES) {
  if (runFinished(run.status)) {
    return { kind: "dead", why: run.conclusion || "completed", stranded: NO_VERDICT_CONCLUSIONS.has(run.conclusion) };
  }
  if (run.status !== "queued")
    return { kind: "alive" };
  const created = Date.parse(run.createdAt);
  if (Number.isNaN(created))
    return { kind: "unknown", why: "the run carries no readable creation time" };
  if (queuedMinutes > 0 && (nowMs - created) / 60000 < queuedMinutes)
    return { kind: "alive" };
  const read = jobs();
  if (!read.read)
    return { kind: "unknown", why: `the jobs could not be read: ${read.why}` };
  return read.hasJobs ? { kind: "alive" } : { kind: "dead", why: `queued ${queuedMinutes}+ minutes with no jobs`, stranded: true };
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

// src/entrypoints/machinery/lib/notice-issue.ts
var NOTICE_MARKER = "<!-- atomaton:new-release -->";
function findOpenNotice(repo, notice = { marker: NOTICE_MARKER, titleWords: "Atomaton release" }) {
  const result = ghRead("issue", "list", "--repo", repo, "--state", "open", "--search", `"${notice.titleWords}" in:title`, "--json", "number,body,state");
  if (result.code !== 0) {
    log(`WARN could not look for an existing notice in ${repo}: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout || "[]");
  } catch {
    log(`WARN the issue search in ${repo} did not answer with JSON`);
    return null;
  }
  if (!Array.isArray(parsed)) {
    log(`WARN the issue search in ${repo} did not answer with a list`);
    return null;
  }
  const found = parsed.find((entry) => {
    const issue = entry;
    return typeof issue.body === "string" && issue.body.includes(notice.marker) && (issue.state === undefined || issue.state === "OPEN");
  });
  const number = Number(found?.number ?? 0);
  return Number.isInteger(number) && number > 0 ? number : 0;
}
function writeNotice(repo, standing, notice, options = {}, issues = { createIssue, editIssue }) {
  if (standing === 0)
    return issues.createIssue(repo, notice);
  return issues.editIssue(repo, standing, options.retitle ? notice : { body: notice.body });
}
function log(message) {
  console.error(`[notice-issue] ${message}`);
}

// src/entrypoints/machinery/patrol-runner-health.ts
var ref = defineScript(import.meta.url);
function log2(message) {
  console.log(`[patrol-runner-health] ${message}`);
}
function checkQueue(repo) {
  let runs;
  try {
    runs = ghJson("api", `repos/${repo}/actions/runs?status=queued&per_page=100`)?.workflow_runs ?? [];
  } catch (error) {
    log2(`the queued runs could not be read, so nothing was said: ${error.message.split(`
`)[0]}`);
    return;
  }
  const stalled = stalledQueuedRuns(runs, new Date);
  const createdAt = new Map(runs.map((run) => [run.id, run.created_at ?? ""]));
  const joblessIds = new Set(stalled.filter((run) => judgeRun({ status: "queued", conclusion: "", createdAt: createdAt.get(run.id) ?? "" }, () => runHasJobs(repo, run.id)).kind === "dead").map((run) => run.id));
  const { waiting, jobless } = splitStalledRuns(stalled, joblessIds);
  syncWaitingNotice(repo, waiting);
  syncJoblessNotice(repo, jobless);
}
function syncWaitingNotice(repo, stalled, ports = { findOpenNotice, writeNotice, closeIssue }) {
  const notice = ports.findOpenNotice(repo, { marker: RUNNER_STALL_MARKER, titleWords: RUNNER_STALL_TITLE });
  if (notice === null) {
    log2("the open notice could not be looked up, so nothing was written");
    return;
  }
  if (stalled.length === 0) {
    if (notice > 0) {
      const closed = ports.closeIssue(repo, notice, { comment: `${LLM_CONTEXT_TAG.write("exclude")}
No run has been queued past the threshold in the latest pass.` });
      log2(`#${notice}: no stalled run left; ${closed.code === 0 ? "closed" : "could not close it"}`);
    }
    return;
  }
  const body = notice === 0 ? stalledRunsBody(stalled, QUEUED_ALERT_MINUTES, repo.split("/")[0]) : stalledRunsBody(stalled);
  const result = ports.writeNotice(repo, notice, { title: RUNNER_STALL_TITLE, body });
  console.log(`::warning title=Atomaton queued runs::${stalled.length} run(s) queued for over ${QUEUED_ALERT_MINUTES} minutes`);
  if (result.code !== 0) {
    console.error(`[patrol-runner-health] could not write the notice: ${(result.stderr || result.stdout).trim().split(`
`)[0]}`);
  }
}
function joblessRunRecovered(repo, runId) {
  const state = readRunState(repo, runId);
  if (!state.read)
    return /HTTP 404/.test(state.why);
  if (state.status !== "queued")
    return true;
  const jobs = runHasJobs(repo, runId);
  return jobs.read && jobs.hasJobs;
}
function syncJoblessNotice(repo, jobless) {
  const notice = findOpenNotice(repo, { marker: JOBLESS_RUN_MARKER, titleWords: JOBLESS_RUN_TITLE });
  if (notice === null) {
    log2("the open jobless-run notice could not be looked up, so nothing was written");
    return;
  }
  let existing = null;
  if (notice > 0) {
    try {
      existing = ghJson("api", `repos/${repo}/issues/${notice}`)?.body ?? null;
    } catch {
      existing = null;
    }
    if (existing === null) {
      log2(`#${notice}: its body could not be read, so nothing was written`);
      return;
    }
  }
  const stillJobless = new Set(jobless.map((run) => run.id));
  const listed = [...knownJoblessRunIds(existing ?? "")];
  const recovered = new Set(listed.filter((id) => !stillJobless.has(id) && joblessRunRecovered(repo, id)));
  const remaining = new Set([...listed.filter((id) => !recovered.has(id)), ...stillJobless]).size;
  const body = joblessRunsBody(jobless, existing, recovered);
  if (body !== null) {
    const result = writeNotice(repo, notice, { title: JOBLESS_RUN_TITLE, body });
    if (result.code !== 0) {
      console.error(`[patrol-runner-health] could not write the jobless-run notice: ${(result.stderr || result.stdout).trim().split(`
`)[0]}`);
      return;
    }
    if (remaining > 0) {
      console.log(`::warning title=Atomaton jobless runs::${remaining} queued run(s) have no jobs and cannot be cleared by the repository`);
    }
  }
  if (remaining === 0 && notice > 0) {
    const closed = closeIssue(repo, notice, { comment: `${LLM_CONTEXT_TAG.write("exclude")}
No queued run without jobs is left in the latest pass.` });
    log2(`#${notice}: no jobless run left; ${closed.code === 0 ? "closed" : "could not close it"}`);
  }
}
function main() {
  const { values } = parseArgs({ args: Bun.argv.slice(2), options: { repo: { type: "string" } } });
  const repo = (values.repo ?? process.env.REPO ?? "").trim();
  if (!repo) {
    console.error("usage: patrol-runner-health.ts --repo OWNER/REPO");
    process.exit(2);
  }
  checkQueue(repo);
}
if (import.meta.main)
  main();
export {
  ref,
  syncWaitingNotice
};
