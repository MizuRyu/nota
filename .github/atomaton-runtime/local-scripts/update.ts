#!/usr/bin/env bun
// @bun

// src/entrypoints/local/update.ts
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

// src/domain/work/closed-target.ts
function isMerged(target) {
  return target.known && target.kind === "pr" && target.state === "done";
}
var TRANSIENT_REJECTION = /HTTP (?:429|5[0-9][0-9])(?![0-9])|rate limit|abuse detection|timeout|timed out|connection reset|unexpected EOF|TLS handshake|context deadline exceeded/i;
function classifyDispatchRejection(error) {
  return TRANSIENT_REJECTION.test(error) ? "transient" : "permanent";
}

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
function ghWithStdin(stdin, ...args) {
  return runGh(args, undefined, stdin);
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
function runDispatch(argv) {
  countCall(argv);
  const result = run([...ghCommand(), ...argv]);
  explainRefusal({ code: result.code, text: result.stderr || result.stdout });
  return result;
}
function ghAs(token, ...args) {
  const env = { ...process.env, GH_TOKEN: token };
  if (!updateQuotaHooked) {
    updateQuotaHooked = true;
    process.on("exit", () => sampleRateLimit(env));
  }
  return runGh(args, env);
}
var updateQuotaHooked = false;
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
function ghReadAs(token, ...args) {
  refuseWriteInRead(args);
  return retryRead(`gh ${args.slice(0, 2).join(" ")}`, () => ghAs(token, ...args), looksTransient);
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
function gitRun(...args) {
  const { cmd, env } = workTreeGit(args);
  return run(cmd, env);
}
function retryGitRemoteRead(command, run) {
  return retryRead(`git ${command}`, run, (result) => looksTransient(result) || /(could not resolve host|failed to connect|couldn't connect|connection (refused|timed out)|returned error: (429|5[0-9][0-9])|early EOF|RPC failed|hung up unexpectedly|GnuTLS|SSL_ERROR|HTTP\/2 stream)/i.test(result.stderr));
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
function mustSucceed(result, what) {
  if (result.code !== 0)
    throw new Error(`could not ${what}: ${result.stderr || result.stdout}`);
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
function dispatchWorkflowAttempt(context, workflow, args = [], log = (m) => console.error(m)) {
  const argv = ["workflow", "run", workflow, ...args];
  const { code, stdout, stderr } = runDispatch(argv);
  if (code) {
    const error = stderr || stdout;
    log(`${context}: WARN failed to dispatch ${workflow}: ${error}`);
    return { ok: false, error };
  }
  log(`${context}: dispatched ${workflow}`);
  return { ok: true, error: "" };
}
var DISPATCH_RETRY_DELAY_MS = [1000, 2000];
function dispatchWorkflowRetrying(context, workflow, args, options = {}) {
  const log = options.log ?? ((message) => console.error(message));
  const attempts = DISPATCH_RETRY_DELAY_MS.length + 1;
  for (let attempt = 1;; attempt++) {
    const call = dispatchWorkflowAttempt(context, workflow, args, options.log);
    if (call.ok)
      return { started: true };
    const rejection = classifyDispatchRejection(call.error);
    options.onRefused?.({ attempt, rejection, error: call.error });
    const delay = DISPATCH_RETRY_DELAY_MS[attempt - 1];
    if (rejection === "permanent" || delay === undefined) {
      return { started: false, cause: call.error, attempts: attempt, rejection };
    }
    log(`${context}: the dispatch was refused transiently (attempt ${attempt} of ${attempts}), waiting ${delay}ms and trying again`);
    pause(delay);
  }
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

// src/adapters/runner/config.ts
import { readFileSync as readFileSync4 } from "fs";

// src/domain/delivery/path-patterns.ts
var NEGATION = "!";
function pathPatternNegates(pattern) {
  return pattern.startsWith(NEGATION);
}
function pathPatternTarget(pattern) {
  return pathPatternNegates(pattern) ? pattern.slice(NEGATION.length) : pattern;
}
function pathPatternListProblem(patterns) {
  if (patterns.length === 0 || !patterns.every(pathPatternNegates))
    return "";
  return "every pattern is an exclusion, so the list matches nothing. An exclusion takes " + "a file back out of a pattern before it in the same list, so name what it covers first.";
}
var GLOB_CHARACTERS = /[*?[\]{}]/;
function pathPatternProblem(pattern) {
  if (typeof pattern !== "string" || pattern.trim() === "") {
    return "a path pattern must be a non-empty string";
  }
  if (pattern !== pattern.trim()) {
    return `"${pattern}" has surrounding whitespace`;
  }
  if (pattern === NEGATION) {
    return `"${pattern}" is a bare "!", which negates no pattern. Write "!<pattern>" naming what to exclude.`;
  }
  if (pattern.startsWith(NEGATION + NEGATION)) {
    return `"${pattern}" starts with "!!". One "!" negates the pattern after it; ` + "a second one is not a form this matcher has, so this would match nothing.";
  }
  const target = pathPatternTarget(pattern);
  if (target !== target.trim()) {
    return `"${pattern}" has whitespace between the "!" and the pattern it negates`;
  }
  if (target.endsWith("/")) {
    return `"${pattern}" ends in a slash, so it would match nothing. ` + `Write "${pattern}**" for everything under it, or drop the slash to match that one path.`;
  }
  const body = target.endsWith("/**") ? target.slice(0, -3) : target;
  if (body === "") {
    return `"${pattern}" names no directory. Write the directory before the "/**".`;
  }
  const glob = GLOB_CHARACTERS.exec(body);
  if (glob) {
    return `"${pattern}" uses the glob character '${glob[0]}', which this matcher cannot honour, ` + 'so it would match nothing. Write a literal path, or a directory followed by "/**".';
  }
  return "";
}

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

// src/domain/delivery/declared-secrets.ts
var SECRET_SLOTS = 10;
var SECRET_SLOT_PREFIX = "ATOMATON_SECRET_";
var NAME_PATTERN = /^[A-Z][A-Z0-9_]*$/;
var RUN_CREDENTIALS = [
  "OPENAI_API_KEY",
  "OPENROUTER_API_KEY",
  "ORCAROUTER_API_KEY",
  "ANTHROPIC_API_KEY",
  "ATOMA_COPILOT_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTIGRAVITY_OAUTH_TOKEN_FILE",
  "ANTIGRAVITY_OAUTH_TOKEN_SESSION_FILE",
  "CODEX_API_KEY",
  "CODEX_AUTH_JSON",
  "GH_TOKEN"
];
var AGENT_ENV_NAMES = [
  "HOME",
  "PATH",
  "AGENT",
  "ATOMATON_UNTRUSTED_USER",
  "ATOMATON_UNTRUSTED_BUN_CACHE",
  MACHINERY_ROOT_VAR,
  "GITHUB_REPOSITORY",
  "GITHUB_SERVER_URL",
  "BRANCH",
  "NUMBER",
  "NOTIFY",
  "TYPE",
  "ATOMATON_RELOAD_COUNT",
  "ATOMATON_OPS_LOG",
  "ATOMATON_GH_CALLS_FILE",
  "ATOMATON_RUN_DIR",
  "ATOMATON_RUN_URL",
  "ATOMATON_DISPATCHED_BY",
  "ATOMATON_ASK_ID",
  "GITHUB_RUN_ID",
  "MCP_TOOL_TIMEOUT",
  "CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "BUN_INSTALL_CACHE_DIR",
  "npm_config_cache",
  "PIP_CACHE_DIR",
  "CARGO_HOME",
  "OPENAI_BASE_URL",
  "ATOMA_CLAUDE_BIN",
  "ATOMA_CLAUDE_ACP_BIN",
  "ATOMA_ANTIGRAVITY_BIN",
  "ATOMA_ANTIGRAVITY_EFFORT",
  "ATOMA_CODEX_BIN",
  "ATOMA_CODEX_ACP_BIN"
];
var RUN_STEP_NAMES = [
  "OPENROUTER_BASE_URL",
  "ORCAROUTER_BASE_URL",
  "ANTHROPIC_BASE_URL",
  "COPILOT_BASE_URL",
  "ATOMA_PROVIDER",
  "OPENAI_BASE_URL_IN",
  "ATOMA_CLAUDE_BIN_IN",
  "ATOMA_CLAUDE_ACP_BIN_IN",
  "ATOMA_ANTIGRAVITY_BIN_IN",
  "ATOMA_ANTIGRAVITY_EFFORT_IN",
  "ATOMA_CODEX_BIN_IN",
  "ATOMA_CODEX_ACP_BIN_IN"
];
var TOOL_SECRETS = {
  field: "tools.secrets",
  reserved: new Set([...RUN_CREDENTIALS, ...AGENT_ENV_NAMES, ...RUN_STEP_NAMES])
};
var JOB_ENV = ["ATOMATON_COMMANDS", "GH_TOKEN"];
var PR_TREE_VAR = "ATOMATON_PR_TREE";
var CHECK_JOB_RESERVED = new Set([...JOB_ENV, MACHINERY_ROOT_VAR, PR_TREE_VAR]);
var DEPLOY_JOB_RESERVED = new Set([...JOB_ENV, "ATOMATON_DEPLOY_TARGET"]);
function resolveDeclaredSecrets(raw, destination) {
  const { field, reserved } = destination;
  if (raw === undefined || raw === null)
    return { names: [], problems: [] };
  if (!Array.isArray(raw)) {
    return { names: [], problems: [`\`${field}\` must be an array of secret names.`] };
  }
  const problems = [];
  const names = [];
  const seen = new Set;
  for (const entry of raw) {
    if (typeof entry !== "string") {
      problems.push(`\`${field}\` entries must be strings; found ${JSON.stringify(entry)}.`);
      continue;
    }
    const name = entry.trim();
    if (!NAME_PATTERN.test(name)) {
      problems.push(`\`${field}\`: '${name}' is not a usable secret name. Expected uppercase letters, digits and underscores, starting with a letter \u2014 e.g. 'SLACK_TOKEN'.`);
      continue;
    }
    if (reserved.has(name)) {
      problems.push(`\`${field}\`: '${name}' is already part of the environment this workflow provides, so declaring it would replace that value rather than add a credential. Give the secret another name.`);
      continue;
    }
    if (name.startsWith(SECRET_SLOT_PREFIX)) {
      problems.push(`\`${field}\`: '${name}' collides with the slots this mechanism uses internally. Give the secret another name.`);
      continue;
    }
    if (seen.has(name)) {
      problems.push(`\`${field}\`: '${name}' is declared more than once.`);
      continue;
    }
    seen.add(name);
    names.push(name);
  }
  if (names.length > SECRET_SLOTS) {
    problems.push(`\`${field}\` declares ${names.length} secrets but a run carries at most ${SECRET_SLOTS}. Raising the cap needs a new release, since each slot is a line of generated workflow YAML.`);
  }
  return problems.length > 0 ? { names: [], problems } : { names, problems };
}

// src/domain/delivery/runner-label.ts
var DEFAULT_RUNNER = "ubuntu-latest";
function resolveRunsOn(configured) {
  if (configured === undefined || configured === null)
    return { labels: [DEFAULT_RUNNER], problems: [] };
  if (typeof configured === "string") {
    const label = configured.trim();
    if (label.startsWith("["))
      return resolveJsonRunsOn(label);
    if (!label)
      return { labels: [DEFAULT_RUNNER], problems: ["runs_on is empty; using " + DEFAULT_RUNNER] };
    return { labels: [label], problems: [] };
  }
  if (Array.isArray(configured)) {
    const labels = configured.filter((entry) => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean);
    const problems = [];
    if (labels.length !== configured.length) {
      problems.push("runs_on has entries that are not non-empty strings; those are ignored");
    }
    if (labels.length === 0) {
      return { labels: [DEFAULT_RUNNER], problems: [...problems, `runs_on names no usable label; using ${DEFAULT_RUNNER}`] };
    }
    return { labels, problems };
  }
  return { labels: [DEFAULT_RUNNER], problems: [`runs_on must be a string or a list of strings; using ${DEFAULT_RUNNER}`] };
}
function resolveJsonRunsOn(text) {
  const fallback = (problem) => ({ labels: [DEFAULT_RUNNER], problems: [`${problem}; using ${DEFAULT_RUNNER}`] });
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fallback("runs_on is not valid JSON");
  }
  if (!Array.isArray(parsed))
    return fallback("runs_on must be a JSON array of strings");
  if (parsed.length === 0)
    return fallback("runs_on is an empty list");
  if (!parsed.every((entry) => typeof entry === "string" && entry.trim())) {
    return fallback("runs_on has entries that are not non-empty strings");
  }
  return { labels: parsed.map((entry) => entry.trim()), problems: [] };
}

// src/domain/delivery/wave-plan.ts
var WAVE_SLOTS = [1, 2, 3, 4, 5];
var WAVE_LIMIT = WAVE_SLOTS.length;
var MAX_TIMEOUT_MINUTES = 360;
var DEFAULT_CHECK_TIMEOUT_MINUTES = 30;
var DEFAULT_DEPLOY_TIMEOUT_MINUTES = 60;
var WAVE_QUEUE_MINUTES = 15;
var WAIT_CEILING_MINUTES = 330;
function wavePlan(selected) {
  const waves = new Map;
  for (const entry of selected) {
    const wave = waves.get(entry.wave);
    if (wave === undefined)
      waves.set(entry.wave, [entry]);
    else
      wave.push(entry);
  }
  return [...waves.keys()].sort((a, b) => a - b).map((wave) => waves.get(wave));
}
function waveMinutes(waves) {
  let total = 0;
  for (const wave of waves) {
    let longest = 0;
    for (const entry of wave)
      longest = Math.max(longest, entry.timeoutMinutes);
    total += longest;
  }
  return total;
}
function planMinutes(waves) {
  return waveMinutes(waves) + WAVE_QUEUE_MINUTES * Math.max(waves.length, 1);
}
var DEFAULT_CHECK_WAIT_MINUTES = DEFAULT_CHECK_TIMEOUT_MINUTES + WAVE_QUEUE_MINUTES;
function waitProblem(entries) {
  const waves = wavePlan(entries);
  const work = waveMinutes(waves);
  const total = planMinutes(waves);
  if (total <= WAIT_CEILING_MINUTES)
    return "";
  return `the entries add up to ${work} minute(s) of ` + `\`timeout_minutes\` one wave after another, plus ${WAVE_QUEUE_MINUTES} minute(s) of ` + `queue for each of the ${Math.max(waves.length, 1)} wave(s), and a job waiting on ` + `them cannot last longer than ${WAIT_CEILING_MINUTES}: GitHub stops a job at six ` + `hours, so a wait past that is killed with no answer written and the run reports a ` + `failure that no entry caused. Lower the timeouts, or move some entries into the ` + `same wave so they run at the same time.`;
}
function waveGapProblem(waves) {
  const used = [...new Set(waves)].sort((a, b) => a - b);
  const missing = WAVE_SLOTS.slice(0, used.length).filter((wave) => !used.includes(wave));
  if (missing.length === 0)
    return "";
  return `declares wave ${used.join(", wave ")} \u2014 wave ${missing.join(", ")} ` + `has no entry. Waves number from 1 with no gaps, because each one runs after the one ` + `before it, so a missing wave is a wait that nothing fills.`;
}

// src/domain/delivery/declared-jobs.ts
var NAME_PATTERN2 = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var DECLARED_JOB_KEYS = [
  "name",
  "runs_on",
  "commands",
  "secrets",
  "wave",
  "timeout_minutes"
];
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function resolveDeclaredJobs(raw, rules) {
  if (raw === undefined || raw === null)
    return { jobs: [], problems: [] };
  if (!Array.isArray(raw))
    return { jobs: [], problems: [`\`${rules.where}\` must be an array.`] };
  const problems = [];
  const jobs = [];
  const seen = new Set;
  const allowed = new Set(rules.keys ?? [...DECLARED_JOB_KEYS, ...rules.extra?.keys ?? []]);
  raw.forEach((entry, index) => {
    const where = `\`${rules.where}[${index}]\``;
    if (!isRecord(entry)) {
      problems.push(`${where} must be an object.`);
      return;
    }
    const unknown = Object.keys(entry).filter((key) => !allowed.has(key));
    if (unknown.length > 0) {
      problems.push(`${where}: unknown key(s) ${unknown.map((k) => `\`${k}\``).join(", ")}.`);
      return;
    }
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!NAME_PATTERN2.test(name)) {
      problems.push(`${where}: \`name\` must be lowercase letters, digits and hyphens \u2014 e.g. 'cloud-names'.`);
      return;
    }
    if (seen.has(name)) {
      problems.push(`${where}: '${name}' is declared more than once.`);
      return;
    }
    const commandsRaw = entry.commands ?? [];
    if (!Array.isArray(commandsRaw) || commandsRaw.some((c) => typeof c !== "string" || c.trim() === "")) {
      problems.push(`${where}: \`commands\` must be an array of non-empty shell commands.`);
      return;
    }
    const commands = commandsRaw.map((c) => c.trim());
    if (commands.length === 0) {
      problems.push(`${where}: \`commands\` is empty, so this job would do nothing and report success.`);
      return;
    }
    const secrets = readSecrets(entry.secrets, rules.secrets, `${rules.where}[${index}]`, where, problems);
    if (secrets === null)
      return;
    const extra = rules.extra ? rules.extra.read(entry, where, problems) : {};
    if (extra === null)
      return;
    const wave = readWhole(entry.wave, { key: "wave", fallback: 1, min: 1, max: WAVE_LIMIT }, where, problems);
    if (wave === null)
      return;
    const timeoutMinutes = readWhole(entry.timeout_minutes, { key: "timeout_minutes", fallback: rules.defaultTimeoutMinutes, min: 1, max: MAX_TIMEOUT_MINUTES }, where, problems);
    if (timeoutMinutes === null)
      return;
    const runner = resolveRunsOn(entry.runs_on ?? rules.defaultRunner);
    for (const problem of runner.problems)
      problems.push(`${where}: ${problem}`);
    seen.add(name);
    jobs.push({ name, runsOn: runner.labels, commands, secrets, wave, timeoutMinutes, ...extra });
  });
  if (jobs.length > 0) {
    const gap = waveGapProblem(jobs.map((job) => job.wave));
    if (gap !== "")
      problems.push(`${rules.where} ${gap}`);
    const wait = rules.waitedFor ? waitProblem(jobs) : "";
    if (wait !== "")
      problems.push(`${rules.where}: ${wait}`);
  }
  return { jobs, problems };
}
function readWhole(raw, bounds, where, problems) {
  if (raw === undefined || raw === null)
    return bounds.fallback;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < bounds.min || raw > bounds.max) {
    problems.push(`${where}: \`${bounds.key}\` must be a whole number from ${bounds.min} to ${bounds.max}.`);
    return null;
  }
  return raw;
}
function readSecrets(raw, reserved, path, where, problems) {
  if (raw === undefined || raw === null)
    return [];
  const { names, problems: found } = resolveDeclaredSecrets(raw, {
    field: `${path}.secrets`,
    reserved
  });
  problems.push(...found);
  return found.length > 0 ? null : names;
}

// src/domain/delivery/environment-extras.ts
var NAME_PATTERN3 = /^[a-z0-9]+(-[a-z0-9]+)*$/;
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readStrings(raw) {
  if (raw === undefined || raw === null)
    return [];
  if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string" || item.trim() === ""))
    return null;
  return raw.map((item) => item.trim());
}
function resolveExtras(raw) {
  const extras = {};
  const problems = [];
  if (raw === undefined || raw === null)
    return { extras, problems };
  if (!isRecord2(raw))
    return { extras, problems: ["`environment.extras` must be a map of name to {commands, cache}."] };
  for (const [name, entry] of Object.entries(raw)) {
    const where = `\`environment.extras.${name}\``;
    if (!NAME_PATTERN3.test(name)) {
      problems.push(`${where}: the name must be lowercase letters, digits and hyphens \u2014 e.g. 'android'.`);
      continue;
    }
    if (!isRecord2(entry)) {
      problems.push(`${where} must be an object with \`commands\` and optionally \`cache\`.`);
      continue;
    }
    const unknown = Object.keys(entry).filter((key) => key !== "commands" && key !== "cache");
    if (unknown.length > 0) {
      problems.push(`${where}: unknown key(s) ${unknown.map((k) => `\`${k}\``).join(", ")}.`);
      continue;
    }
    const commands = readStrings(entry.commands);
    const cache = readStrings(entry.cache);
    if (commands === null)
      problems.push(`${where}: \`commands\` must be an array of non-empty shell commands.`);
    else if (commands.length === 0)
      problems.push(`${where}: \`commands\` is empty, so this extra would add nothing.`);
    if (cache === null)
      problems.push(`${where}: \`cache\` must be an array of non-empty paths.`);
    if (commands === null || commands.length === 0 || cache === null)
      continue;
    extras[name] = { commands, cache };
  }
  return { extras, problems };
}
function resolveExtrasNames(raw, where, problems) {
  if (raw === undefined || raw === null)
    return [];
  const names = readStrings(raw);
  if (names === null) {
    problems.push(`${where}: \`extras\` must be an array of extras names.`);
    return null;
  }
  return [...new Set(names)];
}

// src/domain/delivery/check-jobs.ts
var CHECKS = {
  where: "checks.jobs",
  secrets: CHECK_JOB_RESERVED,
  defaultTimeoutMinutes: DEFAULT_CHECK_TIMEOUT_MINUTES,
  waitedFor: true,
  extra: {
    keys: ["extras"],
    read: (entry, where, problems) => {
      const extras = resolveExtrasNames(entry.extras, where, problems);
      return extras === null ? null : { extras };
    }
  }
};
function resolveChecks(section, keys, defaultRunner) {
  const container = typeof section === "object" && section !== null ? section : {};
  return resolveDeclaredJobs(container.jobs, { ...CHECKS, keys, defaultRunner });
}
var NO_CHECKS = "This check verified nothing: `checks.jobs` in .github/atomaton/config.yaml is empty, " + "so a pull request satisfying it has not been tested. Add the commands that check this project, " + "or point `checks.your_workflow` at a workflow of your own.";

// src/domain/work/label-names.ts
var DEFAULT_LABELS = {
  in_progress: "atomaton/in-progress",
  waiting_for_person: "atomaton/waiting-for-person",
  waiting_for_retry: "atomaton/waiting-for-retry",
  sub_issue: "atomaton/sub-issue",
  launched: "atomaton/launched"
};

// src/domain/work/agent-name.ts
var AGENT_NAME_PATTERN = "[a-z][a-z0-9-]*";
var AGENT_NAME_RE = new RegExp(`^${AGENT_NAME_PATTERN}$`);

// src/domain/work/filed-issue.ts
var AGENT_ISSUE_OFF = "off";

// src/domain/delivery/merge-gates.ts
var CONDITION_KEYS = [
  "files_added",
  "files_removed",
  "files_modified",
  "files_changed",
  "labels",
  "title_matches"
];
var GATE_KEYS = ["reason", "when"];
function quotedList(keys) {
  const quoted = keys.map((key) => `\`${key}\``);
  return quoted.length === 2 ? quoted.join(" and ") : quoted.join(", ");
}
function isRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readPatterns(raw, where, problems) {
  if (raw === undefined)
    return [];
  if (!Array.isArray(raw)) {
    problems.push(`${where} must be an array of path patterns.`);
    return [];
  }
  if (raw.length === 0) {
    problems.push(`${where} is empty, so it constrains nothing; remove the key instead.`);
    return [];
  }
  const patterns = [];
  for (const entry of raw) {
    if (typeof entry !== "string") {
      problems.push(`${where}: every pattern must be a string; found ${JSON.stringify(entry)}.`);
      continue;
    }
    const problem = pathPatternProblem(entry);
    if (problem) {
      problems.push(`${where}: ${problem}`);
      continue;
    }
    patterns.push(entry.trim());
  }
  const listProblem = pathPatternListProblem(patterns);
  if (listProblem) {
    problems.push(`${where}: ${listProblem}`);
    return [];
  }
  return patterns;
}
function readLabels(raw, where, problems) {
  if (raw === undefined)
    return [];
  if (!Array.isArray(raw) || raw.some((label) => typeof label !== "string" || label.trim() === "")) {
    problems.push(`${where} must be an array of non-empty label names.`);
    return [];
  }
  if (raw.length === 0) {
    problems.push(`${where} is empty, so it constrains nothing; remove the key instead.`);
    return [];
  }
  return raw.map((label) => label.trim());
}
function readTitleMatches(raw, where, problems) {
  if (raw === undefined)
    return "";
  if (typeof raw !== "string" || raw.trim() === "") {
    problems.push(`${where} must be a non-empty regular expression.`);
    return "";
  }
  try {
    new RegExp(raw, "i");
  } catch (error) {
    problems.push(`${where} is not a valid regular expression: ${error.message}`);
    return "";
  }
  return raw;
}
function constrainsAnything(when) {
  return when.filesAdded.length > 0 || when.filesRemoved.length > 0 || when.filesModified.length > 0 || when.filesChanged.length > 0 || when.labels.length > 0 || when.titleMatches !== "";
}
function resolveMergeGates(raw, keys) {
  const gateKeys = keys?.gate ?? GATE_KEYS;
  const conditionKeys = keys?.when ?? CONDITION_KEYS;
  if (raw === undefined || raw === null)
    return { gates: [], problems: [] };
  if (!Array.isArray(raw)) {
    return { gates: [], problems: ["`merge.gates` must be an array of gate objects."] };
  }
  const problems = [];
  const gates = [];
  raw.forEach((entry, index) => {
    const where = `\`merge.gates[${index}]\``;
    if (!isRecord3(entry)) {
      problems.push(`${where} must be an object with ${quotedList(gateKeys)}.`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!gateKeys.includes(key)) {
        problems.push(`${where}: unknown key \`${key}\`; a gate has ${quotedList(gateKeys)}.`);
      }
    }
    const reason = typeof entry.reason === "string" ? entry.reason.trim() : "";
    if (reason === "") {
      problems.push(`${where}: \`reason\` must say why a person should merge this, in their words.`);
    }
    if (!isRecord3(entry.when)) {
      problems.push(`${where}: \`when\` must be an object naming at least one condition ` + `(${conditionKeys.join(", ")}).`);
      return;
    }
    const declared = entry.when;
    for (const key of Object.keys(declared)) {
      if (!conditionKeys.includes(key)) {
        problems.push(`${where}: unknown condition \`${key}\`. A misspelled condition matches nothing, which ` + `looks exactly like a gate nobody needed -- so it is an error rather than a no-op. ` + `Known conditions: ${conditionKeys.join(", ")}.`);
      }
    }
    const when = {
      filesAdded: readPatterns(declared.files_added, `${where}.when.files_added`, problems),
      filesRemoved: readPatterns(declared.files_removed, `${where}.when.files_removed`, problems),
      filesModified: readPatterns(declared.files_modified, `${where}.when.files_modified`, problems),
      filesChanged: readPatterns(declared.files_changed, `${where}.when.files_changed`, problems),
      labels: readLabels(declared.labels, `${where}.when.labels`, problems),
      titleMatches: readTitleMatches(declared.title_matches, `${where}.when.title_matches`, problems)
    };
    if (!constrainsAnything(when)) {
      problems.push(`${where}: \`when\` names no usable condition, so this gate would stop every merge. ` + `Set \`merge.policy\` to "manual" if that is the intent.`);
      return;
    }
    gates.push({ reason, when });
  });
  return problems.length > 0 ? { gates: [], problems } : { gates, problems };
}

// src/domain/delivery/deploy-jobs.ts
function refPatternProblem(pattern) {
  const body = pattern.endsWith("*") ? pattern.slice(0, -1) : pattern;
  if (body.includes("*")) {
    return `"${pattern}" uses a '*' somewhere other than the end, which this matcher cannot honour, ` + 'so it would match nothing. Write a literal ref, or a prefix followed by "*" \u2014 e.g. "v*".';
  }
  if (/[?[\]{}]/.test(body)) {
    return `"${pattern}" uses a glob character this matcher cannot honour, so it would match nothing. ` + 'Write a literal ref, or a prefix followed by "*".';
  }
  return "";
}
function readPatterns2(raw, key, required, where, problems) {
  const list = raw ?? [];
  if (!Array.isArray(list) || list.some((p) => typeof p !== "string" || p.trim() === "")) {
    problems.push(`${where}: \`${key}\` must be an array of non-empty patterns.`);
    return null;
  }
  const patterns = list.map((p) => p.trim());
  const bad = patterns.map(refPatternProblem).find((problem) => problem !== "");
  if (bad) {
    problems.push(`${where}: ${bad}`);
    return null;
  }
  if (required && patterns.length === 0) {
    problems.push(`${where}: \`${key}\` needs at least one pattern \u2014 e.g. ["v*"].`);
    return null;
  }
  return patterns;
}
function refsFrom(keys) {
  const owned = [...keys.tags ? ["tags"] : [], ...keys.branches ? ["branches"] : []];
  return {
    keys: owned,
    read: (entry, where, problems) => {
      const tags = keys.tags ? readPatterns2(entry.tags, "tags", true, where, problems) : [];
      const branches = keys.branches ? readPatterns2(entry.branches, "branches", false, where, problems) : [];
      return tags === null || branches === null ? null : { tags, branches };
    }
  };
}
var DEPLOY_ARMS = {
  merge: {
    key: "on_merge",
    rules: {
      where: "deploy.on_merge",
      secrets: DEPLOY_JOB_RESERVED,
      defaultTimeoutMinutes: DEFAULT_DEPLOY_TIMEOUT_MINUTES,
      extra: refsFrom({ branches: true })
    }
  },
  tag: {
    key: "on_tag",
    rules: {
      where: "deploy.on_tag",
      secrets: DEPLOY_JOB_RESERVED,
      defaultTimeoutMinutes: DEFAULT_DEPLOY_TIMEOUT_MINUTES,
      extra: refsFrom({ branches: true, tags: true })
    }
  },
  demand: {
    key: "on_demand",
    rules: {
      where: "deploy.on_demand",
      secrets: DEPLOY_JOB_RESERVED,
      defaultTimeoutMinutes: DEFAULT_DEPLOY_TIMEOUT_MINUTES,
      extra: { keys: [], read: () => ({ branches: [], tags: [] }) }
    }
  }
};
var TRIGGERS = Object.keys(DEPLOY_ARMS);
function isRecord4(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function resolveDeployJobs(deploy, keys, defaultRunner) {
  const section = isRecord4(deploy) ? deploy : {};
  const problems = [];
  const jobs = [];
  const seen = new Set;
  for (const trigger of TRIGGERS) {
    const arm = DEPLOY_ARMS[trigger];
    const resolved = resolveDeclaredJobs(section[arm.key], { ...arm.rules, keys: keys?.[arm.key], defaultRunner });
    problems.push(...resolved.problems);
    for (const job of resolved.jobs) {
      if (seen.has(job.name)) {
        problems.push(`\`${arm.key}\`: '${job.name}' is already declared in another \`deploy\` list.`);
        continue;
      }
      seen.add(job.name);
      jobs.push({ ...job, trigger });
    }
  }
  return problems.length > 0 ? { jobs: [], problems } : { jobs, problems };
}

// src/domain/delivery/declared-config.ts
var NEW_RELEASE_MODES = ["issue", "pr"];
var NEW_RELEASE_SCOPES = ["all", "marked"];
var MERGE_POLICIES = ["auto", "manual"];
var PATROL_MODES = ["on", "off"];
var CHAIN_LABELS = Object.keys(DEFAULT_LABELS);
function isRecord5(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function sectionFrom(value) {
  if (value === null)
    return null;
  if (!isRecord5(value))
    return;
  const section = {};
  for (const [name, child] of Object.entries(value)) {
    if (name === "children") {
      if (!isRecord5(child))
        return;
      const children = {};
      for (const [key, node] of Object.entries(child)) {
        const parsed = sectionFrom(node);
        if (parsed === undefined)
          return;
        children[key] = parsed;
      }
      section.children = children;
    } else if (name === "anyName") {
      const parsed = sectionFrom(child);
      if (parsed === undefined)
        return;
      section.anyName = parsed;
    } else {
      return;
    }
  }
  return section.children === undefined && section.anyName === undefined ? undefined : section;
}
function strings(value) {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : null;
}
function readConfigDeclaration(value) {
  if (!isRecord5(value))
    return null;
  const { version, schema, values, requiredAgents, alternatives, entryKeys } = value;
  if (version !== undefined && (typeof version !== "string" || version.trim() === ""))
    return null;
  const tree = sectionFrom(schema);
  if (tree === undefined || tree === null)
    return null;
  if (!Array.isArray(values))
    return null;
  const valueRules = [];
  for (const rule of values) {
    if (!isRecord5(rule))
      return null;
    const allowed = strings(rule.values);
    if (typeof rule.path !== "string" || typeof rule.noun !== "string" || allowed === null)
      return null;
    valueRules.push({ path: rule.path, values: allowed, noun: rule.noun });
  }
  if (!Array.isArray(requiredAgents))
    return null;
  const required = [];
  for (const entry of requiredAgents) {
    if (!isRecord5(entry) || typeof entry.key !== "string")
      return null;
    if (entry.also !== undefined && typeof entry.also !== "string")
      return null;
    required.push(entry.also === undefined ? { key: entry.key } : { key: entry.key, also: entry.also });
  }
  if (!Array.isArray(alternatives))
    return null;
  const sections = [];
  for (const entry of alternatives) {
    if (!isRecord5(entry) || typeof entry.section !== "string")
      return null;
    const lists = strings(entry.lists);
    if (lists === null)
      return null;
    sections.push({ section: entry.section, lists });
  }
  if (!isRecord5(entryKeys))
    return null;
  const checks = strings(entryKeys.checks);
  if (checks === null || !isRecord5(entryKeys.deploy) || !isRecord5(entryKeys.gates))
    return null;
  const deploy = {};
  for (const [key, list] of Object.entries(entryKeys.deploy)) {
    const keys = strings(list);
    if (keys === null)
      return null;
    deploy[key] = keys;
  }
  const gate = strings(entryKeys.gates.gate);
  const when = strings(entryKeys.gates.when);
  if (gate === null || when === null)
    return null;
  return {
    ...version === undefined ? {} : { version },
    schema: tree,
    values: valueRules,
    requiredAgents: required,
    alternatives: sections,
    entryKeys: { checks, deploy, gates: { gate, when } }
  };
}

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
var PR_ENTRY_WORKFLOW = "atomaton-pr-entry.yml";

// src/domain/delivery/deliverable-integrity.ts
var REQUIRED_AGENT_KEYS = [
  { key: "on_config_finding" },
  { key: "on_agent_issue", also: AGENT_ISSUE_OFF }
];
var CONFIG_SCHEMA = {
  children: {
    base_branch: null,
    environment: { children: { system_commands: null, setup_commands: null, extras: null, max_reloads: null } },
    checks: {
      children: {
        jobs: null,
        your_workflow: null
      }
    },
    deploy: {
      children: {
        on_merge: null,
        on_tag: null,
        on_demand: null,
        your_workflow: null
      }
    },
    merge: { children: { policy: null, governed_paths: null, gates: null } },
    update: { children: { on_new_release: null, detection_scope: null } },
    chain: {
      children: {
        labels: { children: Object.fromEntries(CHAIN_LABELS.map((name) => [name, null])), anyName: null }
      }
    },
    patrol: { children: { mode: null } },
    api_quota: { children: { defer_below: null } },
    agents: { children: { on_config_finding: null, on_agent_issue: null } },
    tools: {
      children: {
        secrets: null,
        watch: { anyName: null },
        servers: { anyName: { anyName: null } },
        packages: { children: { npm: null, bun: null, pip: null } }
      }
    }
  }
};
var RETIRED_CONFIG_KEYS = ["chain.after_runs_without_change"];
function publishedSchema() {
  const schema = structuredClone(CONFIG_SCHEMA);
  for (const path of RETIRED_CONFIG_KEYS) {
    const names = path.split(".");
    const leaf = names.pop();
    let section = schema;
    for (const name of names)
      section = section.children[name];
    section.children[leaf] = null;
  }
  return schema;
}
function configWarnings(config) {
  return RETIRED_CONFIG_KEYS.filter((path) => isRecord6(config) && valueAt(config, path) !== undefined).map((path) => `\`${path}\` in config.yaml is a setting Atomaton no longer reads. The line can be deleted.`);
}
function isRecord6(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function valueList(values) {
  const quoted = values.map((name) => `\`${name}\``);
  return quoted.length === 2 ? quoted.join(" or ") : quoted.join(", ");
}
function valueAt(config, path) {
  let node = config;
  for (const name of path.split(".")) {
    if (!isRecord6(node))
      return;
    node = node[name];
  }
  return node;
}
function unknownKeys(value, section, prefix) {
  if (!isRecord6(value))
    return [];
  const unknown = [];
  for (const [name, child] of Object.entries(value)) {
    const path = `${prefix}${name}`;
    const declared = section.children?.[name];
    if (declared !== undefined) {
      if (declared)
        unknown.push(...unknownKeys(child, declared, `${path}.`));
      continue;
    }
    if (section.anyName !== undefined) {
      if (section.anyName)
        unknown.push(...unknownKeys(child, section.anyName, `${path}.`));
      continue;
    }
    unknown.push(path);
  }
  return unknown;
}
function jobKeys(rules) {
  return [...DECLARED_JOB_KEYS, ...rules.extra?.keys ?? []];
}
function alternativeSections(schema) {
  const sections = [];
  for (const [section, level] of Object.entries(schema.children ?? {})) {
    const children = Object.keys(level?.children ?? {});
    if (!children.includes("your_workflow"))
      continue;
    sections.push({ section, lists: children.filter((key) => key !== "your_workflow") });
  }
  return sections;
}
function configDeclaration(version) {
  const values = [
    { path: "update.on_new_release", values: NEW_RELEASE_MODES, noun: "mode" },
    { path: "update.detection_scope", values: NEW_RELEASE_SCOPES, noun: "scope" },
    { path: "merge.policy", values: MERGE_POLICIES, noun: "policy" },
    { path: "patrol.mode", values: PATROL_MODES, noun: "mode" }
  ];
  return {
    ...version === undefined ? {} : { version },
    schema: publishedSchema(),
    values,
    requiredAgents: REQUIRED_AGENT_KEYS,
    alternatives: alternativeSections(CONFIG_SCHEMA),
    entryKeys: {
      checks: jobKeys(CHECKS),
      deploy: Object.fromEntries(Object.values(DEPLOY_ARMS).map((arm) => [arm.key, jobKeys(arm.rules)])),
      gates: { gate: GATE_KEYS, when: CONDITION_KEYS }
    }
  };
}
var DEPLOYED_CONFIG_DECLARATION = configDeclaration();
function configProblems(facts) {
  const problems = [];
  const declaration = facts.declaration ?? DEPLOYED_CONFIG_DECLARATION;
  const { config, agentNames, workflowFiles } = facts;
  if (!isRecord6(config)) {
    return ["`config.yaml` must be a YAML mapping."];
  }
  for (const key of unknownKeys(config, declaration.schema, "").sort()) {
    problems.push(`\`${key}\` in config.yaml is not a setting Atomaton reads. Check the spelling.`);
  }
  for (const { section, lists } of declaration.alternatives) {
    const value = config[section];
    if (!isRecord6(value) || value.your_workflow === undefined)
      continue;
    const declared = lists.filter((list) => value[list] !== undefined);
    if (declared.length === 0)
      continue;
    const named = declared.map((list) => `\`${list}\``).join(" and ");
    problems.push(`\`${section}\` sets ${named} and \`your_workflow\`. They are alternatives: \`your_workflow\` ` + `dispatches a workflow of your own and nothing reads ${named}. Remove whichever you did not mean.`);
  }
  const merge = isRecord6(config.merge) ? config.merge : {};
  problems.push(...resolveMergeGates(merge.gates, declaration.entryKeys.gates).problems);
  problems.push(...resolveDeployJobs(config.deploy, declaration.entryKeys.deploy).problems);
  const checks = resolveChecks(config.checks, declaration.entryKeys.checks);
  problems.push(...checks.problems);
  const environment = isRecord6(config.environment) ? config.environment : {};
  const declaredExtras = resolveExtras(environment.extras);
  problems.push(...declaredExtras.problems);
  for (const job of checks.jobs) {
    for (const name of job.extras ?? []) {
      if (!Object.hasOwn(declaredExtras.extras, name)) {
        problems.push(`\`checks.jobs\` entry '${job.name}' names extra '${name}', which \`environment.extras\` does not declare.`);
      }
    }
  }
  const tools = isRecord6(config.tools) ? config.tools : {};
  problems.push(...resolveDeclaredSecrets(tools.secrets, TOOL_SECRETS).problems);
  if (agentNames.length === 0) {
    problems.push("No agent definitions were found. `.github/atomaton/agent-definitions/*.md` is empty or missing.");
  }
  const agents = isRecord6(config.agents) ? config.agents : {};
  for (const { key, also } of declaration.requiredAgents) {
    const value = agents[key];
    if (typeof value !== "string" || value.trim() === "") {
      problems.push(`\`agents.${key}\` is required in config.yaml. It names the agent a workflow starts when no ` + `issue or pull request can name one, so there is nothing to fall back to.` + (also === undefined ? "" : ` Set it to \`${also}\` to start nobody.`));
      continue;
    }
    const name = value.trim();
    if (also !== undefined && name === also)
      continue;
    if (agentNames.length > 0 && !agentNames.includes(name)) {
      problems.push(`\`agents.${key}\` names '${name}', which has no agent-definitions/${name}.md.` + (also === undefined ? "" : ` Write \`${also}\` to start nobody.`));
    }
  }
  for (const rule of declaration.values) {
    const value = valueAt(config, rule.path);
    if (value === undefined)
      continue;
    if (rule.values.includes(value))
      continue;
    problems.push(`\`${rule.path}\` is '${String(value)}', which is not a ${rule.noun}. ` + `Set ${valueList(rule.values)} (the first is the default).`);
  }
  if (workflowFiles.length > 0) {
    const present = new Set(workflowFiles);
    for (const [section, fallback] of [
      ["checks", DEFAULT_CI_WORKFLOW],
      ["deploy", DEFAULT_CD_WORKFLOW]
    ]) {
      const named = isRecord6(config[section]) ? config[section].your_workflow : undefined;
      const configured = typeof named === "string" ? named.trim() : "";
      const effective = configured || fallback;
      if (!present.has(effective)) {
        problems.push(`\`${section}.your_workflow\` resolves to '${effective}', which is not a file in .github/workflows/. ` + (configured ? "Check the name." : "The shipped default is missing from this repository."));
      }
    }
  }
  const chain = isRecord6(config.chain) ? config.chain : {};
  if (isRecord6(chain.labels)) {
    for (const [key, value] of Object.entries(chain.labels)) {
      if (typeof value !== "string" || value.trim() === "") {
        problems.push(`\`chain.labels.${key}\` must be a non-empty label name.`);
      }
    }
  }
  return problems;
}

// src/adapters/runner/deliverable-facts.ts
import { existsSync as existsSync3, readdirSync, statSync as statSync2 } from "fs";
function entriesIn(dir, cannot) {
  if (!existsSync3(dir))
    return [];
  if (!statSync2(dir).isDirectory()) {
    throw new Error(`\`${dir}\` exists but is not a directory, so ${cannot}`);
  }
  return readdirSync(dir);
}
function agentNamesIn(agentDir) {
  return entriesIn(agentDir, "agent definitions cannot be read").filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -".md".length)).sort();
}
function workflowFilesIn(workflowDir) {
  return entriesIn(workflowDir, "workflow files cannot be listed").filter((file) => file.endsWith(".yml") || file.endsWith(".yaml")).sort();
}

// src/adapters/runner/machinery.ts
function machineryRoot() {
  return process.env[MACHINERY_ROOT_VAR]?.trim() || undefined;
}
function machineryPath(relative) {
  const root = machineryRoot();
  return root ? `${root}/${relative}` : relative;
}

// src/adapters/runner/config.ts
function configPath() {
  return machineryPath(CONFIG_FILE);
}
var WORKFLOWS_DIR = ".github/workflows";
function parseConfig(text) {
  return Bun.YAML.parse(text);
}
function readConfigFile(path) {
  let text;
  try {
    text = readFileSync4(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT")
      return { status: "missing", path };
    return { status: "broken", path, reason: error.message };
  }
  return readConfigText(text, path);
}
function readConfigText(text, path) {
  try {
    return { status: "read", path, config: parseConfig(text) };
  } catch (error) {
    return { status: "broken", path, reason: error.message };
  }
}

class ConfigMissing extends Error {
  constructor(path) {
    super(`${path} is not there, so there is no configuration to read`);
  }
}
var loaded;
var found;
function loadConfig() {
  if (loaded)
    return loaded.config;
  const read = readConfigFile(configPath());
  if (read.status === "missing")
    throw new ConfigMissing(read.path);
  if (read.status === "broken")
    throw new Error(`${read.path}: ${read.reason}`);
  const config = isRecord6(read.config) ? read.config : {};
  const problems = configProblems({
    config: read.config,
    agentNames: agentNamesIn(machineryPath(AGENT_DEFINITIONS_DIR)),
    workflowFiles: workflowFilesIn(machineryPath(WORKFLOWS_DIR))
  });
  for (const line of [...problems, ...configWarnings(read.config)])
    console.error(`::warning::${read.path}: ${line}`);
  found = problems;
  loaded = { config };
  return config;
}
function getBaseBranch(fallback = "") {
  try {
    return loadConfig().base_branch?.trim() || fallback;
  } catch (error) {
    if (error instanceof ConfigMissing)
      return fallback;
    throw error;
  }
}

// src/adapters/github/branch-reads.ts
function log(message) {
  console.error(`[atomaton-branch-reads] ${message}`);
}
function defaultBranchFrom(lsRemoteSymref) {
  return /^ref:\s+refs\/heads\/([^\s]+)\s+HEAD$/m.exec(lsRemoteSymref)?.[1];
}
function readRemoteDefaultBranch() {
  const symref = gitLsRemote("--symref", "HEAD");
  if (symref.code !== 0) {
    const why = `could not read origin, so its default branch is unknown: ${symref.stderr || symref.stdout}`;
    log(`WARN ${why}`);
    return { known: false, why };
  }
  const branch = defaultBranchFrom(symref.stdout);
  if (!branch) {
    const why = "origin named no default branch (its HEAD is not a symbolic ref)";
    log(`WARN ${why}`);
    return { known: false, why };
  }
  return { known: true, branch };
}
function baseBranch() {
  const configured = getBaseBranch().trim();
  if (configured)
    return { known: true, branch: configured };
  return readRemoteDefaultBranch();
}

// src/adapters/github/update-token.ts
function updateTokenFromGhLogin(gh) {
  const result = gh("auth", "token");
  if (result.code !== 0)
    return null;
  const secret = result.stdout.trim();
  return secret === "" ? null : secret;
}

// src/domain/work/request.ts
function requestOf(entries) {
  const notAccepted = new Set(entries.map((entry) => entry.frozenCommand));
  let index = -1;
  for (let i = entries.length - 1;i >= 0; i--) {
    if (makesRequest(entries[i]) && !notAccepted.has(entries[i].id)) {
      index = i;
      break;
    }
  }
  if (index < 0)
    return;
  const entry = entries[index];
  const { command } = entry;
  const ended = entry.ended;
  const to = command !== undefined ? "agent" : ended.to;
  const addressee = command ?? entry.next;
  let state = "waiting";
  for (const later of entries.slice(index + 1)) {
    const next = stateAfter(later, entry.id, ended?.answers ?? 0);
    if (next !== undefined)
      state = next;
  }
  return {
    to,
    ...to === "agent" && addressee !== undefined ? { addressee } : {},
    ...to === "agent" && command === undefined && entry.nextOnRed !== undefined ? { onRed: entry.nextOnRed } : {},
    when: ended?.checksSha === undefined ? { kind: "none" } : { kind: "checks", sha: ended.checksSha },
    state,
    ...command === undefined ? {} : { command: true },
    ...entry.agent === undefined ? {} : { sender: entry.agent },
    ask: entry.id
  };
}
function makesRequest(entry) {
  return entry.command !== undefined || entry.ended?.to !== undefined;
}
function stateAfter(entry, ask, answered) {
  if (entry.dispatchedFor === ask || entry.tookAsk === ask)
    return "handed-over";
  if (entry.wrappedAsk === ask)
    return "returned";
  const released = entry.ended?.answers;
  if (["done", "launched", "waiting"].includes(entry.ended?.verb ?? "") && (released === 0 || released === ask || answered > 0 && released === answered)) {
    return "returned";
  }
  if (entry.ended?.answers === ask) {
    if (entry.ended.verb === "refused")
      return "returned";
    if (entry.ended.verb === "stopped")
      return "withdrawn";
  }
  return;
}

// src/domain/work/stale-lock.ts
var AWAITING_CHECKS_GRACE_MINUTES = 60;
var ASK_RUN_GRACE_MINUTES = AWAITING_CHECKS_GRACE_MINUTES;
function ageMinutes(at, nowMs) {
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed))
    return;
  return (nowMs - parsed) / 60000;
}
function askExpired(at, nowMs) {
  const age = ageMinutes(at ?? "", nowMs);
  return age !== undefined && age >= ASK_RUN_GRACE_MINUTES;
}

// src/domain/work/run-title.ts
function parseRunTitle(displayTitle) {
  const match = /^(?:(\S+) on )?#(\d+)(?: \[([a-z-]+)\])?$/.exec((displayTitle ?? "").trim());
  if (!match)
    return;
  const number = Number(match[2]);
  if (!Number.isInteger(number) || number <= 0)
    return;
  const suffix = match[3];
  if (suffix === undefined)
    return { agent: match[1], number, kind: "turn" };
  if (suffix === "manual-comment" && match[1] === undefined) {
    return { agent: undefined, number, kind: "manual-comment" };
  }
  return;
}

// src/domain/work/actor.ts
function actorFrom(declaresMachinery) {
  return declaresMachinery ? "machinery" : "person";
}

// src/adapters/github/actor.ts
function actorOfUserType(type) {
  return actorFrom((type ?? "").trim().toLowerCase() === "bot");
}

// src/domain/work/author-membership.ts
var WRITE_PERMISSIONS = ["admin", "write"];
function permissionAllowsWrite(permission) {
  if (typeof permission !== "string")
    return false;
  return WRITE_PERMISSIONS.includes(permission.trim().toLowerCase());
}

// src/adapters/github/author-can-write.ts
var LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\[bot\])?$/;
var answered = new Map;
function authorCanWrite(repo, login) {
  if (!repo || !login || !LOGIN.test(login))
    return false;
  const key = `${repo}/${login.toLowerCase()}`;
  const known = answered.get(key);
  if (known !== undefined)
    return known;
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/collaborators/${login}/permission`, "--jq", ".permission");
  if (code !== 0) {
    if (/HTTP 404/.test(`${stderr}
${stdout}`))
      answered.set(key, false);
    return false;
  }
  const can = permissionAllowsWrite(stdout);
  answered.set(key, can);
  return can;
}

// src/adapters/github/comment-list.ts
function listComments(repo, number) {
  const listed = ghRead("api", `repos/${repo}/issues/${number}/comments`, "--paginate");
  mustSucceed(listed, `read comments on #${number}`);
  const pages = splitConcatenatedJson(listed.stdout);
  const flat = [];
  for (const page of pages) {
    if (Array.isArray(page))
      flat.push(...page);
  }
  return flat;
}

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
function isQuotation(body) {
  return QUOTES_TAG.has(body) && ENDED_TAG.readProse(body) === undefined;
}
function parksTurn(body) {
  const ended = ENDED_TAG.readProse(body);
  if (ended === undefined)
    return false;
  if (ended.verb === "launched")
    return true;
  return (ended.verb === "done" || ended.verb === "waiting") && (ended.checksSha !== undefined || AWAITS_TAG.hasProse(body));
}
function withLLMContext(value, body) {
  return `${LLM_CONTEXT_TAG.write(value)}
${body}`;
}
function withoutTags(text) {
  return fenceSegments(text).map((segment) => segment.code ? segment.text : stripTags(segment.text)).join("");
}
function stripTags(text) {
  const tags = EVERY_TAG_PATTERN.join("|");
  const lineEnd = String.raw`(?:\r?\n|(?:\\r)?\\n)?`;
  return text.replace(new RegExp(String.raw`(?:^[ \t]*)?(?:${tags})[ \t]*${lineEnd}`, "gm"), "");
}
function proseOnly(text) {
  return fenceSegments(text).map((segment) => segment.code ? `
` : segment.text).join("");
}

// src/adapters/github/outcome.ts
function issueOutcome(reason) {
  const said = (reason ?? "").toLowerCase();
  return said === "not_planned" || said === "duplicate" ? "abandoned" : "done";
}
function pullRequestOutcome(merged) {
  return merged ? "done" : "abandoned";
}

// src/adapters/github/target-state.ts
function readTargetState(number, repo) {
  const path = repo ? `repos/${repo}/issues/${number}` : `repos/{owner}/{repo}/issues/${number}`;
  const { code, stdout, stderr } = ghRead("api", path);
  if (code !== 0) {
    return { known: false, why: (stderr || stdout || `gh exited ${code}`).trim().split(`
`)[0] ?? "" };
  }
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return { known: false, why: "the response was not JSON" };
  }
  const isPr = parsed.pull_request !== undefined;
  const kind = isPr ? "pr" : "issue";
  const labels = (parsed.labels ?? []).map((label) => label.name ?? "").filter((name) => name !== "");
  if (parsed.state === "open")
    return { known: true, kind, state: "open", labels };
  if (parsed.state === "closed") {
    return {
      known: true,
      kind,
      state: isPr ? pullRequestOutcome(Boolean(parsed.pull_request?.merged_at)) : issueOutcome(parsed.state_reason),
      labels
    };
  }
  return { known: false, why: `unrecognised state ${JSON.stringify(parsed.state ?? null)}` };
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
function replayLinks(repo, number, currentChildren, read = ghGraphqlRead) {
  const reading = { repo, read, histories: new Map, asked: new Set };
  const { histories } = reading;
  readMissing(reading, [number]);
  const self = histories.get(number);
  if (!self)
    return { children: [], events: [] };
  const candidates = currentChildren === undefined ? [] : [...new Set([...currentChildren, ...self.candidates])];
  readMissing(reading, candidates);
  const involved = [number, ...candidates].flatMap((n) => (histories.get(n)?.events ?? []).map((e) => e.parent));
  readMissing(reading, involved);
  const startedAt = new Map;
  for (const [n, history] of histories)
    if (history.startedAt)
      startedAt.set(n, history.startedAt);
  const parent = effectiveParent(self.events, number, startedAt, MACHINERY_ACTOR);
  const children = candidates.flatMap((candidate) => {
    const history = histories.get(candidate);
    if (!history)
      return [];
    return effectiveParent(history.events, candidate, startedAt, MACHINERY_ACTOR) === number ? [history] : [];
  });
  return { parent, parentHistory: parent === undefined ? undefined : histories.get(parent), children, events: self.events };
}
function replayedParent(repo, number, read = ghGraphqlRead) {
  return replayLinks(repo, number, undefined, read).parent ?? 0;
}

// src/adapters/github/issue-links.ts
var PR_FIELDS = "number title state merged mergedAt closedAt body";
var openPrPage = (after = "") => `pullRequests(states:OPEN, first:100${after}) { pageInfo { hasNextPage endCursor } nodes { ${PR_FIELDS} } }`;
var NEXT_OPEN_PRS = `
query($owner:String!, $name:String!, $cursor:String!) {
  repository(owner:$owner, name:$name) { ${openPrPage(", after:$cursor")} }
}`;
var QUERY = `
query($owner:String!, $name:String!, $number:Int!, $limit:Int!) {
  repository(owner:$owner, name:$name) {
    issueOrPullRequest(number:$number) {
      __typename
      ... on Issue {
        subIssues(first:$limit) { nodes { number } }
        closedByPullRequestsReferences(first:$limit, includeClosedPrs:true) {
          nodes { ${PR_FIELDS} }
        }
        timelineItems(last:$limit, itemTypes:[CROSS_REFERENCED_EVENT]) {
          nodes { ... on CrossReferencedEvent { source { ... on PullRequest { ${PR_FIELDS} } } } }
        }
      }
      ... on PullRequest {
        closingIssuesReferences(first:$limit) { nodes { number title state stateReason } }
      }
    }
    ${openPrPage()}
  }
}`;

// src/adapters/github/ops/pull-request.ts
function createPullRequest(repo, pr) {
  const { title, head, base, body } = pr;
  const argv = [
    "pr",
    "create",
    "--repo",
    repo,
    "--title",
    title,
    "--head",
    head,
    ...body ? ["--body-file", "-"] : [],
    ...base ? ["--base", base] : []
  ];
  return body ? ghWithStdin(body, ...argv) : gh(...argv);
}
function editPullRequest(repo, number, content) {
  const { title, body } = content;
  return ghWithStdin(body, "pr", "edit", String(number), "--repo", repo, ...title === undefined ? [] : ["--title", title], "--body-file", "-");
}
function closePullRequest(repo, number, comment) {
  return gh("pr", "close", String(number), "--repo", repo, ...comment === undefined ? [] : ["--comment", comment]);
}
function listOpenPullRequestHeads(repo, limit) {
  return ghRead("pr", "list", "--repo", repo, "--state", "open", "--limit", String(limit), "--json", "number,headRefName,isCrossRepository");
}
function listPullRequestsOnHeadAs(token, repo, branch) {
  return ghReadAs(token, "pr", "list", "--repo", repo, "--head", branch, "--state", "all", "--json", "number,isCrossRepository,state");
}

// src/domain/work/addressee.ts
var resolvedAgainstRoster = Symbol("atomaton.addressee");
function resolver(roster) {
  let snapshot;
  return (name) => {
    const trimmed = name.trim();
    if (trimmed === "")
      return { kind: "nobody" };
    const known = snapshot ??= roster();
    if (known.length === 0)
      return { kind: "unverified", addressee: { [resolvedAgainstRoster]: trimmed } };
    if (!known.includes(trimmed))
      return { kind: "unknown", name: trimmed, known };
    return { kind: "resolved", addressee: { [resolvedAgainstRoster]: trimmed } };
  };
}
function addresseeName(addressee) {
  return addressee[resolvedAgainstRoster];
}
function acceptedAddressee(resolution) {
  return resolution.kind === "resolved" || resolution.kind === "unverified" ? resolution.addressee : undefined;
}

// src/domain/work/control-commands.ts
var CONTROL_COMMAND_NAMES = ["stop", "resume", "upgrade", "close_with_remove_branch", "freeze", "unfreeze"];
function isControlCommand(name) {
  return CONTROL_COMMAND_NAMES.includes(name);
}
function controlLabel(name) {
  return name ? `!${name}` : "";
}

// src/domain/work/comment-command.ts
var COMMAND_RE = new RegExp(`^\\/(${AGENT_NAME_PATTERN})(?:\\s+(.*))?$`);
var CONTROL_RE = /^!([a-z][a-z0-9_-]*)(?:\s+(.*))?$/;
var DISPATCH_RE = new RegExp(`^<!--\\s*atomaton:dispatch\\s*=\\s*(${AGENT_NAME_PATTERN})\\s*-->`);
var NOTHING = { agent: "", control: "", sessionMode: "continue", error: "" };
function parseCommentCommand(body) {
  if (!body)
    return NOTHING;
  for (const rawLine of body.split(`
`)) {
    const parsed = parseCommandLine(rawLine);
    if (parsed !== undefined)
      return parsed;
  }
  return NOTHING;
}
function parseCommandLine(rawLine) {
  const line = rawLine.trim();
  const bangMatch = CONTROL_RE.exec(line);
  if (bangMatch && isControlCommand(bangMatch[1])) {
    return readControl(bangMatch[1], bangMatch[2]);
  }
  const commandMatch = COMMAND_RE.exec(line);
  if (commandMatch) {
    const name = commandMatch[1];
    const modifier = commandMatch[2]?.trim() ?? "";
    if (!modifier)
      return { ...NOTHING, agent: name };
    if (modifier === "recover")
      return { ...NOTHING, agent: name, sessionMode: "recover" };
    return {
      ...NOTHING,
      error: `Unknown command syntax: '/${name} ${modifier}'. Put instructions on the lines after '/${name}', or use '/${name} recover'.`
    };
  }
  const dispatchMatch = DISPATCH_RE.exec(line);
  if (dispatchMatch)
    return { ...NOTHING, agent: dispatchMatch[1] };
  return;
}
function readControl(name, modifier) {
  if (!modifier)
    return { ...NOTHING, control: name };
  return {
    ...NOTHING,
    error: `'${controlLabel(name)}' takes nothing after it. To resume with an instruction, use '/<agent>' and put the instruction on the following lines.`
  };
}
var FENCED_NAME_RE = new RegExp("^`\\/(" + AGENT_NAME_PATTERN + ")`(.*)$");

// src/adapters/runner/agent-definitions.ts
import { readdirSync as readdirSync2, readFileSync as readFileSync5 } from "fs";

// src/shared/tool-output.ts
var TOOL_OUTPUT_BUDGET = 8000;
var TOOL_OUTPUT_BACKSTOP = TOOL_OUTPUT_BUDGET * 2;
var PER_ITEM_BUDGET = Math.floor(TOOL_OUTPUT_BUDGET / 5);

// src/domain/machinery/delegates.ts
var FILES_PROGRAM_TOOLS = ["read", "grep", "glob", "edit", "write", "list"];
var FILES_READONLY_PROGRAM_TOOLS = ["read", "grep", "glob", "list"];
var SHELL_PROGRAM_TOOLS = ["bash"];
var EXACT_DELEGATE_TOOL_SETS = [
  {
    delegate: "delegate",
    servers: [
      { server: "files", provides: FILES_PROGRAM_TOOLS },
      { server: "shell", provides: SHELL_PROGRAM_TOOLS }
    ],
    promise: "The writing sub-run holds the whole file surface and a shell \u2014 the description its caller " + "chooses it by promises reading, searching and changing files and one command to answer a " + "question, and its caller commits whatever the sub-run changes."
  },
  {
    delegate: "delegate_large",
    servers: [
      { server: "files", provides: FILES_PROGRAM_TOOLS },
      { server: "shell", provides: SHELL_PROGRAM_TOOLS }
    ],
    promise: "The paid writing sub-run holds the same surface as the free one: the tier is a property of " + "the model, not of the tools, and a task the free tier could not finish is not a smaller task."
  },
  {
    delegate: "delegate_readonly",
    servers: [{ server: "files_readonly", provides: FILES_READONLY_PROGRAM_TOOLS }],
    promise: "The read-only sub-run holds the four reading tools and nothing that writes. The mode its " + "tools file passes is the whole of what makes the delegate safe to hand to an agent that " + "must not change the tree, and the tools arrive under their bare names because the " + 'description promises its caller "its own `grep`, `glob` and `read`".'
  },
  {
    delegate: "delegate_readonly_large",
    servers: [{ server: "files_readonly", provides: FILES_READONLY_PROGRAM_TOOLS }],
    promise: "The paid read-only sub-run holds the same four reading tools as the free one, for the same " + "reason: nothing in this tier may write, whoever is paying for the reading."
  }
];

// src/adapters/runner/agent-definitions.ts
function agentDefinitionsDir() {
  return machineryPath(AGENT_DEFINITIONS_DIR);
}
function agentResolver(defDir = agentDefinitionsDir()) {
  return resolver(() => definedAgents(defDir));
}
function definedAgents(defDir = agentDefinitionsDir()) {
  try {
    return readdirSync2(defDir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".md")).map((entry) => entry.name.slice(0, -".md".length)).sort();
  } catch {
    return [];
  }
}

