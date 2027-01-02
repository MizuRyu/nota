#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/write-issue-tree-dashboard.ts
import { parseArgs } from "util";
import { mkdtempSync as mkdtempSync2, readFileSync as readFileSync4, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "fs";
import { tmpdir as tmpdir2 } from "os";

// src/domain/work/actor.ts
function actorFrom(declaresMachinery) {
  return declaresMachinery ? "machinery" : "person";
}

// src/adapters/github/actor.ts
function actorOfUserType(type) {
  return actorFrom((type ?? "").trim().toLowerCase() === "bot");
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
function graphqlArgs(query, variables) {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [key, value] of Object.entries(variables)) {
    args.push("-F", `${key}=${value}`);
  }
  return args;
}
function graphqlResult({ code, stdout, stderr }) {
  if (code !== 0) {
    throw new Error(`GraphQL query failed: ${stderr || stdout.slice(0, 200)}`);
  }
  const result = JSON.parse(stdout);
  if (result.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
  }
  return result.data;
}
function ghGraphqlRead(query, variables = {}) {
  return graphqlResult(ghRead(...graphqlArgs(query, variables)));
}
function ghGraphqlReadLookups(query, variables = {}) {
  return lookupsResult(ghRead(...graphqlArgs(query, variables)));
}
function lookupsResult(result) {
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    parsed = undefined;
  }
  const errors = parsed?.errors;
  const onlyNotFound = Array.isArray(errors) && errors.length > 0 && errors.every((error) => typeof error === "object" && error !== null && error.type === "NOT_FOUND");
  if (onlyNotFound && parsed?.data !== undefined && parsed.data !== null)
    return parsed.data;
  return graphqlResult(result);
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

// src/domain/work/effective-parent.ts
function startedBy(startedAt, node, at) {
  const started = startedAt.get(node);
  return started !== undefined && Date.parse(started) <= at;
}
function admitted(event, startedAt, machineryActor) {
  if (event.actor === machineryActor)
    return true;
  const at = Date.parse(event.at);
  return !startedBy(startedAt, event.child, at) && !startedBy(startedAt, event.parent, at);
}
function effectiveParent(linkEvents, child, startedAt, machineryActor) {
  const ordered = linkEvents.filter((event) => event.child === child).map((event, index) => ({ event, index, at: Date.parse(event.at) })).sort((a, b) => a.at - b.at || a.index - b.index);
  let parent;
  for (const { event } of ordered) {
    if (!admitted(event, startedAt, machineryActor))
      continue;
    if (event.kind === "added")
      parent = event.parent;
    else if (parent === event.parent)
      parent = undefined;
  }
  return parent;
}

// src/adapters/github/link-history.ts
var MACHINERY_ACTOR = "[machinery]";
var MAX_PAGES = 20;
var BATCH = 25;
var PAGE = 50;
var LABEL_LIMIT = 20;
var LINK_EVENT_TYPES = "PARENT_ISSUE_ADDED_EVENT, PARENT_ISSUE_REMOVED_EVENT, SUB_ISSUE_ADDED_EVENT, SUB_ISSUE_REMOVED_EVENT";
var PAGE_INFO = "pageInfo { hasNextPage endCursor }";
var EVENT_NODES = `nodes {
  __typename
  ... on ParentIssueAddedEvent { id createdAt actor { __typename login } parent { number } }
  ... on ParentIssueRemovedEvent { id createdAt actor { __typename login } parent { number } }
  ... on SubIssueAddedEvent { createdAt actor { __typename login } subIssue { number } }
  ... on SubIssueRemovedEvent { createdAt actor { __typename login } subIssue { number } }
}`;
var COMMENT_NODES = "nodes { createdAt body author { __typename login } }";
var FIRST_PAGES = `
fragment History on IssueOrPullRequest {
  __typename
  ... on Issue {
    number title state stateReason closedAt
    labels(first: $labelLimit) { nodes { name } }
    linkEvents: timelineItems(first: $limit, itemTypes: [${LINK_EVENT_TYPES}]) { ${PAGE_INFO} ${EVENT_NODES} }
    comments(first: $limit) { ${PAGE_INFO} ${COMMENT_NODES} }
  }
}`;
var MORE_EVENTS = `
query($owner:String!, $name:String!, $number:Int!, $limit:Int!, $after:String!) {
  repository(owner:$owner, name:$name) {
    issue(number:$number) {
      linkEvents: timelineItems(first: $limit, after: $after, itemTypes: [${LINK_EVENT_TYPES}]) { ${PAGE_INFO} ${EVENT_NODES} }
    }
  }
}`;
var MORE_COMMENTS = `
query($owner:String!, $name:String!, $number:Int!, $limit:Int!, $after:String!) {
  repository(owner:$owner, name:$name) {
    issue(number:$number) { comments(first: $limit, after: $after) { ${PAGE_INFO} ${COMMENT_NODES} } }
  }
}`;
function checkedTime(raw, what) {
  if (typeof raw !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(raw) || Number.isNaN(Date.parse(raw))) {
    throw new Error(`${what} has no valid time (${JSON.stringify(raw ?? null)})`);
  }
  return raw;
}
function actorName(actor) {
  if (actorOfUserType(actor?.__typename) === "machinery")
    return MACHINERY_ACTOR;
  return actor?.login ?? "ghost";
}
function startsWork(comment) {
  if (actorOfUserType(comment.author?.__typename) !== "machinery")
    return false;
  const body = comment.body ?? "";
  return DISPATCH_TAG.readProse(body) !== undefined || AGENT_TAG.readProse(body) !== undefined;
}
function allPages(first, more, stop = () => false) {
  const nodes = [...first.nodes];
  let page = first;
  for (let n = 1;page.pageInfo.hasNextPage && !stop(nodes); n++) {
    if (n >= MAX_PAGES || !page.pageInfo.endCursor)
      throw new Error(`a list is longer than ${MAX_PAGES} pages`);
    page = more(page.pageInfo.endCursor);
    nodes.push(...page.nodes);
  }
  return nodes;
}
function shape(raw, events, comments) {
  const own = [];
  const candidates = [];
  for (const event of events) {
    const at = () => checkedTime(event.createdAt, `a ${event.__typename} on #${raw.number}`);
    if (event.__typename === "ParentIssueAddedEvent" || event.__typename === "ParentIssueRemovedEvent") {
      if (!event.parent)
        continue;
      own.push({
        kind: event.__typename === "ParentIssueAddedEvent" ? "added" : "removed",
        child: raw.number,
        parent: event.parent.number,
        at: at(),
        actor: actorName(event.actor),
        id: event.id
      });
    } else if (event.subIssue) {
      candidates.push(event.subIssue.number);
    }
  }
  const started = comments.find(startsWork);
  return {
    facts: {
      number: raw.number,
      title: raw.title,
      state: raw.state,
      stateReason: raw.stateReason,
      closedAt: raw.closedAt,
      labels: (raw.labels?.nodes ?? []).map((label) => label.name)
    },
    events: own,
    candidates: [...new Set(candidates)],
    startedAt: started ? checkedTime(started.createdAt, `the comment that started #${raw.number}`) : undefined
  };
}
function readBatch(reading, numbers) {
  const { repo, read, histories } = reading;
  const [owner, name] = repo.split("/");
  if (!owner || !name)
    throw new Error(`"${repo}" is not an owner/name repository`);
  const aliases = numbers.map((n) => `n${n}: issueOrPullRequest(number: ${n}) { ...History }`).join(`
`);
  const query = `
query($owner:String!, $name:String!, $limit:Int!, $labelLimit:Int!) {
  repository(owner:$owner, name:$name) {
    ${aliases}
  }
}${FIRST_PAGES}`;
  const data = read(query, {
    owner,
    name,
    limit: PAGE,
    labelLimit: LABEL_LIMIT
  });
  for (const n of numbers) {
    const raw = data.repository?.[`n${n}`];
    if (!raw || raw.__typename !== "Issue")
      continue;
    const more = (after) => ({ owner, name, number: n, limit: PAGE, after });
    const events = allPages(raw.linkEvents, (after) => read(MORE_EVENTS, more(after)).repository.issue.linkEvents);
    const comments = allPages(raw.comments, (after) => read(MORE_COMMENTS, more(after)).repository.issue.comments, (nodes) => nodes.some(startsWork));
    histories.set(n, shape(raw, events, comments));
  }
}
function readMissing(reading, numbers) {
  const missing = [...new Set(numbers)].filter((n) => !reading.asked.has(n));
  for (let i = 0;i < missing.length; i += BATCH) {
    const chunk = missing.slice(i, i + BATCH);
    for (const n of chunk)
      reading.asked.add(n);
    readBatch(reading, chunk);
  }
}
function replayedParents(repo, numbers, read = ghGraphqlRead) {
  const reading = { repo, read, histories: new Map, asked: new Set };
  readMissing(reading, numbers);
  const { histories } = reading;
  readMissing(reading, [...histories.values()].flatMap((h) => h.events.map((e) => e.parent)));
  const startedAt = new Map;
  for (const [n, history] of histories)
    if (history.startedAt)
      startedAt.set(n, history.startedAt);
  const parents = new Map;
  for (const n of numbers) {
    const history = histories.get(n);
    if (!history)
      continue;
    const parent = effectiveParent(history.events, n, startedAt, MACHINERY_ACTOR);
    if (parent !== undefined)
      parents.set(n, parent);
  }
  return parents;
}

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

// src/domain/work/label-names.ts
var DEFAULT_LABELS = {
  in_progress: "atomaton/in-progress",
  waiting_for_person: "atomaton/waiting-for-person",
  waiting_for_retry: "atomaton/waiting-for-retry",
  sub_issue: "atomaton/sub-issue",
  launched: "atomaton/launched"
};

// src/domain/record/issue-tree-dashboard.ts
var STATE_ORDER = ["done", "open", "running", "needs"];
var IN_PROGRESS_LABEL = DEFAULT_LABELS.in_progress;
var WAITING_LABEL = DEFAULT_LABELS.waiting_for_person;
function classifyState(issue) {
  if (issue.state === "CLOSED")
    return "done";
  if (issue.labels.includes(WAITING_LABEL))
    return "needs";
  if (issue.labels.includes(IN_PROGRESS_LABEL))
    return "running";
  return "open";
}
function classifyPr(pr) {
  if (pr.state !== "OPEN")
    return "done";
  if (pr.labels.includes(WAITING_LABEL))
    return "needs";
  if (pr.labels.includes(IN_PROGRESS_LABEL))
    return "running";
  return "open";
}
function strongestState(states) {
  let best = "done";
  for (const s of states)
    if (STATE_ORDER.indexOf(s) > STATE_ORDER.indexOf(best))
      best = s;
  return best;
}
function issueUrl(repo, number) {
  return `https://github.com/${repo}/issues/${number}`;
}
function prUrl(repo, number) {
  return `https://github.com/${repo}/pull/${number}`;
}
function buildForest(issues) {
  const nodes = new Map(issues.map((i) => [i.number, toNode(i)]));
  const roots = [];
  for (const node of nodes.values()) {
    const parent = node.issue.parentNumber !== undefined ? nodes.get(node.issue.parentNumber) : undefined;
    if (parent)
      parent.children.push(node);
    else
      roots.push(node);
  }
  for (const node of roots)
    recomputeDominant(node);
  const sort = (a, b) => STATE_ORDER.indexOf(b.dominant) - STATE_ORDER.indexOf(a.dominant) || Date.parse(b.issue.updatedAt) - Date.parse(a.issue.updatedAt);
  for (const node of nodes.values())
    node.children.sort(sort);
  roots.sort(sort);
  return roots;
}
function toNode(issue) {
  const state = classifyState(issue);
  const turns = issue.prs.map(classifyPr).filter((s) => s === "needs" || s === "running");
  return { issue, state, dominant: strongestState([state, ...turns]), children: [] };
}
function recomputeDominant(node) {
  node.dominant = strongestState([node.dominant, ...node.children.map(recomputeDominant)]);
  return node.dominant;
}

// src/domain/record/issue-tree-dashboard-script.ts
var DASHBOARD_SCRIPT = String.raw`
(() => {
  "use strict";

  const KEY = {
    theme: "atomaton-theme",
    show: "atomaton-dash.show",
    sort: "atomaton-dash.sort",
    search: "atomaton-dash.search",
    folds: "atomaton-dash.folds",
  };
  const SHOWS = ["needs", "running", "open", "done", "all"];
  const STATES = ["done", "open", "running", "needs"];
  const SORT_WORD = { needs: "Needs you first", newest: "Newest first", oldest: "Oldest first", title: "Title A-Z" };
  // the schema of the data this page draws
  const SCHEMA = 2;

  // localStorage throws on a file:// page and can hold junk left by anything. Both are
  // the same answer here: nothing is remembered.
  const read = (key) => {
    try { return localStorage.getItem(key); } catch (error) { return null; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, value); } catch (error) {}
  };
  const json = (raw, fallback) => {
    try {
      const value = JSON.parse(raw);
      return value === null || value === undefined ? fallback : value;
    } catch (error) { return fallback; }
  };

  const state = {
    // an unknown value -- one an older page wrote -- is the default
    show: SHOWS.includes(read(KEY.show)) ? read(KEY.show) : "needs",
    sort: read(KEY.sort) || "needs",
    search: read(KEY.search) || "",
    // fold key -> open, only for what the person set by hand
    folds: json(read(KEY.folds), {}),
  };
  let totals = { issues: 0, prs: 0 };
  let visible = { issues: 0, prs: new Set() };

  const board = () => document.getElementById("trees");
  const issueRows = () => [...document.querySelectorAll('.row[data-kind="issue"]')];
  // The row a tree or a group is keyed by: a fold's summary, or a pull-request
  // group's first row. A <section class="tree"> is only a wrapper around one of them.
  const keyRow = (el) => {
    if (el.matches(".row")) return el;
    if (el.matches("details.node")) return el.querySelector(":scope > summary.row");
    if (el.matches("section.tree")) return el.firstElementChild ? keyRow(el.firstElementChild) : null;
    return el.querySelector(":scope > .row");
  };
  const titleOf = (el) => {
    const row = keyRow(el);
    const ttl = row ? row.querySelector(".ttl") : null;
    return ttl ? ttl.textContent.toLowerCase() : "";
  };
  const updatedOf = (el) => {
    const row = keyRow(el);
    return row ? Number(row.dataset.updated || 0) : 0;
  };
  const rankOf = (el) => {
    const row = keyRow(el);
    return row ? STATES.indexOf(row.dataset.state) : 0;
  };

  /* ---------- what a row has to pass ---------- */
  function matches(row, ignoreShow) {
    const query = state.search.trim().toLowerCase().replace(/^#/, "");
    if (query) {
      const ttl = row.querySelector(".ttl");
      const found = [ttl ? ttl.textContent : "", row.dataset.author, row.dataset.agent]
        .some((text) => (text || "").toLowerCase().includes(query));
      if (!found && row.dataset.num !== query) return false;
    }
    if (!ignoreShow && state.show !== "all" && row.dataset.state !== state.show) return false;
    return true;
  }

  const filtering = () => state.show !== "all" || state.search.trim() !== "";

  /**
   * Walk the tree bottom-up and say how many matches it holds, itself included. Nothing
   * is hidden inside a tree that has one: rows that did not match are drawn as context,
   * and what is open follows the matches ("want", applied by applyFolds).
   */
  function visitNode(el) {
    const row = el.matches("details.node") ? el.querySelector(":scope > summary.row") : el;
    const self = matches(row, false);
    let below = 0;
    const box = el.querySelector(":scope > .children");
    if (box) {
      for (const child of [...box.children]) {
        below += child.matches("details.prfold") ? visitPrGroup(child, false) : visitNode(child);
      }
    }
    if (el.matches("details.node")) {
      el.dataset.want = below ? "1" : "0";
      const inside = row.querySelector(".inside");
      if (inside) inside.textContent = below && filtering() ? " \u00B7 " + below + " match inside" : "";
    }
    row.classList.toggle("context", !self);
    if (self) visible.issues += 1;
    return (self ? 1 : 0) + below;
  }

  function visitPrGroup(el, onlyMatches) {
    const rows = [...el.querySelectorAll(":scope > .row.prrow")];
    let hits = 0;
    for (const row of rows) {
      const ok = matches(row, false);
      if (ok) {
        hits += 1;
        visible.prs.add(row.dataset.num);
      }
      row.hidden = onlyMatches && !ok;
      row.classList.toggle("context", !ok);
    }
    el.dataset.want = hits > 0 ? "1" : "0";
    const label = el.querySelector(".prsum b");
    if (label) label.textContent = onlyMatches && hits < rows.length ? hits + " of " + rows.length : String(rows.length);
    return hits;
  }

  function applyFilter() {
    visible = { issues: 0, prs: new Set() };
    for (const tree of document.querySelectorAll("section.tree")) {
      const first = tree.firstElementChild;
      tree.hidden = !(tree.classList.contains("unlinked") ? visitPrGroup(first, true) : visitNode(first));
    }
    drawCounts();
  }

  function countTotals() {
    totals = {
      issues: issueRows().length,
      prs: new Set([...document.querySelectorAll(".row.prrow")].map((row) => row.dataset.num)).size,
    };
  }

  function drawCounts() {
    const line = document.getElementById("counts");
    if (line) {
      line.innerHTML = "<b>" + visible.issues + "</b> of " + totals.issues + " issues \u00B7 <b>" +
        visible.prs.size + "</b> of " + totals.prs + " pull requests";
    }
    // The chips' own numbers follow the search, so they say what the
    // Show filter is about to show rather than what the data holds.
    for (const item of document.querySelectorAll("#show .mitem")) {
      const want = item.dataset.show;
      let count = 0;
      for (const row of issueRows()) {
        const shown = row.dataset.state;
        if (!matches(row, true)) continue;
        if (want === "all" || shown === want) count += 1;
      }
      const badge = item.querySelector(".n");
      if (badge) badge.textContent = String(count);
    }
    const empty = document.getElementById("empty");
    if (empty) empty.hidden = !totals.issues && !totals.prs ? true : visible.issues + visible.prs.size > 0;
  }

  /** Forget the closed folds that would keep a match out of sight. */
  function revealMatches() {
    for (const details of document.querySelectorAll("details.node, details.prfold")) {
      const key = foldKey(details);
      if (details.dataset.want === "1" && state.folds[key] === false) delete state.folds[key];
    }
    rememberFolds();
  }

  /* ---------- order ---------- */
  const COMPARE = {
    needs: (a, b) => rankOf(b) - rankOf(a) || updatedOf(b) - updatedOf(a),
    newest: (a, b) => updatedOf(b) - updatedOf(a),
    oldest: (a, b) => updatedOf(a) - updatedOf(b),
    title: (a, b) => (titleOf(a) < titleOf(b) ? -1 : titleOf(a) > titleOf(b) ? 1 : 0),
  };

  // The sorted rows go before the anchor; what is not sorted (the footer under the trees,
  // an issue's pull request group above its children) stays where it is.
  function sortChildren(parent, selector, compare, anchor) {
    const kids = [...parent.children].filter((child) => child.matches(selector));
    const sorted = kids.slice().sort(compare);
    if (sorted.every((kid, i) => kid === kids[i])) return;
    for (const kid of sorted) parent.insertBefore(kid, anchor);
  }

  function applySort() {
    const compare = COMPARE[state.sort] || COMPARE.needs;
    const main = board();
    const anchor = main.querySelector(":scope > section.unlinked, :scope > footer");
    sortChildren(main, "section.tree:not(.unlinked)", compare, anchor);
    for (const box of document.querySelectorAll(".children")) sortChildren(box, "details.node, .row", compare, null);
  }

  /* ---------- folds ---------- */
  const foldKey = (details) => {
    if (details.parentElement.classList.contains("unlinked")) return "unlinked";
    const head = details.querySelector(":scope > summary .num") || details.querySelector(".num");
    return (details.classList.contains("prfold") ? "p:" : "n:") + (head ? head.textContent.replace("#", "") : "");
  };
  const rememberFolds = () => write(KEY.folds, JSON.stringify(state.folds));

  // The filter's default for a node, unless the person has set it by hand. "auto" is
  // the state the page last put the node in, which is how the toggle event below tells
  // the page's own change from a click: it fires after the fact, for both.
  function applyFolds() {
    for (const details of document.querySelectorAll("details.node, details.prfold")) {
      const key = foldKey(details);
      const open = Object.prototype.hasOwnProperty.call(state.folds, key) ? state.folds[key] === true : details.dataset.want === "1";
      details.dataset.auto = open ? "1" : "0";
      if (details.open !== open) details.open = open;
    }
  }

  document.addEventListener("toggle", (event) => {
    const details = event.target;
    if (!details || !details.matches || !details.matches("details.node, details.prfold")) return;
    const now = details.open ? "1" : "0";
    if (details.dataset.auto === now) return;
    details.dataset.auto = now;
    state.folds[foldKey(details)] = details.open;
    rememberFolds();
  }, true);

  for (const [id, open] of [["expandall", true], ["collapseall", false]]) {
    const button = document.getElementById(id);
    if (!button) continue;
    button.addEventListener("click", () => {
      state.folds = {};
      for (const details of document.querySelectorAll("details.node, details.prfold")) state.folds[foldKey(details)] = open;
      rememberFolds();
      applyFolds();
    });
  }

  /* ---------- the controls ---------- */
  function drawControls() {
    for (const item of document.querySelectorAll("#show .mitem")) item.classList.toggle("on", item.dataset.show === state.show);
    for (const item of document.querySelectorAll("#sort .mitem")) item.classList.toggle("on", item.dataset.sort === state.sort);
    const sortValue = document.querySelector("#sort .val");
    if (sortValue) sortValue.textContent = SORT_WORD[state.sort] || SORT_WORD.needs;
  }

  function closeMenus() {
    for (const details of document.querySelectorAll(".filters details[open]")) details.open = false;
  }

  const search = document.querySelector(".search input");
  if (search) {
    search.value = state.search;
    search.addEventListener("input", () => {
      state.search = search.value;
      write(KEY.search, state.search);
      applyFilter();
      revealMatches();
      applyFolds();
    });
  }

  document.addEventListener("click", (event) => {
    const target = event.target;
    const control = target.closest ? target.closest("[data-show], [data-sort], #clearall") : null;
    if (!control) {
      // A click anywhere but a control closes an open menu -- unless it is the menu's
      // own summary being clicked, which the browser has just opened.
      if (!(target.closest && target.closest("details.scope"))) closeMenus();
      return;
    }
    event.preventDefault();
    if (control.id === "clearall") {
      state.search = "";
      state.show = "all";
      if (search) search.value = "";
      write(KEY.search, "");
      write(KEY.show, state.show);
    } else {
      if (control.dataset.show) {
        state.show = control.dataset.show;
        write(KEY.show, state.show);
      }
      if (control.dataset.sort) {
        state.sort = control.dataset.sort;
        write(KEY.sort, state.sort);
      }
    }
    closeMenus();
    applyAll();
    if (!control.dataset.sort) {
      revealMatches();
      applyFolds();
    }
  });

  // The slash key is the search key, the way the hint on the field says.
  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
    if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && search) {
      event.preventDefault();
      search.focus();
    }
  });

  /* ---------- theme: Auto follows the browser until the person picks one ---------- */
  (function theme() {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const button = document.getElementById("theme");
    const icon = document.getElementById("theme-icon");
    const label = button ? button.querySelector(".tlabel") : null;
    const choice = () => read(KEY.theme) || "auto";
    function draw() {
      const picked = choice();
      const dark = picked === "dark" || (picked === "auto" && media.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      if (!button) return;
      const said = "Theme: " + picked + (picked === "auto" ? ", follows your browser" : "");
      button.dataset.choice = picked;
      button.title = said;
      button.setAttribute("aria-label", said);
      if (label) label.textContent = picked[0].toUpperCase() + picked.slice(1);
      if (icon) icon.textContent = picked === "auto" ? "\u25D0" : picked === "dark" ? "\u263E" : "\u2600";
    }
    if (button) {
      button.addEventListener("click", () => {
        write(KEY.theme, { auto: "light", light: "dark", dark: "auto" }[choice()]);
        draw();
      });
    }
    // Following Auto means following it while the page is open, not only at load.
    media.addEventListener("change", () => { if (choice() === "auto") draw(); });
    draw();
  })();

  /* ---------- one pass over whatever is drawn ---------- */
  function applyAll() {
    countTotals();
    applySort();
    drawControls();
    applyFilter();
    applyFolds();
  }

  drawControls();

  /* ---------- the data: draw what the page carries, then keep it current ----------
     Over HTTP, every 10s and the moment the tab comes back, fetch data.json. When it was
     generated anew, redraw and run the pass above over the new rows, so the search,
     the sort and the folds the person chose survive the new data. */
  (function keepCurrent() {
    const POLL = 10000;
    const MAX = 300000;
    let timer;
    let fails = 0;
    // written with the page, so it is there before any request and without one
    const embedded = JSON.parse(document.getElementById("data").textContent);
    let drawn = "";

    function problem(text) {
      const box = document.getElementById("problem");
      box.textContent = text;
      box.hidden = !text;
    }

    function draw(data) {
      if (data.schemaVersion !== SCHEMA) {
        throw new Error("it has schemaVersion " + data.schemaVersion + " and this page draws " + SCHEMA + " (reload the page)");
      }
      const y = window.scrollY;
      // a menu open in the old rows has nowhere to be in the new ones
      closeMenus();
      document.title = data.repo + " \u2014 issue trees";
      document.getElementById("meta").innerHTML = view.header(data);
      board().innerHTML = view.board(data, Date.parse(data.generatedAt));
      applyAll();
      window.scrollTo(0, y);
    }

    async function tick() {
      clearTimeout(timer);
      if (!document.hidden) {
        try {
          // 'no-cache' revalidates rather than trusting the cache: unchanged data
          // answers 304 and costs a few hundred bytes.
          const response = await fetch("data.json", { cache: "no-cache" });
          if (!response.ok) throw new Error("HTTP " + response.status);
          const data = await response.json();
          // A cache can answer with a data.json older than the page itself.
          if (data.generatedAt !== drawn && data.generatedAt >= embedded.generatedAt) {
            draw(data);
            const dot = document.getElementById("live-dot");
            if (dot) {
              dot.classList.add("swap");
              setTimeout(() => dot.classList.remove("swap"), 900);
            }
            drawn = data.generatedAt;
          }
          fails = 0;
          problem("");
        } catch (error) {
          fails += 1;
          problem("Could not read data.json: " + error.message + ". The page shows the data it was written with.");
        }
      }
      timer = setTimeout(tick, Math.min(POLL * Math.pow(2, fails), MAX));
    }

    draw(embedded);
    drawn = embedded.generatedAt;
    // A browser does not let a page opened from a file read data.json: what is drawn
    // stays, and the header says when it was generated.
    if (location.protocol === "file:") {
      const live = document.getElementById("live");
      if (live) live.remove();
      return;
    }
    document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
    tick();
  })();
})();
`;

// src/domain/record/issue-tree-dashboard-view.ts
function dashboardView(rules) {
  const WORD = { needs: "needs you", running: "running", open: "open", done: "done" };
  const COLOR = { needs: "need", running: "run", open: "open", done: "done" };
  const rank = (state) => rules.stateOrder.indexOf(state);
  const escapeHtml = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const ageOf = (updatedAt, now) => {
    const minutes = Math.max(1, Math.round((now - Date.parse(updatedAt)) / 60000));
    if (minutes < 60)
      return `${minutes}m`;
    const hours = Math.round(minutes / 60);
    if (hours < 24)
      return `${hours}h`;
    return `${Math.round(hours / 24)}d`;
  };
  const stateChip = (state) => `<span class="state ${state}"><span class="pip" style="background:var(--${COLOR[state]})"></span>${WORD[state]}</span>`;
  const agentCell = (agent, labels) => {
    const live = labels.includes(rules.inProgressLabel);
    if (!agent)
      return `<span class="agent none">\u2014</span>`;
    const title = live ? `${agent} is on it now` : `no run is on it. Last run: ${agent}`;
    return `<span class="agent${live ? " live" : ""}" title="${escapeHtml(title)}"><span class="dot"></span>${escapeHtml(agent)}</span>`;
  };
  const ciChip = (pr) => {
    const chip = (cls, mark, word) => `<span class="ci ci-${cls}"><span class="mark">${mark}</span>${word}</span>`;
    if (pr.state === "MERGED")
      return chip("merged", "\u2713", "merged");
    if (pr.state === "CLOSED")
      return chip("draft", "\u2715", "closed");
    if (pr.draft)
      return chip("draft", "\u25CC", "draft");
    if (pr.checks === "FAILURE")
      return chip("fail", "\u2717", "CI failing");
    if (pr.checks === "SUCCESS")
      return chip("green", "\u2713", "CI green");
    if (pr.checks === "NONE")
      return chip("draft", "\u2013", "no CI");
    return chip("run", "\u25F7", "CI running");
  };
  const avatar = (person, small, what) => {
    const url = person.avatarUrl ?? "";
    const inner = url.startsWith("https://") ? `<img src="${escapeHtml(url)}" alt="" loading="lazy">` : escapeHtml(person.login.slice(0, 1).toUpperCase());
    return `<a class="av${small ? " sm" : ""}" href="https://github.com/${escapeHtml(person.login)}" title="${escapeHtml(`${what} @${person.login}`)}">${inner}</a>`;
  };
  const whoCell = (author, commenters) => {
    const others = commenters.filter((c) => c.login !== author?.login).slice(0, 2);
    const people = [...author ? [avatar(author, false, "opened by")] : [], ...others.map((c) => avatar(c, true, "comment by"))];
    return `<span class="who">${people.join("")}</span>`;
  };
  const meter = (issue) => {
    if (issue.progress.total === 0)
      return "";
    const segments = rules.stateOrder.slice().reverse().map((state) => {
      const count = issue.children.filter((child) => child.state === state).length;
      return count ? `<i style="flex:${count};background:var(--${COLOR[state]}-bar)"></i>` : "";
    }).join("");
    return `<span class="meter">${segments}</span><span class="t">${issue.progress.done}/${issue.progress.total}</span>`;
  };
  const rowAttributes = (kind, row, state) => `data-kind="${kind}" data-num="${Number(row.number)}" data-state="${state}" data-updated="${Date.parse(row.updatedAt)}" ` + `data-author="${escapeHtml(row.author?.login ?? "")}" data-agent="${escapeHtml(row.agent ?? "")}"`;
  const prRow = (pr, now) => {
    const url = escapeHtml(pr.url);
    const title = escapeHtml(pr.title);
    const state = pr.turnState;
    return [
      `<div class="row prrow${state === "done" ? " done" : ""}" ${rowAttributes("pr", pr, state)}>`,
      `<span class="caret"></span>`,
      `<span class="id"><a class="plabel" href="${url}" title="${title}">PR</a><a class="num" href="${url}">#${Number(pr.number)}</a></span>`,
      stateChip(state),
      `<span class="issue"><a class="ttl" href="${url}" title="${title}">${title}</a></span>`,
      `<span class="on">${agentCell(pr.agent, pr.labels)}${ciChip(pr)}</span>`,
      `<span class="prog"></span>`,
      whoCell(pr.author, pr.commenters),
      `<span class="age">${ageOf(pr.updatedAt, now)}</span>`,
      `</div>`
    ].join(`
`);
  };
  const prGroup = (prs, now, heading) => {
    const ordered = prs.slice().sort((a, b) => rank(b.turnState) - rank(a.turnState) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.number - a.number);
    return [
      `<details class="prfold" open>`,
      `<summary class="prsum"><span class="tri"></span>${heading} \xB7 <b>${ordered.length}</b></summary>`,
      ...ordered.map((pr) => prRow(pr, now)),
      `</details>`
    ].join(`
`);
  };
  const issueNode = (issue, now, isRoot) => {
    const state = issue.subtreeState;
    const classes = `row${isRoot ? " root" : ""} ${state}`;
    const url = escapeHtml(issue.url);
    const under = [
      issue.children.length > 0 ? `${issue.children.length} ${issue.children.length === 1 ? "child" : "children"}` : "",
      issue.prs.length > 0 ? `${issue.prs.length} PR` : ""
    ].filter((p) => p !== "").join(" \xB7 ");
    const cells = [
      `<span class="caret"></span>`,
      `<span class="id"><a class="num" href="${url}">#${Number(issue.number)}</a></span>`,
      stateChip(state),
      `<span class="issue"><a class="ttl" href="${url}">${escapeHtml(issue.title)}</a>` + `${under ? `<span class="foldsum">${under}<b class="inside"></b></span>` : ""}</span>`,
      `<span class="on">${agentCell(issue.agent, issue.labels)}</span>`,
      `<span class="prog">${meter(issue)}</span>`,
      whoCell(issue.author, issue.commenters),
      `<span class="age">${ageOf(issue.updatedAt, now)}</span>`
    ].join(`
`);
    const attrs = rowAttributes("issue", issue, state);
    if (!under)
      return `<div class="${classes}" ${attrs}>
${cells}
</div>`;
    return [
      `<details class="node" open>`,
      `<summary class="${classes}" ${attrs}>`,
      cells,
      `</summary>`,
      `<div class="children">`,
      ...issue.prs.length > 0 ? [prGroup(issue.prs, now, "Pull requests")] : [],
      ...issue.children.map((child) => issueNode(child, now, false)),
      `</div>`,
      `</details>`
    ].join(`
`);
  };
  const flatten = (issues) => issues.flatMap((issue) => [issue, ...flatten(issue.children)]);
  const clock = (iso) => iso.slice(0, 16).replace("T", " ");
  const header = (data) => {
    const issues = flatten(data.issues);
    const prs = [...issues.flatMap((i) => i.prs), ...data.unlinkedPrs];
    const distinct = new Set(prs.map((pr) => pr.number)).size;
    const repeated = prs.length - distinct;
    const needs = issues.filter((i) => i.subtreeState === "needs").length;
    const loose = data.unlinkedPrs.filter((pr) => pr.turnState === "needs").length;
    const [owner, name] = data.repo.split("/");
    const repoUrl = `https://github.com/${escapeHtml(data.repo)}`;
    const run = data.runNumber === undefined ? "" : ` \xB7 run #${escapeHtml(data.runNumber)}`;
    return [
      `<div>`,
      `<a class="repo" href="${repoUrl}">${escapeHtml(owner ?? "")} / ${escapeHtml(name ?? "")}</a>`,
      `<div class="headline"><h1>Issue trees</h1>`,
      `<a class="needpill" href="#" data-show="needs"><span class="pip"></span>${needs}${loose ? ` + ${loose} PR` : ""} need you</a></div>`,
      `</div>`,
      `<div class="head-right">`,
      `<a class="btn-new" href="${repoUrl}/issues/new">`,
      `<svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><path d="M6.5 1v11M1 6.5h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
      `New issue</a>`,
      `<div class="bar-meta">Updated ${clock(data.generatedAt)} UTC${run}<span id="live"> \xB7 <span class="live" id="live-dot"><span class="pulse"></span>auto</span></span><br>`,
      `${data.issues.length} trees \xB7 ${issues.length} issues \xB7 ${distinct} pull requests${repeated ? ` (${repeated} listed twice)` : ""}</div>`,
      `</div>`
    ].join(`
`);
  };
  const board = (data, now) => {
    const trees = data.issues.map((issue) => `<section class="tree">
${issueNode(issue, now, true)}
</section>`);
    if (data.unlinkedPrs.length > 0) {
      trees.push(`<section class="tree unlinked">
${prGroup(data.unlinkedPrs, now, "Pull requests linked to no issue")}
</section>`);
    }
    return [
      data.truncated.length > 0 ? `<p class="notice">Incomplete: reading the ${escapeHtml(data.truncated.join(" and "))} stopped at its limit, so some are missing.</p>` : "",
      trees.length > 0 ? trees.join(`
`) : `<p class="lede">No issues yet.</p>`,
      `<footer>`,
      `<div class="legend">`,
      ...rules.stateOrder.slice().reverse().map((state) => `<span><i style="background:var(--${state === "done" ? "done-bar" : COLOR[state]})"></i>${WORD[state]}</span>`),
      `<span><span class="prlbl">PR</span>pull request</span>`,
      `</div>`,
      `<span>Click a row to fold it \xB7 the bar counts that issue's own sub-issues</span>`,
      `<span style="margin-left:auto">Generated by Atomaton \xB7 as of ${clock(data.generatedAt)} UTC</span>`,
      `</footer>`,
      `<div class="empty" id="empty" hidden><p>Nothing matches this search and filter.</p><a class="ctl" href="#" id="clearall">Clear the filters</a></div>`
    ].join(`
`);
  };
  return { header, board, ageOf, agentCell, ciChip };
}

// src/domain/record/issue-tree-dashboard-page.ts
var SHOW_ITEMS = [
  { id: "needs", word: "Needs you", pip: "var(--need)" },
  { id: "running", word: "Running", pip: "var(--run)" },
  { id: "open", word: "Open", pip: "var(--open)" },
  { id: "done", word: "Done", pip: "#A2AAB6" },
  { id: "all", word: "All" }
];
var SORT_ITEMS = [
  { id: "needs", word: "Needs you first" },
  { id: "newest", word: "Newest first" },
  { id: "oldest", word: "Oldest first" },
  { id: "title", word: "Title A\u2013Z" }
];
function menuItem(item, counted, on, attr) {
  const pip = item.pip ? `<span class="pip" style="background:${item.pip}"></span>` : "";
  const badge = counted ? `<span class="n"></span>` : "";
  return `<a class="mitem${on ? " on" : ""}" href="#" ${attr}="${item.id}">${pip}<span class="mname">${item.word}</span>${badge}</a>`;
}
function renderDashboardPage(logoSvg, data) {
  const rules = { stateOrder: STATE_ORDER, inProgressLabel: IN_PROGRESS_LABEL };
  const embedded = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Issue trees</title>
${faviconLink(logoSvg)}
<style>${CSS}</style>
</head>
<body>

<header class="bar">
  <div class="wrap bar-inner" id="meta"><h1>Issue trees</h1></div>
</header>

<div class="filters">
  <div class="wrap" style="position:relative">
    <div class="fbar">
      <div class="chips" id="show">
${SHOW_ITEMS.map((item) => `        ${menuItem(item, true, item.id === "needs", "data-show")}`).join(`
`)}
      </div>
      <span class="result" id="counts"></span>
    </div>
    <div class="fbar">
      <label class="search">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.4 9.4L13 13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        <input type="search" placeholder="Search title, #number, author or agent" aria-label="Search issues by title, number, author or agent">
        <kbd>/</kbd>
      </label>
      <details class="scope" id="sort" style="margin-left:auto">
        <summary class="ctl"><span class="pre">Sort: </span><span class="val">Needs you first</span> <span class="caret-d"></span></summary>
        <div class="menu">
${SORT_ITEMS.map((item) => `          ${menuItem(item, false, item.id === "needs", "data-sort")}`).join(`
`)}
        </div>
      </details>
      <button class="ctl" id="expandall" title="Open every tree and every pull request group">
        <span class="ic">\u25BE\u25BE</span><span class="lbl">Expand all</span>
      </button>
      <button class="ctl" id="collapseall" title="Fold every tree to its roots">
        <span class="ic">\u25B4\u25B4</span><span class="lbl">Collapse all</span>
      </button>
      <button class="ctl" id="theme" title="Theme">
        <span class="ic" id="theme-icon">\u25D0</span><span class="lbl tlabel">Auto</span>
      </button>
    </div>
  </div>
</div>

<main class="wrap" id="board">
  <p class="notice" id="problem" role="alert" hidden></p>
  <div id="trees"><p class="lede">Loading\u2026 If this stays, reload the page.</p></div>
</main>

<noscript><p class="notice">This page draws its data with JavaScript, which is off.</p></noscript>
<script type="application/json" id="data">${embedded}</script>
<script>
const view = (${dashboardView.toString()})(${JSON.stringify(rules)});
${DASHBOARD_SCRIPT}</script>
</body>
</html>
`;
}
function faviconLink(logoSvg) {
  return `<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(logoSvg.trim()).toString("base64")}">`;
}
var CSS = String.raw`
  :root{
    --ground:#F6F7F9; --paper:#FFFFFF; --line:#E5E8ED; --line-soft:#EEF0F3;
    --ink:#15191F; --ink2:#5A6472; --ink3:#6B7280; --hover:#F7F8FA;
    /* live work owns the colour; done recedes. Every state keeps a word. */
    --run:#1D4ED8; --run-bg:#E9EFFD; --run-bar:#A9BEF2;
    --need:#B42318; --need-bg:#FDECEA; --need-bar:#F0A79B;
    --open:#0F7A48; --open-bg:#E7F4EC; --open-bar:#9CCFB5;
    --done:#5A6472; --done-bg:#F1F2F4; --done-bar:#D5DAE2;
    /* a pull request's own two colours: GitHub's purple for the row, and for merged */
    --pr:#6E40C9; --pr-bg:#F3EEFC; --pr-rail:#D9CCF6;
    /* edges, tints and rings, so the whole page can turn over */
    --edge:#B9C0CB; --tint-need:#FFFCFB; --tint-need-hover:#FEF8F7;
    --tint-pr:#FDFCFF; --tint-pr-hover:#F9F6FE; --menu-on:#F2F6FF;
    --meter:#E6E9ED; --dot-off:#AEB6C2; --dash:#C3C9D2; --live-ring:#D5E0FA;
    --muted-2:#9AA2AE; --av-ring:#DCE1E8; --pr-ink-hover:#553093;
    --shadow:0 14px 30px -12px rgba(16,24,40,.34);
    --shadow-sm:0 1px 2px rgba(16,24,40,.18);
    --ring:0 0 0 3px rgba(29,78,216,.08);
    --mono: ui-monospace, "DejaVu Sans Mono", "SF Mono", Menlo, monospace;
    --sans: system-ui, -apple-system, "Segoe UI", "Liberation Sans", Arial, sans-serif;
  }
  /* ---------- dark: the same page, turned over ---------- */
  :root[data-theme="dark"]{
    color-scheme:dark;
    --ground:#0D1014; --paper:#15191F; --line:#252B34; --line-soft:#1D222A;
    --ink:#E4E8EE; --ink2:#A3ADBA; --ink3:#8A94A2; --hover:#1A1F27;
    --run:#7BA4FF; --run-bg:#1B2740; --run-bar:#3E5C96;
    --need:#FF958A; --need-bg:#3A1E1C; --need-bar:#7E352E;
    --open:#5BC994; --open-bg:#132C1F; --open-bar:#2E6344;
    --done:#95A1B0; --done-bg:#212730; --done-bar:#39424F;
    --pr:#B591FF; --pr-bg:#231B36; --pr-rail:#43305F;
    --edge:#39424F; --tint-need:#191315; --tint-need-hover:#1F181A;
    --tint-pr:#17131E; --tint-pr-hover:#1E1828; --menu-on:#1B2437;
    --meter:#252B34; --dot-off:#545E6C; --dash:#49525F; --live-ring:#22304C;
    --muted-2:#6E7987; --av-ring:#252B34; --pr-ink-hover:#CBB2FF;
    --shadow:0 16px 34px -14px rgba(0,0,0,.72);
    --shadow-sm:0 1px 2px rgba(0,0,0,.5);
    --ring:0 0 0 3px rgba(123,164,255,.18);
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--ground);color:var(--ink);font:13px/1.5 var(--sans)}
  .wrap{max-width:1320px;margin:0 auto;padding:0 28px}
  a{color:inherit}
  :focus-visible{outline:2px solid var(--run);outline-offset:2px;border-radius:4px}

  /* ---------- header ---------- */
  header.bar{background:var(--paper);border-bottom:1px solid var(--line)}
  .bar-inner{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;padding:15px 28px 13px}
  .repo{font:11px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink3);text-decoration:none}
  .repo:hover{color:var(--ink2)}
  .headline{display:flex;align-items:center;gap:10px}
  h1{margin:7px 0 0;font-size:21px;line-height:1.15;font-weight:600;letter-spacing:-.01em}
  .needpill{display:inline-flex;align-items:center;gap:6px;margin-top:6px;height:22px;padding:0 9px;border-radius:999px;
            background:var(--need-bg);color:var(--need);font-size:11.5px;font-weight:500;text-decoration:none}
  .needpill .pip{width:6px;height:6px;border-radius:50%;background:var(--need)}
  .head-right{display:flex;flex-direction:column;align-items:flex-end;gap:9px}
  .btn-new{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 13px 0 11px;border-radius:7px;
           background:var(--run);color:var(--paper);font-size:12.5px;font-weight:600;text-decoration:none;
           box-shadow:var(--shadow-sm)}
  .btn-new:hover{filter:brightness(.9)}
  .bar-meta{text-align:right;font-size:11.5px;color:var(--ink3);line-height:1.7}
  .bar-meta b{color:var(--ink2);font-weight:500;font-family:var(--mono)}
  .bar-meta a{color:var(--ink2);text-decoration:none;border-bottom:1px solid var(--line)}
  .bar-meta a:hover{border-bottom-color:var(--ink3)}

  /* ---------- the filter bar: it stays under the header while the trees scroll ---------- */
  .filters{position:sticky;top:0;z-index:20;background:var(--paper);border-bottom:1px solid var(--line);
           box-shadow:0 8px 14px -12px rgba(16,24,40,.35)}
  .filters .wrap{padding:10px 28px 11px}
  .fbar{display:flex;align-items:center;gap:8px}
  .fbar + .fbar{margin-top:9px}
  .result{margin-left:auto;font-size:12px;color:var(--ink3);white-space:nowrap}
  .result b{color:var(--ink);font-weight:600;font-family:var(--mono)}

  /* the state chips: one is on, and each says how many issues it would show */
  .chips{display:flex;gap:6px;flex-wrap:wrap}
  .chips .mitem{padding:5px 11px;border:1px solid var(--line);border-radius:999px;font-size:12.5px;text-decoration:none}
  .chips .mitem.on{background:var(--ink);border-color:var(--ink);color:var(--paper)}
  .chips .mitem.on .n{color:var(--paper);opacity:.75}
  .foldsum{display:none;flex:none;font:11px/1 var(--mono);color:var(--ink3);white-space:nowrap}
  details.node:not([open]) > summary .foldsum{display:inline}

  /* the sort dropdown */
  .scope{position:relative;flex:none}
  .scope > summary{list-style:none;cursor:pointer}
  .scope > summary::-webkit-details-marker{display:none}
  .scope > summary::marker{content:""}
  .scope[open] > summary{border-color:var(--edge);background:var(--hover)}
  .scope .menu{position:absolute;top:calc(100% + 6px);left:0;z-index:40;width:236px;padding:6px;
               background:var(--paper);border:1px solid var(--line);border-radius:10px;
               box-shadow:var(--shadow)}
  .mitem{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;color:var(--ink);
         text-decoration:none;font-size:12.5px}
  .mitem:hover{background:var(--hover)}
  .mitem .mname{flex:1}
  .mitem .n{font:11.5px/1 var(--mono);color:var(--ink3)}
  .mitem .pip{width:7px;height:7px;border-radius:50%;flex:none}
  .mitem.on{background:var(--menu-on)}
  .mitem.on .n{color:var(--ink2)}
  .mrule{height:1px;background:var(--line-soft);margin:6px 4px}

  .search{display:flex;align-items:center;gap:8px;height:32px;padding:0 9px 0 10px;border:1px solid var(--line);
          border-radius:8px;background:var(--paper);width:360px;flex:none;color:var(--ink3)}
  .search:focus-within{border-color:var(--edge);box-shadow:var(--ring)}
  .search input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:13px var(--sans);color:var(--ink)}
  .search input::placeholder{color:var(--ink3)}
  .search kbd{font:10.5px/1 var(--mono);border:1px solid var(--line);border-radius:4px;padding:3px 5px;color:var(--ink3)}
  .ctl{display:inline-flex;align-items:center;gap:7px;height:32px;padding:0 10px;border:1px solid var(--line);
       border-radius:8px;background:var(--paper);color:var(--ink2);font-size:12px;text-decoration:none;white-space:nowrap}
  .ctl:hover{border-color:var(--edge);background:var(--hover)}
  .ctl .val{color:var(--ink);font-weight:500}
  .ctl .n{font:600 12px/1 var(--mono);color:var(--ink)}
  button.ctl{font:inherit;cursor:pointer;color:var(--ink2)}
  button.ctl:hover{color:var(--ink)}
  button.ctl .ic{font-size:10px;line-height:.4;letter-spacing:-.5px;color:var(--ink3)}
  button.ctl:hover .ic{color:var(--ink2)}
  #theme[data-choice="dark"] .ic,#theme[data-choice="auto"] .ic{color:var(--run)}
  #theme-icon{font-size:13px;line-height:1;letter-spacing:0}
  .caret-d{width:0;height:0;border-left:3.5px solid transparent;border-right:3.5px solid transparent;
           border-top:4px solid var(--ink3);margin-left:1px}


  /* ---------- a tree ---------- */
  main.wrap{padding-top:14px}
  .tree{background:var(--paper);border:1px solid var(--line);border-radius:10px;margin-bottom:10px}
  .row{display:grid;grid-template-columns:16px 96px 92px minmax(0,1fr) 176px 80px 92px 40px;align-items:center;
       gap:12px;padding:8px 14px 8px 10px}
  .row > .caret{grid-column:1}
  .row > .id{grid-column:2}
  .row > .state{grid-column:3}
  .row > .issue{grid-column:4}
  .row > .on{grid-column:5}
  .row > .prog{grid-column:6}
  .row > .who{grid-column:7}
  .row > .age{grid-column:8}
  .row{border-top:1px solid var(--line-soft)}
  .tree > details > summary.row{border-top:none}
  .row:hover{background:var(--hover)}
  .row.needs{background:var(--tint-need)}
  .row.needs:hover{background:var(--tint-need-hover)}
  .row.root{padding-top:10px;padding-bottom:10px}
  .row.root .ttl{font-size:14px;font-weight:600;letter-spacing:-.005em}

  details.node{margin:0}
  details.node > summary{list-style:none;cursor:pointer}
  details.node > summary::-webkit-details-marker{display:none}
  details.node > summary::marker{content:""}
  .caret{position:relative;height:14px}
  details.node > summary .caret::before{content:"";position:absolute;left:2px;top:4px;width:5px;height:5px;
    border-right:1.5px solid #6B7280;border-bottom:1.5px solid #6B7280;transform:rotate(45deg);transition:transform .12s}
  details.node:not([open]) > summary .caret::before{transform:rotate(-45deg)}

  .state{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:5px;
         font-size:11.5px;font-weight:500;white-space:nowrap;width:fit-content}
  .state .pip{width:6px;height:6px;border-radius:50%;flex:none}
  .state.needs{color:var(--need);background:var(--need-bg)}
  .state.running{color:var(--run);background:var(--run-bg)}
  .state.open{color:var(--open);background:var(--open-bg)}
  .state.done{color:var(--done);background:var(--done-bg)}
  /* a pull request's states: the CI verdict, not a guess at what stage it is in */
  .state.ci{color:var(--run);background:var(--run-bg)}
  .state.fail{color:var(--need);background:var(--need-bg)}
  .state.green{color:var(--open);background:var(--open-bg)}
  .state.merged{color:var(--pr);background:var(--pr-bg)}
  .state.draft{color:var(--done);background:var(--done-bg);border:1px dashed var(--edge)}
  .state.closed{color:var(--done);background:var(--done-bg)}

  .id{display:flex;align-items:center;gap:6px;min-width:0}
  .num{font:12px/1 var(--mono);color:var(--ink3);text-decoration:none;white-space:nowrap}
  .num:hover{color:var(--ink);text-decoration:underline}
  .row.root .num{color:var(--ink2)}
  .plabel{font:600 9.5px/1 var(--mono);letter-spacing:.06em;color:var(--pr);background:var(--pr-bg);
          border-radius:4px;padding:3px 4px;flex:none}
  .issue{display:flex;align-items:baseline;gap:8px;min-width:0}
  .ttl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;text-decoration:underline;
       text-decoration-color:var(--edge);text-decoration-thickness:1px;text-underline-offset:3px}
  .ttl:hover{text-decoration-color:currentColor}
  .row.done .ttl{color:var(--ink2)}
  .row.context .ttl,.row.context .num{color:var(--muted-2)}
  .row.context .prog,.row.context .av{opacity:.55}

  /* who is on it \u2014 the one thing the tree never showed */
  .agent{display:inline-flex;align-items:center;gap:5px;height:20px;padding:0 7px;border-radius:5px;
         background:var(--done-bg);color:var(--ink2);font:11px/1 var(--mono);white-space:nowrap;width:fit-content;
         max-width:96px;overflow:hidden;text-overflow:ellipsis}
  .agent .dot{width:5px;height:5px;border-radius:50%;background:var(--dot-off);flex:none}
  .agent.none{background:transparent;padding:0;color:var(--dash)}
  /* what the pull request's own checks say, beside whoever is on it */
  .on{display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden}
  .ci{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 6px;border-radius:5px;
      font:10.5px/1 var(--mono);white-space:nowrap;border:1px solid transparent}
  .ci .mark{font-size:10px;line-height:1}
  .ci-run{color:var(--run);background:var(--run-bg)}
  .ci-fail{color:var(--need);background:var(--need-bg)}
  .ci-green{color:var(--open);background:var(--open-bg)}
  .ci-draft{color:var(--done);background:var(--done-bg);border-color:var(--edge);border-style:dashed}
  .ci-merged{color:var(--pr);background:var(--pr-bg)}
  /* the page keeps itself current: a dot that says so */
  .live{display:inline-flex;align-items:center;gap:6px;color:var(--ink3)}
  .live .pulse{width:6px;height:6px;border-radius:50%;background:#0F7A48;box-shadow:0 0 0 3px #E7F4EC}
  .live.swap .pulse{background:#0F7A48;box-shadow:0 0 0 6px #E7F4EC;transition:none}
  .agent.live{background:var(--run-bg);color:var(--run);font-weight:600}
  .agent.live .dot{background:var(--run);box-shadow:0 0 0 2px var(--live-ring)}

  .prog{display:flex;align-items:center;gap:7px}
  .meter{display:flex;width:46px;height:6px;border-radius:3px;overflow:hidden;background:var(--meter);flex:none}
  .meter i{display:block;height:100%}
  .prog .t{font:11px/1 var(--mono);color:var(--ink3)}

  .children{margin-left:22px;border-left:1px solid var(--line)}
  .children .row{padding-left:14px}
  .children .ttl{font-size:12.5px}
  .children .children{margin-left:14px}

  /* a pull request row: purple rail, purple number, the word PR \u2014 three cues, one glance */
  .prrow{box-shadow:inset 3px 0 0 var(--pr-rail);background:var(--tint-pr)}
  .prrow:hover{background:var(--tint-pr-hover)}
  .prrow .id .num{color:var(--pr)}
  .prrow .id .num:hover{color:var(--pr-ink-hover)}
  /* A group folds under one line at every width: a closed group has nothing else to open by. */
  .prsum{display:flex;align-items:center;gap:8px;padding:8px 12px 8px 10px;font-size:11.5px;color:var(--ink3);
         cursor:pointer;list-style:none;border-top:1px solid var(--line-soft)}
  .prsum::-webkit-details-marker{display:none}
  .prsum .tri{width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;
              border-top:5px solid var(--ink3);transition:transform .12s}
  details.prfold:not([open]) > .prsum .tri{transform:rotate(-90deg)}
  .prsum b{font-weight:600;color:var(--pr);font-family:var(--mono);font-size:11px}

  /* who opened it (full size) and who joined the thread (smaller) */
  .who{display:flex;align-items:center;justify-content:flex-end;gap:3px}
  .av{display:inline-flex;align-items:center;justify-content:center;width:21px;height:21px;border-radius:50%;
      color:#fff;font:600 10px/1 var(--sans);text-decoration:none;
      box-shadow:0 0 0 2px var(--paper),0 0 0 3px var(--av-ring);background:var(--bg,#7A8595);flex:none}
  .av.sm{width:18px;height:18px;font-size:9px;box-shadow:0 0 0 2px var(--paper),0 0 0 3px var(--av-ring)}
  .more{font:11px/1 var(--mono);color:var(--ink3);margin-left:2px}
  .age{font:11.5px/1 var(--mono);color:var(--ink3);text-align:right}

  .empty{padding:40px 20px;text-align:center;background:var(--paper);border:1px solid var(--line);border-radius:10px}
  .empty p{margin:0 0 12px;color:var(--ink2)}
  .lede{margin:0 0 10px;font-size:12px;color:var(--ink3)}
  .lede b{color:var(--ink2);font-weight:600}

  footer{margin:18px 0 40px;color:var(--ink3);font-size:11.5px;display:flex;gap:18px;flex-wrap:wrap;align-items:center}
  .legend{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
  .legend span{display:inline-flex;align-items:center;gap:6px}
  .legend i{width:7px;height:7px;border-radius:50%;display:inline-block}
  .legend .prlbl{color:var(--pr);font:600 9.5px/1 var(--mono);letter-spacing:.06em;background:var(--pr-bg);
                 border-radius:4px;padding:3px 4px}

  /* ---------- narrow: the pull requests fold, and the row keeps three bands ---------- */
  @media (max-width: 900px){
    .wrap{padding:0 14px}
    .bar-inner{flex-direction:column;align-items:stretch;gap:8px;padding:11px 14px 10px}
    .head-right{flex-direction:row;align-items:center;justify-content:space-between;gap:12px}
    .bar-meta{text-align:left}
    .filters .wrap{padding:8px 14px 9px}
    button.ctl .lbl{display:none}
    button.ctl{width:30px;padding:0;justify-content:center;flex:none}
    .fbar{gap:4px}
    .result{order:0;width:auto;margin-left:auto}
    .row > .caret{padding-top:0}
    .fbar{gap:6px;flex-wrap:wrap}
    .result{order:9;width:100%;margin-left:0;text-align:right}
    .search{width:100%;order:-1;height:36px}
    .scope .menu{width:min(260px,calc(100vw - 28px))}
    main.wrap{padding-top:10px}
    .row{grid-template-columns:14px auto minmax(0,1fr) auto;align-items:start;gap:4px 8px;padding:9px 12px 9px 8px}
    .row > .caret{grid-column:1;grid-row:1;padding-top:7px}
    .row > .state{grid-column:2;grid-row:1}
    .row > .id{grid-column:2;grid-row:2;padding-left:2px}
    .row > .issue{grid-column:3;grid-row:1 / 3}
    .row > .on{grid-column:2 / 4;grid-row:3;margin-top:4px}
    .row > .prog{grid-column:2;grid-row:4;margin-top:2px}
    .row > .who{grid-column:4;grid-row:3;justify-self:end}
    .row > .age{grid-column:4;grid-row:1;padding-top:3px;justify-self:end;font-size:11px}
    .issue .ttl{white-space:normal}
    .children{margin-left:14px}
    .children .row{padding-left:8px}
    .children .children{margin-left:8px}
    .av{width:18px;height:18px}.av.sm{width:16px;height:16px}
  }

  /* ---------- phone: one row becomes a card, four things wide and no more ---------- */
  @media (max-width: 560px){
    h1{font-size:18px}
    .needpill{height:21px;padding:0 8px}
    .bar-meta{font-size:11px}
    .tree{border-radius:8px;margin-bottom:7px}
    .row{grid-template-columns:14px auto minmax(0,1fr) auto;
         grid-template-areas:"caret state id age" "title title title title" "on on on who";
         align-items:center;gap:3px 8px;padding:10px 10px 11px 6px}
    .row > .caret{grid-area:caret;align-self:center;padding:0}
    .row > .state{grid-area:state}
    .row > .id{grid-area:id;padding:0}
    .row > .age{grid-area:age;justify-self:end;font-size:11px}
    .row > .issue{grid-area:title}
    .row > .on{grid-area:on;margin:4px 0 0}
    .row > .who{grid-area:who;justify-self:end;margin:0}
    .row > .prog{display:none}
    .issue .ttl{white-space:normal;font-size:13.5px;line-height:1.34}
    .children .ttl{font-size:13px}
    .row.root{padding:11px 10px 12px 6px}
    .row.root .ttl{font-size:15px}
    .ctl .pre{display:none}
    .row.root .num{font-size:13px}
    .children{margin-left:9px}
    .children .row{padding-left:7px}
    .children .children{margin-left:5px}
    .prsum{padding:9px 12px 9px 10px;font-size:12px}
    .agent.none{display:none}
    /* no agent and no CI: the row does not need its third band. A pull request's CI is in it. */
    .row:not(:has(.agent:not(.none), .ci)) > .on{display:none}
    .row:not(:has(.agent:not(.none), .ci)) > .who{grid-area:1 / 3;justify-self:end;margin:0}
    .row:not(:has(.agent:not(.none), .ci)) > .age{grid-area:1 / 4}
    .row{gap:5px 8px}
    .legend span:has(.prlbl) em{display:none}
    footer .legend{font-size:11px}
    footer{margin:14px 0 32px}
  }

  /* ---- additions the design had no use for, because it was a prototype ---- */
  /* Filtering hides rows, trees and menus; several rules above set display, which would
     otherwise win over the browser's own [hidden]{display:none}. */
  [hidden]{display:none!important}
  /* GitHub's own avatars, where the design drew initial circles for want of a network. */
  .av img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}
  /* The PR label went from a word to a link: the underline is the title's job. */
  a.plabel{text-decoration:none}
  /* what a closed row holds that the filter is looking for */
  .foldsum .inside{color:var(--need);font-weight:600}
  .unlinked > details > .prsum{border-top:none}
  /* why the page shows less than it should */
  .notice{margin:0 0 10px;padding:10px 14px;border:1px solid var(--need-bar);border-radius:8px;background:var(--need-bg);color:var(--need)}
`;