// src/adapters/github/request-fields.ts
function commandNamedBy(body) {
  const named = parseCommentCommand(proseOnly(body)).agent;
  const agent = acceptedAddressee(agentResolver()(named));
  return agent === undefined ? undefined : addresseeName(agent);
}
function requestFieldsOf(body, author = { isHuman: false }, repo = process.env.GITHUB_REPOSITORY ?? "") {
  if (author.isHuman) {
    const command = commandNamedBy(body);
    return command !== undefined && authorCanWrite(repo, author.login) ? { command } : {};
  }
  const agent = AGENT_TAG.readProse(body);
  const next = NEXT_TAG.readProse(body);
  const ended = ENDED_TAG.readProse(body);
  const nextOnRed = NEXT_ON_RED_TAG.readProse(body);
  const dispatches = DISPATCHES_TAG.readProse(body);
  const took = TOOK_TAG.readProse(body);
  const frozenCommand = FROZEN_COMMAND_TAG.readProse(body);
  const hold = HOLD_TAG.readProse(body);
  const handover = HANDOVER_TAG.readProse(body);
  const review = hold?.head !== undefined && hold.next !== undefined ? { verb: "waiting", answers: 0, to: "agent", checksSha: hold.head } : undefined;
  const sender = agent ?? hold?.from;
  const addressee = next ?? hold?.next;
  return {
    ...sender === undefined ? {} : { agent: sender },
    ...addressee === undefined ? {} : { next: addressee },
    ...nextOnRed === undefined ? {} : { nextOnRed },
    ...ended !== undefined ? {
      ended: {
        verb: ended.verb,
        answers: ended.answers,
        ...ended.to === undefined ? {} : { to: ended.to },
        ...ended.checksSha === undefined ? {} : { checksSha: ended.checksSha }
      }
    } : review === undefined ? {} : { ended: review },
    ...DISPATCH_TAG.readProse(body) === undefined ? {} : { dispatches: true },
    ...dispatches?.kind === "comment" ? { dispatchedFor: dispatches.id } : {},
    ...took === undefined ? {} : { tookAsk: took.ask },
    ...frozenCommand === undefined ? {} : { frozenCommand },
    ...handover === undefined ? {} : { wrappedAsk: handover.ask }
  };
}

// src/domain/delivery/runner-health.ts
var QUEUED_ALERT_MINUTES = 15;

// src/domain/work/patrol-restart.ts
var PATROL_STALL_MS = 6 * 3600000;

// src/adapters/github/run-status.ts
var FINISHED_STATUS = "completed";
function runFinished(status) {
  return status === FINISHED_STATUS;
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
var VALIDATION_WORKFLOW = "atomaton-validate-pr.yml";
var ROUTER_WORKFLOW = "atomaton-manual-comment.yml";
var TURN_WORKFLOWS = [RUNNER_WORKFLOW, "atomaton-entry.yml", ROUTER_WORKFLOW, VALIDATION_WORKFLOW];
function askingRunId() {
  const parsed = Number((process.env.GITHUB_RUN_ID ?? "").trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
function liveValidationRun(repo, number, ownRunId) {
  const listed = liveRunsFor([VALIDATION_WORKFLOW], repo, number, ownRunId);
  if (!listed.read)
    return { read: false, live: false, createdAt: "", why: listed.why };
  const createdAt = listed.runs.map((run) => run.createdAt).filter((time) => time !== "").sort()[0] ?? "";
  return { read: true, live: listed.runs.length > 0, createdAt };
}
function startedValidationRun(repo, number, sinceMs) {
  const read = ghRead("run", "list", "--repo", repo, "--workflow", VALIDATION_WORKFLOW, "--limit", "50", "--json", "databaseId,displayTitle,status,conclusion,createdAt");
  if (read.code !== 0) {
    return { read: false, why: (read.stderr || read.stdout || `gh exited ${read.code}`).trim().split(`
`)[0] ?? "" };
  }
  let runs;
  try {
    runs = JSON.parse(read.stdout || "[]");
  } catch {
    return { read: false, why: "the run listing was not JSON" };
  }
  if (!Array.isArray(runs))
    return { read: false, why: "the run listing was not a list" };
  let newest = null;
  for (const raw of runs) {
    if (typeof raw !== "object" || raw === null)
      continue;
    const run = raw;
    if (typeof run.databaseId !== "number" || typeof run.status !== "string" || typeof run.displayTitle !== "string")
      continue;
    if (parseRunTitle(run.displayTitle)?.number !== number)
      continue;
    const at = Date.parse(typeof run.createdAt === "string" ? run.createdAt : "");
    if (!Number.isFinite(at) || at < sinceMs)
      continue;
    if (newest === null || at > newest.at) {
      newest = { id: run.databaseId, status: run.status, conclusion: typeof run.conclusion === "string" ? run.conclusion : "", at };
    }
  }
  return { read: true, run: newest && { id: newest.id, status: newest.status, conclusion: newest.conclusion, createdAt: new Date(newest.at).toISOString() } };
}
function listLiveRuns(repo, workflows = TURN_WORKFLOWS) {
  const found = [];
  const ended = [];
  for (const workflow of workflows) {
    const read = ghRead("run", "list", "--repo", repo, "--workflow", workflow, "--limit", "50", "--json", "databaseId,displayTitle,status,conclusion,createdAt,url");
    if (read.code !== 0) {
      return { read: false, why: (read.stderr || read.stdout || `gh exited ${read.code}`).trim().split(`
`)[0] ?? "" };
    }
    let runs;
    try {
      runs = JSON.parse(read.stdout || "[]");
    } catch {
      return { read: false, why: "the run listing was not JSON" };
    }
    if (!Array.isArray(runs))
      return { read: false, why: "the run listing was not a list" };
    for (const raw of runs) {
      if (typeof raw !== "object" || raw === null)
        continue;
      const run = raw;
      if (typeof run.displayTitle !== "string" || typeof run.status !== "string")
        continue;
      if (runFinished(run.status)) {
        ended.push({
          ...typeof run.databaseId === "number" ? { id: run.databaseId } : {},
          workflow,
          number: parseRunTitle(run.displayTitle)?.number,
          createdAt: typeof run.createdAt === "string" ? run.createdAt : "",
          conclusion: typeof run.conclusion === "string" ? run.conclusion : "",
          url: typeof run.url === "string" ? run.url : ""
        });
        continue;
      }
      const id = typeof run.databaseId === "number" ? run.databaseId : undefined;
      const title = parseRunTitle(run.displayTitle);
      const number = title?.number;
      const createdAt = typeof run.createdAt === "string" ? run.createdAt : "";
      if (id !== undefined && number !== undefined && run.status === "queued") {
        const verdict = judgeRun({ status: run.status, conclusion: "", createdAt }, () => runHasJobs(repo, id));
        if (verdict.kind === "dead")
          continue;
      }
      found.push({ id, number, createdAt, workflow, agent: title?.agent, status: run.status });
    }
  }
  return { read: true, runs: found, ended };
}
function liveRunsFor(workflows, repo, number, ownRunId, listing) {
  const listed = listing ?? listLiveRuns(repo, workflows);
  if (!listed.read)
    return listed;
  return { read: true, runs: listed.runs.filter((run) => run.number === number && (run.id === undefined || run.id !== ownRunId)) };
}

// src/domain/work/thread.ts
function eventOf(entry, readers) {
  if (entry.quoted)
    return;
  const ending = readers.ending(entry.body);
  if (ending !== "")
    return ending;
  if (readers.wrappedUp(entry.body))
    return "wrapped-up";
  if (readers.requestedAgent(entry.body) !== "")
    return "asked";
  if (readers.isMachineryHold(entry.body))
    return "asked";
  return;
}
function runComing(events) {
  const newest = events[events.length - 1];
  return newest === "asked" || newest === "handed-off" || newest === "waiting";
}
function shapedThread(comments, readers, lockReleased = false) {
  const kept = [];
  const events = [];
  const nowMs = readers.now();
  const requests = [];
  const ats = new Map;
  let openClaim;
  let openClaimRun;
  for (const entry of comments) {
    if (entry.isHuman && !lockReleased && (openClaim !== undefined || agentRequestWaiting(requests, ats, nowMs)))
      continue;
    kept.push(entry);
    if (!entry.quoted) {
      const id = entry.id ?? kept.length;
      requests.push({ id, ...readers.request(entry.body, { isHuman: entry.isHuman, login: entry.authorLogin }) });
      ats.set(id, entry.at ?? "");
      const event = eventOf(entry, readers);
      const claim = readers.claim(entry.body);
      if (claim !== undefined) {
        openClaim = claim.ask;
        openClaimRun = claim.run;
      } else if (openClaim !== undefined) {
        const answered = readers.answeredAsk(entry.body);
        if (answered !== undefined && answered === openClaim && event !== "waiting")
          openClaim = undefined;
      }
      if (event !== undefined)
        events.push(event);
    }
  }
  const waitingAsk = agentRequestWaiting(requests, ats, nowMs);
  return {
    comments: kept,
    events,
    holder: openClaim !== undefined ? "agent" : runComing(events) ? "machine" : "person",
    agentTurn: openClaim !== undefined || waitingAsk !== undefined,
    waitingAsk,
    ...openClaim !== undefined ? { openClaim: { ask: openClaim, run: openClaimRun ?? 0 } } : {}
  };
}
function agentRequestWaiting(requests, ats, nowMs) {
  const request = requestOf(requests);
  if (request === undefined || request.state !== "waiting" || request.to !== "agent")
    return;
  return askExpired(ats.get(request.ask), nowMs) ? undefined : request.ask;
}

// src/adapters/github/thread.ts
function claimOf(body) {
  if (ENDED_TAG.readProse(body) !== undefined)
    return;
  return TOOK_TAG.readProse(body);
}
var readers = {
  request: requestFieldsOf,
  now: Date.now,
  ending: (body) => {
    const ended = ENDED_TAG.readProse(body)?.verb;
    if (ended === "handoff")
      return "handed-off";
    if (parksTurn(body))
      return "waiting";
    if (ended === "stopped" || ended === "limit" || ended === "done" || ended === "refused" || ended === "waiting")
      return "returned";
    return "";
  },
  requestedAgent: (body) => parseCommentCommand(proseOnly(body)).agent,
  isDispatchMarker: (body) => DISPATCH_TAG.hasProse(body),
  claim: claimOf,
  answeredAsk: (body) => {
    const answers = ENDED_TAG.readProse(body)?.answers;
    return answers !== undefined && answers > 0 ? answers : undefined;
  },
  supersededAsk: (body) => SUPERSEDE_TAG.readProse(body)?.supersede,
  endingAgent: (body) => AGENT_TAG.readProse(body) ?? "",
  wrappedUp: (body) => HANDOVER_TAG.readProse(body) !== undefined,
  dispatches: (body) => DISPATCHES_TAG.readProse(body),
  isMachineryHold: (body) => HOLD_TAG.hasProse(body),
  machineryHold: (body) => {
    const hold = HOLD_TAG.readProse(body);
    return hold?.ask !== undefined && hold.ask > 0 && hold.run !== undefined && hold.run > 0 ? { ask: hold.ask, run: hold.run } : undefined;
  }
};
var endingWalkReaders = {
  ending: readers.ending,
  quoted: isQuotation,
  claim: claimOf,
  ended: (body) => ENDED_TAG.readProse(body),
  handover: (body) => HANDOVER_TAG.readProse(body)
};
function isHumanComment(comment) {
  return actorOfUserType(comment.user?.type) === "person";
}
function shapeComment(comment) {
  const isHuman = isHumanComment(comment);
  const body = comment.body ?? "";
  return {
    body: isHuman ? withoutTags(body) : body,
    isHuman,
    quoted: !isHuman && isQuotation(body),
    authorLogin: comment.user?.login,
    at: comment.created_at
  };
}
function readRunWatchThread(repo, number, list = listComments) {
  const listed = list(repo, number);
  const entries = listed.map((comment) => ({
    ...shapeComment(comment),
    createdAt: comment.created_at ?? "",
    id: comment.id
  }));
  return {
    entries,
    events: shapedThread(entries, readers).events
  };
}
function threadOrUnreadable(repo, number, list = listComments) {
  try {
    return readRunWatchThread(repo, number, list).entries;
  } catch (error) {
    console.error(`::warning::could not read the thread on #${number}: ${error.message}`);
    return;
  }
}

// src/adapters/github/node-snapshot.ts
function restandThread(repo, number) {
  return { repo, number: String(number), comments: listComments(repo, number), fresh: true };
}
var COMMENT_FIELDS = `pageInfo { hasNextPage endCursor }
  nodes { fullDatabaseId body createdAt author { __typename login } }`;
var nodeFields = (page) => `__typename
  ... on Issue { issueState: state stateReason body author { __typename login } comments(${page}) { ${COMMENT_FIELDS} } }
  ... on PullRequest { prState: state merged headRefOid baseRefName body author { __typename login } comments(${page}) { ${COMMENT_FIELDS} } }`;
var QUERY2 = `
query NodeThread($owner:String!, $name:String!, $number:Int!, $endCursor:String) {
  repository(owner:$owner, name:$name) {
    issueOrPullRequest(number:$number) {
      ${nodeFields("first:100, after:$endCursor")}
    }
  }
}`;
var WORKFLOWS = {
  [RUNNER_WORKFLOW]: "agent",
  "atomaton-entry.yml": "agent",
  "atomaton-manual-comment.yml": "router",
  [VALIDATION_WORKFLOW]: "validation"
};

// src/entrypoints/machinery/update-atomaton.ts
import { existsSync as existsSync5, readFileSync as readFileSync8 } from "fs";

// src/adapters/github/ops/issue.ts
function closeIssue(repo, number, options = {}) {
  const { reason, comment } = options;
  return gh("issue", "close", String(number), "--repo", repo, ...reason === undefined ? [] : ["--reason", reason], ...comment === undefined ? [] : ["--comment", comment]);
}

// src/domain/work/tree-hold.ts
function treeHold(chain, requestedAt = Number.NEGATIVE_INFINITY) {
  const frozen = chain.find(isFrozen);
  if (frozen !== undefined)
    return { kind: "frozen", node: frozen.number };
  const stopped = chain.find((node, index) => (node.stops ?? []).some((stop) => {
    const typed = chain.findIndex((other) => other.number === (stop.from ?? node.number));
    const askers = chain.slice(0, Math.max(typed, index) + 1);
    const liftedAt = Math.max(requestedAt, ...askers.map((asker) => asker.askedAt ?? Number.NEGATIVE_INFINITY));
    return !(liftedAt >= stop.at);
  }));
  return stopped === undefined ? { kind: "none" } : { kind: "stopped", node: stopped.number };
}
function isFrozen(node) {
  const at = node.frozenAt;
  if (at === undefined)
    return false;
  return !(node.unfrozenAt !== undefined && node.unfrozenAt >= at) && !(node.stops ?? []).some((stop) => stop.at >= at);
}
function holdMarks(comments, reads) {
  const stops = [];
  const marks = {};
  let stopId;
  for (const comment of comments) {
    const at = Date.parse(comment.createdAt ?? "");
    const stop = reads.stop(comment.body);
    if (stop !== undefined) {
      stops.push({ at, ...stop });
      stopId = comment.id;
    }
    const asked = reads.askedByPerson(comment.body);
    if (asked !== undefined)
      marks.askedAt = Math.max(asked, marks.askedAt ?? asked);
    if (reads.freeze(comment.body))
      marks.frozenAt = at;
    if (reads.unfreeze(comment.body))
      marks.unfrozenAt = at;
  }
  if (stops.length > 0)
    marks.stops = stops;
  return stopId === undefined ? { marks } : { marks, stopId };
}

// src/domain/work/thread-standing.ts
function readThreadStanding(reads) {
  const thread = reads.thread();
  const nodeClosed = readOrFalse(reads.nodeClosed);
  const checks = readOrUndefined(reads.checks);
  if (thread === undefined)
    return { readable: false, nodeClosed, checks };
  const facts = foldThread(thread, reads);
  const runLiveness = readOrUnreadable(reads.runLiveness, unreadableLiveness, facts);
  const sessions = readOrUnreadable(reads.sessions, unreadableSessions, facts);
  const mergeSignals = readOrUnreadable(reads.mergeSignals, unreadableMergeSignals, facts);
  const siblings = readOrUnreadable(reads.siblings, unreadableSiblings, facts);
  const request = readOrUnreadable(reads.request === undefined ? undefined : (f) => ({ read: true, request: reads.request(f) }), (why) => ({ read: false, why }), facts);
  return {
    readable: true,
    ...facts,
    nodeClosed,
    checks,
    runLiveness,
    sessions,
    mergeSignals,
    siblings,
    request
  };
}
function foldThread(thread, reads) {
  const readers = reads.readers;
  const shaped = shapedThread(thread, readers);
  const newest = newestTurnEvent(shaped.comments, readers);
  const hold = newestHold(shaped.comments, readers);
  const stop = standingStop(shaped.comments, reads);
  const word = newestWord(shaped.comments);
  return {
    comments: shaped.comments,
    readers,
    holder: shaped.holder,
    ...shaped.openClaim !== undefined ? { openClaim: shaped.openClaim } : {},
    ...newest !== undefined ? { newestTurnEvent: newest } : {},
    ...hold !== undefined ? { machineryHold: hold } : {},
    ...stop !== undefined ? { standingStop: stop } : {},
    ...word !== undefined ? { newestWord: word } : {}
  };
}
function newestWord(comments) {
  for (let index = comments.length - 1;index >= 0; index -= 1) {
    const entry = comments[index];
    if (entry.quoted)
      continue;
    return { id: entry.id, body: entry.body, isHuman: entry.isHuman };
  }
  return;
}
function newestTurnEvent(comments, readers) {
  for (let index = comments.length - 1;index >= 0; index -= 1) {
    const entry = comments[index];
    const event = eventOf(entry, readers);
    if (event !== undefined)
      return { id: entry.id, event };
  }
  return;
}
function newestHold(comments, readers) {
  for (let index = comments.length - 1;index >= 0; index -= 1) {
    const entry = comments[index];
    if (entry.quoted)
      continue;
    if (readers.isMachineryHold(entry.body))
      return entry.id;
  }
  return;
}
function standingStop(comments, reads) {
  if (reads.hold === undefined)
    return;
  const { marks, stopId } = holdMarks(comments, reads.hold.reads);
  const own = { number: reads.hold.number, ...marks };
  if (stopId === undefined || treeHold([own]).kind !== "stopped")
    return;
  if (treeHold([own, ...reads.hold.above()]).kind === "none")
    return;
  return { id: stopId };
}
function readOrFalse(read) {
  if (read === undefined)
    return false;
  try {
    return read();
  } catch {
    return false;
  }
}
function readOrUndefined(read) {
  if (read === undefined)
    return;
  try {
    return read();
  } catch {
    return;
  }
}
function readOrUnreadable(read, unreadable, facts) {
  if (read === undefined)
    return;
  try {
    return read(facts);
  } catch (error) {
    return unreadable(whyOf(error));
  }
}
function whyOf(error) {
  const why = error instanceof Error ? error.message : String(error);
  return why === "" ? "the read threw nothing it could say" : why;
}
function unreadableLiveness(why) {
  return { source: "run-infrastructure", claim: { read: false, why }, node: { read: false, why } };
}
function unreadableSessions(why) {
  return { source: "session-store", read: false, why };
}
function unreadableMergeSignals(why) {
  return { source: "merge-signals", read: false, why };
}
function unreadableSiblings(why) {
  return { source: "issue-tree", read: false, why };
}

// src/adapters/github/pull-request.ts
var NO_PATCH = "[diff not shown: GitHub sent no patch for this file, which it does for a binary " + "and for a diff too large to render]";
var UNREADABLE_ENTRY = "[diff not shown: an entry of the file list could not be read, so at least one " + "file is missing from this diff]";

// src/adapters/github/parent-issue.ts
function log2(message) {
  console.error(`[atomaton-parent] ${message}`);
}
function parentIssueOf(repo, issue) {
  try {
    return { known: true, parent: replayedParent(repo, issue) };
  } catch (error) {
    const why = `could not read the parent of #${issue}: ${error.message}`;
    log2(`WARN ${why}`);
    return { known: false, why };
  }
}
var MAX_PARENT_HOPS = 6;
function* parentChain(start, read, maxHops = MAX_PARENT_HOPS) {
  const visited = new Set;
  let current = start;
  for (let hop = 0;hop < maxHops; hop++) {
    if (visited.has(current))
      return;
    visited.add(current);
    const { data, parent } = read(current);
    yield { number: current, data, parent };
    if (!parent.known || parent.parent === 0)
      return;
    current = parent.parent;
  }
}

// src/domain/work/pr-validation.ts
var PASSING = new Set(["success", "skipped", "neutral"]);

// src/adapters/github/merge-signals.ts
var NOT_A_CHANGE = new Set(["unchanged"]);

// src/adapters/runner/ops-log.ts
import { appendFileSync as appendFileSync2 } from "fs";
var OPS_LOG_PATH = process.env.ATOMATON_OPS_LOG ?? "/tmp/atomaton_ops.log";
function logOp(op, payload = {}) {
  const entry = { ts: new Date().toISOString(), op, ...payload };
  try {
    appendFileSync2(OPS_LOG_PATH, JSON.stringify(entry) + `
`);
  } catch (e) {
    console.error(`[ops-log] WARN: failed to write op log: ${e}`);
  }
}

// src/adapters/github/ops/comment.ts
function commentOn(repo, number, body) {
  return commentOnDetailed(repo, number, body).ok;
}
function commentOnDetailed(repo, number, body) {
  const result = gh("issue", "comment", String(number), ...repo ? ["--repo", repo] : [], "--body", body);
  return { ...result, ok: result.code === 0 };
}
function updateCommentDetailed(repo, commentId, body) {
  const result = gh("api", `repos/${repo}/issues/comments/${commentId}`, "--method", "PATCH", "-f", `body=${body}`);
  return { ...result, ok: result.code === 0 };
}
function commentFromView(view, body) {
  return commentOnDetailed(view.repo, view.number, body);
}
function updateCommentFromView(view, commentId, body) {
  return updateCommentDetailed(view.repo, commentId, body);
}

// src/adapters/github/validation-refusal.ts
function validationRefusalLines(head, sentence, cause) {
  return [
    ...head ? [VALIDATION_REFUSED_TAG.write(head)] : [],
    "",
    sentence,
    "",
    "```text",
    cause.replaceAll("```", "'''"),
    "```"
  ];
}

// src/adapters/github/hold-reads.ts
var holdReads = {
  stop: (body) => {
    if (!STOP_TAG.hasProse(body) || STOP_BY_MERGE_TAG.hasProse(body))
      return;
    const from = STOP_FROM_TAG.readProse(body);
    return from === undefined ? {} : { from };
  },
  askedByPerson: (body) => PERSON_ASKED_TAG.readProse(body),
  freeze: (body) => FREEZE_TAG.hasProse(body),
  unfreeze: (body) => UNFREEZE_TAG.hasProse(body)
};

// src/adapters/github/start-chain.ts
function readStartChain(repo, number) {
  const chain = [];
  const read = (current) => {
    const state = readTargetState(current, repo);
    if (!state.known) {
      return { data: { number: current, read: false, of: "state", why: state.why }, parent: { known: true, parent: 0 } };
    }
    const parent = state.kind === "pr" ? tagParentOf(repo, current) : parentIssueOf(repo, current);
    const nodeState = state.state === "open" ? "open" : isMerged(state) ? "merged" : "closed";
    const marks = holdMarksOn(repo, current);
    if (marks === "unreadable" && nodeState !== "open") {
      return { data: { number: current, read: true, kind: state.kind, state: nodeState, threadUnread: true }, parent };
    }
    if (marks === "unreadable") {
      return { data: { number: current, read: false, of: "thread", why: `could not read the thread on #${current}` }, parent };
    }
    return { data: { number: current, read: true, kind: state.kind, state: nodeState, ...marks }, parent };
  };
  let last;
  for (const hop of parentChain(number, read)) {
    chain.push(hop.data);
    last = hop;
  }
  if (last !== undefined && !last.parent.known) {
    chain.push({ number: 0, read: false, of: "parent", why: `the parent of #${last.number} could not be read: ${last.parent.why}` });
  }
  return chain;
}
function tagParentOf(repo, number) {
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/issues/${number}`, "--jq", ".body");
  if (code !== 0)
    return { known: false, why: (stderr || stdout || `gh exited ${code}`).trim().split(`
`)[0] ?? "" };
  return { known: true, parent: PARENT_ISSUE_TAG.readProse(stdout) ?? 0 };
}
function holdMarksOn(repo, number) {
  const entries = threadOrUnreadable(repo, number);
  if (entries === undefined)
    return "unreadable";
  const standing = readThreadStanding({ readers, thread: () => entries });
  if (!standing.readable)
    return "unreadable";
  const writtenAt = new Map(entries.map((entry) => [entry.id, entry.createdAt]));
  return holdMarks(standing.comments.map((comment) => ({ ...comment, createdAt: writtenAt.get(comment.id) })), holdReads).marks;
}

// src/adapters/github/sub-issue-report.ts
var REPORT_FOLD_OPEN = "<details><summary>Report</summary>";
var REPORT_OPENING = `${LLM_CONTEXT_TAG.write("include")}
${REPORT_FOLD_OPEN}

**Sub-issue #`;
var UNFINISHED_OPENING = `${LLM_CONTEXT_TAG.write("include")}
${REPORT_FOLD_OPEN}

**Unfinished sub-issue #`;

// src/adapters/actions/workflow-change-notice.ts
function log3(message) {
  console.error(`[atomaton-github] ${message}`);
}
var WORKFLOWS_DIR2 = ".github/workflows/";
function workflowChangeNotice() {
  return [
    "Atomaton: this pull request changes files under `.github/workflows/`.",
    "Those changes take effect when this pull request merges, not before \u2014 the checks on this pull request run the workflow definitions as the base branch holds them."
  ].join(" ");
}
function noticeBody() {
  return withLLMContext("exclude", [WORKFLOW_NOTICE_TAG.write("posted"), workflowChangeNotice()].join(`
`));
}
function notifyWorkflowChanges(repo, prNumber) {
  if (!changesWorkflows(repo, prNumber))
    return;
  const view = unnotified(repo, prNumber);
  if (view === undefined)
    return;
  const posted = commentFromView(view, noticeBody());
  if (!posted.ok) {
    log3(`WARN could not post the workflow-change notice on #${prNumber}: ${posted.stderr || posted.stdout}`);
  }
}
function changesWorkflows(repo, prNumber) {
  const { code, stdout } = ghRead("api", `repos/${repo}/pulls/${prNumber}/files?per_page=100`, "--paginate", "--jq", '.[] | [.filename, (.previous_filename // "")] | @json');
  if (code) {
    log3(`WARN could not read the changed files of #${prNumber}; not asking whether they touch a workflow`);
    return false;
  }
  for (const line of stdout.split(`
`)) {
    if (line.trim() === "")
      continue;
    let paths;
    try {
      paths = JSON.parse(line);
    } catch {
      log3(`WARN the changed-file list of #${prNumber} could not be parsed; not asking whether it touches a workflow`);
      return false;
    }
    if (Array.isArray(paths) && paths.some((path) => typeof path === "string" && path.startsWith(WORKFLOWS_DIR2))) {
      return true;
    }
  }
  return false;
}
function unnotified(repo, prNumber) {
  try {
    const view = restandThread(repo, prNumber);
    const posted = view.comments.map(shapeComment).some((entry) => !entry.isHuman && WORKFLOW_NOTICE_TAG.hasProse(entry.body));
    return posted ? undefined : view;
  } catch (error) {
    log3(`WARN could not read the thread of #${prNumber}; leaving the workflow-change notice for a later entry: ${String(error)}`);
    return;
  }
}

// src/domain/machinery/update-follow-up.ts
var FOLLOW_UP_MARKER_PREFIX = "<!-- atomaton:follow-up:";
function followUpMarker(branch, tag) {
  return `${FOLLOW_UP_MARKER_PREFIX}${branch}@${tag} -->`;
}
var UPDATE_BRANCH_PREFIX = "atomaton/update-";
function isUpdateBranch(name) {
  return name.startsWith(UPDATE_BRANCH_PREFIX);
}
function followUpTitle(tag) {
  return `Restore the local changes ${tag} overwrote`;
}
function followUpTitleQuery(tag) {
  return `"${followUpTitle(tag)}" in:title`;
}
// src/adapters/github/freeze-gate.ts
function freezeOn(repo, number) {
  const chain = readStartChain(repo, number);
  const hold = treeHold(chain.map((node) => node.read ? node : { number: node.number }), Number.NEGATIVE_INFINITY);
  if (hold.kind === "frozen")
    return { kind: "frozen", node: hold.node };
  for (const node of chain) {
    if (!node.read)
      return { kind: "unknown", why: node.why };
    if (node.threadUnread)
      return { kind: "unknown", why: `could not read the thread on #${node.number}` };
  }
  return { kind: "clear" };
}
function leftFrozen(repo, number, what) {
  const state = freezeOn(repo, number);
  if (state.kind !== "frozen")
    return false;
  console.error(`[freeze] #${state.node} is frozen, so ${what} #${number} was not done`);
  return true;
}

// src/adapters/actions/dispatch-targets.ts
function log4(message) {
  console.error(`[atomaton-github] ${message}`);
}
function dispatchPrValidation(repo, prNumber, branch, options = {}) {
  if (leftFrozen(repo, prNumber, "validating"))
    return true;
  notifyWorkflowChanges(repo, prNumber);
  if (options.head !== undefined && validationAlreadyRunning(repo, prNumber, options.head)) {
    log4(`dispatchPrValidation: PR #${prNumber} at ${options.head.slice(0, 7)} is already being validated, ` + "so no second run was started");
    return true;
  }
  const context = `dispatchPrValidation: validating PR #${prNumber}`;
  const dispatchArgs = [
    "--repo",
    repo,
    "-f",
    `number=${prNumber}`,
    "-f",
    `branch=${branch}`,
    "-f",
    `asked_by_person=${options.askedByPerson === true ? "true" : "false"}`,
    "-f",
    `ask=${options.ask ?? ""}`,
    ...options.ciRun === undefined ? [] : ["-f", `ci_run=${options.ciRun}`]
  ];
  const startRun = () => dispatchWorkflowRetrying(context, PR_VALIDATION_WORKFLOW, dispatchArgs, {
    log: log4,
    onRefused: ({ attempt, rejection, error }) => logOp("dispatch-validation-attempt", { number: prNumber, head: options.head, attempt, rejection, error })
  });
  let dispatchedAt = Date.now();
  let result = startRun();
  for (let relaunch = 0;result.started; relaunch++) {
    const verdict = verifyValidationHasJobs(repo, prNumber, dispatchedAt);
    if (verdict.kind !== "no-jobs") {
      if (verdict.kind !== "ok")
        logOp("dispatch-validation-unverified", { number: prNumber, head: options.head, ...verdict });
      return true;
    }
    if (relaunch >= MAX_VALIDATION_RELAUNCHES) {
      logOp("dispatch-validation-no-jobs", { number: prNumber, head: options.head, relaunches: relaunch, runId: verdict.runId });
      log4(`${context}: WARN run ${verdict.runId} still has no jobs after ${relaunch} relaunch(es); giving up`);
      return true;
    }
    log4(`${context}: run ${verdict.runId} has no jobs (${verdict.why}), starting it again (${relaunch + 1} of ${MAX_VALIDATION_RELAUNCHES})`);
    logOp("dispatch-validation-relaunch", { number: prNumber, head: options.head, relaunch: relaunch + 1, runId: verdict.runId });
    dispatchedAt = Date.now();
    result = startRun();
  }
  options.onRefused?.(result.cause);
  const body = withLLMContext("exclude", validationRefusalLines(options.head, `Atomaton: GitHub refused to start CI for this pull request (${result.rejection}, ${result.attempts} attempt(s)). ` + `Started by: ${context}.`, result.cause).join(`
`));
  if (!commentOn(repo, prNumber, body)) {
    log4(`${context}: WARN the refusal could not be recorded on the pull request`);
  }
  return false;
}
var MAX_VALIDATION_RELAUNCHES = 2;
var VERIFY_WAIT_VAR = "ATOMATON_DISPATCH_VERIFY_WAIT_MS";
var VERIFY_LOOKS = 4;
var VERIFY_DEFAULT_WAIT_MS = 1e4;
var CLOCK_SKEW_MS = 5000;
function verifyValidationHasJobs(repo, prNumber, dispatchedAt) {
  const wait = Number(process.env[VERIFY_WAIT_VAR]);
  const fallback = (process.env.ATOMATON_FAKE_GH ?? "").trim() !== "" ? 1 : VERIFY_DEFAULT_WAIT_MS;
  const waitMs = Number.isInteger(wait) && wait > 0 ? wait : fallback;
  let why = "no run for this dispatch was found";
  for (let look = 0;look < VERIFY_LOOKS; look++) {
    Bun.sleepSync(waitMs);
    const found = startedValidationRun(repo, prNumber, dispatchedAt - CLOCK_SKEW_MS);
    if (!found.read) {
      why = `the run listing could not be read: ${found.why}`;
      continue;
    }
    if (found.run === null)
      continue;
    const { id, status, conclusion, createdAt } = found.run;
    const verdict = judgeRun({ status, conclusion, createdAt }, () => runHasJobs(repo, id), Date.now(), 0);
    if (verdict.kind === "unknown")
      return { kind: "unknown", why: `run ${id}: ${verdict.why}` };
    if (verdict.kind === "alive" || !verdict.stranded)
      return { kind: "ok" };
    why = verdict.why;
    if (status === "queued" && look < VERIFY_LOOKS - 1) {
      why = "no jobs yet";
      continue;
    }
    return { kind: "no-jobs", runId: id, why };
  }
  return { kind: "unknown", why };
}
function validationAlreadyRunning(repo, prNumber, head) {
  const holdAt = holdAnnouncing(repo, prNumber, head);
  if (holdAt === undefined)
    return false;
  const live = liveValidationRun(repo, prNumber, askingRunId());
  if (!live.read || !live.live)
    return false;
  const announcedAt = Date.parse(holdAt);
  const runAt = Date.parse(live.createdAt);
  return Number.isFinite(announcedAt) && Number.isFinite(runAt) && runAt > announcedAt;
}
function holdAnnouncing(repo, prNumber, head) {
  let comments;
  try {
    comments = listComments(repo, prNumber);
  } catch {
    return;
  }
  for (const comment of comments) {
    const body = comment.body ?? "";
    if (!HOLD_TAG.hasProse(body))
      continue;
    if (HOLD_TAG.readProse(body)?.head !== head)
      continue;
    return comment.created_at ?? "";
  }
  return;
}

// src/domain/machinery/refused-paths.ts
var REFUSAL_WORDS = /refus|scope|permission|denied|declined/i;
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function refusedAbandonedPaths(stderr, abandoned) {
  const lines = stderr.split(`
`).filter((line) => REFUSAL_WORDS.test(line));
  return abandoned.filter((path) => {
    const named = new RegExp(`(?<![\\w./-])${escapeRegExp(path)}(?![\\w/-]|\\.\\w)`);
    return lines.some((line) => named.test(line));
  });
}

// src/entrypoints/machinery/lib/git-read.ts
var REFUSED_TRAILER = "Atomaton-Refused";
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
function commitId(root, commit) {
  const read = gitOrFail(root, ["rev-parse", "--verify", `${commit}^{commit}`], `find the commit ${commit}`);
  return "why" in read ? read : { id: read.stdout.trim() };
}
function committedPaths(root, commit, directory) {
  const listed = gitOrFail(root, ["ls-tree", "-r", "-z", "--name-only", commit, directory], `list ${commit}'s ${directory} files`);
  return "why" in listed ? listed : { paths: listed.stdout.split("\x00").filter((path) => path !== "") };
}
function treeContents(root, commit, paths) {
  const found = commitId(root, commit);
  if ("why" in found)
    return found;
  const requests = [...paths].map((path) => ({ path, object: `${found.id}:${path}` }));
  const contents = new Map;
  if (requests.length === 0)
    return contents;
  const run = Bun.spawnSync({
    cmd: ["git", "-C", root, "cat-file", "--batch"],
    stdin: Buffer.from(requests.map(({ object }) => `${object}
`).join(""), "utf8"),
    stdout: "pipe",
    stderr: "pipe"
  });
  const failed = (reason) => ({ why: `could not read ${found.id.slice(0, 12)}'s tree: ${reason}` });
  if (run.exitCode !== 0)
    return failed(run.stderr?.toString("utf8").trim() || `git exited ${run.exitCode}`);
  const out = run.stdout ?? Buffer.alloc(0);
  let cursor = 0;
  for (const { path, object } of requests) {
    const headerEnd = out.indexOf(10, cursor);
    if (headerEnd < 0)
      return failed(`git's answer ends before ${path}`);
    const header = out.subarray(cursor, headerEnd).toString("utf8");
    cursor = headerEnd + 1;
    if (header === `${object} missing`)
      continue;
    const size = /^[0-9a-f]+ blob (\d+)$/.exec(header)?.[1];
    if (size === undefined)
      return failed(`git answered \`${header}\` for ${path}`);
    const length = Number(size);
    if (cursor + length >= out.length)
      return failed(`git's answer is cut off inside ${path}`);
    contents.set(path, out.subarray(cursor, cursor + length).toString("utf8"));
    cursor += length + 1;
  }
  return contents;
}

// src/domain/machinery/abandoned-files.ts
function classifyLeftovers(leftovers, base, treeContent) {
  const abandoned = [];
  const modified = [];
  for (const path of leftovers) {
    const shipped = base.get(path);
    if (shipped === undefined)
      continue;
    if (treeContent.get(path) === shipped)
      abandoned.push(path);
    else
      modified.push(path);
  }
  return { abandoned, modified };
}

// src/domain/machinery/release-manifest.ts
function noLongerShipped(manifest, tree) {
  const shipped = new Set(manifest.files);
  return [...tree].map((path) => path.replace(/\\/g, "/")).filter((path) => !shipped.has(path)).sort();
}

// src/domain/machinery/update-plan.ts
function planUpdate(base, target, baseFiles, targetFiles, ours) {
  const paths = new Set([...baseFiles.keys(), ...targetFiles.keys()]);
  const entries = [];
  for (const path of [...paths].sort()) {
    const baseContent = baseFiles.get(path);
    const targetContent = targetFiles.get(path);
    const oursContent = ours.get(path);
    let upstream;
    if (baseContent === undefined && targetContent !== undefined)
      upstream = "added";
    else if (baseContent !== undefined && targetContent === undefined)
      upstream = "deleted";
    else if (baseContent === targetContent)
      upstream = "unchanged";
    else
      upstream = "modified";
    const differsFromBase = oursContent !== baseContent;
    const inTheWay = oursContent !== undefined && oursContent !== baseContent;
    let outcome;
    if (upstream === "added") {
      outcome = inTheWay ? "keep" : "add";
    } else if (upstream === "deleted") {
      outcome = oursContent === undefined ? "skip" : inTheWay ? "keep" : "delete";
    } else if (upstream === "unchanged") {
      outcome = "skip";
    } else {
      if (oursContent === undefined)
        outcome = "keep";
      else if (!inTheWay)
        outcome = "take";
      else if (oursContent === targetContent)
        outcome = "skip";
      else
        outcome = "merge";
    }
    entries.push({ path, upstream, oursModified: differsFromBase, outcome });
  }
  const by = (outcome) => entries.filter((e) => e.outcome === outcome).map((e) => e.path);
  return {
    base,
    target,
    entries,
    take: by("take"),
    add: by("add"),
    delete: by("delete"),
    merge: by("merge"),
    kept: entries.filter((e) => e.outcome === "keep"),
    localDifferences: entries.filter((e) => e.oursModified)
  };
}
function restrictPlan(plan, keeps) {
  const entries = plan.entries.filter((entry) => keeps(entry.path));
  const by = (outcome) => entries.filter((e) => e.outcome === outcome).map((e) => e.path);
  return {
    base: plan.base,
    target: plan.target,
    entries,
    take: by("take"),
    add: by("add"),
    delete: by("delete"),
    merge: by("merge"),
    kept: entries.filter((e) => e.outcome === "keep"),
    localDifferences: entries.filter((e) => e.oursModified)
  };
}
function leftoversOf(targetManifest, treePaths) {
  return noLongerShipped(targetManifest, treePaths);
}

// src/domain/machinery/machinery-code.ts
var MACHINERY_CODE_ROOTS = [RUNTIME_ROOT, ".github/workflows"];
function isMachineryCodePath(path) {
  return MACHINERY_CODE_ROOTS.some((root) => path.startsWith(`${root}/`));
}
var MACHINERY_OVERWRITE_EXCEPTIONS = [RELEASE_MANIFEST];
function isOverwrittenByUpdate(path) {
  return isMachineryCodePath(path) || MACHINERY_OVERWRITE_EXCEPTIONS.includes(path);
}
var DEFINITION_PATHS = [
  CONFIG_FILE,
  MODELS_FILE,
  AGENT_DEFINITIONS_DIR,
  DELEGATES_DIR,
  SKILLS_DIR,
  PROMPT_TEMPLATE,
  RULESETS_DIR,
  USER_README
];
function isDefinitionPath(path) {
  return DEFINITION_PATHS.some((entry) => path === entry || path.startsWith(`${entry}/`));
}
function isAgentInstructionPath(path) {
  return [AGENT_DEFINITIONS_DIR, DELEGATES_DIR, SKILLS_DIR, PROMPT_TEMPLATE].some((entry) => path === entry || path.startsWith(`${entry}/`));
}

// src/entrypoints/machinery/lib/overwrite-plan.ts
function overwritePlan(base, target, baseFiles, targetFiles, ours) {
  return restrictPlan(planUpdate(base, target, baseFiles, targetFiles, ours), isOverwrittenByUpdate);
}

// src/domain/machinery/final-verdict.ts
function declaredIn(release, name) {
  if (release.state === "absent")
    return { known: true, declaration: { jobs: [], ownWorkflow: false } };
  if (release.state === "broken")
    return { known: false, why: `${name}'s config.yaml could not be read` };
  const checks = release.config?.checks;
  if (checks !== undefined && checks !== null && typeof checks !== "object") {
    return { known: false, why: `\`checks\` in ${name}'s config.yaml is not a mapping` };
  }
  const section = checks ?? {};
  const own = typeof section.your_workflow === "string" && section.your_workflow.trim() !== "";
  if (section.jobs === undefined || section.jobs === null) {
    return { known: true, declaration: { jobs: [], ownWorkflow: own } };
  }
  if (!Array.isArray(section.jobs)) {
    return { known: false, why: `\`checks.jobs\` in ${name}'s config.yaml is not a list` };
  }
  const jobs = [];
  for (const entry of section.jobs) {
    const jobName = entry?.name;
    if (typeof jobName !== "string" || jobName.trim() === "") {
      return { known: false, why: `\`checks.jobs\` in ${name}'s config.yaml names an entry without a name` };
    }
    jobs.push(jobName.trim());
  }
  return { known: true, declaration: { jobs, ownWorkflow: own } };
}
function checksVerdict(base, target) {
  const from = declaredIn(base, "the release this tree is on");
  const to = declaredIn(target, "the release this pull request takes");
  if (!from.known || !to.known) {
    const why = !from.known ? from.why : to.why;
    return {
      headDecides: false,
      lost: [],
      basis: `The checks this pull request runs are planned from the **default branch's** \`checks\`, not ` + `from this branch's \u2014 GitHub picks the jobs before the pull request's tree is read, which is what ` + `stops a pull request from choosing what checks it. ${why}, so which list decided this green is ` + `not known.`,
      why: `${why}, so no green on this head can be read as a verdict on the checks the tree would have`
    };
  }
  const before = from.declaration;
  const after = to.declaration;
  if (before.ownWorkflow || after.ownWorkflow) {
    return {
      headDecides: true,
      lost: [],
      basis: `\`checks.your_workflow\` runs this repository's own workflow from the pull request's tree rather ` + `than planning ` + `an entry list from the default branch, so the green here is a verdict on the tree this pull ` + `request carries.`,
      why: ""
    };
  }
  const lost = before.jobs.filter((name) => !after.jobs.includes(name));
  const added = after.jobs.filter((name) => !before.jobs.includes(name));
  const basis = `The checks this pull request runs are planned from the **default branch's** \`checks\`, not from this ` + `branch's \u2014 GitHub picks the jobs before the pull request's tree is read, which is what stops a pull ` + `request from choosing what checks it. ` + (lost.length > 0 ? `This release drops ${quote(lost)} from that list, so no run on this head has used the list this ` + `tree would have.` : added.length > 0 ? `This release declares the same entries plus ${quote(added)}, which has not run here yet: it ` + `starts running once this lands.` : `This release declares the same entries${after.jobs.length === 0 ? " \u2014 none" : ""}, so the green here ` + `is a verdict on the checks this tree will have.`);
  return {
    headDecides: lost.length === 0,
    lost,
    basis,
    why: lost.length === 0 ? "" : `the green on this head was planned from the default branch's \`checks\`, and this release drops ` + `${quote(lost)} from that list \u2014 nothing on this head has run against the list this tree would ` + `have, so that green is not the final verdict and this one is a person's to merge`
  };
}
function quote(names) {
  const shown = names.map((name) => `\`${name}\``);
  if (shown.length <= 1)
    return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

// src/domain/delivery/setup-lines.ts
var SIGNS = [
  [/\bsudo\b/, "sudo \u3092\u4F7F\u3046"],
  [/\b(apt|apt-get|apk|dnf|yum|snap)\b[^\n;&|]*\s(install|add|update|upgrade)\b/, "\u30B7\u30B9\u30C6\u30E0\u30D1\u30C3\u30B1\u30FC\u30B8\u3092\u5165\u308C\u308B"],
  [
    /\b(npm|pnpm|bun)\b[^\n;&|]*\s(-g|--global)\b|\byarn\s+global\b|(?<![\w/.-])(pip3?|python3?\s+-m\s+pip)\s+install\b|\b(gem|cargo|go)\s+install\b|\bcorepack\s+enable\b/,
    "\u30B0\u30ED\u30FC\u30D0\u30EB\u306B\u5165\u308C\u308B"
  ],
  [/\$\{?GITHUB_(ENV|PATH)\b/, "$GITHUB_ENV \u304B $GITHUB_PATH \u306B\u66F8\u304F"],
  [/\$\{?HOME\b|(^|[\s=:'"])~\//, "$HOME \u3092\u4F7F\u3046"]
];
function setupLinesToMove(commands) {
  return commands.flatMap((command) => {
    if (typeof command !== "string")
      return [];
    const reasons = SIGNS.filter(([sign]) => sign.test(command)).map(([, reason]) => reason);
    return reasons.length > 0 ? [{ command, reason: reasons.join("\u3001") }] : [];
  });
}

// src/domain/work/opened-by.ts
function openedByValue(agent, runUrl = "") {
  const who = agent.trim();
  if (!who)
    return "";
  const url = runUrl.trim();
  return url ? `[\`${who}\`](${url})` : `\`${who}\``;
}
function openedByFootnote(who) {
  return who ? `
---
_Opened by ${who}_
` : "";
}

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync as existsSync4, mkdtempSync as mkdtempSync2, readFileSync as readFileSync7, rmSync as rmSync3 } from "fs";
import { tmpdir as tmpdir2 } from "os";
import { join as join3 } from "path";

// src/entrypoints/machinery/lib/zip-read.ts
import { readFileSync as readFileSync6 } from "fs";
import { inflateRawSync } from "zlib";
var EOCD_SIG = 101010256;
var CENTRAL_SIG = 33639248;
var LOCAL_SIG = 67324752;
var EOCD_MAX_SEARCH = 22 + 65535;
function readFileEntries(path) {
  let buf;
  try {
    buf = readFileSync6(path);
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
function log5(message) {
  console.error(`[release-files] ${message}`);
}
var UPSTREAM_REPOSITORY = "yuma-seno/atomaton";
var ASSET_NAME = "atomaton-delivery.zip";
var NO_SUCH_ASSET = /release not found|no assets match|HTTP 404/i;
function releaseFiles(tag) {
  const dir = mkdtempSync2(join3(tmpdir2(), "atomaton-release-"));
  try {
    const downloaded = ghRead("release", "download", tag, "-R", UPSTREAM_REPOSITORY, "-p", ASSET_NAME, "-D", dir);
    if (downloaded.code !== 0) {
      const said = downloaded.stderr.trim() || `gh exited ${downloaded.code}`;
      return { why: `could not download ${tag}'s ${ASSET_NAME}: ${said}`, unfetched: !NO_SUCH_ASSET.test(said) };
    }
    const asset = join3(dir, ASSET_NAME);
    if (!existsSync4(asset)) {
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
      rmSync3(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  }
}
function readLocalManifest() {
  const path = machineryPath(RELEASE_MANIFEST);
  if (!existsSync4(path)) {
    return { why: `${path} is missing, so this tree cannot say which release it came from` };
  }
  try {
    const parsed = JSON.parse(readFileSync7(path, "utf8"));
    if (typeof parsed.version !== "string" || !parsed.version || !Array.isArray(parsed.files)) {
      return { why: `${path} does not hold a version and a file list` };
    }
    return { manifest: { version: parsed.version, files: parsed.files.map(String) } };
  } catch (error) {
    return { why: `${path} could not be parsed: ${error.message}` };
  }
}
function latestReleaseTag() {
  const result = ghRead("api", `repos/${UPSTREAM_REPOSITORY}/releases/latest`, "--jq", ".tag_name");
  if (result.code !== 0) {
    log5(`WARN could not read ${UPSTREAM_REPOSITORY}'s latest release: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  const tag = result.stdout.trim();
  return tag === "" ? null : tag;
}

// node_modules/zod/v3/helpers/util.js
var util;
(function(util) {
  util.assertEqual = (_) => {};
  function assertIs(_arg) {}
  util.assertIs = assertIs;
  function assertNever(_x) {
    throw new Error;
  }
  util.assertNever = assertNever;
  util.arrayToEnum = (items) => {
    const obj = {};
    for (const item of items) {
      obj[item] = item;
    }
    return obj;
  };
  util.getValidEnumValues = (obj) => {
    const validKeys = util.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
    const filtered = {};
    for (const k of validKeys) {
      filtered[k] = obj[k];
    }
    return util.objectValues(filtered);
  };
  util.objectValues = (obj) => {
    return util.objectKeys(obj).map(function(e) {
      return obj[e];
    });
  };
  util.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object) => {
    const keys = [];
    for (const key in object) {
      if (Object.prototype.hasOwnProperty.call(object, key)) {
        keys.push(key);
      }
    }
    return keys;
  };
  util.find = (arr, checker) => {
    for (const item of arr) {
      if (checker(item))
        return item;
    }
    return;
  };
  util.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && Number.isFinite(val) && Math.floor(val) === val;
  function joinValues(array, separator = " | ") {
    return array.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
  }
  util.joinValues = joinValues;
  util.jsonStringifyReplacer = (_, value) => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    return value;
  };
})(util || (util = {}));
var objectUtil;
(function(objectUtil) {
  objectUtil.mergeShapes = (first, second) => {
    return {
      ...first,
      ...second
    };
  };
})(objectUtil || (objectUtil = {}));
var ZodParsedType = util.arrayToEnum([
  "string",
  "nan",
  "number",
  "integer",
  "float",
  "boolean",
  "date",
  "bigint",
  "symbol",
  "function",
  "undefined",
  "null",
  "array",
  "object",
  "unknown",
  "promise",
  "void",
  "never",
  "map",
  "set"
]);
var getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return ZodParsedType.undefined;
    case "string":
      return ZodParsedType.string;
    case "number":
      return Number.isNaN(data) ? ZodParsedType.nan : ZodParsedType.number;
    case "boolean":
      return ZodParsedType.boolean;
    case "function":
      return ZodParsedType.function;
    case "bigint":
      return ZodParsedType.bigint;
    case "symbol":
      return ZodParsedType.symbol;
    case "object":
      if (Array.isArray(data)) {
        return ZodParsedType.array;
      }
      if (data === null) {
        return ZodParsedType.null;
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return ZodParsedType.promise;
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return ZodParsedType.map;
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return ZodParsedType.set;
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return ZodParsedType.date;
      }
      return ZodParsedType.object;
    default:
      return ZodParsedType.unknown;
  }
};

// node_modules/zod/v3/ZodError.js
var ZodIssueCode = util.arrayToEnum([
  "invalid_type",
  "invalid_literal",
  "custom",
  "invalid_union",
  "invalid_union_discriminator",
  "invalid_enum_value",
  "unrecognized_keys",
  "invalid_arguments",
  "invalid_return_type",
  "invalid_date",
  "invalid_string",
  "too_small",
  "too_big",
  "invalid_intersection_types",
  "not_multiple_of",
  "not_finite"
]);
class ZodError extends Error {
  get errors() {
    return this.issues;
  }
  constructor(issues) {
    super();
    this.issues = [];
    this.addIssue = (sub) => {
      this.issues = [...this.issues, sub];
    };
    this.addIssues = (subs = []) => {
      this.issues = [...this.issues, ...subs];
    };
    const actualProto = new.target.prototype;
    if (Object.setPrototypeOf) {
      Object.setPrototypeOf(this, actualProto);
    } else {
      this.__proto__ = actualProto;
    }
    this.name = "ZodError";
    this.issues = issues;
  }
  format(_mapper) {
    const mapper = _mapper || function(issue) {
      return issue.message;
    };
    const fieldErrors = { _errors: [] };
    const processError = (error) => {
      for (const issue of error.issues) {
        if (issue.code === "invalid_union") {
          issue.unionErrors.map(processError);
        } else if (issue.code === "invalid_return_type") {
          processError(issue.returnTypeError);
        } else if (issue.code === "invalid_arguments") {
          processError(issue.argumentsError);
        } else if (issue.path.length === 0) {
          fieldErrors._errors.push(mapper(issue));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < issue.path.length) {
            const el = issue.path[i];
            const terminal = i === issue.path.length - 1;
            if (!terminal) {
              curr[el] = curr[el] || { _errors: [] };
            } else {
              curr[el] = curr[el] || { _errors: [] };
              curr[el]._errors.push(mapper(issue));
            }
            curr = curr[el];
            i++;
          }
        }
      }
    };
    processError(this);
    return fieldErrors;
  }
  static assert(value) {
    if (!(value instanceof ZodError)) {
      throw new Error(`Not a ZodError: ${value}`);
    }
  }
  toString() {
    return this.message;
  }
  get message() {
    return JSON.stringify(this.issues, util.jsonStringifyReplacer, 2);
  }
  get isEmpty() {
    return this.issues.length === 0;
  }
  flatten(mapper = (issue) => issue.message) {
    const fieldErrors = {};
    const formErrors = [];
    for (const sub of this.issues) {
      if (sub.path.length > 0) {
        const firstEl = sub.path[0];
        fieldErrors[firstEl] = fieldErrors[firstEl] || [];
        fieldErrors[firstEl].push(mapper(sub));
      } else {
        formErrors.push(mapper(sub));
      }
    }
    return { formErrors, fieldErrors };
  }
  get formErrors() {
    return this.flatten();
  }
}
ZodError.create = (issues) => {
  const error = new ZodError(issues);
  return error;
};

// node_modules/zod/v3/locales/en.js
var errorMap = (issue, _ctx) => {
  let message;
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === ZodParsedType.undefined) {
        message = "Required";
      } else {
        message = `Expected ${issue.expected}, received ${issue.received}`;
      }
      break;
    case ZodIssueCode.invalid_literal:
      message = `Invalid literal value, expected ${JSON.stringify(issue.expected, util.jsonStringifyReplacer)}`;
      break;
    case ZodIssueCode.unrecognized_keys:
      message = `Unrecognized key(s) in object: ${util.joinValues(issue.keys, ", ")}`;
      break;
    case ZodIssueCode.invalid_union:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_union_discriminator:
      message = `Invalid discriminator value. Expected ${util.joinValues(issue.options)}`;
      break;
    case ZodIssueCode.invalid_enum_value:
      message = `Invalid enum value. Expected ${util.joinValues(issue.options)}, received '${issue.received}'`;
      break;
    case ZodIssueCode.invalid_arguments:
      message = `Invalid function arguments`;
      break;
    case ZodIssueCode.invalid_return_type:
      message = `Invalid function return type`;
      break;
    case ZodIssueCode.invalid_date:
      message = `Invalid date`;
      break;
    case ZodIssueCode.invalid_string:
      if (typeof issue.validation === "object") {
        if ("includes" in issue.validation) {
          message = `Invalid input: must include "${issue.validation.includes}"`;
          if (typeof issue.validation.position === "number") {
            message = `${message} at one or more positions greater than or equal to ${issue.validation.position}`;
          }
        } else if ("startsWith" in issue.validation) {
          message = `Invalid input: must start with "${issue.validation.startsWith}"`;
        } else if ("endsWith" in issue.validation) {
          message = `Invalid input: must end with "${issue.validation.endsWith}"`;
        } else {
          util.assertNever(issue.validation);
        }
      } else if (issue.validation !== "regex") {
        message = `Invalid ${issue.validation}`;
      } else {
        message = "Invalid";
      }
      break;
    case ZodIssueCode.too_small:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `more than`} ${issue.minimum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `over`} ${issue.minimum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "bigint")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${new Date(Number(issue.minimum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.too_big:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `less than`} ${issue.maximum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `under`} ${issue.maximum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "bigint")
        message = `BigInt must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly` : issue.inclusive ? `smaller than or equal to` : `smaller than`} ${new Date(Number(issue.maximum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.custom:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_intersection_types:
      message = `Intersection results could not be merged`;
      break;
    case ZodIssueCode.not_multiple_of:
      message = `Number must be a multiple of ${issue.multipleOf}`;
      break;
    case ZodIssueCode.not_finite:
      message = "Number must be finite";
      break;
    default:
      message = _ctx.defaultError;
      util.assertNever(issue);
  }
  return { message };
};
var en_default = errorMap;

// node_modules/zod/v3/errors.js
var overrideErrorMap = en_default;
function getErrorMap() {
  return overrideErrorMap;
}

// node_modules/zod/v3/helpers/parseUtil.js
var makeIssue = (params) => {
  const { data, path, errorMaps, issueData } = params;
  const fullPath = [...path, ...issueData.path || []];
  const fullIssue = {
    ...issueData,
    path: fullPath
  };
  if (issueData.message !== undefined) {
    return {
      ...issueData,
      path: fullPath,
      message: issueData.message
    };
  }
  let errorMessage = "";
  const maps = errorMaps.filter((m) => !!m).slice().reverse();
  for (const map of maps) {
    errorMessage = map(fullIssue, { data, defaultError: errorMessage }).message;
  }
  return {
    ...issueData,
    path: fullPath,
    message: errorMessage
  };
};
function addIssueToContext(ctx, issueData) {
  const overrideMap = getErrorMap();
  const issue = makeIssue({
    issueData,
    data: ctx.data,
    path: ctx.path,
    errorMaps: [
      ctx.common.contextualErrorMap,
      ctx.schemaErrorMap,
      overrideMap,
      overrideMap === en_default ? undefined : en_default
    ].filter((x) => !!x)
  });
  ctx.common.issues.push(issue);
}

class ParseStatus {
  constructor() {
    this.value = "valid";
  }
  dirty() {
    if (this.value === "valid")
      this.value = "dirty";
  }
  abort() {
    if (this.value !== "aborted")
      this.value = "aborted";
  }
  static mergeArray(status, results) {
    const arrayValue = [];
    for (const s of results) {
      if (s.status === "aborted")
        return INVALID;
      if (s.status === "dirty")
        status.dirty();
      arrayValue.push(s.value);
    }
    return { status: status.value, value: arrayValue };
  }
  static async mergeObjectAsync(status, pairs) {
    const syncPairs = [];
    for (const pair of pairs) {
      const key = await pair.key;
      const value = await pair.value;
      syncPairs.push({
        key,
        value
      });
    }
    return ParseStatus.mergeObjectSync(status, syncPairs);
  }
  static mergeObjectSync(status, pairs) {
    const finalObject = {};
    for (const pair of pairs) {
      const { key, value } = pair;
      if (key.status === "aborted")
        return INVALID;
      if (value.status === "aborted")
        return INVALID;
      if (key.status === "dirty")
        status.dirty();
      if (value.status === "dirty")
        status.dirty();
      if (key.value !== "__proto__" && (typeof value.value !== "undefined" || pair.alwaysSet)) {
        finalObject[key.value] = value.value;
      }
    }
    return { status: status.value, value: finalObject };
  }
}
var INVALID = Object.freeze({
  status: "aborted"
});
var DIRTY = (value) => ({ status: "dirty", value });
var OK = (value) => ({ status: "valid", value });
var isAborted = (x) => x.status === "aborted";
var isDirty = (x) => x.status === "dirty";
var isValid = (x) => x.status === "valid";
var isAsync = (x) => typeof Promise !== "undefined" && x instanceof Promise;

// node_modules/zod/v3/helpers/errorUtil.js
var errorUtil;
(function(errorUtil) {
  errorUtil.errToObj = (message) => typeof message === "string" ? { message } : message || {};
  errorUtil.toString = (message) => typeof message === "string" ? message : message?.message;
})(errorUtil || (errorUtil = {}));

// node_modules/zod/v3/types.js
class ParseInputLazyPath {
  constructor(parent, value, path, key) {
    this._cachedPath = [];
    this.parent = parent;
    this.data = value;
    this._path = path;
    this._key = key;
  }
  get path() {
    if (!this._cachedPath.length) {
      if (Array.isArray(this._key)) {
        this._cachedPath.push(...this._path, ...this._key);
      } else {
        this._cachedPath.push(...this._path, this._key);
      }
    }
    return this._cachedPath;
  }
}
var handleResult = (ctx, result) => {
  if (isValid(result)) {
    return { success: true, data: result.value };
  } else {
    if (!ctx.common.issues.length) {
      throw new Error("Validation failed but no issues detected.");
    }
    return {
      success: false,
      get error() {
        if (this._error)
          return this._error;
        const error = new ZodError(ctx.common.issues);
        this._error = error;
        return this._error;
      }
    };
  }
};
function processCreateParams(params) {
  if (!params)
    return {};
  const { errorMap, invalid_type_error, required_error, description } = params;
  if (errorMap && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap)
    return { errorMap, description };
  const customMap = (iss, ctx) => {
    const { message } = params;
    if (iss.code === "invalid_enum_value") {
      return { message: message ?? ctx.defaultError };
    }
    if (typeof ctx.data === "undefined") {
      return { message: message ?? required_error ?? ctx.defaultError };
    }
    if (iss.code !== "invalid_type")
      return { message: ctx.defaultError };
    return { message: message ?? invalid_type_error ?? ctx.defaultError };
  };
  return { errorMap: customMap, description };
}

class ZodType {
  get description() {
    return this._def.description;
  }
  _getType(input) {
    return getParsedType(input.data);
  }
  _getOrReturnCtx(input, ctx) {
    return ctx || {
      common: input.parent.common,
      data: input.data,
      parsedType: getParsedType(input.data),
      schemaErrorMap: this._def.errorMap,
      path: input.path,
      parent: input.parent
    };
  }
  _processInputParams(input) {
    return {
      status: new ParseStatus,
      ctx: {
        common: input.parent.common,
        data: input.data,
        parsedType: getParsedType(input.data),
        schemaErrorMap: this._def.errorMap,
        path: input.path,
        parent: input.parent
      }
    };
  }
  _parseSync(input) {
    const result = this._parse(input);
    if (isAsync(result)) {
      throw new Error("Synchronous parse encountered promise.");
    }
    return result;
  }
  _parseAsync(input) {
    const result = this._parse(input);
    return Promise.resolve(result);
  }
  parse(data, params) {
    const result = this.safeParse(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  safeParse(data, params) {
    const ctx = {
      common: {
        issues: [],
        async: params?.async ?? false,
        contextualErrorMap: params?.errorMap
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const result = this._parseSync({ data, path: ctx.path, parent: ctx });
    return handleResult(ctx, result);
  }
  "~validate"(data) {
    const ctx = {
      common: {
        issues: [],
        async: !!this["~standard"].async
      },
      path: [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    if (!this["~standard"].async) {
      try {
        const result = this._parseSync({ data, path: [], parent: ctx });
        return isValid(result) ? {
          value: result.value
        } : {
          issues: ctx.common.issues
        };
      } catch (err) {
        if (err?.message?.toLowerCase()?.includes("encountered")) {
          this["~standard"].async = true;
        }
        ctx.common = {
          issues: [],
          async: true
        };
      }
    }
    return this._parseAsync({ data, path: [], parent: ctx }).then((result) => isValid(result) ? {
      value: result.value
    } : {
      issues: ctx.common.issues
    });
  }
  async parseAsync(data, params) {
    const result = await this.safeParseAsync(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  async safeParseAsync(data, params) {
    const ctx = {
      common: {
        issues: [],
        contextualErrorMap: params?.errorMap,
        async: true
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const maybeAsyncResult = this._parse({ data, path: ctx.path, parent: ctx });
    const result = await (isAsync(maybeAsyncResult) ? maybeAsyncResult : Promise.resolve(maybeAsyncResult));
    return handleResult(ctx, result);
  }
  refine(check, message) {
    const getIssueProperties = (val) => {
      if (typeof message === "string" || typeof message === "undefined") {
        return { message };
      } else if (typeof message === "function") {
        return message(val);
      } else {
        return message;
      }
    };
    return this._refinement((val, ctx) => {
      const result = check(val);
      const setError = () => ctx.addIssue({
        code: ZodIssueCode.custom,
        ...getIssueProperties(val)
      });
      if (typeof Promise !== "undefined" && result instanceof Promise) {
        return result.then((data) => {
          if (!data) {
            setError();
            return false;
          } else {
            return true;
          }
        });
      }
      if (!result) {
        setError();
        return false;
      } else {
        return true;
      }
    });
  }
  refinement(check, refinementData) {
    return this._refinement((val, ctx) => {
      if (!check(val)) {
        ctx.addIssue(typeof refinementData === "function" ? refinementData(val, ctx) : refinementData);
        return false;
      } else {
        return true;
      }
    });
  }
  _refinement(refinement) {
    return new ZodEffects({
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "refinement", refinement }
    });
  }
  superRefine(refinement) {
    return this._refinement(refinement);
  }
  constructor(def) {
    this.spa = this.safeParseAsync;
    this._def = def;
    this.parse = this.parse.bind(this);
    this.safeParse = this.safeParse.bind(this);
    this.parseAsync = this.parseAsync.bind(this);
    this.safeParseAsync = this.safeParseAsync.bind(this);
    this.spa = this.spa.bind(this);
    this.refine = this.refine.bind(this);
    this.refinement = this.refinement.bind(this);
    this.superRefine = this.superRefine.bind(this);
    this.optional = this.optional.bind(this);
    this.nullable = this.nullable.bind(this);
    this.nullish = this.nullish.bind(this);
    this.array = this.array.bind(this);
    this.promise = this.promise.bind(this);
    this.or = this.or.bind(this);
    this.and = this.and.bind(this);
    this.transform = this.transform.bind(this);
    this.brand = this.brand.bind(this);
    this.default = this.default.bind(this);
    this.catch = this.catch.bind(this);
    this.describe = this.describe.bind(this);
    this.pipe = this.pipe.bind(this);
    this.readonly = this.readonly.bind(this);
    this.isNullable = this.isNullable.bind(this);
    this.isOptional = this.isOptional.bind(this);
    this["~standard"] = {
      version: 1,
      vendor: "zod",
      validate: (data) => this["~validate"](data)
    };
  }
  optional() {
    return ZodOptional.create(this, this._def);
  }
  nullable() {
    return ZodNullable.create(this, this._def);
  }
  nullish() {
    return this.nullable().optional();
  }
  array() {
    return ZodArray.create(this);
  }
  promise() {
    return ZodPromise.create(this, this._def);
  }
  or(option) {
    return ZodUnion.create([this, option], this._def);
  }
  and(incoming) {
    return ZodIntersection.create(this, incoming, this._def);
  }
  transform(transform) {
    return new ZodEffects({
      ...processCreateParams(this._def),
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "transform", transform }
    });
  }
  default(def) {
    const defaultValueFunc = typeof def === "function" ? def : () => def;
    return new ZodDefault({
      ...processCreateParams(this._def),
      innerType: this,
      defaultValue: defaultValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodDefault
    });
  }
  brand() {
    return new ZodBranded({
      typeName: ZodFirstPartyTypeKind.ZodBranded,
      type: this,
      ...processCreateParams(this._def)
    });
  }
  catch(def) {
    const catchValueFunc = typeof def === "function" ? def : () => def;
    return new ZodCatch({
      ...processCreateParams(this._def),
      innerType: this,
      catchValue: catchValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodCatch
    });
  }
  describe(description) {
    const This = this.constructor;
    return new This({
      ...this._def,
      description
    });
  }
  pipe(target) {
    return ZodPipeline.create(this, target);
  }
  readonly() {
    return ZodReadonly.create(this);
  }
  isOptional() {
    return this.safeParse(undefined).success;
  }
  isNullable() {
    return this.safeParse(null).success;
  }
}
var cuidRegex = /^c[^\s-]{8,}$/i;
var cuid2Regex = /^[0-9a-z]+$/;
var ulidRegex = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
var uuidRegex = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/i;
var nanoidRegex = /^[a-z0-9_-]{21}$/i;
var jwtRegex = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]*$/;
var durationRegex = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
var emailRegex = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
var _emojiRegex = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
var emojiRegex;
var ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv4CidrRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/(3[0-2]|[12]?[0-9])$/;
var ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
var ipv6CidrRegex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64Regex = /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;
var base64urlRegex = /^([0-9a-zA-Z-_]{4})*(([0-9a-zA-Z-_]{2}(==)?)|([0-9a-zA-Z-_]{3}(=)?))?$/;
var dateRegexSource = `((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))`;
var dateRegex = new RegExp(`^${dateRegexSource}$`);
function timeRegexSource(args) {
  let secondsRegexSource = `[0-5]\\d`;
  if (args.precision) {
    secondsRegexSource = `${secondsRegexSource}\\.\\d{${args.precision}}`;
  } else if (args.precision == null) {
    secondsRegexSource = `${secondsRegexSource}(\\.\\d+)?`;
  }
  const secondsQuantifier = args.precision ? "+" : "?";
  return `([01]\\d|2[0-3]):[0-5]\\d(:${secondsRegexSource})${secondsQuantifier}`;
}
function timeRegex(args) {
  return new RegExp(`^${timeRegexSource(args)}$`);
}
function datetimeRegex(args) {
  let regex = `${dateRegexSource}T${timeRegexSource(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
function isValidIP(ip, version) {
  if ((version === "v4" || !version) && ipv4Regex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6Regex.test(ip)) {
    return true;
  }
  return false;
}
function isValidJWT(jwt, alg) {
  if (!jwtRegex.test(jwt))
    return false;
  try {
    const [header] = jwt.split(".");
    if (!header)
      return false;
    const base64 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base64));
    if (typeof decoded !== "object" || decoded === null)
      return false;
    if ("typ" in decoded && decoded?.typ !== "JWT")
      return false;
    if (!decoded.alg)
      return false;
    if (alg && decoded.alg !== alg)
      return false;
    return true;
  } catch {
    return false;
  }
}
function isValidCidr(ip, version) {
  if ((version === "v4" || !version) && ipv4CidrRegex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6CidrRegex.test(ip)) {
    return true;
  }
  return false;
}

class ZodString extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = String(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.string) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.string,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const status = new ParseStatus;
    let ctx = undefined;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.length < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.length > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "length") {
        const tooBig = input.data.length > check.value;
        const tooSmall = input.data.length < check.value;
        if (tooBig || tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          if (tooBig) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          } else if (tooSmall) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          }
          status.dirty();
        }
      } else if (check.kind === "email") {
        if (!emailRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "email",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "emoji") {
        if (!emojiRegex) {
          emojiRegex = new RegExp(_emojiRegex, "u");
        }
        if (!emojiRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "emoji",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "uuid") {
        if (!uuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "uuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "nanoid") {
        if (!nanoidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "nanoid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid") {
        if (!cuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid2") {
        if (!cuid2Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid2",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ulid") {
        if (!ulidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ulid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "url") {
        try {
          new URL(input.data);
        } catch {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "regex") {
        check.regex.lastIndex = 0;
        const testResult = check.regex.test(input.data);
        if (!testResult) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "regex",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "trim") {
        input.data = input.data.trim();
      } else if (check.kind === "includes") {
        if (!input.data.includes(check.value, check.position)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { includes: check.value, position: check.position },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "toLowerCase") {
        input.data = input.data.toLowerCase();
      } else if (check.kind === "toUpperCase") {
        input.data = input.data.toUpperCase();
      } else if (check.kind === "startsWith") {
        if (!input.data.startsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { startsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "endsWith") {
        if (!input.data.endsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { endsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "datetime") {
        const regex = datetimeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "datetime",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "date") {
        const regex = dateRegex;
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "date",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "time") {
        const regex = timeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "time",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "duration") {
        if (!durationRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "duration",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ip") {
        if (!isValidIP(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ip",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "jwt") {
        if (!isValidJWT(input.data, check.alg)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "jwt",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cidr") {
        if (!isValidCidr(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cidr",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64") {
        if (!base64Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64url") {
        if (!base64urlRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _regex(regex, validation, message) {
    return this.refinement((data) => regex.test(data), {
      validation,
      code: ZodIssueCode.invalid_string,
      ...errorUtil.errToObj(message)
    });
  }
  _addCheck(check) {
    return new ZodString({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  email(message) {
    return this._addCheck({ kind: "email", ...errorUtil.errToObj(message) });
  }
  url(message) {
    return this._addCheck({ kind: "url", ...errorUtil.errToObj(message) });
  }
  emoji(message) {
    return this._addCheck({ kind: "emoji", ...errorUtil.errToObj(message) });
  }
  uuid(message) {
    return this._addCheck({ kind: "uuid", ...errorUtil.errToObj(message) });
  }
  nanoid(message) {
    return this._addCheck({ kind: "nanoid", ...errorUtil.errToObj(message) });
  }
  cuid(message) {
    return this._addCheck({ kind: "cuid", ...errorUtil.errToObj(message) });
  }
  cuid2(message) {
    return this._addCheck({ kind: "cuid2", ...errorUtil.errToObj(message) });
  }
  ulid(message) {
    return this._addCheck({ kind: "ulid", ...errorUtil.errToObj(message) });
  }
  base64(message) {
    return this._addCheck({ kind: "base64", ...errorUtil.errToObj(message) });
  }
  base64url(message) {
    return this._addCheck({
      kind: "base64url",
      ...errorUtil.errToObj(message)
    });
  }
  jwt(options) {
    return this._addCheck({ kind: "jwt", ...errorUtil.errToObj(options) });
  }
  ip(options) {
    return this._addCheck({ kind: "ip", ...errorUtil.errToObj(options) });
  }
  cidr(options) {
    return this._addCheck({ kind: "cidr", ...errorUtil.errToObj(options) });
  }
  datetime(options) {
    if (typeof options === "string") {
      return this._addCheck({
        kind: "datetime",
        precision: null,
        offset: false,
        local: false,
        message: options
      });
    }
    return this._addCheck({
      kind: "datetime",
      precision: typeof options?.precision === "undefined" ? null : options?.precision,
      offset: options?.offset ?? false,
      local: options?.local ?? false,
      ...errorUtil.errToObj(options?.message)
    });
  }
  date(message) {
    return this._addCheck({ kind: "date", message });
  }
  time(options) {
    if (typeof options === "string") {
      return this._addCheck({
        kind: "time",
        precision: null,
        message: options
      });
    }
    return this._addCheck({
      kind: "time",
      precision: typeof options?.precision === "undefined" ? null : options?.precision,
      ...errorUtil.errToObj(options?.message)
    });
  }
  duration(message) {
    return this._addCheck({ kind: "duration", ...errorUtil.errToObj(message) });
  }
  regex(regex, message) {
    return this._addCheck({
      kind: "regex",
      regex,
      ...errorUtil.errToObj(message)
    });
  }
  includes(value, options) {
    return this._addCheck({
      kind: "includes",
      value,
      position: options?.position,
      ...errorUtil.errToObj(options?.message)
    });
  }
  startsWith(value, message) {
    return this._addCheck({
      kind: "startsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  endsWith(value, message) {
    return this._addCheck({
      kind: "endsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  min(minLength, message) {
    return this._addCheck({
      kind: "min",
      value: minLength,
      ...errorUtil.errToObj(message)
    });
  }
  max(maxLength, message) {
    return this._addCheck({
      kind: "max",
      value: maxLength,
      ...errorUtil.errToObj(message)
    });
  }
  length(len, message) {
    return this._addCheck({
      kind: "length",
      value: len,
      ...errorUtil.errToObj(message)
    });
  }
  nonempty(message) {
    return this.min(1, errorUtil.errToObj(message));
  }
  trim() {
    return new ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "trim" }]
    });
  }
  toLowerCase() {
    return new ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toLowerCase" }]
    });
  }
  toUpperCase() {
    return new ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toUpperCase" }]
    });
  }
  get isDatetime() {
    return !!this._def.checks.find((ch) => ch.kind === "datetime");
  }
  get isDate() {
    return !!this._def.checks.find((ch) => ch.kind === "date");
  }
  get isTime() {
    return !!this._def.checks.find((ch) => ch.kind === "time");
  }
  get isDuration() {
    return !!this._def.checks.find((ch) => ch.kind === "duration");
  }
  get isEmail() {
    return !!this._def.checks.find((ch) => ch.kind === "email");
  }
  get isURL() {
    return !!this._def.checks.find((ch) => ch.kind === "url");
  }
  get isEmoji() {
    return !!this._def.checks.find((ch) => ch.kind === "emoji");
  }
  get isUUID() {
    return !!this._def.checks.find((ch) => ch.kind === "uuid");
  }
  get isNANOID() {
    return !!this._def.checks.find((ch) => ch.kind === "nanoid");
  }
  get isCUID() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid");
  }
  get isCUID2() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid2");
  }
  get isULID() {
    return !!this._def.checks.find((ch) => ch.kind === "ulid");
  }
  get isIP() {
    return !!this._def.checks.find((ch) => ch.kind === "ip");
  }
  get isCIDR() {
    return !!this._def.checks.find((ch) => ch.kind === "cidr");
  }
  get isBase64() {
    return !!this._def.checks.find((ch) => ch.kind === "base64");
  }
  get isBase64url() {
    return !!this._def.checks.find((ch) => ch.kind === "base64url");
  }
  get minLength() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxLength() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
}
ZodString.create = (params) => {
  return new ZodString({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodString,
    coerce: params?.coerce ?? false,
    ...processCreateParams(params)
  });
};
function floatSafeRemainder(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}

class ZodNumber extends ZodType {
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
    this.step = this.multipleOf;
  }
  _parse(input) {
    if (this._def.coerce) {
      input.data = Number(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.number) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.number,
        received: ctx.parsedType
      });
      return INVALID;
    }
    let ctx = undefined;
    const status = new ParseStatus;
    for (const check of this._def.checks) {
      if (check.kind === "int") {
        if (!util.isInteger(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: "integer",
            received: "float",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (floatSafeRemainder(input.data, check.value) !== 0) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "finite") {
        if (!Number.isFinite(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_finite,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new ZodNumber({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new ZodNumber({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  int(message) {
    return this._addCheck({
      kind: "int",
      message: errorUtil.toString(message)
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
    });
  }
  finite(message) {
    return this._addCheck({
      kind: "finite",
      message: errorUtil.toString(message)
    });
  }
  safe(message) {
    return this._addCheck({
      kind: "min",
      inclusive: true,
      value: Number.MIN_SAFE_INTEGER,
      message: errorUtil.toString(message)
    })._addCheck({
      kind: "max",
      inclusive: true,
      value: Number.MAX_SAFE_INTEGER,
      message: errorUtil.toString(message)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
  get isInt() {
    return !!this._def.checks.find((ch) => ch.kind === "int" || ch.kind === "multipleOf" && util.isInteger(ch.value));
  }
  get isFinite() {
    let max = null;
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "finite" || ch.kind === "int" || ch.kind === "multipleOf") {
        return true;
      } else if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      } else if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return Number.isFinite(min) && Number.isFinite(max);
  }
}
ZodNumber.create = (params) => {
  return new ZodNumber({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodNumber,
    coerce: params?.coerce || false,
    ...processCreateParams(params)
  });
};

class ZodBigInt extends ZodType {
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
  }
  _parse(input) {
    if (this._def.coerce) {
      try {
        input.data = BigInt(input.data);
      } catch {
        return this._getInvalidInput(input);
      }
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.bigint) {
      return this._getInvalidInput(input);
    }
    let ctx = undefined;
    const status = new ParseStatus;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            type: "bigint",
            minimum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            type: "bigint",
            maximum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (input.data % check.value !== BigInt(0)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _getInvalidInput(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.bigint,
      received: ctx.parsedType
    });
    return INVALID;
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new ZodBigInt({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new ZodBigInt({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
}
ZodBigInt.create = (params) => {
  return new ZodBigInt({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodBigInt,
    coerce: params?.coerce ?? false,
    ...processCreateParams(params)
  });
};

class ZodBoolean extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = Boolean(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.boolean) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.boolean,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
}
ZodBoolean.create = (params) => {
  return new ZodBoolean({
    typeName: ZodFirstPartyTypeKind.ZodBoolean,
    coerce: params?.coerce || false,
    ...processCreateParams(params)
  });
};

class ZodDate extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = new Date(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.date) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.date,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (Number.isNaN(input.data.getTime())) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_date
      });
      return INVALID;
    }
    const status = new ParseStatus;
    let ctx = undefined;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.getTime() < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            message: check.message,
            inclusive: true,
            exact: false,
            minimum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.getTime() > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            message: check.message,
            inclusive: true,
            exact: false,
            maximum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return {
      status: status.value,
      value: new Date(input.data.getTime())
    };
  }
  _addCheck(check) {
    return new ZodDate({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  min(minDate, message) {
    return this._addCheck({
      kind: "min",
      value: minDate.getTime(),
      message: errorUtil.toString(message)
    });
  }
  max(maxDate, message) {
    return this._addCheck({
      kind: "max",
      value: maxDate.getTime(),
      message: errorUtil.toString(message)
    });
  }
  get minDate() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min != null ? new Date(min) : null;
  }
  get maxDate() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max != null ? new Date(max) : null;
  }
}
ZodDate.create = (params) => {
  return new ZodDate({
    checks: [],
    coerce: params?.coerce || false,
    typeName: ZodFirstPartyTypeKind.ZodDate,
    ...processCreateParams(params)
  });
};

class ZodSymbol extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.symbol) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.symbol,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
}
ZodSymbol.create = (params) => {
  return new ZodSymbol({
    typeName: ZodFirstPartyTypeKind.ZodSymbol,
    ...processCreateParams(params)
  });
};

class ZodUndefined extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.undefined,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
}
ZodUndefined.create = (params) => {
  return new ZodUndefined({
    typeName: ZodFirstPartyTypeKind.ZodUndefined,
    ...processCreateParams(params)
  });
};

class ZodNull extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.null) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.null,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
}
ZodNull.create = (params) => {
  return new ZodNull({
    typeName: ZodFirstPartyTypeKind.ZodNull,
    ...processCreateParams(params)
  });
};

class ZodAny extends ZodType {
  constructor() {
    super(...arguments);
    this._any = true;
  }
  _parse(input) {
    return OK(input.data);
  }
}
ZodAny.create = (params) => {
  return new ZodAny({
    typeName: ZodFirstPartyTypeKind.ZodAny,
    ...processCreateParams(params)
  });
};

class ZodUnknown extends ZodType {
  constructor() {
    super(...arguments);
    this._unknown = true;
  }
  _parse(input) {
    return OK(input.data);
  }
}
ZodUnknown.create = (params) => {
  return new ZodUnknown({
    typeName: ZodFirstPartyTypeKind.ZodUnknown,
    ...processCreateParams(params)
  });
};

class ZodNever extends ZodType {
  _parse(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.never,
      received: ctx.parsedType
    });
    return INVALID;
  }
}
ZodNever.create = (params) => {
  return new ZodNever({
    typeName: ZodFirstPartyTypeKind.ZodNever,
    ...processCreateParams(params)
  });
};

class ZodVoid extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.void,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
}
ZodVoid.create = (params) => {
  return new ZodVoid({
    typeName: ZodFirstPartyTypeKind.ZodVoid,
    ...processCreateParams(params)
  });
};

class ZodArray extends ZodType {
  _parse(input) {
    const { ctx, status } = this._processInputParams(input);
    const def = this._def;
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (def.exactLength !== null) {
      const tooBig = ctx.data.length > def.exactLength.value;
      const tooSmall = ctx.data.length < def.exactLength.value;
      if (tooBig || tooSmall) {
        addIssueToContext(ctx, {
          code: tooBig ? ZodIssueCode.too_big : ZodIssueCode.too_small,
          minimum: tooSmall ? def.exactLength.value : undefined,
          maximum: tooBig ? def.exactLength.value : undefined,
          type: "array",
          inclusive: true,
          exact: true,
          message: def.exactLength.message
        });
        status.dirty();
      }
    }
    if (def.minLength !== null) {
      if (ctx.data.length < def.minLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.minLength.message
        });
        status.dirty();
      }
    }
    if (def.maxLength !== null) {
      if (ctx.data.length > def.maxLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.maxLength.message
        });
        status.dirty();
      }
    }
    if (ctx.common.async) {
      return Promise.all([...ctx.data].map((item, i) => {
        return def.type._parseAsync(new ParseInputLazyPath(ctx, item, ctx.path, i));
      })).then((result) => {
        return ParseStatus.mergeArray(status, result);
      });
    }
    const result = [...ctx.data].map((item, i) => {
      return def.type._parseSync(new ParseInputLazyPath(ctx, item, ctx.path, i));
    });
    return ParseStatus.mergeArray(status, result);
  }
  get element() {
    return this._def.type;
  }
  min(minLength, message) {
    return new ZodArray({
      ...this._def,
      minLength: { value: minLength, message: errorUtil.toString(message) }
    });
  }
  max(maxLength, message) {
    return new ZodArray({
      ...this._def,
      maxLength: { value: maxLength, message: errorUtil.toString(message) }
    });
  }
  length(len, message) {
    return new ZodArray({
      ...this._def,
      exactLength: { value: len, message: errorUtil.toString(message) }
    });
  }
  nonempty(message) {
    return this.min(1, message);
  }
}
ZodArray.create = (schema, params) => {
  return new ZodArray({
    type: schema,
    minLength: null,
    maxLength: null,
    exactLength: null,
    typeName: ZodFirstPartyTypeKind.ZodArray,
    ...processCreateParams(params)
  });
};
function deepPartialify(schema) {
  if (schema instanceof ZodObject) {
    const newShape = {};
    for (const key in schema.shape) {
      const fieldSchema = schema.shape[key];
      newShape[key] = ZodOptional.create(deepPartialify(fieldSchema));
    }
    return new ZodObject({
      ...schema._def,
      shape: () => newShape
    });
  } else if (schema instanceof ZodArray) {
    return new ZodArray({
      ...schema._def,
      type: deepPartialify(schema.element)
    });
  } else if (schema instanceof ZodOptional) {
    return ZodOptional.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodNullable) {
    return ZodNullable.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodTuple) {
    return ZodTuple.create(schema.items.map((item) => deepPartialify(item)));
  } else {
    return schema;
  }
}

class ZodObject extends ZodType {
  constructor() {
    super(...arguments);
    this._cached = null;
    this.nonstrict = this.passthrough;
    this.augment = this.extend;
  }
  _getCached() {
    if (this._cached !== null)
      return this._cached;
    const shape = this._def.shape();
    const keys = util.objectKeys(shape);
    this._cached = { shape, keys };
    return this._cached;
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.object) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const { status, ctx } = this._processInputParams(input);
    const { shape, keys: shapeKeys } = this._getCached();
    const extraKeys = [];
    if (!(this._def.catchall instanceof ZodNever && this._def.unknownKeys === "strip")) {
      for (const key in ctx.data) {
        if (!shapeKeys.includes(key)) {
          extraKeys.push(key);
        }
      }
    }
    const pairs = [];
    for (const key of shapeKeys) {
      const keyValidator = shape[key];
      const value = ctx.data[key];
      pairs.push({
        key: { status: "valid", value: key },
        value: keyValidator._parse(new ParseInputLazyPath(ctx, value, ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (this._def.catchall instanceof ZodNever) {
      const unknownKeys = this._def.unknownKeys;
      if (unknownKeys === "passthrough") {
        for (const key of extraKeys) {
          pairs.push({
            key: { status: "valid", value: key },
            value: { status: "valid", value: ctx.data[key] }
          });
        }
      } else if (unknownKeys === "strict") {
        if (extraKeys.length > 0) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.unrecognized_keys,
            keys: extraKeys
          });
          status.dirty();
        }
      } else if (unknownKeys === "strip") {} else {
        throw new Error(`Internal ZodObject error: invalid unknownKeys value.`);
      }
    } else {
      const catchall = this._def.catchall;
      for (const key of extraKeys) {
        const value = ctx.data[key];
        pairs.push({
          key: { status: "valid", value: key },
          value: catchall._parse(new ParseInputLazyPath(ctx, value, ctx.path, key)),
          alwaysSet: key in ctx.data
        });
      }
    }
    if (ctx.common.async) {
      return Promise.resolve().then(async () => {
        const syncPairs = [];
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          syncPairs.push({
            key,
            value,
            alwaysSet: pair.alwaysSet
          });
        }
        return syncPairs;
      }).then((syncPairs) => {
        return ParseStatus.mergeObjectSync(status, syncPairs);
      });
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get shape() {
    return this._def.shape();
  }
  strict(message) {
    errorUtil.errToObj;
    return new ZodObject({
      ...this._def,
      unknownKeys: "strict",
      ...message !== undefined ? {
        errorMap: (issue, ctx) => {
          const defaultError = this._def.errorMap?.(issue, ctx).message ?? ctx.defaultError;
          if (issue.code === "unrecognized_keys")
            return {
              message: errorUtil.errToObj(message).message ?? defaultError
            };
          return {
            message: defaultError
          };
        }
      } : {}
    });
  }
  strip() {
    return new ZodObject({
      ...this._def,
      unknownKeys: "strip"
    });
  }
  passthrough() {
    return new ZodObject({
      ...this._def,
      unknownKeys: "passthrough"
    });
  }
  extend(augmentation) {
    return new ZodObject({
      ...this._def,
      shape: () => ({
        ...this._def.shape(),
        ...augmentation
      })
    });
  }
  merge(merging) {
    const merged = new ZodObject({
      unknownKeys: merging._def.unknownKeys,
      catchall: merging._def.catchall,
      shape: () => ({
        ...this._def.shape(),
        ...merging._def.shape()
      }),
      typeName: ZodFirstPartyTypeKind.ZodObject
    });
    return merged;
  }
  setKey(key, schema) {
    return this.augment({ [key]: schema });
  }
  catchall(index) {
    return new ZodObject({
      ...this._def,
      catchall: index
    });
  }
  pick(mask) {
    const shape = {};
    for (const key of util.objectKeys(mask)) {
      if (mask[key] && this.shape[key]) {
        shape[key] = this.shape[key];
      }
    }
    return new ZodObject({
      ...this._def,
      shape: () => shape
    });
  }
  omit(mask) {
    const shape = {};
    for (const key of util.objectKeys(this.shape)) {
      if (!mask[key]) {
        shape[key] = this.shape[key];
      }
    }
    return new ZodObject({
      ...this._def,
      shape: () => shape
    });
  }
  deepPartial() {
    return deepPartialify(this);
  }
  partial(mask) {
    const newShape = {};
    for (const key of util.objectKeys(this.shape)) {
      const fieldSchema = this.shape[key];
      if (mask && !mask[key]) {
        newShape[key] = fieldSchema;
      } else {
        newShape[key] = fieldSchema.optional();
      }
    }
    return new ZodObject({
      ...this._def,
      shape: () => newShape
    });
  }
  required(mask) {
    const newShape = {};
    for (const key of util.objectKeys(this.shape)) {
      if (mask && !mask[key]) {
        newShape[key] = this.shape[key];
      } else {
        const fieldSchema = this.shape[key];
        let newField = fieldSchema;
        while (newField instanceof ZodOptional) {
          newField = newField._def.innerType;
        }
        newShape[key] = newField;
      }
    }
    return new ZodObject({
      ...this._def,
      shape: () => newShape
    });
  }
  keyof() {
    return createZodEnum(util.objectKeys(this.shape));
  }
}
ZodObject.create = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.strictCreate = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
    unknownKeys: "strict",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.lazycreate = (shape, params) => {
  return new ZodObject({
    shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};

class ZodUnion extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const options = this._def.options;
    function handleResults(results) {
      for (const result of results) {
        if (result.result.status === "valid") {
          return result.result;
        }
      }
      for (const result of results) {
        if (result.result.status === "dirty") {
          ctx.common.issues.push(...result.ctx.common.issues);
          return result.result;
        }
      }
      const unionErrors = results.map((result) => new ZodError(result.ctx.common.issues));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
    if (ctx.common.async) {
      return Promise.all(options.map(async (option) => {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        return {
          result: await option._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: childCtx
          }),
          ctx: childCtx
        };
      })).then(handleResults);
    } else {
      let dirty = undefined;
      const issues = [];
      for (const option of options) {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        const result = option._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: childCtx
        });
        if (result.status === "valid") {
          return result;
        } else if (result.status === "dirty" && !dirty) {
          dirty = { result, ctx: childCtx };
        }
        if (childCtx.common.issues.length) {
          issues.push(childCtx.common.issues);
        }
      }
      if (dirty) {
        ctx.common.issues.push(...dirty.ctx.common.issues);
        return dirty.result;
      }
      const unionErrors = issues.map((issues) => new ZodError(issues));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
  }
  get options() {
    return this._def.options;
  }
}
ZodUnion.create = (types, params) => {
  return new ZodUnion({
    options: types,
    typeName: ZodFirstPartyTypeKind.ZodUnion,
    ...processCreateParams(params)
  });
};
var getDiscriminator = (type) => {
  if (type instanceof ZodLazy) {
    return getDiscriminator(type.schema);
  } else if (type instanceof ZodEffects) {
    return getDiscriminator(type.innerType());
  } else if (type instanceof ZodLiteral) {
    return [type.value];
  } else if (type instanceof ZodEnum) {
    return type.options;
  } else if (type instanceof ZodNativeEnum) {
    return util.objectValues(type.enum);
  } else if (type instanceof ZodDefault) {
    return getDiscriminator(type._def.innerType);
  } else if (type instanceof ZodUndefined) {
    return [undefined];
  } else if (type instanceof ZodNull) {
    return [null];
  } else if (type instanceof ZodOptional) {
    return [undefined, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodNullable) {
    return [null, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodBranded) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodReadonly) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodCatch) {
    return getDiscriminator(type._def.innerType);
  } else {
    return [];
  }
};

class ZodDiscriminatedUnion extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const discriminator = this.discriminator;
    const discriminatorValue = ctx.data[discriminator];
    const option = this.optionsMap.get(discriminatorValue);
    if (!option) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union_discriminator,
        options: Array.from(this.optionsMap.keys()),
        path: [discriminator]
      });
      return INVALID;
    }
    if (ctx.common.async) {
      return option._parseAsync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    } else {
      return option._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    }
  }
  get discriminator() {
    return this._def.discriminator;
  }
  get options() {
    return this._def.options;
  }
  get optionsMap() {
    return this._def.optionsMap;
  }
  static create(discriminator, options, params) {
    const optionsMap = new Map;
    for (const type of options) {
      const discriminatorValues = getDiscriminator(type.shape[discriminator]);
      if (!discriminatorValues.length) {
        throw new Error(`A discriminator value for key \`${discriminator}\` could not be extracted from all schema options`);
      }
      for (const value of discriminatorValues) {
        if (optionsMap.has(value)) {
          throw new Error(`Discriminator property ${String(discriminator)} has duplicate value ${String(value)}`);
        }
        optionsMap.set(value, type);
      }
    }
    return new ZodDiscriminatedUnion({
      typeName: ZodFirstPartyTypeKind.ZodDiscriminatedUnion,
      discriminator,
      options,
      optionsMap,
      ...processCreateParams(params)
    });
  }
}
function mergeValues(a, b) {
  const aType = getParsedType(a);
  const bType = getParsedType(b);
  if (a === b) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType.object && bType === ZodParsedType.object) {
    const bKeys = util.objectKeys(b);
    const sharedKeys = util.objectKeys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType.array && bType === ZodParsedType.array) {
    if (a.length !== b.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0;index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType.date && bType === ZodParsedType.date && +a === +b) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}

class ZodIntersection extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const handleParsed = (parsedLeft, parsedRight) => {
      if (isAborted(parsedLeft) || isAborted(parsedRight)) {
        return INVALID;
      }
      const merged = mergeValues(parsedLeft.value, parsedRight.value);
      if (!merged.valid) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_intersection_types
        });
        return INVALID;
      }
      if (isDirty(parsedLeft) || isDirty(parsedRight)) {
        status.dirty();
      }
      return { status: status.value, value: merged.data };
    };
    if (ctx.common.async) {
      return Promise.all([
        this._def.left._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        }),
        this._def.right._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        })
      ]).then(([left, right]) => handleParsed(left, right));
    } else {
      return handleParsed(this._def.left._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }), this._def.right._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }));
    }
  }
}
ZodIntersection.create = (left, right, params) => {
  return new ZodIntersection({
    left,
    right,
    typeName: ZodFirstPartyTypeKind.ZodIntersection,
    ...processCreateParams(params)
  });
};

class ZodTuple extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (ctx.data.length < this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_small,
        minimum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      return INVALID;
    }
    const rest = this._def.rest;
    if (!rest && ctx.data.length > this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_big,
        maximum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      status.dirty();
    }
    const items = [...ctx.data].map((item, itemIndex) => {
      const schema = this._def.items[itemIndex] || this._def.rest;
      if (!schema)
        return null;
      return schema._parse(new ParseInputLazyPath(ctx, item, ctx.path, itemIndex));
    }).filter((x) => !!x);
    if (ctx.common.async) {
      return Promise.all(items).then((results) => {
        return ParseStatus.mergeArray(status, results);
      });
    } else {
      return ParseStatus.mergeArray(status, items);
    }
  }
  get items() {
    return this._def.items;
  }
  rest(rest) {
    return new ZodTuple({
      ...this._def,
      rest
    });
  }
}
ZodTuple.create = (schemas, params) => {
  if (!Array.isArray(schemas)) {
    throw new Error("You must pass an array of schemas to z.tuple([ ... ])");
  }
  return new ZodTuple({
    items: schemas,
    typeName: ZodFirstPartyTypeKind.ZodTuple,
    rest: null,
    ...processCreateParams(params)
  });
};

class ZodRecord extends ZodType {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const pairs = [];
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    for (const key in ctx.data) {
      pairs.push({
        key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, key)),
        value: valueType._parse(new ParseInputLazyPath(ctx, ctx.data[key], ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (ctx.common.async) {
      return ParseStatus.mergeObjectAsync(status, pairs);
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get element() {
    return this._def.valueType;
  }
  static create(first, second, third) {
    if (second instanceof ZodType) {
      return new ZodRecord({
        keyType: first,
        valueType: second,
        typeName: ZodFirstPartyTypeKind.ZodRecord,
        ...processCreateParams(third)
      });
    }
    return new ZodRecord({
      keyType: ZodString.create(),
      valueType: first,
      typeName: ZodFirstPartyTypeKind.ZodRecord,
      ...processCreateParams(second)
    });
  }
}

class ZodMap extends ZodType {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.map) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.map,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    const pairs = [...ctx.data.entries()].map(([key, value], index) => {
      return {
        key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, [index, "key"])),
        value: valueType._parse(new ParseInputLazyPath(ctx, value, ctx.path, [index, "value"]))
      };
    });
    if (ctx.common.async) {
      const finalMap = new Map;
      return Promise.resolve().then(async () => {
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          if (key.status === "aborted" || value.status === "aborted") {
            return INVALID;
          }
          if (key.status === "dirty" || value.status === "dirty") {
            status.dirty();
          }
          finalMap.set(key.value, value.value);
        }
        return { status: status.value, value: finalMap };
      });
    } else {
      const finalMap = new Map;
      for (const pair of pairs) {
        const key = pair.key;
        const value = pair.value;
        if (key.status === "aborted" || value.status === "aborted") {
          return INVALID;
        }
        if (key.status === "dirty" || value.status === "dirty") {
          status.dirty();
        }
        finalMap.set(key.value, value.value);
      }
      return { status: status.value, value: finalMap };
    }
  }
}
ZodMap.create = (keyType, valueType, params) => {
  return new ZodMap({
    valueType,
    keyType,
    typeName: ZodFirstPartyTypeKind.ZodMap,
    ...processCreateParams(params)
  });
};

class ZodSet extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.set) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.set,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const def = this._def;
    if (def.minSize !== null) {
      if (ctx.data.size < def.minSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.minSize.message
        });
        status.dirty();
      }
    }
    if (def.maxSize !== null) {
      if (ctx.data.size > def.maxSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.maxSize.message
        });
        status.dirty();
      }
    }
    const valueType = this._def.valueType;
    function finalizeSet(elements) {
      const parsedSet = new Set;
      for (const element of elements) {
        if (element.status === "aborted")
          return INVALID;
        if (element.status === "dirty")
          status.dirty();
        parsedSet.add(element.value);
      }
      return { status: status.value, value: parsedSet };
    }
    const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath(ctx, item, ctx.path, i)));
    if (ctx.common.async) {
      return Promise.all(elements).then((elements) => finalizeSet(elements));
    } else {
      return finalizeSet(elements);
    }
  }
  min(minSize, message) {
    return new ZodSet({
      ...this._def,
      minSize: { value: minSize, message: errorUtil.toString(message) }
    });
  }
  max(maxSize, message) {
    return new ZodSet({
      ...this._def,
      maxSize: { value: maxSize, message: errorUtil.toString(message) }
    });
  }
  size(size, message) {
    return this.min(size, message).max(size, message);
  }
  nonempty(message) {
    return this.min(1, message);
  }
}
ZodSet.create = (valueType, params) => {
  return new ZodSet({
    valueType,
    minSize: null,
    maxSize: null,
    typeName: ZodFirstPartyTypeKind.ZodSet,
    ...processCreateParams(params)
  });
};