// src/domain/record/issue-tree-dashboard-data.ts
var DASHBOARD_DATA_SCHEMA_VERSION = 2;
var DASHBOARD_BRANCH = "atomaton-dashboard";
var DASHBOARD_DATA_PATH = "data.json";
var KEPT_UNTOUCHED_MS = 14 * 24 * 60 * 60 * 1000;
var newestFirst = (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.number - a.number;
function assembleSnapshot(snapshot) {
  const prsOf = new Map(snapshot.issues.map((i) => [i.number, []]));
  const unlinked = [];
  for (const pr of [...snapshot.prs].sort(newestFirst)) {
    const targets = pr.issues.flatMap((n) => {
      const list = prsOf.get(n);
      return list ? [list] : [];
    });
    if (targets.length === 0)
      unlinked.push(pr);
    for (const list of targets)
      list.push(pr);
  }
  const issues = [...snapshot.issues].sort(newestFirst).map((issue) => ({ ...issue, prs: prsOf.get(issue.number) ?? [] }));
  return { issues, unlinked };
}
function prOf(pr, repo) {
  return {
    number: pr.number,
    title: pr.title,
    url: prUrl(repo, pr.number),
    state: pr.state,
    turnState: classifyPr(pr),
    draft: pr.draft,
    checks: pr.checks,
    labels: pr.labels,
    updatedAt: pr.updatedAt,
    author: pr.author,
    commenters: pr.commenters,
    lastHumanComment: pr.lastHumanComment ?? null,
    agent: pr.agent,
    issues: pr.issues
  };
}
function issueOf(node, repo) {
  const { issue } = node;
  return {
    number: issue.number,
    title: issue.title,
    url: issueUrl(repo, issue.number),
    state: classifyState(issue),
    subtreeState: node.dominant,
    labels: issue.labels,
    author: issue.author,
    commenters: issue.commenters,
    lastHumanComment: issue.lastHumanComment ?? null,
    agent: issue.agent,
    parent: issue.parentNumber ?? null,
    children: node.children.map((child) => issueOf(child, repo)),
    progress: {
      done: node.children.filter((child) => child.state === "done").length,
      total: node.children.length
    },
    updatedAt: issue.updatedAt,
    prs: issue.prs.map((pr) => prOf(pr, repo))
  };
}
function renderDashboardData(snapshot, meta, generatedAt, fullReadAt) {
  const { issues, unlinked } = assembleSnapshot(snapshot);
  const since = Date.parse(generatedAt) - KEPT_UNTOUCHED_MS;
  const isCurrent = (item) => item.state === "OPEN" || Date.parse(item.updatedAt) >= since;
  const holdsCurrent = ({ issue, children }) => isCurrent(issue) || issue.prs.some(isCurrent) || children.some(holdsCurrent);
  return {
    schemaVersion: DASHBOARD_DATA_SCHEMA_VERSION,
    repo: meta.repo,
    generatedAt,
    ...fullReadAt === undefined ? {} : { fullReadAt },
    ...meta.runNumber === undefined ? {} : { runNumber: meta.runNumber },
    truncated: snapshot.truncated,
    issues: buildForest(issues).filter(holdsCurrent).map((node) => issueOf(node, meta.repo)),
    unlinkedPrs: unlinked.filter(isCurrent).map((pr) => prOf(pr, meta.repo))
  };
}

// src/domain/record/issue-tree-dashboard-state.ts
var DASHBOARD_STATE_SCHEMA_VERSION = 1;
var FULL_READ_MAX_AGE_MS = 45 * 60000;
var AROUND_MAX = 50;
function emptyState(repo) {
  return { schemaVersion: DASHBOARD_STATE_SCHEMA_VERSION, repo, truncated: [], issues: [], prs: [] };
}
var timeOf = (iso) => iso === undefined ? Number.NEGATIVE_INFINITY : Date.parse(iso);
var byNumber = (a, b) => a.number - b.number;
function keptHumanComment(read, kept, readAtMs) {
  const posted = timeOf(kept?.lastHumanComment?.at);
  const unseen = posted >= Math.floor(readAtMs / 1000) * 1000 && posted > timeOf(read.lastHumanComment?.at);
  const lastHumanComment = read.lastHumanComment === undefined || unseen ? kept?.lastHumanComment : read.lastHumanComment;
  return lastHumanComment === undefined ? {} : { lastHumanComment };
}
function applyReading(state, reading) {
  const at = Date.parse(reading.readAt);
  const issues = new Map(state.issues.map((issue) => [issue.number, issue]));
  for (const read of reading.issues) {
    const kept = issues.get(read.number);
    if (kept && timeOf(kept.readAt) > at)
      continue;
    const { parentNumber: _ignored, ...facts } = read;
    issues.set(read.number, {
      ...facts,
      ...keptHumanComment(facts, kept, at),
      readAt: reading.readAt,
      ...kept?.parentNumber === undefined ? {} : { parentNumber: kept.parentNumber },
      ...kept?.parentReadAt === undefined ? {} : { parentReadAt: kept.parentReadAt }
    });
  }
  for (const [number, parent] of reading.parents) {
    const kept = issues.get(number);
    if (!kept || timeOf(kept.parentReadAt) > at)
      continue;
    const { parentNumber: _old, ...rest } = kept;
    issues.set(number, { ...rest, ...parent === undefined ? {} : { parentNumber: parent }, parentReadAt: reading.readAt });
  }
  const prs = new Map(state.prs.map((pr) => [pr.number, pr]));
  for (const read of reading.prs) {
    const kept = prs.get(read.number);
    if (kept && timeOf(kept.readAt) > at)
      continue;
    prs.set(read.number, { ...read, ...keptHumanComment(read, kept, at), readAt: reading.readAt });
  }
  if (reading.full) {
    const seenIssues = new Set(reading.issues.map((i) => i.number));
    const seenPrs = new Set(reading.prs.map((p) => p.number));
    if (!reading.full.truncated.includes("issues")) {
      for (const [number, issue] of issues)
        if (!seenIssues.has(number) && timeOf(issue.readAt) < at)
          issues.delete(number);
    }
    if (!reading.full.truncated.includes("pullRequests")) {
      for (const [number, pr] of prs)
        if (!seenPrs.has(number) && timeOf(pr.readAt) < at)
          prs.delete(number);
    }
  }
  const fullReadAt = reading.full && timeOf(state.fullReadAt) < at ? reading.readAt : state.fullReadAt;
  return {
    schemaVersion: DASHBOARD_STATE_SCHEMA_VERSION,
    repo: state.repo,
    ...fullReadAt === undefined ? {} : { fullReadAt },
    truncated: reading.full ? reading.full.truncated : state.truncated,
    issues: [...issues.values()].sort(byNumber),
    prs: [...prs.values()].sort(byNumber)
  };
}
function applyHumanComment(state, number, comment) {
  let changed = false;
  const land = (item) => {
    if (item.number !== number || timeOf(comment.at) <= timeOf(item.lastHumanComment?.at))
      return item;
    changed = true;
    return { ...item, lastHumanComment: comment };
  };
  const next = { ...state, issues: state.issues.map(land), prs: state.prs.map(land) };
  return changed ? next : undefined;
}
function snapshotOf(state) {
  return {
    issues: state.issues.map(({ readAt: _r, parentReadAt: _p, ...issue }) => issue),
    prs: state.prs.map(({ readAt: _r, ...pr }) => pr),
    truncated: state.truncated
  };
}
var isTime = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
function parseState(text, repo) {
  if (text === undefined)
    return;
  try {
    const state = JSON.parse(text);
    if (state.schemaVersion !== DASHBOARD_STATE_SCHEMA_VERSION || state.repo !== repo)
      return;
    if (!Array.isArray(state.issues) || !Array.isArray(state.prs) || !Array.isArray(state.truncated))
      return;
    if (state.fullReadAt !== undefined && !isTime(state.fullReadAt))
      return;
    const fine = (item) => typeof item?.number === "number" && isTime(item.readAt);
    if (!state.issues.every(fine) || !state.prs.every(fine))
      return;
    return state;
  } catch {
    return;
  }
}
function fullReadIsDue(state, nowMs) {
  if (state?.fullReadAt === undefined)
    return true;
  return nowMs - Date.parse(state.fullReadAt) >= FULL_READ_MAX_AGE_MS;
}
function numbersAround(state, node) {
  const wanted = [node];
  const issue = state.issues.find((i) => i.number === node);
  if (issue) {
    for (const pr of state.prs)
      if (pr.issues.includes(node) && pr.state === "OPEN")
        wanted.push(pr.number);
    if (issue.parentNumber !== undefined)
      wanted.push(issue.parentNumber);
    for (const child of state.issues)
      if (child.parentNumber === node && child.state === "OPEN")
        wanted.push(child.number);
  }
  const pr = state.prs.find((p) => p.number === node);
  if (pr)
    wanted.push(...pr.issues);
  return [...new Set(wanted)].slice(0, AROUND_MAX);
}

// assets/logo.svg
var logo_default = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><style> .ink { stroke: #15191F } @media (prefers-color-scheme: dark) { .ink { stroke: #F7F7F5 } } </style><g class="ink" fill="none" stroke-width="17" stroke-linecap="round"><circle cx="47.25" cy="48" r="27.5"/><path d="M74.75 12 V84" stroke-linecap="butt"/></g></svg>
`;

// src/entrypoints/machinery/write-issue-tree-dashboard.ts
var ref = defineScript(import.meta.url);
var PAGE_PATH = "index.html";
var STATE_PATH = "state.json";
var MAX_PAGES2 = 200;
var PUSH_ATTEMPTS = 10;
var PUSH_WAIT_MAX_MS = 3000;
var MAX_REQUESTS = 10;
var RECENT = 35;
var ISSUES_PAGE = 49;
var PRS_PAGE = 37;
var BY_NUMBER_BATCH = 25;
var PARENTS_MAX = 25;
var COMMENTS = 3;
var HUMAN_WINDOW = 100;
var COMMENTERS_SHOWN = 2;
function repoCoordinates(repo) {
  const [owner, name] = repo.split("/", 2);
  if (!owner || !name)
    throw new Error(`--repo must be OWNER/REPO, got ${repo}`);
  return { owner, name };
}
var THREAD_FIELDS = "pageInfo { hasPreviousPage startCursor } nodes { createdAt author { __typename login } }";
var THREAD_FIELD = `thread: comments(last: ${HUMAN_WINDOW}) { ${THREAD_FIELDS} }`;
var ISSUE_FIELDS = `
          number title state updatedAt
          labels(first: 40) { nodes { name } }
          author { login avatarUrl }
          comments(last: ${COMMENTS}) { nodes { author { login avatarUrl } body } }
          ${THREAD_FIELD}`;
var PR_FIELDS = `
          number title state isDraft updatedAt body headRefName
          labels(first: 40) { nodes { name } }
          author { login avatarUrl }
          comments(last: ${COMMENTS}) { nodes { author { login avatarUrl } body } }
          ${THREAD_FIELD}
          commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;
var ISSUES_QUERY = `
  query($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      issues(first: ${ISSUES_PAGE}, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, CLOSED]) {
        pageInfo { hasNextPage endCursor }
        nodes {${ISSUE_FIELDS}
        }
      }
    }
  }`;
var PRS_QUERY = `
  query($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequests(first: ${PRS_PAGE}, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, MERGED, CLOSED]) {
        pageInfo { hasNextPage endCursor }
        nodes {${PR_FIELDS}
        }
      }
    }
  }`;
var RECENT_QUERY = `
  query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      issues(first: ${RECENT}, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, CLOSED]) {
        nodes {${ISSUE_FIELDS}
        }
      }
      pullRequests(first: ${RECENT}, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, MERGED, CLOSED]) {
        nodes {${PR_FIELDS}
        }
      }
    }
  }`;
var byNumberQuery = (numbers) => `
  query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {${numbers.map((n) => `
      k${n}: issueOrPullRequest(number: ${n}) {
        __typename
        ... on Issue {${ISSUE_FIELDS}
        }
        ... on PullRequest {${PR_FIELDS}
        }
      }`).join("")}
    }
  }`;
var EARLIER_COMMENTS_QUERY = `
  query($owner: String!, $name: String!, $number: Int!, $cursor: String!) {
    repository(owner: $owner, name: $name) {
      issueOrPullRequest(number: $number) {
        ... on Issue { comments(last: ${HUMAN_WINDOW}, before: $cursor) { ${THREAD_FIELDS} } }
        ... on PullRequest { comments(last: ${HUMAN_WINDOW}, before: $cursor) { ${THREAD_FIELDS} } }
      }
    }
  }`;
function walk(kind, query, coords, read) {
  const nodes = [];
  let cursor = "";
  for (let page = 0;page < MAX_PAGES2; page++) {
    const data = read(query, { owner: coords.owner, name: coords.name, cursor });
    const conn = data.repository?.[kind];
    if (!conn)
      throw new Error(`GraphQL returned no ${kind} for ${coords.owner}/${coords.name}`);
    nodes.push(...conn.nodes);
    if (!conn.pageInfo.hasNextPage || conn.pageInfo.endCursor === null)
      return { nodes, truncated: false };
    cursor = conn.pageInfo.endCursor;
  }
  return { nodes, truncated: true };
}
function checksOf(pr) {
  const state = pr.commits.nodes[0]?.commit.statusCheckRollup?.state;
  if (state === undefined)
    return "NONE";
  if (state === "SUCCESS")
    return "SUCCESS";
  if (state === "FAILURE" || state === "ERROR")
    return "FAILURE";
  return "PENDING";
}
function issuesForPr(pr) {
  const branch = /(?:^|\/)issue-(\d+)(?:$|-)/.exec(pr.headRefName);
  if (branch)
    return [Number(branch[1])];
  const found = new Set;
  for (const m of pr.body.matchAll(/(?:close[sd]?|fix(?:e[sd]?)?|resolve[sd]?|part\s+of)\s+#(\d+)/gi)) {
    found.add(Number(m[1]));
  }
  return [...found];
}
function personOf(author) {
  if (!author?.login)
    return;
  return { login: author.login, avatarUrl: author.avatarUrl || undefined };
}
function agentOf(node) {
  const footer = new RegExp(`_run by \\[(${AGENT_NAME_PATTERN})\\]\\(`);
  const comments = node.comments?.nodes ?? [];
  for (let i = comments.length - 1;i >= 0; i--) {
    const named = footer.exec(comments[i]?.body ?? "");
    if (named?.[1])
      return named[1];
  }
  return;
}
function commentersOf(node, author) {
  const seen = new Set(author ? [author] : []);
  const people = [];
  for (const comment of [...node.comments?.nodes ?? []].reverse()) {
    const person = personOf(comment.author);
    if (!person || seen.has(person.login))
      continue;
    seen.add(person.login);
    people.push(person);
    if (people.length === COMMENTERS_SHOWN)
      break;
  }
  return people;
}
function lastHumanCommentOf(page) {
  for (let i = (page?.nodes.length ?? 0) - 1;i >= 0; i--) {
    const { author, createdAt } = page.nodes[i];
    if (author?.__typename === "User")
      return { login: author.login, at: createdAt };
  }
  return page?.pageInfo.hasPreviousPage ? undefined : null;
}
function searchThread(coords, node, read) {
  let page = node.thread;
  let found = lastHumanCommentOf(page);
  for (let n = 0;found === undefined && page?.pageInfo.startCursor && n < MAX_PAGES2; n++) {
    page = read(EARLIER_COMMENTS_QUERY, {
      owner: coords.owner,
      name: coords.name,
      number: node.number,
      cursor: page.pageInfo.startCursor
    }).repository?.issueOrPullRequest?.comments;
    if (!page)
      throw new Error(`GraphQL returned no comments for #${node.number}`);
    found = lastHumanCommentOf(page);
  }
  return found;
}
function issueDataOf(issue, parentNumber) {
  const lastHumanComment = lastHumanCommentOf(issue.thread);
  return {
    ...lastHumanComment === undefined ? {} : { lastHumanComment },
    number: issue.number,
    title: issue.title,
    labels: issue.labels.nodes.map((l) => l.name),
    updatedAt: issue.updatedAt,
    state: issue.state,
    parentNumber,
    author: personOf(issue.author),
    commenters: commentersOf(issue, issue.author?.login),
    agent: agentOf(issue)
  };
}
function prDataOf(pr) {
  const lastHumanComment = lastHumanCommentOf(pr.thread);
  return {
    ...lastHumanComment === undefined ? {} : { lastHumanComment },
    number: pr.number,
    title: pr.title,
    state: pr.state,
    draft: pr.isDraft,
    checks: checksOf(pr),
    labels: pr.labels.nodes.map((l) => l.name),
    updatedAt: pr.updatedAt,
    author: personOf(pr.author),
    commenters: commentersOf(pr, pr.author?.login),
    agent: agentOf(pr)
  };
}
function withParents(coords, issues, read) {
  const parents = replayedParents(`${coords.owner}/${coords.name}`, issues.map((i) => i.number), read);
  return issues.map((issue) => ({
    ...issueDataOf(issue, parents.get(issue.number)),
    lastHumanComment: searchThread(coords, issue, read) ?? null
  }));
}
var linkedPr = (pr) => ({ ...prDataOf(pr), issues: issuesForPr(pr) });
function collectAll(coords, read = ghGraphqlRead) {
  const issues = walk("issues", ISSUES_QUERY, coords, read);
  const prs = walk("pullRequests", PRS_QUERY, coords, read);
  return {
    issues: withParents(coords, issues.nodes, read),
    prs: prs.nodes.map((pr) => ({ ...linkedPr(pr), lastHumanComment: searchThread(coords, pr, read) ?? null })),
    truncated: [...issues.truncated ? ["issues"] : [], ...prs.truncated ? ["pullRequests"] : []]
  };
}
function readEverything(coords, readAt, read = ghGraphqlRead) {
  const snapshot = collectAll(coords, read);
  return {
    readAt,
    issues: snapshot.issues,
    prs: snapshot.prs,
    parents: new Map(snapshot.issues.map((issue) => [issue.number, issue.parentNumber])),
    full: { truncated: snapshot.truncated }
  };
}
function boundedReader(read, max) {
  let sent = 0;
  return (query, variables) => {
    if (sent >= max)
      throw new Error(`a write around one node may send ${max} requests, and this would be one more`);
    sent++;
    return read(query, variables);
  };
}
function readAround(coords, node, state, readAt, read = ghGraphqlReadLookups) {
  const bounded = boundedReader(read, MAX_REQUESTS);
  const vars = { owner: coords.owner, name: coords.name };
  const recent = bounded(RECENT_QUERY, vars).repository;
  if (!recent?.issues || !recent.pullRequests)
    throw new Error(`GraphQL returned no recent issues for ${coords.owner}/${coords.name}`);
  const issues = recent.issues.nodes.map((issue) => issueDataOf(issue));
  const prs = recent.pullRequests.nodes.map(linkedPr);
  const seen = new Set([...issues, ...prs].map((item) => item.number));
  const wanted = numbersAround(state, node).filter((n) => !seen.has(n));
  for (let i = 0;i < wanted.length; i += BY_NUMBER_BATCH) {
    const chunk = wanted.slice(i, i + BY_NUMBER_BATCH);
    const found = bounded(byNumberQuery(chunk), vars).repository;
    if (!found)
      throw new Error(`GraphQL returned no repository for ${coords.owner}/${coords.name}`);
    for (const n of chunk) {
      const item = found[`k${n}`];
      if (item?.__typename === "Issue")
        issues.push(issueDataOf(item));
      else if (item?.__typename === "PullRequest")
        prs.push(linkedPr(item));
    }
  }
  const known = new Set(state.issues.map((issue) => issue.number));
  const read_ = new Set(issues.map((issue) => issue.number));
  const toReplay = [...new Set([node, ...issues.map((issue) => issue.number).filter((n) => !known.has(n))])].filter((n) => read_.has(n)).slice(0, PARENTS_MAX);
  const parents = new Map;
  try {
    const replayed = replayedParents(`${coords.owner}/${coords.name}`, toReplay, bounded);
    for (const n of toReplay)
      parents.set(n, replayed.get(n));
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    console.log(`::warning::Issue tree dashboard: the parents were not read (${why}); the page keeps the ones it had until the patrol reads everything`);
  }
  return { readAt, issues, prs, parents };
}
function log(message) {
  console.error(`[dashboard] ${message}`);
}
function publishDashboard(build, pause = () => Bun.sleepSync(Math.floor(Math.random() * PUSH_WAIT_MAX_MS)), { createBranch = true } = {}) {
  const worktreeDir = mkdtempSync2(`${tmpdir2()}/atomaton-dashboard-wt-`);
  const inRepo = (...args) => dataRepo().git(args);
  const inTree = (...args) => dataRepo().git(args, { cwd: worktreeDir });
  try {
    const listed = inRepo("ls-remote", "--exit-code", "origin", DASHBOARD_BRANCH);
    if (listed.code === 2) {
      if (!createBranch)
        return;
      inRepo("config", "user.email", "action@github.com");
      inRepo("config", "user.name", "GitHub Actions");
      const treeCommit = inRepo("commit-tree", "4b825dc642cb6eb9a060e54bf8d69288fbee4904", "-m", `init: ${DASHBOARD_BRANCH} dashboard`);
      if (treeCommit.code !== 0 || !treeCommit.stdout) {
        return `could not start ${DASHBOARD_BRANCH}: commit-tree failed ${treeCommit.stderr || treeCommit.stdout || "(no output)"}`;
      }
      inRepo("push", "origin", `${treeCommit.stdout}:refs/heads/${DASHBOARD_BRANCH}`);
    } else if (listed.code !== 0) {
      return `could not ask for ${DASHBOARD_BRANCH}: ${listed.stderr || listed.stdout || `exit ${listed.code}`}`;
    }
    const fetched = inRepo("fetch", "origin", DASHBOARD_BRANCH);
    if (fetched.code !== 0)
      return `could not fetch ${DASHBOARD_BRANCH}: ${fetched.stderr || fetched.stdout}`;
    if (inRepo("worktree", "add", "--detach", worktreeDir, `origin/${DASHBOARD_BRANCH}`).code !== 0) {
      return `could not check out ${DASHBOARD_BRANCH}`;
    }
    inTree("config", "user.email", "action@github.com");
    inTree("config", "user.name", "GitHub Actions");
    const published = (path) => {
      try {
        return readFileSync4(`${worktreeDir}/${path}`, "utf8");
      } catch {
        return;
      }
    };
    let refused = "";
    for (let attempt = 0;attempt < PUSH_ATTEMPTS; attempt++) {
      if (attempt > 0) {
        pause(attempt);
        const refetched = inTree("fetch", "origin", DASHBOARD_BRANCH);
        if (refetched.code !== 0)
          return `could not fetch ${DASHBOARD_BRANCH}: ${refetched.stderr || refetched.stdout}`;
        inTree("reset", "--hard", `origin/${DASHBOARD_BRANCH}`);
      }
      const built = build(published);
      if (built === undefined)
        return;
      const { files, message } = built;
      for (const [path, content] of Object.entries(files))
        writeFileSync3(`${worktreeDir}/${path}`, content);
      inTree("add", ...Object.keys(files));
      if (inTree("diff", "--cached", "--quiet").code === 0)
        return;
      if (inTree("commit", "-m", message).code !== 0)
        return "could not commit the page";
      const pushed = inTree("push", "origin", `HEAD:${DASHBOARD_BRANCH}`);
      if (pushed.code === 0)
        return;
      refused = pushed.stderr || pushed.stdout;
    }
    return `could not push to ${DASHBOARD_BRANCH} in ${PUSH_ATTEMPTS} attempts: ${refused}`;
  } finally {
    rmSync3(worktreeDir, { recursive: true, force: true });
    inRepo("worktree", "prune");
  }
}
function renderData(snapshot, repo, runNumber, now, fullReadAt) {
  if (snapshot.truncated.length > 0) {
    console.log(`::warning::Issue tree dashboard is incomplete: the ${snapshot.truncated.join(" and ")} walk hit its page bound`);
  }
  return renderDashboardData(snapshot, { repo, runNumber }, new Date(now).toISOString(), fullReadAt);
}
function dataFile(data) {
  return `${JSON.stringify(data, null, 2)}
`;
}
function filesOf(state, data) {
  return { [PAGE_PATH]: renderDashboardPage(logo_default, data), [DASHBOARD_DATA_PATH]: dataFile(data), [STATE_PATH]: `${JSON.stringify(state, null, 2)}
` };
}
function writeDashboard(options) {
  const { repo, runNumber, node, rebuildIfStale = false, read = ghGraphqlReadLookups, clock = Date.now } = options;
  if (rebuildIfStale === (node !== undefined))
    throw new Error("give exactly one of --node N and --rebuild-if-stale");
  const coords = repoCoordinates(repo);
  let reading;
  let count = 0;
  const why = publishDashboard((published) => {
    const state = parseState(published(STATE_PATH), repo);
    if (reading === undefined) {
      const now = clock();
      const readAt = new Date(now).toISOString();
      if (rebuildIfStale && !fullReadIsDue(state, now)) {
        log(`everything was read at ${state?.fullReadAt}, less than ${FULL_READ_MAX_AGE_MS / 60000} minutes ago: nothing to do`);
        reading = "skip";
      } else if (node === undefined) {
        reading = readEverything(coords, readAt, read);
      } else {
        reading = readAround(coords, node, state ?? emptyState(repo), readAt, read);
      }
      if (reading !== "skip") {
        log(`read ${reading.full ? "everything" : `around #${node}`}: ${reading.issues.length} issues and ${reading.prs.length} pull requests`);
      }
    }
    if (reading === "skip")
      return;
    const next = applyReading(state ?? emptyState(repo), reading);
    const snapshot = snapshotOf(next);
    count = snapshot.issues.length;
    const data = renderData(snapshot, repo, runNumber, Date.parse(reading.readAt), next.fullReadAt);
    const message = runNumber === undefined ? `dashboard: between runs (${count} issues)` : `dashboard: after run ${runNumber} (${count} issues)`;
    return { files: filesOf(next, data), message };
  }, options.pause);
  if (!why)
    log(`wrote ${DASHBOARD_BRANCH} (${count} issues)`);
  return why;
}
function writeHumanComment(options) {
  const { repo, node, comment, clock = Date.now } = options;
  return publishDashboard((published) => {
    const state = parseState(published(STATE_PATH), repo);
    const next = state && applyHumanComment(state, node, comment);
    if (!next)
      return;
    const data = renderData(snapshotOf(next), repo, undefined, clock(), next.fullReadAt);
    return { files: filesOf(next, data), message: `dashboard: a comment on #${node}` };
  }, options.pause, { createBranch: false });
}
async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      repo: { type: "string" },
      "run-number": { type: "string" },
      node: { type: "string" },
      "comment-by": { type: "string" },
      "comment-at": { type: "string" },
      "rebuild-if-stale": { type: "boolean", default: false },
      stdout: { type: "boolean", default: false },
      json: { type: "boolean", default: false }
    }
  });
  const repo = values.repo ?? process.env.GITHUB_REPOSITORY ?? "";
  if (!repo)
    throw new Error("no --repo and no GITHUB_REPOSITORY: nowhere to read the issues from");
  const runNumber = values["run-number"];
  if (values.stdout) {
    const now = Date.now();
    const data = renderData(collectAll(repoCoordinates(repo)), repo, runNumber, now, new Date(now).toISOString());
    console.log(values.json ? dataFile(data) : renderDashboardPage(logo_default, data));
    return;
  }
  const node = values.node === undefined || values.node === "" ? undefined : Number(values.node);
  if (node !== undefined && !(Number.isInteger(node) && node > 0))
    throw new Error(`--node must be an issue number, got ${values.node}`);
  const { "comment-by": login, "comment-at": at } = values;
  const why = login && at && node !== undefined ? writeHumanComment({ repo, node, comment: { login, at } }) : writeDashboard({ repo, runNumber, node, rebuildIfStale: values["rebuild-if-stale"] });
  if (why) {
    console.log(`::warning::Issue tree dashboard not written: ${why}`);
    log(`not written: ${why}`);
  }
}
if (import.meta.main) {
  main().catch((error) => {
    console.log(`::warning::Issue tree dashboard not written: ${error instanceof Error ? error.message : String(error)}`);
  });
}
export {
  ISSUES_PAGE,
  MAX_REQUESTS,
  PRS_PAGE,
  RECENT,
  agentOf,
  boundedReader,
  checksOf,
  collectAll,
  commentersOf,
  issueDataOf,
  issuesForPr,
  lastHumanCommentOf,
  personOf,
  prDataOf,
  publishDashboard,
  readAround,
  readEverything,
  ref,
  repoCoordinates,
  writeDashboard,
  writeHumanComment
};