class ZodFunction extends ZodType {
  constructor() {
    super(...arguments);
    this.validate = this.implement;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.function) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.function,
        received: ctx.parsedType
      });
      return INVALID;
    }
    function makeArgsIssue(args, error) {
      return makeIssue({
        data: args,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_arguments,
          argumentsError: error
        }
      });
    }
    function makeReturnsIssue(returns, error) {
      return makeIssue({
        data: returns,
        path: ctx.path,
        errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_return_type,
          returnTypeError: error
        }
      });
    }
    const params = { errorMap: ctx.common.contextualErrorMap };
    const fn = ctx.data;
    if (this._def.returns instanceof ZodPromise) {
      const me = this;
      return OK(async function(...args) {
        const error = new ZodError([]);
        const parsedArgs = await me._def.args.parseAsync(args, params).catch((e) => {
          error.addIssue(makeArgsIssue(args, e));
          throw error;
        });
        const result = await Reflect.apply(fn, this, parsedArgs);
        const parsedReturns = await me._def.returns._def.type.parseAsync(result, params).catch((e) => {
          error.addIssue(makeReturnsIssue(result, e));
          throw error;
        });
        return parsedReturns;
      });
    } else {
      const me = this;
      return OK(function(...args) {
        const parsedArgs = me._def.args.safeParse(args, params);
        if (!parsedArgs.success) {
          throw new ZodError([makeArgsIssue(args, parsedArgs.error)]);
        }
        const result = Reflect.apply(fn, this, parsedArgs.data);
        const parsedReturns = me._def.returns.safeParse(result, params);
        if (!parsedReturns.success) {
          throw new ZodError([makeReturnsIssue(result, parsedReturns.error)]);
        }
        return parsedReturns.data;
      });
    }
  }
  parameters() {
    return this._def.args;
  }
  returnType() {
    return this._def.returns;
  }
  args(...items) {
    return new ZodFunction({
      ...this._def,
      args: ZodTuple.create(items).rest(ZodUnknown.create())
    });
  }
  returns(returnType) {
    return new ZodFunction({
      ...this._def,
      returns: returnType
    });
  }
  implement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  strictImplement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  static create(args, returns, params) {
    return new ZodFunction({
      args: args ? args : ZodTuple.create([]).rest(ZodUnknown.create()),
      returns: returns || ZodUnknown.create(),
      typeName: ZodFirstPartyTypeKind.ZodFunction,
      ...processCreateParams(params)
    });
  }
}

class ZodLazy extends ZodType {
  get schema() {
    return this._def.getter();
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const lazySchema = this._def.getter();
    return lazySchema._parse({ data: ctx.data, path: ctx.path, parent: ctx });
  }
}
ZodLazy.create = (getter, params) => {
  return new ZodLazy({
    getter,
    typeName: ZodFirstPartyTypeKind.ZodLazy,
    ...processCreateParams(params)
  });
};

class ZodLiteral extends ZodType {
  _parse(input) {
    if (input.data !== this._def.value) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_literal,
        expected: this._def.value
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
  get value() {
    return this._def.value;
  }
}
ZodLiteral.create = (value, params) => {
  return new ZodLiteral({
    value,
    typeName: ZodFirstPartyTypeKind.ZodLiteral,
    ...processCreateParams(params)
  });
};
function createZodEnum(values, params) {
  return new ZodEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}

class ZodEnum extends ZodType {
  _parse(input) {
    if (typeof input.data !== "string") {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!this._cache) {
      this._cache = new Set(this._def.values);
    }
    if (!this._cache.has(input.data)) {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get options() {
    return this._def.values;
  }
  get enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Values() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  extract(values, newDef = this._def) {
    return ZodEnum.create(values, {
      ...this._def,
      ...newDef
    });
  }
  exclude(values, newDef = this._def) {
    return ZodEnum.create(this.options.filter((opt) => !values.includes(opt)), {
      ...this._def,
      ...newDef
    });
  }
}
ZodEnum.create = createZodEnum;

class ZodNativeEnum extends ZodType {
  _parse(input) {
    const nativeEnumValues = util.getValidEnumValues(this._def.values);
    const ctx = this._getOrReturnCtx(input);
    if (ctx.parsedType !== ZodParsedType.string && ctx.parsedType !== ZodParsedType.number) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!this._cache) {
      this._cache = new Set(util.getValidEnumValues(this._def.values));
    }
    if (!this._cache.has(input.data)) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get enum() {
    return this._def.values;
  }
}
ZodNativeEnum.create = (values, params) => {
  return new ZodNativeEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodNativeEnum,
    ...processCreateParams(params)
  });
};

class ZodPromise extends ZodType {
  unwrap() {
    return this._def.type;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.promise && ctx.common.async === false) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.promise,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const promisified = ctx.parsedType === ZodParsedType.promise ? ctx.data : Promise.resolve(ctx.data);
    return OK(promisified.then((data) => {
      return this._def.type.parseAsync(data, {
        path: ctx.path,
        errorMap: ctx.common.contextualErrorMap
      });
    }));
  }
}
ZodPromise.create = (schema, params) => {
  return new ZodPromise({
    type: schema,
    typeName: ZodFirstPartyTypeKind.ZodPromise,
    ...processCreateParams(params)
  });
};

class ZodEffects extends ZodType {
  innerType() {
    return this._def.schema;
  }
  sourceType() {
    return this._def.schema._def.typeName === ZodFirstPartyTypeKind.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const effect = this._def.effect || null;
    const checkCtx = {
      addIssue: (arg) => {
        addIssueToContext(ctx, arg);
        if (arg.fatal) {
          status.abort();
        } else {
          status.dirty();
        }
      },
      get path() {
        return ctx.path;
      }
    };
    checkCtx.addIssue = checkCtx.addIssue.bind(checkCtx);
    if (effect.type === "preprocess") {
      const processed = effect.transform(ctx.data, checkCtx);
      if (ctx.common.async) {
        return Promise.resolve(processed).then(async (processed) => {
          if (status.value === "aborted")
            return INVALID;
          const result = await this._def.schema._parseAsync({
            data: processed,
            path: ctx.path,
            parent: ctx
          });
          if (result.status === "aborted")
            return INVALID;
          if (result.status === "dirty")
            return DIRTY(result.value);
          if (status.value === "dirty")
            return DIRTY(result.value);
          return result;
        });
      } else {
        if (status.value === "aborted")
          return INVALID;
        const result = this._def.schema._parseSync({
          data: processed,
          path: ctx.path,
          parent: ctx
        });
        if (result.status === "aborted")
          return INVALID;
        if (result.status === "dirty")
          return DIRTY(result.value);
        if (status.value === "dirty")
          return DIRTY(result.value);
        return result;
      }
    }
    if (effect.type === "refinement") {
      const executeRefinement = (acc) => {
        const result = effect.refinement(acc, checkCtx);
        if (ctx.common.async) {
          return Promise.resolve(result);
        }
        if (result instanceof Promise) {
          throw new Error("Async refinement encountered during synchronous parse operation. Use .parseAsync instead.");
        }
        return acc;
      };
      if (ctx.common.async === false) {
        const inner = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inner.status === "aborted")
          return INVALID;
        if (inner.status === "dirty")
          status.dirty();
        executeRefinement(inner.value);
        return { status: status.value, value: inner.value };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((inner) => {
          if (inner.status === "aborted")
            return INVALID;
          if (inner.status === "dirty")
            status.dirty();
          return executeRefinement(inner.value).then(() => {
            return { status: status.value, value: inner.value };
          });
        });
      }
    }
    if (effect.type === "transform") {
      if (ctx.common.async === false) {
        const base = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (!isValid(base))
          return INVALID;
        const result = effect.transform(base.value, checkCtx);
        if (result instanceof Promise) {
          throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
        }
        return { status: status.value, value: result };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base) => {
          if (!isValid(base))
            return INVALID;
          return Promise.resolve(effect.transform(base.value, checkCtx)).then((result) => ({
            status: status.value,
            value: result
          }));
        });
      }
    }
    util.assertNever(effect);
  }
}
ZodEffects.create = (schema, effect, params) => {
  return new ZodEffects({
    schema,
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    effect,
    ...processCreateParams(params)
  });
};
ZodEffects.createWithPreprocess = (preprocess, schema, params) => {
  return new ZodEffects({
    schema,
    effect: { type: "preprocess", transform: preprocess },
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    ...processCreateParams(params)
  });
};
class ZodOptional extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.undefined) {
      return OK(undefined);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
}
ZodOptional.create = (type, params) => {
  return new ZodOptional({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodOptional,
    ...processCreateParams(params)
  });
};

class ZodNullable extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.null) {
      return OK(null);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
}
ZodNullable.create = (type, params) => {
  return new ZodNullable({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodNullable,
    ...processCreateParams(params)
  });
};

class ZodDefault extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    let data = ctx.data;
    if (ctx.parsedType === ZodParsedType.undefined) {
      data = this._def.defaultValue();
    }
    return this._def.innerType._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  removeDefault() {
    return this._def.innerType;
  }
}
ZodDefault.create = (type, params) => {
  return new ZodDefault({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodDefault,
    defaultValue: typeof params.default === "function" ? params.default : () => params.default,
    ...processCreateParams(params)
  });
};

class ZodCatch extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const newCtx = {
      ...ctx,
      common: {
        ...ctx.common,
        issues: []
      }
    };
    const result = this._def.innerType._parse({
      data: newCtx.data,
      path: newCtx.path,
      parent: {
        ...newCtx
      }
    });
    if (isAsync(result)) {
      return result.then((result) => {
        return {
          status: "valid",
          value: result.status === "valid" ? result.value : this._def.catchValue({
            get error() {
              return new ZodError(newCtx.common.issues);
            },
            input: newCtx.data
          })
        };
      });
    } else {
      return {
        status: "valid",
        value: result.status === "valid" ? result.value : this._def.catchValue({
          get error() {
            return new ZodError(newCtx.common.issues);
          },
          input: newCtx.data
        })
      };
    }
  }
  removeCatch() {
    return this._def.innerType;
  }
}
ZodCatch.create = (type, params) => {
  return new ZodCatch({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodCatch,
    catchValue: typeof params.catch === "function" ? params.catch : () => params.catch,
    ...processCreateParams(params)
  });
};

class ZodNaN extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.nan) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.nan,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
}
ZodNaN.create = (params) => {
  return new ZodNaN({
    typeName: ZodFirstPartyTypeKind.ZodNaN,
    ...processCreateParams(params)
  });
};
var BRAND = Symbol("zod_brand");

class ZodBranded extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const data = ctx.data;
    return this._def.type._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  unwrap() {
    return this._def.type;
  }
}

class ZodPipeline extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.common.async) {
      const handleAsync = async () => {
        const inResult = await this._def.in._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inResult.status === "aborted")
          return INVALID;
        if (inResult.status === "dirty") {
          status.dirty();
          return DIRTY(inResult.value);
        } else {
          return this._def.out._parseAsync({
            data: inResult.value,
            path: ctx.path,
            parent: ctx
          });
        }
      };
      return handleAsync();
    } else {
      const inResult = this._def.in._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
      if (inResult.status === "aborted")
        return INVALID;
      if (inResult.status === "dirty") {
        status.dirty();
        return {
          status: "dirty",
          value: inResult.value
        };
      } else {
        return this._def.out._parseSync({
          data: inResult.value,
          path: ctx.path,
          parent: ctx
        });
      }
    }
  }
  static create(a, b) {
    return new ZodPipeline({
      in: a,
      out: b,
      typeName: ZodFirstPartyTypeKind.ZodPipeline
    });
  }
}

class ZodReadonly extends ZodType {
  _parse(input) {
    const result = this._def.innerType._parse(input);
    const freeze = (data) => {
      if (isValid(data)) {
        data.value = Object.freeze(data.value);
      }
      return data;
    };
    return isAsync(result) ? result.then((data) => freeze(data)) : freeze(result);
  }
  unwrap() {
    return this._def.innerType;
  }
}
ZodReadonly.create = (type, params) => {
  return new ZodReadonly({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodReadonly,
    ...processCreateParams(params)
  });
};
var late = {
  object: ZodObject.lazycreate
};
var ZodFirstPartyTypeKind;
(function(ZodFirstPartyTypeKind) {
  ZodFirstPartyTypeKind["ZodString"] = "ZodString";
  ZodFirstPartyTypeKind["ZodNumber"] = "ZodNumber";
  ZodFirstPartyTypeKind["ZodNaN"] = "ZodNaN";
  ZodFirstPartyTypeKind["ZodBigInt"] = "ZodBigInt";
  ZodFirstPartyTypeKind["ZodBoolean"] = "ZodBoolean";
  ZodFirstPartyTypeKind["ZodDate"] = "ZodDate";
  ZodFirstPartyTypeKind["ZodSymbol"] = "ZodSymbol";
  ZodFirstPartyTypeKind["ZodUndefined"] = "ZodUndefined";
  ZodFirstPartyTypeKind["ZodNull"] = "ZodNull";
  ZodFirstPartyTypeKind["ZodAny"] = "ZodAny";
  ZodFirstPartyTypeKind["ZodUnknown"] = "ZodUnknown";
  ZodFirstPartyTypeKind["ZodNever"] = "ZodNever";
  ZodFirstPartyTypeKind["ZodVoid"] = "ZodVoid";
  ZodFirstPartyTypeKind["ZodArray"] = "ZodArray";
  ZodFirstPartyTypeKind["ZodObject"] = "ZodObject";
  ZodFirstPartyTypeKind["ZodUnion"] = "ZodUnion";
  ZodFirstPartyTypeKind["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
  ZodFirstPartyTypeKind["ZodIntersection"] = "ZodIntersection";
  ZodFirstPartyTypeKind["ZodTuple"] = "ZodTuple";
  ZodFirstPartyTypeKind["ZodRecord"] = "ZodRecord";
  ZodFirstPartyTypeKind["ZodMap"] = "ZodMap";
  ZodFirstPartyTypeKind["ZodSet"] = "ZodSet";
  ZodFirstPartyTypeKind["ZodFunction"] = "ZodFunction";
  ZodFirstPartyTypeKind["ZodLazy"] = "ZodLazy";
  ZodFirstPartyTypeKind["ZodLiteral"] = "ZodLiteral";
  ZodFirstPartyTypeKind["ZodEnum"] = "ZodEnum";
  ZodFirstPartyTypeKind["ZodEffects"] = "ZodEffects";
  ZodFirstPartyTypeKind["ZodNativeEnum"] = "ZodNativeEnum";
  ZodFirstPartyTypeKind["ZodOptional"] = "ZodOptional";
  ZodFirstPartyTypeKind["ZodNullable"] = "ZodNullable";
  ZodFirstPartyTypeKind["ZodDefault"] = "ZodDefault";
  ZodFirstPartyTypeKind["ZodCatch"] = "ZodCatch";
  ZodFirstPartyTypeKind["ZodPromise"] = "ZodPromise";
  ZodFirstPartyTypeKind["ZodBranded"] = "ZodBranded";
  ZodFirstPartyTypeKind["ZodPipeline"] = "ZodPipeline";
  ZodFirstPartyTypeKind["ZodReadonly"] = "ZodReadonly";
})(ZodFirstPartyTypeKind || (ZodFirstPartyTypeKind = {}));
var stringType = ZodString.create;
var numberType = ZodNumber.create;
var nanType = ZodNaN.create;
var bigIntType = ZodBigInt.create;
var booleanType = ZodBoolean.create;
var dateType = ZodDate.create;
var symbolType = ZodSymbol.create;
var undefinedType = ZodUndefined.create;
var nullType = ZodNull.create;
var anyType = ZodAny.create;
var unknownType = ZodUnknown.create;
var neverType = ZodNever.create;
var voidType = ZodVoid.create;
var arrayType = ZodArray.create;
var objectType = ZodObject.create;
var strictObjectType = ZodObject.strictCreate;
var unionType = ZodUnion.create;
var discriminatedUnionType = ZodDiscriminatedUnion.create;
var intersectionType = ZodIntersection.create;
var tupleType = ZodTuple.create;
var recordType = ZodRecord.create;
var mapType = ZodMap.create;
var setType = ZodSet.create;
var functionType = ZodFunction.create;
var lazyType = ZodLazy.create;
var literalType = ZodLiteral.create;
var enumType = ZodEnum.create;
var nativeEnumType = ZodNativeEnum.create;
var promiseType = ZodPromise.create;
var effectsType = ZodEffects.create;
var optionalType = ZodOptional.create;
var nullableType = ZodNullable.create;
var preprocessType = ZodEffects.createWithPreprocess;
var pipelineType = ZodPipeline.create;
// src/domain/machinery/models-config.ts
var PROVIDERS = [
  "openai",
  "openrouter",
  "orcarouter",
  "anthropic",
  "github-copilot",
  "claude-code",
  "antigravity",
  "codex"
];
var ACP_PROVIDERS = ["claude-code", "codex", "antigravity"];
var rowSchema = objectType({
  provider: enumType(PROVIDERS),
  model: stringType().trim().min(1, "a model name cannot be empty"),
  context_limit: numberType().int().positive().optional(),
  api: enumType(["responses", "chat-completions"]).optional(),
  extra_headers: recordType(stringType()).optional(),
  extra_body: recordType(unknownType()).optional()
}).strict().superRefine((row, ctx) => {
  if (!ACP_PROVIDERS.includes(row.provider))
    return;
  for (const field of ["extra_headers", "extra_body"]) {
    if (row[field] !== undefined) {
      ctx.addIssue({
        code: ZodIssueCode.custom,
        path: [field],
        message: `${row.provider} is reached through its CLI and takes no \`${field}\``
      });
    }
  }
});
var agentSchema = objectType({
  vision: booleanType().default(false),
  models: arrayType(rowSchema).min(1, "the models list cannot be empty")
}).strict().superRefine((agent, ctx) => {
  const seen = new Set;
  agent.models.forEach((row, index) => {
    if (seen.has(row.provider)) {
      ctx.addIssue({
        code: ZodIssueCode.custom,
        path: ["models", index, "provider"],
        message: `provider '${row.provider}' is listed twice in one list`
      });
    }
    seen.add(row.provider);
  });
});
var fileSchema = objectType({ agents: recordType(stringType().min(1), agentSchema) }).strict();

// src/domain/machinery/untrusted-servers.ts
var SHIPPED_UNTRUSTED = new Set(["shell"]);

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/validate-deliverable.ts
var ref = defineScript(import.meta.url);
var MANIFEST = [".github", "atomaton-release.json"];
var DEPLOYED_MANIFEST = MANIFEST.join("/");
var DECLARATION_IN_RELEASE = ".github/atomaton-runtime/config-declaration.json";
function declarationFromRelease(tag, release) {
  if ("why" in release)
    return { why: release.why };
  if (release.manifest.version !== tag) {
    return { why: `${tag}'s release asset says it is ${release.manifest.version}, so its rules are not ${tag}'s` };
  }
  const text = release.files.get(DECLARATION_IN_RELEASE);
  if (text === undefined) {
    return { why: `${tag}'s release asset carries no ${DECLARATION_IN_RELEASE}, so its config rules are unknown` };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { why: `${DECLARATION_IN_RELEASE} in ${tag}'s release asset could not be parsed: ${error.message}` };
  }
  const declaration = readConfigDeclaration(parsed);
  if (declaration === null) {
    return { why: `${DECLARATION_IN_RELEASE} in ${tag}'s release asset is not a config declaration` };
  }
  if (declaration.version !== tag) {
    return { why: `${DECLARATION_IN_RELEASE} in ${tag}'s release asset declares ${String(declaration.version)}, not ${tag}` };
  }
  return { declaration };
}
if (false)
  ;

// src/entrypoints/machinery/lib/open-pull-request.ts
var NONE = { kind: "none" };
function prOnHead(repo, branch, token, list = listPullRequestsOnHeadAs) {
  const result = list(token, repo, branch);
  if (result.code !== 0) {
    const why = (result.stderr || result.stdout).split(`
`)[0] ?? "";
    console.error(`WARN could not list pull requests on ${branch}: ${why || `gh exited ${result.code}`}`);
    return NONE;
  }
  let parsed;
  try {
    const decoded = JSON.parse(result.stdout || "[]");
    if (!Array.isArray(decoded))
      return NONE;
    parsed = decoded;
  } catch {
    return NONE;
  }
  let open = 0;
  let closed = 0;
  for (const pr of parsed) {
    const number = Number(pr.number ?? 0);
    if (!Number.isInteger(number) || number <= 0)
      continue;
    if (pr.isCrossRepository !== false) {
      console.error(`WARN ignoring pull request #${number} on ${branch}: its head branch is not in ${repo}`);
      continue;
    }
    if (pr.state === "MERGED")
      continue;
    if (pr.state === "OPEN") {
      if (open === 0)
        open = number;
    } else if (pr.state === "CLOSED") {
      if (closed === 0)
        closed = number;
    }
  }
  if (open > 0)
    return { kind: "open", number: open };
  if (closed > 0)
    return { kind: "closed", number: closed };
  return NONE;
}

// src/entrypoints/machinery/lib/notice-issue.ts
var NOTICE_MARKER = "<!-- atomaton:new-release -->";
function findOpenNotice(repo, notice = { marker: NOTICE_MARKER, titleWords: "Atomaton release" }) {
  const result = ghRead("issue", "list", "--repo", repo, "--state", "open", "--search", `"${notice.titleWords}" in:title`, "--json", "number,body,state");
  if (result.code !== 0) {
    log6(`WARN could not look for an existing notice in ${repo}: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout || "[]");
  } catch {
    log6(`WARN the issue search in ${repo} did not answer with JSON`);
    return null;
  }
  if (!Array.isArray(parsed)) {
    log6(`WARN the issue search in ${repo} did not answer with a list`);
    return null;
  }
  const found = parsed.find((entry) => {
    const issue = entry;
    return typeof issue.body === "string" && issue.body.includes(notice.marker) && (issue.state === undefined || issue.state === "OPEN");
  });
  const number = Number(found?.number ?? 0);
  return Number.isInteger(number) && number > 0 ? number : 0;
}
function log6(message) {
  console.error(`[notice-issue] ${message}`);
}

// src/entrypoints/machinery/lib/declined-update.ts
function declinedUpdateMarker(tag) {
  return DECLINED_UPDATE_TAG.write(tag);
}
function declinedUpdateComment(tag, branch, pr) {
  return withLLMContext("exclude", [
    declinedUpdateMarker(tag),
    `${tag} was declined here: pull request #${pr} was closed without being merged.`,
    "",
    `So \`${branch}\` is not taken again: no second pull request is opened for it and no update is started \u2014 ` + "a newer release gets a branch and a pull request of its own.",
    "",
    `To take ${tag} after all, reopen #${pr} \u2014 with \`${branch}\` restored first, if it was deleted with the ` + "close. An open pull request on the branch is what the update resumes on, and it re-applies the plan " + "there as long as the branch holds nothing else."
  ].join(`
`));
}
function reportDeclinedUpdate(repo, declined) {
  const notice = declined.source > 0 ? 0 : findOpenNotice(repo) ?? 0;
  const target = declined.source > 0 ? declined.source : notice > 0 ? notice : declined.pr;
  const view = unsaidOn(repo, target, declined.tag);
  if (view === undefined)
    return;
  const said = commentFromView(view, declinedUpdateComment(declined.tag, declined.branch, declined.pr));
  if (!said.ok)
    log7(`WARN could not report the decline of ${declined.tag} in #${target}: ${said.stderr.trim()}`);
}
function unsaidOn(repo, number, tag) {
  try {
    const view = restandThread(repo, number);
    const said = view.comments.some((comment) => {
      const entry = shapeComment(comment);
      return !entry.isHuman && !entry.quoted && DECLINED_UPDATE_TAG.readProse(entry.body) === tag;
    });
    if (!said)
      return view;
    log7(`#${number} already carries the news that ${tag} was declined; nothing was posted`);
    return;
  } catch (error) {
    log7(`WARN could not read #${number}'s comments to check whether the decline was already reported ` + `(${error.message}); nothing was posted`);
    return;
  }
}
function log7(message) {
  console.error(`[declined-update] ${message}`);
}

// src/entrypoints/machinery/lib/update-branch.ts
function updateBranchFor(tag) {
  return `${UPDATE_BRANCH_PREFIX}${tag}`;
}

// src/entrypoints/machinery/lib/definition-diff.ts
import { mkdirSync, mkdtempSync as mkdtempSync3, rmSync as rmSync4, writeFileSync as writeFileSync3 } from "fs";
import { tmpdir as tmpdir3 } from "os";
import { dirname, join as join4 } from "path";
var BODY_ROOM = { chars: 40000, bytes: 90000 };
var COMMENT_ROOM = { chars: 60000, bytes: 120000 };
function writeSide(root, files) {
  for (const [path, content] of files) {
    if (!isDefinitionPath(path))
      continue;
    const target = join4(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync3(target, content);
  }
}
function changedDefinitionPaths(from, to) {
  const paths = new Set([...from.keys(), ...to.keys()]);
  return [...paths].filter((path) => isDefinitionPath(path) && from.get(path) !== to.get(path)).sort();
}
function changesAgentInstructions(from, to) {
  return changedDefinitionPaths(from, to).some(isAgentInstructionPath);
}
var CUTS = [
  (diff) => diff.split(/^(?=diff --git )/m),
  (file) => file.split(/(?<=\n)/),
  (line) => Array.from(line)
];
function splitDefinitionDiff(diff) {
  const parts = [];
  let current = "";
  let used = { chars: 0, bytes: 0 };
  const fits = (size, room) => size.chars <= room.chars && size.bytes <= room.bytes;
  const add = (piece, level) => {
    const size = { chars: piece.length, bytes: Buffer.byteLength(piece) };
    const total = { chars: used.chars + size.chars, bytes: used.bytes + size.bytes };
    if (fits(total, parts.length === 0 ? BODY_ROOM : COMMENT_ROOM)) {
      current += piece;
      used = total;
    } else if (current !== "" && fits(size, COMMENT_ROOM)) {
      parts.push(current);
      current = piece;
      used = size;
    } else {
      for (const finer of CUTS[level](piece))
        add(finer, level + 1);
    }
  };
  for (const file of CUTS[0](diff))
    add(file, 1);
  const [body = "", ...comments] = [...parts, current];
  return { body, comments };
}
function fencedDiff(part) {
  const longest = Math.max(2, ...[...part.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}diff
${part.replace(/\n$/, "")}
${fence}`;
}
function definitionDiff(from, to) {
  const work = mkdtempSync3(join4(tmpdir3(), "definition-diff-"));
  try {
    writeSide(join4(work, "old"), from);
    writeSide(join4(work, "new"), to);
    mkdirSync(join4(work, "old"), { recursive: true });
    mkdirSync(join4(work, "new"), { recursive: true });
    const run = Bun.spawnSync({
      cmd: ["git", "diff", "--no-index", "--no-color", "--no-prefix", "old", "new"],
      cwd: work,
      stdout: "pipe",
      stderr: "pipe"
    });
    if ((run.exitCode ?? 2) > 1) {
      throw new Error(`git diff failed: ${run.stderr?.toString("utf8").trim() ?? ""}`);
    }
    return run.stdout?.toString("utf8") ?? "";
  } finally {
    rmSync4(work, { recursive: true, force: true });
  }
}

// src/entrypoints/machinery/lib/definition-diff-comments.ts
function commentFor(part, number, of) {
  return [DEFINITION_DIFF_PART_TAG.write(number), `\u5B9A\u7FA9\u306E\u5DEE\u5206\u306E\u7D9A\u304D ${number}/${of}`, "", fencedDiff(part)].join(`
`);
}
function retired(number) {
  return [DEFINITION_DIFF_PART_TAG.write(number), LLM_CONTEXT_TAG.write("exclude"), "\u3053\u306E\u7D9A\u304D\u306F\u3001\u4ECA\u306E\u5B9A\u7FA9\u306E\u5DEE\u5206\u306B\u306F\u3042\u308A\u307E\u305B\u3093\u3002"].join(`
`);
}
function postDiffComments(repo, pr, parts, log) {
  let view;
  try {
    view = restandThread(repo, pr);
  } catch (error) {
    log(`WARN could not read the comments on #${pr}: ${error.message}`);
    return false;
  }
  const existing = view.comments;
  let confirmed = true;
  for (const comment of existing) {
    const number = DEFINITION_DIFF_PART_TAG.readProse(comment.body ?? "");
    if (number === undefined || number <= parts.length || actorOfUserType(comment.user?.type) === "person")
      continue;
    const body = retired(number);
    if (comment.body?.trimEnd() === body)
      continue;
    const rewritten = updateCommentFromView(view, comment.id, body);
    if (!rewritten.ok) {
      log(`WARN could not retire part ${number} of the definitions' diff on #${pr}: ${rewritten.stderr.trim()}`);
      confirmed = false;
    }
  }
  for (const [index, part] of parts.entries()) {
    const number = index + 1;
    const body = commentFor(part, number, parts.length);
    if (existing.some((comment) => comment.body?.trimEnd() === body.trimEnd()))
      continue;
    const stale = existing.find((comment) => actorOfUserType(comment.user?.type) !== "person" && DEFINITION_DIFF_PART_TAG.readProse(comment.body ?? "") === number);
    const posted = stale ? updateCommentFromView(view, stale.id, body) : commentFromView(view, body);
    if (!posted.ok) {
      log(`WARN could not post part ${number} of the definitions' diff on #${pr}: ${posted.stderr.trim()}`);
      return false;
    }
  }
  return confirmed;
}

// src/domain/delivery/workflow-contexts.ts
var JOB_PRE_RUNNER = ["github", "needs", "strategy", "matrix", "vars", "inputs"];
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

// src/domain/delivery/workflow-expressions.ts
var PAIRS = new Set(["==", "!=", "<=", ">=", "&&", "||"]);
var SOLO = new Set(["(", ")", "[", "]", ".", ",", "!", "<", ">"]);

// src/entrypoints/machinery/verify-update-overwrite.ts
var ref2 = defineScript(import.meta.url);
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
if (false)
  ;

// src/entrypoints/machinery/lib/follow-up-issue.ts
function log8(message) {
  console.error(`[follow-up-issue] ${message}`);
}
function isThisFollowUp(entry, marker) {
  const issue = entry;
  return typeof issue.body === "string" && issue.body.includes(marker) && (issue.state === undefined || issue.state === "OPEN");
}
function closeStandingFollowUp(request, comment) {
  const found = findStanding(request);
  if ("why" in found || found.number === 0)
    return 0;
  const closed = closeIssue(request.repo, found.number, { comment });
  if (closed.code !== 0) {
    log8(`WARN could not close #${found.number} in ${request.repo}: ${closed.stderr.trim() || `gh exited ${closed.code}`}`);
    return 0;
  }
  log8(`closed #${found.number}: ${comment}`);
  return found.number;
}
function findStanding(request) {
  const listed = ghRead("issue", "list", "--repo", request.repo, "--state", "all", "--search", request.query, "--json", "number,body,state");
  if (listed.code !== 0) {
    const why = listed.stderr.trim() || `gh exited ${listed.code}`;
    log8(`WARN could not look for an existing follow-up in ${request.repo}: ${why}`);
    return { why };
  }
  let parsed;
  try {
    parsed = JSON.parse(listed.stdout || "[]");
  } catch {
    log8(`WARN the follow-up search in ${request.repo} did not answer with JSON`);
    return { why: "the issue search did not answer with JSON" };
  }
  if (!Array.isArray(parsed)) {
    log8(`WARN the follow-up search in ${request.repo} did not answer with a list`);
    return { why: "the issue search did not answer with a list" };
  }
  const standing = parsed.find((entry) => isThisFollowUp(entry, request.marker));
  const standingNumber = Number(standing?.number ?? 0);
  return { number: Number.isInteger(standingNumber) && standingNumber > 0 ? standingNumber : 0 };
}

// src/entrypoints/machinery/lib/superseded-updates.ts
function supersedeOlderUpdates(newer) {
  const { repo, log } = newer;
  const listed = listOpenPullRequestHeads(repo, 200);
  let open;
  try {
    if (listed.code !== 0)
      throw new Error(listed.stderr.trim() || `gh exited ${listed.code}`);
    open = JSON.parse(listed.stdout || "[]");
  } catch (error) {
    log(`WARN could not look for older update pull requests: ${error.message}`);
    return;
  }
  for (const { number, headRefName: branch, isCrossRepository } of open) {
    if (number === undefined || branch === undefined || isCrossRepository !== false || !isUpdateBranch(branch))
      continue;
    const tag = branch.slice(UPDATE_BRANCH_PREFIX.length);
    if (isNewerRelease(newer.tag, tag) !== true)
      continue;
    if (onlyMachineryCommits(newer, number))
      close(newer, number, branch, tag);
    else
      tellOfNewer(newer, number);
  }
}
function onlyMachineryCommits({ repo, machineryEmail, log }, number) {
  const read = ghRead("api", `repos/${repo}/pulls/${number}/commits`, "--paginate");
  try {
    if (read.code !== 0)
      throw new Error(read.stderr.trim() || `gh exited ${read.code}`);
    const commits = splitConcatenatedJson(read.stdout).flat();
    return commits.length > 0 && commits.every(({ commit }) => commit?.author?.email === machineryEmail && commit.committer?.email === machineryEmail);
  } catch (error) {
    log(`WARN could not read the commits of #${number}: ${error.message}`);
    return false;
  }
}
function close({ repo, pr, tag: newTag, log }, number, branch, tag) {
  const closed = closePullRequest(repo, number, withLLMContext("exclude", `Superseded by #${pr}, which takes ${newTag}. The branch \`${branch}\` is kept.`));
  if (closed.code !== 0) {
    log(`WARN could not close #${number}: ${closed.stderr.trim() || `gh exited ${closed.code}`}`);
    return;
  }
  log(`closed #${number}: superseded by #${pr}`);
  closeStandingFollowUp({ repo, query: followUpTitleQuery(tag), marker: followUpMarker(branch, tag) }, withLLMContext("exclude", `#${number} was closed as superseded by #${pr} (${newTag}), so this is no longer asked for there.`));
}
function tellOfNewer({ repo, pr, tag, log }, number) {
  const said = withLLMContext("exclude", `#${pr} takes ${tag}, a newer release than this pull request's. This one carries commits the update did not ` + `write (or its commits could not be read), so it is left open: bring anything still needed over to #${pr}, ` + "then close this one.");
  let view;
  try {
    view = restandThread(repo, number);
    if (view.comments.some((comment) => (comment.body ?? "") === said))
      return;
  } catch (error) {
    log(`WARN could not read #${number} to check whether this was already said: ${error.message}`);
  }
  const told = view ? commentFromView(view, said) : commentOnDetailed(repo, number, said);
  if (!told.ok)
    log(`WARN could not comment on #${number}: ${told.stderr.trim()}`);
}

// src/entrypoints/machinery/lib/update-apply.ts
import { mkdirSync as mkdirSync2, readdirSync as readdirSync3, rmSync as rmSync5, statSync as statSync3, writeFileSync as writeFileSync4 } from "fs";
import { dirname as dirname2, join as join5, resolve as resolve2, sep } from "path";
function insideTree(treeRoot, path) {
  const root = resolve2(treeRoot);
  const destination = resolve2(join5(root, path));
  if (destination !== root && !destination.startsWith(root + sep))
    return null;
  return destination;
}
function applyPlan(treeRoot, plan, target, abandoned = []) {
  const root = resolve2(treeRoot);
  const inside = (path) => insideTree(treeRoot, path);
  const overwritten = [...target.keys()].sort();
  const removed = [
    ...new Set([...plan.entries.filter((entry) => entry.upstream === "deleted").map((entry) => entry.path), ...abandoned])
  ];
  const dropped = new Set(removed);
  const landing = new Map;
  for (const path of [...overwritten, ...removed]) {
    const destination = inside(path);
    if (destination === null)
      return { why: `\`${path}\` resolves outside the tree` };
    landing.set(path, destination);
  }
  const at = (path) => landing.get(path) ?? resolve2(join5(root, path));
  const isFileAt = (destination) => {
    try {
      return statSync3(destination).isFile();
    } catch {
      return false;
    }
  };
  const isDirectoryAt = (destination) => {
    try {
      return statSync3(destination).isDirectory();
    } catch {
      return false;
    }
  };
  const filesUnder = (absolute, prefix) => readdirSync3(absolute, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? filesUnder(join5(absolute, entry.name), `${prefix}/${entry.name}`) : [`${prefix}/${entry.name}`]);
  const localDifferences = plan.localDifferences.map((entry) => entry.path);
  for (const path of overwritten) {
    let parent = dirname2(path);
    while (parent !== "." && parent !== "/") {
      if (isFileAt(resolve2(join5(root, parent))) && !dropped.has(parent)) {
        return {
          why: `\`${path}\` needs \`${parent}\` to be a directory, but the tree holds a file there that no release owns`
        };
      }
      parent = dirname2(parent);
    }
  }
  for (const path of overwritten) {
    const destination = at(path);
    if (!isDirectoryAt(destination))
      continue;
    const stray = filesUnder(destination, path).find((file) => !dropped.has(file));
    if (stray !== undefined) {
      return {
        why: `\`${path}\` is a file in the release and a directory here, holding \`${stray}\`, which no release ships`
      };
    }
  }
  for (const path of removed) {
    try {
      rmSync5(at(path), { force: true });
    } catch (error) {
      return { why: `could not remove \`${path}\`: ${error.message}` };
    }
  }
  for (const path of overwritten) {
    const content = target.get(path);
    if (content === undefined)
      return { why: `the target release does not carry \`${path}\`` };
    const destination = at(path);
    mkdirSync2(dirname2(destination), { recursive: true });
    if (isDirectoryAt(destination))
      rmSync5(destination, { recursive: true });
    writeFileSync4(destination, content);
  }
  return { result: { overwritten, removed, localDifferences } };
}

// src/entrypoints/machinery/update-atomaton.ts
var ref3 = defineScript(import.meta.url);
var COMMIT_NAME = "atomaton[bot]";
var COMMIT_EMAIL = "atomaton[bot]@users.noreply.github.com";
function updateTitle(tag) {
  return `Take Atomaton ${tag} onto this tree`;
}
var MAX_LISTED = 15;
function updateBody(report, diffComments = "unconfirmed") {
  const { plan } = report;
  const differences = plan.localDifferences.length;
  const lines = [
    AUTO_MERGE_TAG.write("update"),
    differences === 0 ? `Taking ${plan.target} onto this tree overwrote the machinery \u2014 the runtime, the workflows and the ` + `release ledger \u2014 with the release's own files. Nothing of this repository's stood in the way on ` + "any of them, and the definitions are not touched on this branch." : `Taking ${plan.target} onto this tree overwrote ${differences} machinery path(s) this repository had ` + `written itself \u2014 the tree differs from ${plan.base}, the release it came from, on each of them, ` + "and the release's copy stands there now. The definitions are not touched on this branch.",
    "",
    "## The plan",
    "",
    "| | |",
    "| --- | --- |",
    `| Machinery files written from the release | ${report.overwritten.length} |`,
    `| Machinery files removed (the release no longer ships them) | ${report.removed.length} |`,
    ""
  ];
  if (report.abandoned.length > 0 || report.modified.length > 0) {
    const listed = (paths, reason) => [
      "| path | why |",
      "| --- | --- |",
      ...paths.slice(0, MAX_LISTED).map((path) => `| \`${path}\` | ${reason} |`),
      ...paths.length > MAX_LISTED ? [`| \u2026and ${paths.length - MAX_LISTED} more | |`] : [],
      ""
    ];
    lines.push("## \u3053\u306E\u30EA\u30EA\u30FC\u30B9\u304B\u3089\u914D\u3089\u308C\u306A\u304F\u306A\u3063\u305F\u30D5\u30A1\u30A4\u30EB", "");
    if (report.abandoned.length > 0) {
      lines.push("Removed by this pull request (counted in the plan above): the release this tree came from shipped each with exactly this content.", "", ...listed(report.abandoned, "unedited copy of the file this tree's release shipped"));
    }
    if (report.modified.length > 0) {
      lines.push("Not removed \u2014 for a person to decide (the follow-up issue lists them under \u300C\u3053\u3053\u3092\u6D88\u3057\u3066\u304F\u3060\u3055\u3044\u300D): the release this tree came from shipped each, but the content here differs from its copy.", "", ...listed(report.modified, "differs from this tree's release's copy; possibly edited"));
    }
  }
  if (differences > 0) {
    lines.push("## Machinery paths this overwrite replaced", "", "Each of these held something this repository had written, and holds the release's copy now. The " + "restoring commits go on this branch: the machinery opens one follow-up issue once the first-stage " + "check on this pull request is green, naming every path with the old content's own source, and this " + "pull request does not merge itself while that work is outstanding.", "", ...plan.localDifferences.slice(0, MAX_LISTED).map((entry) => `- \`${entry.path}\` (upstream ${entry.upstream})`), ...differences > MAX_LISTED ? [`- \u2026and ${differences - MAX_LISTED} more`] : [], "");
  }
  const definitions = definitionsSection(plan, report.definitionsDiff, diffComments);
  lines.push(...definitions);
  lines.push(...configProblemsSection(plan, report.configProblems));
  lines.push(...setupLinesSection(report.setupLinesToMove));
  const diffMissing = definitions.includes(DEFINITION_DIFF_TAG.write("incomplete"));
  const adoption = diffMissing ? MISSING_DIFF_NOTE : report.instructionsChanged ? ADOPT_NOTE : "";
  lines.push("## What happens next", "", differences > 0 ? "The repository's checks run on this pull request. When the first-stage check passes, the machinery " + "opens the follow-up issue that names the paths above; the restoring commits land here, and the " + "merge is left to the ordinary review that follows them." + (adoption && `

${adoption}`) : adoption ? `The repository's checks run on this pull request. ${adoption}` : report.checks.headDecides ? "The repository's checks run on this pull request; when they pass, the update merges it and closes " + "the notice." : "The repository's checks run on this pull request, and the machinery does not merge it on their " + "result: this one is a person's to read and merge.", "", "## What the verdict rests on", "", report.checks.basis);
  const body = `${lines.join(`
`).trimEnd()}
`;
  return report.hasEngineer && !diffMissing ? `${body}${openedByFootnote(openedByValue("engineer"))}` : body;
}
var DEFINITIONS_HEADING = "## \u5B9A\u7FA9\u306E\u5DEE\u5206";
function definitionsSection(plan, diff, state) {
  const intro = `\`.github/atomaton/\` is this repository's own and this pull request does not touch it. Below is what ` + `${plan.target} changes there compared with ${plan.base}, computed from the two releases alone.`;
  if (diff.trim() === "" && state !== "stale") {
    return [DEFINITIONS_HEADING, "", intro, "", `${plan.target} does not change the definitions: no difference from ${plan.base}.`, ""];
  }
  const { body, comments } = splitDefinitionDiff(diff);
  const lines = [DEFINITIONS_HEADING, "", intro, "", fencedDiff(body), ""];
  if (state === "stale") {
    lines.push(DEFINITION_DIFF_TAG.write("incomplete"), "**\u3053\u306E PR \u306E\u30B3\u30E1\u30F3\u30C8\u306B\u3001\u524D\u306E\u5B9F\u884C\u306E\u5B9A\u7FA9\u306E\u5DEE\u5206\u304C\u6B8B\u3063\u3066\u3044\u308B\u53EF\u80FD\u6027\u304C\u3042\u308A\u307E\u3059\u3002** \u5DEE\u3057\u66FF\u3048\u3092\u78BA\u8A8D\u3067\u304D\u3066\u3044\u307E\u305B\u3093\u3002", "");
    return lines;
  }
  if (comments.length === 0)
    return lines;
  if (state === "confirmed") {
    lines.push(`\u9577\u3044\u305F\u3081\u3001\u3053\u306E\u7D9A\u304D\u306F\u3053\u306E PR \u306E\u30B3\u30E1\u30F3\u30C8 ${comments.length} \u4EF6\u306B\u3042\u308A\u307E\u3059\u3002`, "");
  } else {
    lines.push(DEFINITION_DIFF_TAG.write("incomplete"), `**\u5B9A\u7FA9\u306E\u5DEE\u5206\u306F\u3053\u3053\u3067\u5168\u90E8\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002** \u7D9A\u304D\u306E\u30B3\u30E1\u30F3\u30C8 ${comments.length} \u4EF6\u304C\u305D\u308D\u3063\u3066\u3044\u308B\u3053\u3068\u3092\u78BA\u8A8D\u3067\u304D\u3066\u3044\u307E\u305B\u3093\u3002`, "");
  }
  return lines;
}
var CONFIG_PROBLEMS_HEADING = "## config.yaml \u306E\u8B66\u544A";
function configProblemsSection(plan, problems) {
  if (problems.length === 0)
    return [];
  return [
    CONFIG_PROBLEMS_HEADING,
    "",
    `\`${CONFIG_FILE}\` is not changed by this pull request. Read by ${plan.target}'s rules it has ` + `${problems.length} problem(s); fix them in the same change that adopts ${plan.target}'s definitions:`,
    "",
    ...problems.map((problem) => `- ${problem}`),
    ""
  ];
}
var SETUP_LINES_HEADING = "## `setup_commands` \u304B\u3089\u79FB\u3059\u884C";
function setupLinesSection(lines) {
  if (lines.length === 0)
    return [];
  return [
    SETUP_LINES_HEADING,
    "",
    "`environment.setup_commands` \u306F\u3001\u30A8\u30FC\u30B8\u30A7\u30F3\u30C8\u306E\u5B9F\u884C\u3067\u306F sudo \u306E\u306A\u3044\u30E6\u30FC\u30B6\u30FC\u3067\u52D5\u304D\u3001`$GITHUB_ENV`\u30FB`$GITHUB_PATH`\u30FB`$HOME` \u306B\u66F8\u3051\u307E\u305B\u3093\u3002" + "\u6B21\u306E\u884C\u306F\u305D\u306E\u307E\u307E\u3067\u306F\u5931\u6557\u3059\u308B\u53EF\u80FD\u6027\u304C\u3042\u308A\u307E\u3059\u3002`.github/atomaton/config.yaml` \u3067\u3001\u66F8\u3044\u305F\u79FB\u3057\u5148\u306B\u79FB\u3057\u3066\u304F\u3060\u3055\u3044\u3002" + "`system_commands` \u306F\u65E2\u5B9A\u30D6\u30E9\u30F3\u30C1\u306E\u6728\u3067 sudo \u4ED8\u304D\u3067\u52D5\u304D\u3001\u5909\u66F4\u306F\u30DE\u30FC\u30B8\u5F8C\u306B\u52B9\u304D\u307E\u3059\u3002" + "`system_commands` \u3068 `extras` \u306F `setup_commands` \u3088\u308A\u5148\u306B\u52D5\u304F\u306E\u3067\u3001`setup_commands` \u306E\u7D50\u679C\u3092\u4F7F\u3046\u884C\u306F\u79FB\u305B\u307E\u305B\u3093\u3002",
    "",
    ...lines.map(({ command, reason }) => `- \`\` ${command.replace(/\s*\n\s*/g, " \u23CE ")} \`\` \u2192 \`environment.system_commands\`\uFF08${reason}\uFF09`),
    ""
  ];
}
function treeConfig() {
  const onDisk = machineryPath(CONFIG_FILE);
  if (!existsSync5(onDisk))
    return;
  const read = readConfigText(readFileSync8(onDisk, "utf8"), CONFIG_FILE);
  if (read.status !== "read" || read.config === undefined) {
    log9("WARN config.yaml not checked: it could not be read as YAML");
    return;
  }
  return read.config;
}
function configProblemsOf(targetTag, target) {
  const judged = declarationFromRelease(targetTag, target);
  if ("why" in judged) {
    log9(`WARN config.yaml not checked against ${targetTag}: ${judged.why}`);
    return [];
  }
  const config = treeConfig();
  if (config === undefined)
    return [];
  return configProblems({
    config,
    agentNames: agentNamesIn(machineryPath(AGENT_DEFINITIONS_DIR)),
    workflowFiles: [],
    declaration: judged.declaration
  });
}
var ADOPT_NOTE = "This release changes what the agents are instructed by. `engineer` is started on it to take the changes into " + "this repository's definitions (a project with no `engineer` definition is told instead), and a person merges it.";
var MISSING_DIFF_NOTE = "The definitions' diff is not all on the pull request, so `engineer` is not started on it and the machinery " + "does not merge it: a person compares the two releases, takes in what this repository's definitions need, and merges it.";
function nextStepOnBranch(target, branch, openPr) {
  if (openPr > 0) {
    return `This one is a person's to finish on the branch: review what is on it, resolve what is left on it, and ` + `merge #${openPr} once it reads right \u2014 the update stands down here for as long as the tree differs from ` + `its plan, so it will not do that for you. Deleting \`${branch}\` is not a reset: it closes #${openPr}, and ` + `a close without a merge is how the next run reads "${target} was declined" \u2014 the branch is not created ` + `again and ${target} is not applied here.`;
  }
  return `This one is a person's to finish: review what is on the branch, and merge it from a pull request of its own ` + `if none stands. Deleting \`${branch}\` and running the update again is a fresh start while nothing has been ` + `opened on the branch \u2014 once a pull request has been, that delete closes it, and the next run reads the close ` + `as ${target} being declined.`;
}
function branchDisagreementComment(target, branch, openPr) {
  return withLLMContext("exclude", [
    `Taking ${target} stopped before anything was pushed: \`${branch}\` already holds a tree this run did not produce.`,
    "",
    "That is somebody's commit on the branch, or an application from a different base. Either way the branch " + "is not this run's to rewrite, so nothing was pushed, no pull request was touched and nothing upstream changed.",
    "",
    nextStepOnBranch(target, branch, openPr)
  ].join(`
`));
}
function reportBranchDisagreement(repo, target, branch, openPr, source) {
  const said = branchDisagreementComment(target, branch, openPr);
  const thread = source > 0 ? source : findOpenNotice(repo);
  if (thread === null || thread <= 0)
    return;
  const unsaid = unsaidOn2(repo, thread, said);
  if (unsaid.said) {
    log9(`${branch}: this stand-down is already reported on #${thread}; nothing more was posted`);
    return;
  }
  const told = unsaid.view ? commentFromView(unsaid.view, said) : commentOnDetailed(repo, thread, said);
  if (!told.ok)
    log9(`WARN could not report the stand-down in #${thread}: ${told.stderr.trim()}`);
}
function unsaidOn2(repo, number, said) {
  try {
    const view = restandThread(repo, number);
    return { said: view.comments.some((comment) => (comment.body ?? "") === said), view };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    log9(`WARN could not read #${number} to check whether the stand-down was already reported: ${why}`);
    return { said: false };
  }
}
function log9(message) {
  console.error(`[update] ${message}`);
}
function git2(args) {
  const run = Bun.spawnSync({ cmd: ["git", ...args], stdout: "pipe", stderr: "pipe" });
  return {
    code: run.exitCode ?? 1,
    stdout: run.stdout?.toString("utf8") ?? "",
    stderr: run.stderr?.toString("utf8") ?? ""
  };
}
function gitOrFail2(args, what) {
  const result = git2(args);
  if (result.code !== 0) {
    return { fail: `could not ${what}: ${result.stderr.trim() || `git exited ${result.code}`}` };
  }
  return { stdout: result.stdout };
}
function pushArgs(url, token, branch) {
  const github = /^https:\/\/github\.com\/(.+?)(?:\.git)?$/.exec(url);
  if (!github)
    return ["push", "--force", url, `HEAD:refs/heads/${branch}`];
  return [
    "-c",
    "http.extraheader=",
    "-c",
    "http.https://github.com/.extraheader=",
    "push",
    "--force",
    `https://x-access-token:${token}@github.com/${github[1]}`,
    `HEAD:refs/heads/${branch}`
  ];
}
function pushBranch(branch, token) {
  const origin = gitOrFail2(["remote", "get-url", "origin"], "read the origin remote");
  if ("fail" in origin)
    return origin;
  const pushed = gitOrFail2(pushArgs(origin.stdout.trim(), token, branch), `push ${branch}`);
  return "fail" in pushed ? pushed : { ok: true };
}
function remoteBranchTree(branch) {
  const fetched = git2(["fetch", "--quiet", "--no-tags", "origin", `refs/heads/${branch}`]);
  if (fetched.code !== 0) {
    if (/find remote ref/i.test(fetched.stderr))
      return { tree: null };
    return { fail: `could not read ${branch} from origin: ${fetched.stderr.trim() || `git exited ${fetched.code}`}` };
  }
  const tree = gitOrFail2(["rev-parse", "FETCH_HEAD^{tree}"], "read the fetched branch's tree");
  if ("fail" in tree)
    return tree;
  return { tree: tree.stdout.trim() };
}
function defaultBranch(repo) {
  const result = ghRead("api", `repos/${repo}`, "--jq", ".default_branch");
  if (result.code !== 0) {
    log9(`WARN could not read ${repo}'s default branch: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  const branch = result.stdout.trim();
  return branch === "" ? null : branch;
}
function requireCleanTree() {
  const status = gitOrFail2(["status", "--porcelain"], "read the working tree's status");
  if ("fail" in status) {
    console.error(`::error::${status.fail}. The update applies to a checkout, and this run is not standing in one it can trust.`);
    process.exit(1);
  }
  if (status.stdout.trim() !== "") {
    console.error("::error::the working tree is not clean. The update writes whole files and pushes a branch; " + "uncommitted work would be mixed into its commit. Run it from a clean checkout.");
    process.exit(1);
  }
}
function openUpdatePullRequest(run) {
  const { repo, source, token } = run;
  const local = readLocalManifest();
  if (!("manifest" in local)) {
    console.error(`::error::${local.why}. An update cannot be applied to a tree that cannot say what it is on.`);
    process.exit(1);
  }
  const targetTag = run.tag.trim() || latestReleaseTag();
  if (targetTag === null) {
    console.error(`::error::could not read ${UPSTREAM_REPOSITORY}'s latest release, so there is nothing to take. ` + "A failed read is not an answer of 'up to date'.");
    process.exit(1);
  }
  if (targetTag === local.manifest.version) {
    log9(`${local.manifest.version} is the release this tree is on; nothing to take`);
    if (source > 0) {
      const said = commentOnDetailed(repo, source, withLLMContext("exclude", `This tree is already on ${targetTag}, which is the release asked for. Nothing to do.`));
      if (!said.ok)
        log9(`WARN could not answer in #${source}: ${said.stderr.trim()}`);
    }
    return { stopped: "up-to-date", why: `already on ${targetTag}` };
  }
  requireCleanTree();
  const baseRelease = releaseFiles(local.manifest.version);
  if ("why" in baseRelease) {
    console.error(`::error::this tree's own release (${local.manifest.version}) could not be read: ${baseRelease.why}`);
    process.exit(1);
  }
  const targetRelease = releaseFiles(targetTag);
  if ("why" in targetRelease) {
    console.error(`::error::the target release (${targetTag}) could not be read: ${targetRelease.why}`);
    process.exit(1);
  }
  const checks = checksVerdict(configOf(baseRelease.files.files, local.manifest.version), configOf(targetRelease.files.files, targetTag));
  const paths = new Set([...baseRelease.files.files.keys(), ...targetRelease.files.files.keys()]);
  const root = machineryPath(".");
  const unreadable = (why) => {
    console.error(`::error::this repository's own files could not be read: ${why}. Nothing was written.`);
    process.exit(1);
  };
  const head = commitId(root, "HEAD");
  if ("why" in head)
    return unreadable(head.why);
  const tree = treeContents(root, head.id, paths);
  if ("why" in tree)
    return unreadable(tree.why);
  const plan = overwritePlan(local.manifest.version, targetTag, baseRelease.files.files, targetRelease.files.files, tree);
  const definitionsDiff = definitionDiff(baseRelease.files.files, targetRelease.files.files);
  const configProblemList = configProblemsOf(targetTag, targetRelease.files);
  if (plan.take.length + plan.add.length + plan.delete.length + plan.merge.length === 0 && plan.localDifferences.length === 0) {
    log9(`${targetTag} changes nothing here; nothing to apply`);
    if (source > 0) {
      const said = commentOnDetailed(repo, source, withLLMContext("exclude", `${targetTag} differs from ${local.manifest.version} by name only: applying it would change nothing on this tree.`));
      if (!said.ok)
        log9(`WARN could not answer in #${source}: ${said.stderr.trim()}`);
    }
    return { stopped: "nothing-to-change", why: `${targetTag} changes nothing here` };
  }
  const branch = updateBranchFor(targetTag);
  const standDownDeclined = (closed) => {
    log9(`pull request #${closed} on ${branch} was closed without being merged, so ${targetTag} is declined: ` + "no pull request is opened for it and no update is started");
    reportDeclinedUpdate(repo, { tag: targetTag, branch, pr: closed, source });
    return { stopped: "declined", pr: closed, why: `${targetTag} was declined on #${closed}` };
  };
  const onHead = prOnHead(repo, branch, token);
  if (onHead.kind === "closed")
    return standDownDeclined(onHead.number);
  if (onHead.kind === "open" && run.stopIfOpen) {
    return { stopped: "pr-open", pr: onHead.number, why: `a pull request for ${targetTag} is already open` };
  }
  const listed = committedPaths(root, head.id, ".github");
  if ("why" in listed)
    return unreadable(listed.why);
  const leftovers = leftoversOf(targetRelease.files.manifest, listed.paths);
  const leftoverContents = treeContents(root, head.id, leftovers);
  if ("why" in leftoverContents)
    return unreadable(leftoverContents.why);
  const { abandoned, modified } = classifyLeftovers(leftovers, baseRelease.files.files, leftoverContents);
  const notice = findOpenNotice(repo);
  const applied = applyPlan(root, plan, new Map([...targetRelease.files.files].filter(([path]) => isOverwrittenByUpdate(path))), abandoned);
  if ("why" in applied) {
    console.error(`::error::the plan could not be applied: ${applied.why}. The tree is left as it was before this run.`);
    process.exit(1);
  }
  const { overwritten, removed, localDifferences } = applied.result;
  log9(`applied: ${overwritten.length} overwritten, ${removed.length} removed` + (localDifferences.length > 0 ? `, ${localDifferences.length} of them replacing content this repository had written` : ""));
  const branched = gitOrFail2(["switch", "-C", branch], `create the branch ${branch}`);
  if ("fail" in branched) {
    console.error(`::error::${branched.fail}. The tree holds the applied plan but nothing has been committed.`);
    process.exit(1);
  }
  const staged = gitOrFail2(["add", "-A"], "stage the applied plan");
  if ("fail" in staged) {
    console.error(`::error::${staged.fail}. The tree holds the applied plan but nothing has been committed.`);
    process.exit(1);
  }
  const commitArgs = (refused, amend) => [
    "-c",
    `user.name=${COMMIT_NAME}`,
    "-c",
    `user.email=${COMMIT_EMAIL}`,
    "commit",
    ...amend ? ["--amend"] : [],
    "-m",
    updateTitle(targetTag),
    "-m",
    [
      `The delivery tree, overwritten by the update machinery from ${plan.base}: ` + `${overwritten.length} path(s) written, ${removed.length - refused.length} removed. The definitions are not touched.`,
      "",
      `Atomaton-Overwrite: ${targetTag}`,
      `Atomaton-From: ${plan.base}`,
      ...refused.map((path) => `${REFUSED_TRAILER}: ${path}`)
    ].join(`
`)
  ];
  const committed = gitOrFail2(commitArgs([], false), "commit the applied plan");
  if ("fail" in committed) {
    console.error(`::error::${committed.fail}. The tree holds the applied plan but nothing has been committed.`);
    process.exit(1);
  }
  const remote = remoteBranchTree(branch);
  if ("fail" in remote) {
    console.error(`::error::${remote.fail}. Nothing was pushed; the commit exists locally as ${branch}.`);
    process.exit(1);
  }
  let refused = [];
  if (remote.tree === null) {
    let pushed = pushBranch(branch, token);
    if ("fail" in pushed) {
      refused = refusedAbandonedPaths(pushed.fail, abandoned);
      if (refused.length > 0) {
        log9(`the push refused the deletion of ${refused.join(", ")}; keeping them and pushing again`);
        const restored = gitOrFail2(["checkout", "HEAD^", "--", ...refused], "restore the refused paths");
        const amended = "fail" in restored ? restored : gitOrFail2(commitArgs(refused, true), "amend the overwrite commit");
        pushed = "fail" in amended ? amended : pushBranch(branch, token);
      }
    }
    if ("fail" in pushed) {
      console.error(`::error::${pushed.fail}. The commit exists locally as ${branch}; nothing has been opened upstream.`);
      process.exit(1);
    }
  } else {
    const local = gitOrFail2(["rev-parse", "HEAD^{tree}"], "read the tree this run committed");
    if ("fail" in local) {
      console.error(`::error::${local.fail}. Nothing was pushed; the commit exists locally as ${branch}.`);
      process.exit(1);
    }
    if (local.stdout.trim() === remote.tree) {
      log9(`${branch} already carries this plan's tree; standing down instead of pushing a second commit for it`);
    } else {
      const standing = prOnHead(repo, branch, token);
      const openPr = standing.kind === "open" ? standing.number : 0;
      log9(`WARN ${branch} holds a tree this run did not produce, so nothing was pushed and no pull request was ` + `touched; nothing upstream changed. ${nextStepOnBranch(targetTag, branch, openPr)}`);
      reportBranchDisagreement(repo, targetTag, branch, openPr, source);
      return { stopped: "branch-differs", why: `${branch} holds a tree this run did not produce`, ...openPr > 0 ? { pr: openPr } : {} };
    }
  }
  const base = defaultBranch(repo);
  if (base === null) {
    console.error(`::error::could not read ${repo}'s default branch, so no pull request can be opened against it.`);
    process.exit(1);
  }
  const report = {
    plan,
    overwritten,
    removed: removed.filter((path) => !refused.includes(path)),
    abandoned: abandoned.filter((path) => !refused.includes(path)),
    modified: modified.filter((path) => !removed.includes(path)),
    checks,
    definitionsDiff,
    instructionsChanged: changesAgentInstructions(baseRelease.files.files, targetRelease.files.files),
    configProblems: configProblemList,
    setupLinesToMove: setupLinesToMove([treeConfig()?.environment?.setup_commands ?? []].flat()),
    hasEngineer: definedAgents().includes("engineer")
  };
  const atUse = prOnHead(repo, branch, token);
  if (atUse.kind === "closed")
    return standDownDeclined(atUse.number);
  const existing = atUse.kind === "open" ? atUse.number : 0;
  let prNumber;
  if (existing > 0) {
    const edited = editPullRequest(repo, existing, { title: updateTitle(targetTag), body: updateBody(report) });
    if (edited.code !== 0) {
      console.error(`::error::could not update the pull request #${existing}: ${edited.stderr.trim() || `gh exited ${edited.code}`}`);
      process.exit(1);
    }
    prNumber = existing;
    log9(`updated pull request #${existing}`);
  } else {
    const created = createPullRequest(repo, { title: updateTitle(targetTag), head: branch, base, body: updateBody(report) });
    if (created.code !== 0) {
      console.error(`::error::could not open the pull request: ${created.stderr.trim() || `gh exited ${created.code}`}`);
      process.exit(1);
    }
    const number = /\/pull\/(\d+)/.exec(created.stdout.trim())?.[1];
    if (number === undefined) {
      console.error(`::error::the pull request was opened (${created.stdout.trim()}) but its number could not be read, ` + "so the merge request and the notices cannot reference it.");
      process.exit(1);
    }
    prNumber = Number(number);
    log9(`opened pull request #${prNumber}`);
  }
  const rest = splitDefinitionDiff(definitionsDiff).comments;
  let diffIncomplete = false;
  if (rest.length > 0 || existing > 0) {
    const posted = postDiffComments(repo, prNumber, rest, log9);
    diffIncomplete = !posted;
    if (posted ? rest.length > 0 : rest.length === 0) {
      const marked = editPullRequest(repo, prNumber, { body: updateBody(report, posted ? "confirmed" : "stale") });
      if (marked.code !== 0) {
        log9(`WARN could not rewrite #${prNumber}'s body about its diff: ${marked.stderr.trim()}`);
        diffIncomplete ||= posted;
      }
    }
  }
  supersedeOlderUpdates({ repo, pr: prNumber, tag: targetTag, machineryEmail: COMMIT_EMAIL, log: log9 });
  const validationStarted = startValidationIfNoEntryWould(repo, prNumber, branch);
  const { instructionsChanged } = report;
  return { prNumber, branch, plan, checks, instructionsChanged, diffIncomplete, validationStarted, localDifferences: localDifferences.length, notice };
}
function configOf(files, release) {
  const text = files.get(CONFIG_FILE);
  if (text === undefined)
    return { state: "absent" };
  const read = readConfigText(text, `${release}:${CONFIG_FILE}`);
  return read.status === "read" ? { state: "read", config: read.config } : { state: "broken" };
}
function defaultBranchHasPullRequestEntry(repo) {
  const read = ghRead("api", `repos/${repo}/contents/.github/workflows/${PR_ENTRY_WORKFLOW}`);
  return read.code === 0;
}
function startValidationIfNoEntryWould(repo, prNumber, branch) {
  if (defaultBranchHasPullRequestEntry(repo))
    return false;
  const started = dispatchPrValidation(repo, prNumber, branch, { askedByPerson: false });
  log9(started ? `dispatched validation for #${prNumber}: the default branch carries no ${PR_ENTRY_WORKFLOW} to hand it over` : `WARN could not dispatch validation for #${prNumber}, and the default branch carries no ${PR_ENTRY_WORKFLOW} to hand it over \u2014 its required check will not register by itself`);
  return started;
}
if (false)
  ;

// src/entrypoints/local/update.ts
function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}
function hasWorkflowScope(token) {
  const answer = ghReadAs(token, "api", "-i", "user");
  if (answer.code !== 0)
    fail(`gh could not reach GitHub with its login: ${answer.stderr.trim() || answer.stdout.trim()}`);
  const header = /^x-oauth-scopes:(.*)$/im.exec(answer.stdout);
  if (header === null)
    return null;
  return header[1].split(",").map((scope) => scope.trim()).includes("workflow");
}
function currentPlace() {
  const branch = gitRun("symbolic-ref", "--short", "-q", "HEAD");
  if (branch.code === 0 && branch.stdout !== "")
    return { args: [branch.stdout], label: branch.stdout };
  const commit = gitRun("rev-parse", "HEAD");
  if (commit.code !== 0)
    fail(`could not read where this checkout is: ${commit.stderr}`);
  return { args: ["--detach", commit.stdout], label: commit.stdout };
}
function main() {
  const { values } = parseArgs({ args: Bun.argv.slice(2), options: { to: { type: "string" } } });
  requireCleanTree();
  const token = updateTokenFromGhLogin(ghRead);
  if (token === null)
    fail("gh is not logged in. Run `gh auth login`, then run this again. Nothing has been changed.");
  if (hasWorkflowScope(token) === false) {
    fail("the gh login has no `workflow` scope, and a release ships workflows, which GitHub refuses to push without it. " + "Run `gh auth refresh -h github.com -s workflow`, then run this again. Nothing has been changed.");
  }
  const named = ghRead("repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner");
  const repo = named.stdout.trim();
  if (named.code !== 0 || repo === "")
    fail(`could not tell which repository this is: ${named.stderr.trim()}`);
  const base = baseBranch();
  if (!base.known)
    fail(`could not tell this project's base branch: ${base.why}`);
  const fetched = gitRunWith({ env: {} }, "fetch", "--quiet", "origin", `+refs/heads/${base.branch}:refs/remotes/origin/${base.branch}`);
  if (fetched.code !== 0)
    fail(`could not fetch ${base.branch} from origin: ${fetched.stderr}`);
  const home = currentPlace();
  const moved = gitRun("switch", "--quiet", "--detach", `origin/${base.branch}`);
  if (moved.code !== 0)
    fail(`could not switch to origin/${base.branch}: ${moved.stderr}`);
  process.on("exit", () => {
    const back = gitRun("switch", "--quiet", ...home.args);
    if (back.code !== 0) {
      console.error(`error: could not switch back to ${home.label}: ${back.stderr}. Run \`git status\` to see where this checkout is.`);
    }
  });
  const result = openUpdatePullRequest({ repo, source: 0, tag: values.to ?? "", token, stopIfOpen: true });
  if ("stopped" in result) {
    const where = result.pr === undefined ? "" : `: https://github.com/${repo}/pull/${result.pr}`;
    console.error(`stopped, nothing written: ${result.why}${where}`);
    process.exit(result.stopped === "branch-differs" ? 1 : 0);
  }
  console.error(`opened https://github.com/${repo}/pull/${result.prNumber} on ${result.branch}. ` + "Its checks are running; this does not wait for them and does not merge. Read it and merge it yourself.");
}
main();
