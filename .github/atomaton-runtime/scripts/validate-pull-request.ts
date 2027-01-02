#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/validate-pull-request.ts
import { existsSync as existsSync5, readFileSync as readFileSync9 } from "fs";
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
function mentionPrefix(login) {
  const name = (login ?? "").trim();
  return name ? `@${name} ` : "";
}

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
function gitRun(...args) {
  const { cmd, env } = workTreeGit(args);
  return run(cmd, env);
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
function dispatchWorkflow(context, workflow, args = [], log = (m) => console.error(m)) {
  return dispatchWorkflowAttempt(context, workflow, args, log).ok;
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

// src/adapters/github/ops/comment.ts
function commentOn(repo, number, body) {
  return commentOnDetailed(repo, number, body).ok;
}
function commentOnDetailed(repo, number, body) {
  const result = gh("issue", "comment", String(number), ...repo ? ["--repo", repo] : [], "--body", body);
  return { ...result, ok: result.code === 0 };
}
function commentOnWithIdDetailed(repo, number, body) {
  const result = gh("api", `repos/${repo}/issues/${number}/comments`, "--method", "POST", "-f", `body=${body}`, "--jq", ".id");
  const id = result.code === 0 ? result.stdout.trim() || null : null;
  return { ...result, ok: result.code === 0, id };
}
function updateCommentDetailed(repo, commentId, body) {
  const result = gh("api", `repos/${repo}/issues/comments/${commentId}`, "--method", "PATCH", "-f", `body=${body}`);
  return { ...result, ok: result.code === 0 };
}
function deleteComment(repo, commentId) {
  const result = gh("api", "--method", "DELETE", `repos/${repo || "{owner}/{repo}"}/issues/comments/${commentId}`);
  return { ...result, ok: result.code === 0 };
}
function commentFromView(view, body) {
  return commentOnDetailed(view.repo, view.number, body);
}
function commentFromViewWithId(view, body) {
  return commentOnWithIdDetailed(view.repo, view.number, body);
}
function updateCommentFromView(view, commentId, body) {
  return updateCommentDetailed(view.repo, commentId, body);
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
function addresseeOf(resolution) {
  return resolution.kind === "resolved" ? resolution.addressee : undefined;
}
function acceptedAddressee(resolution) {
  return resolution.kind === "resolved" || resolution.kind === "unverified" ? resolution.addressee : undefined;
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
function waitingForChecks(request, headSha) {
  if (request === undefined || request.state !== "waiting" || request.when.kind !== "checks")
    return;
  const { sha } = request.when;
  return headSha.startsWith(sha) || sha.startsWith(headSha) ? request : undefined;
}

// src/domain/work/stale-lock.ts
var CLAIM_WITHOUT_RUN_MINUTES = 360;
var PARK_COLLECTION_MINUTES = 30;
var AWAITING_CHECKS_GRACE_MINUTES = 60;
var ASK_RUN_GRACE_MINUTES = AWAITING_CHECKS_GRACE_MINUTES;
var ASK_UNSEEN_GRACE_SECONDS = 30;
var VALIDATION_HOLD_STALE_MINUTES = 20;
function validationHoldStale(heldAtMs, nowMs) {
  return nowMs - heldAtMs >= VALIDATION_HOLD_STALE_MINUTES * 60000;
}
function ageMinutes(at, nowMs) {
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed))
    return;
  return (nowMs - parsed) / 60000;
}
function claimFreshness(claim, liveness, nowMs) {
  if (claim.run > 0) {
    const run = liveness.claim;
    if (run === undefined || !run.read)
      return "unknown";
    return run.finished ? "stale" : "fresh";
  }
  const age = ageMinutes(claim.at, nowMs);
  if (age === undefined)
    return "unknown";
  return age >= CLAIM_WITHOUT_RUN_MINUTES ? "stale" : "fresh";
}
function runVanishedAfter(ask) {
  if (!ask.run.read || ask.run.live)
    return false;
  const ended = ask.run.lastEnded;
  if (ended === undefined || !ended.failure)
    return false;
  const endedAt = Date.parse(ended.at);
  const askedAt = Date.parse(ask.at);
  return Number.isFinite(endedAt) && Number.isFinite(askedAt) && endedAt >= askedAt;
}
function askFreshness(ask, nowMs) {
  if (ask.answered)
    return "fresh";
  if (ask.leftForPatrol) {
    if (!ask.run.read)
      return "unknown";
    return ask.run.live ? "fresh" : "stale";
  }
  if (ask.claimed || ask.settled) {
    if (runVanishedAfter(ask))
      return "stale";
    if (!ask.claimed && ask.run.read && !ask.run.live && ask.run.lastEnded === undefined) {
      const ageSeconds = (ageMinutes(ask.at, nowMs) ?? Number.NEGATIVE_INFINITY) * 60;
      return ageSeconds >= ASK_UNSEEN_GRACE_SECONDS ? "stale" : "fresh";
    }
    return "fresh";
  }
  if (!ask.run.read)
    return "unknown";
  if (ask.run.live)
    return "fresh";
  const age = ageMinutes(ask.at, nowMs);
  if (age === undefined)
    return "unknown";
  return age >= ASK_RUN_GRACE_MINUTES ? "stale" : "fresh";
}
function askExpired(at, nowMs) {
  const age = ageMinutes(at ?? "", nowMs);
  return age !== undefined && age >= ASK_RUN_GRACE_MINUTES;
}
function parkOverdue(parkedSince, nowMs, graceMinutes = PARK_COLLECTION_MINUTES) {
  const age = ageMinutes(parkedSince, nowMs);
  return age !== undefined && age >= graceMinutes;
}
function lockVerdict(args) {
  if (args.parked) {
    if (args.openUnder === undefined)
      return "undetermined";
    const checkWait = args.awaitingChecks === true;
    if (args.openUnder > 0 && !checkWait)
      return "hold";
    const grace = checkWait ? args.openUnder > 0 ? VALIDATION_HOLD_STALE_MINUTES : args.awaitingChecksGraceMinutes ?? AWAITING_CHECKS_GRACE_MINUTES : PARK_COLLECTION_MINUTES;
    const orphaned = args.openUnder === 0 && args.reopenedSincePark === true;
    if (!orphaned && !parkOverdue(args.parkedSince, args.nowMs, grace))
      return "hold";
    if (args.claim === undefined)
      return "release";
    const parkedClaim = claimFreshness(args.claim, args.liveness, args.nowMs);
    return parkedClaim === "fresh" ? "hold" : parkedClaim === "unknown" ? "undetermined" : "release";
  }
  if (args.claim === undefined) {
    if (args.standing === undefined)
      return "hold";
    const freshness = askFreshness(args.standing, args.nowMs);
    return freshness === "fresh" ? "hold" : freshness === "unknown" ? "undetermined" : "release";
  }
  const freshness = claimFreshness(args.claim, args.liveness, args.nowMs);
  if (freshness === "unknown")
    return "undetermined";
  return freshness === "fresh" ? "hold" : "release";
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
function isRequest(body, readers) {
  return readers.requestedAgent(body) !== "" || readers.isDispatchMarker(body);
}
function dispatchedFor(entry, readers) {
  if (entry.isHuman || !readers.isDispatchMarker(entry.body))
    return;
  const link = readers.dispatches(entry.body);
  return link?.kind === "comment" ? link.id : undefined;
}
function askStanding(comments, readers, askId) {
  const claimedAsks = new Set;
  const answeredAsks = new Set;
  const supersededAsks = new Set;
  for (const entry of comments) {
    const superseded = readers.supersededAsk(entry.body);
    if (superseded !== undefined)
      supersededAsks.add(superseded);
    if (entry.quoted)
      continue;
    if (dispatchedFor(entry, readers) === askId)
      claimedAsks.add(askId);
    const claim = readers.claim(entry.body);
    if (claim !== undefined)
      claimedAsks.add(claim.ask);
    const answer = readers.answeredAsk(entry.body);
    if (answer !== undefined && answer > 0)
      answeredAsks.add(answer);
  }
  if (claimedAsks.has(askId))
    return "claimed";
  if (answeredAsks.has(askId))
    return "answered";
  if (supersededAsks.has(askId))
    return "superseded";
  let newerAsk = false;
  let actedOnSomethingElse = false;
  for (const entry of comments) {
    if (entry.quoted || entry.id <= askId)
      continue;
    if (isRequest(entry.body, readers)) {
      newerAsk = true;
      continue;
    }
    if (readers.claim(entry.body) !== undefined || readers.answeredAsk(entry.body) !== undefined || readers.ending(entry.body) !== "") {
      actedOnSomethingElse = true;
    }
  }
  if (newerAsk)
    return "newer-ask";
  return actedOnSomethingElse ? "moved-past" : "newest";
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
function latestRequest(body, comments, readers, lockReleased = false, writtenOnly = false) {
  const { comments: kept } = shapedThread(comments, readers, lockReleased);
  const answered = new Set;
  for (const entry of kept) {
    if (entry.quoted)
      continue;
    const answer = readers.answeredAsk(entry.body);
    if (answer !== undefined && answer > 0)
      answered.add(answer);
  }
  const bodyAgent = readers.requestedAgent(body);
  const dispatched = dispatchedComments(kept, readers, bodyAgent);
  for (let index = kept.length - 1;index >= 0; index -= 1) {
    const entry = kept[index];
    if (entry.quoted || writtenOnly && !entry.isHuman)
      continue;
    const agent = readers.requestedAgent(entry.body);
    if (agent === "")
      continue;
    if (answered.has(entry.id) || dispatched.comments.has(entry.id))
      continue;
    return { agent, claim: { kind: "comment", id: entry.id } };
  }
  if (bodyAgent === "" || dispatched.body)
    return;
  return { agent: bodyAgent, claim: { kind: "body", agent: bodyAgent } };
}
function dispatchedComments(kept, readers, bodyAgent) {
  const comments = new Set;
  let body = false;
  const before = new Map;
  for (const entry of kept) {
    if (entry.quoted)
      continue;
    const agent = readers.requestedAgent(entry.body);
    const link = entry.isHuman || !readers.isDispatchMarker(entry.body) ? undefined : readers.dispatches(entry.body);
    if (link !== undefined && link.kind === "comment" && agent !== "" && before.get(link.id) === agent) {
      comments.add(link.id);
    }
    if (link !== undefined && link.kind === "body" && agent !== "" && agent === bodyAgent)
      body = true;
    before.set(entry.id, agent);
  }
  return { comments, body };
}
function verdictHold(events, openClaim) {
  const newest = events[events.length - 1];
  if (openClaim !== undefined) {
    return newest === "waiting" ? { kind: "parked" } : { kind: "in-flight" };
  }
  if (newest === undefined || newest === "asked")
    return { kind: "free" };
  if (newest === "waiting")
    return { kind: "parked" };
  if (newest === "handed-off")
    return { kind: "in-flight" };
  return { kind: "with-person" };
}

// src/domain/work/handback.ts
var NEWER_CLAIM = "a newer claim holds the turn";
function handbackStands(state) {
  const { standing, anchor } = state;
  if (!standing.readable) {
    return {
      stands: false,
      why: "the thread could not be read, so whether this handover is still the newest word could not be judged"
    };
  }
  if (standing.nodeClosed) {
    return { stands: false, why: "the node is closed, and a closed node is nobody's turn to hand to a person" };
  }
  if (state.checksScope === "passing" && standing.checks !== undefined && standing.checks.length > 0) {
    if (standing.checks.every((verdict) => verdict.standing === "passing")) {
      return {
        stands: false,
        why: "the head's required checks have concluded passing, so the verdict that wrote them owns the hand-off"
      };
    }
  }
  if (anchor.newest === undefined) {
    return {
      stands: false,
      why: "the handover names no anchor on the thread, so it cannot be identified as the thread's newest word"
    };
  }
  const { comments, readers } = standing;
  const anchorIndex = comments.findIndex((entry) => entry.id === anchor.newest);
  if (anchorIndex < 0) {
    return { stands: true };
  }
  const newest = standing.newestTurnEvent;
  const newestAt = newest === undefined ? -1 : comments.findIndex((entry) => entry.id === newest.id);
  const moved = newest !== undefined && newestAt > anchorIndex && ownStartMarker(comments, readers, anchor, anchorIndex) !== newest.id && !isOwnHold(comments[newestAt]?.body ?? "", anchor, readers);
  if (moved) {
    return { stands: false, why: "the thread's newest turn event is newer than this handover's own word" };
  }
  if (anchor.ask !== undefined) {
    if (anchor.run !== undefined) {
      const askEntry = comments.find((entry) => entry.id === anchor.ask);
      if (askEntry !== undefined && !askEntry.quoted) {
        const claim = readers.claim(askEntry.body);
        if (claim !== undefined && claim.run !== anchor.run)
          return { stands: false, why: NEWER_CLAIM };
      }
    }
    if (comments.some((entry) => readers.supersededAsk(entry.body) === anchor.ask)) {
      return { stands: false, why: NEWER_CLAIM };
    }
  }
  for (const entry of comments.slice(anchorIndex + 1)) {
    if (entry.quoted)
      continue;
    const claim = readers.claim(entry.body);
    if (claim !== undefined && claim.run !== anchor.run)
      return { stands: false, why: NEWER_CLAIM };
  }
  return { stands: true };
}
function isOwnHold(body, anchor, readers) {
  if (anchor.ask === undefined || anchor.run === undefined || anchor.run <= 0)
    return false;
  const hold = readers.machineryHold(body);
  return hold !== undefined && hold.ask === anchor.ask && hold.run === anchor.run;
}
function ownStartMarker(comments, readers, anchor, from) {
  if (anchor.ask === undefined || anchor.run === undefined || anchor.run <= 0)
    return;
  let marker;
  let claimed = 0;
  for (let index = from + 1;index < comments.length; index += 1) {
    const entry = comments[index];
    if (entry.quoted)
      continue;
    const claim = readers.claim(entry.body);
    if (claim !== undefined && (claim.ask !== anchor.ask || claim.run !== anchor.run))
      return;
    if (readers.isMachineryHold(entry.body)) {
      if (!isOwnHold(entry.body, anchor, readers))
        return;
      continue;
    }
    if (eventOf(entry, readers) === undefined) {
      if (claim !== undefined && marker !== undefined)
        claimed += 1;
      continue;
    }
    if (marker !== undefined || !readers.isDispatchMarker(entry.body))
      return;
    marker = entry.id;
    if (claim !== undefined)
      claimed += 1;
  }
  return marker !== undefined && claimed > 0 ? marker : undefined;
}

// src/domain/work/pr-validation.ts
var PASSING = new Set(["success", "skipped", "neutral"]);
function conclusionPassed(conclusion) {
  return PASSING.has((conclusion ?? "").trim().toLowerCase());
}
function contextsPassed(verdict) {
  return verdict === "passed";
}
function handTo(request, agent) {
  return request === undefined || agent === undefined ? {} : { next: { agent, claim: request.claim } };
}
function requestToStart(recorded, written, hold) {
  if (recorded !== undefined)
    return recorded;
  return hold.kind === "free" || hold.kind === "parked" ? written : undefined;
}
var REFUSED_WORKFLOW = "'s release ships a workflow GitHub would refuse: ";
function askFor(engineerAgent) {
  return engineerAgent === undefined ? "" : ` Comment /${addresseeName(engineerAgent)} on this pull request to ask for it.`;
}
function runNeverStarted(status) {
  return ["queued", "requested", "pending", "waiting"].includes(status.trim().toLowerCase());
}
function noConclusionLead(runStatus) {
  const status = runStatus.trim().toLowerCase();
  const seen = status === "" ? "CI never reported a conclusion, and the run the wait was for could not be found." : status === "completed" ? "CI's run finished without recording a conclusion, so the check it was meant to decide was never answered." : runNeverStarted(status) ? `CI never started: the run was still \`${status}\` in GitHub's Actions queue when the wait for it ran out \u2014 a stall in the queue, not a verdict on the commit.` : status === "in_progress" ? "CI never reported a conclusion: the run was still going when the wait for it ran out." : `CI never reported a conclusion: the run was still \`${status}\` when the wait for it ran out.`;
  return `${seen} This validation recorded a failing check on this commit, so the pull request will not merge until a verdict that passes is written.`;
}
function notStartedBecause(request) {
  if (request?.staleSha !== undefined) {
    return `the request on the thread waited for the checks of ${request.staleSha.slice(0, 7)}, and a newer commit has arrived since`;
  }
  return request === undefined ? "no request on the thread is waiting for this commit's checks" : "the request waiting for this commit's checks names nobody who can be started";
}
function decideValidationOutcome(input) {
  const { conclusion, request, engineerAgent } = input;
  const split = request !== undefined && "onRed" in request;
  const chosen = split && !conclusionPassed(conclusion) ? request?.onRed : request?.addressee;
  const next = handTo(request, request?.to === "agent" ? chosen : undefined);
  const handedOn = next.next !== undefined;
  const turnIsOpen = input.hold?.kind === "free" || input.hold?.kind === "parked";
  const repair = turnIsOpen && !handedOn && input.updatePull === true && !input.repairCalled ? input.repairAgent : undefined;
  const adoptOwed = turnIsOpen && !handedOn && input.updatePull === true && input.instructionsChanged === true && !input.adoptCalled;
  const adopt = adoptOwed ? input.repairAgent : undefined;
  const unstarted = adoptOwed && adopt === undefined ? { adoptUnstarted: true } : {};
  const adoptNote = adopt === undefined ? "" : `${addresseeName(adopt)} was started to take the release's changes to the agent instructions in.`;
  const repairNote = repair === undefined ? "" : adopt === undefined ? `${addresseeName(repair)} was started to repair this update pull request.` : `${addresseeName(repair)} was started to repair this update pull request and to take the release's changes to the agent instructions in.`;
  const starts = { ...repair === undefined ? {} : { repair }, ...adopt === undefined ? {} : { adopt } };
  const startNote = repair === undefined ? adoptNote : repairNote;
  const unfinished = (input.unfinished ?? "").trim();
  if (unfinished) {
    return { verdict: "deliverable-unchecked", summary: `${unfinished}. Nothing was dispatched.` };
  }
  const cannotCheck = (input.cannotCheck ?? "").trim();
  if (cannotCheck) {
    return {
      verdict: "deliverable-unchecked",
      summary: `This pull request could not be checked: ${cannotCheck}. CI was not run, and nothing was dispatched.${askFor(engineerAgent)}`
    };
  }
  const dispatchRefused = (input.dispatchRefused ?? "").trim();
  if (dispatchRefused) {
    return {
      verdict: "dispatch-refused",
      ...next,
      summary: handedOn ? dispatchRefused : `${dispatchRefused}${askFor(engineerAgent)}`
    };
  }
  const machineryProblems = input.machineryProblems ?? [];
  if (machineryProblems.length > 0) {
    const unloadable = machineryProblems.every((problem) => problem.includes(REFUSED_WORKFLOW));
    const count = `${machineryProblems.length} ${unloadable ? "problem" : "difference"}${machineryProblems.length === 1 ? "" : "s"}`;
    const headline = unloadable ? `the release this pull request takes ships workflows GitHub would not load (${count}), so CI was not run. ` + `Editing this pull request cannot fix that: it needs a fixed release.` : `the machinery this pull request would deploy is not the release it overwrote from's ` + `(${count}), so CI was not run.`;
    const ask = unloadable ? "" : askFor(engineerAgent);
    return {
      verdict: "machinery-mismatch",
      ...next,
      summary: handedOn ? headline : `${headline}${ask}`
    };
  }
  const deliverableProblems = input.deliverableProblems ?? [];
  if (deliverableProblems.length > 0) {
    const count = `${deliverableProblems.length} problem${deliverableProblems.length === 1 ? "" : "s"}`;
    const headline = `.github/atomaton/ is not internally consistent (${count}), so CI was not run.`;
    if (startNote !== "") {
      return { verdict: "deliverable-invalid", ...starts, summary: `${headline} ${startNote}` };
    }
    return {
      verdict: "deliverable-invalid",
      ...next,
      ...unstarted,
      summary: handedOn ? headline : `${headline}${askFor(engineerAgent)}`
    };
  }
  const normalised = conclusion.trim().toLowerCase();
  const passed = conclusionPassed(conclusion);
  const exempt = (input.deliverableExempt ?? "").trim();
  const exemptClause = exempt === "" ? "" : ` The deliverable check did not run: ${exempt}.`;
  if (passed) {
    if (handedOn) {
      return { verdict: "passed", ...next, summary: `CI concluded ${normalised}.${exemptClause}` };
    }
    if (adopt !== undefined) {
      return { verdict: "passed", adopt, summary: `CI concluded ${normalised}. ${adoptNote}${exemptClause}` };
    }
    return {
      verdict: "passed",
      ...unstarted,
      summary: `CI concluded ${normalised}, and nothing was dispatched: ${notStartedBecause(request)}.${exemptClause}`
    };
  }
  const cancelled = normalised === "cancelled";
  if (!normalised || cancelled) {
    const lead = cancelled ? "CI was cancelled, so it judged nothing." : noConclusionLead(input.ciRunStatus ?? "");
    const clause = "No agent was started. Comment `/<agent>` here to have this commit checked again.";
    return {
      verdict: cancelled ? "failed" : "no-conclusion",
      handOver: { lead, clause },
      summary: `${lead} ${clause}`
    };
  }
  if (handedOn) {
    return { verdict: "failed", ...next, summary: `CI concluded ${normalised}.` };
  }
  const lead = `CI concluded ${normalised}.`;
  if (startNote !== "") {
    return { verdict: "failed", ...starts, summary: `${lead} ${startNote}` };
  }
  const why = `Nobody was dispatched to fix it. Why: ${notStartedBecause(request)}.`;
  const clause = `${why}${askFor(engineerAgent)}`;
  return {
    verdict: "failed",
    ...unstarted,
    handOver: { lead, clause },
    summary: `${lead} ${clause}`
  };
}
function handsToPerson(outcome, request) {
  return outcome.verdict === "passed" && owedToPerson(outcome, request);
}
function owedToPerson(outcome, request) {
  return outcome.next === undefined && request !== undefined;
}
function failureBrief(handOver, standing, anchor) {
  const decided = `${handOver.lead} ${handOver.clause}`.trim();
  if (anchor.newest === undefined)
    return decided;
  const verdict = handbackStands({ standing, checksScope: "none", anchor });
  if (verdict.stands)
    return decided;
  if (!standing.readable) {
    return `${handOver.lead} Whether a run is on its way could not be read from the thread, so read it before asking for another.`;
  }
  const claim = standing.openClaim;
  return claim !== undefined ? `${handOver.lead} A run already holds the turn (\`atomaton:took=${claim.ask}\`, run ${claim.run}), so this validation started nobody.` : `${handOver.lead} A newer turn is on the thread since this verdict, so this validation started nobody.`;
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
var PATROL_ESCALATED = "escalated";
var QUOTES_TAG = numericTag("quotes");
function isQuotation(body) {
  return QUOTES_TAG.has(body) && ENDED_TAG.readProse(body) === undefined;
}
var MERGED_DIRECTIVE_OPENING = "Atomaton: the pull request for this issue merged.";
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

// src/domain/work/actor.ts
function actorFrom(declaresMachinery) {
  return declaresMachinery ? "machinery" : "person";
}

// src/adapters/github/actor.ts
function actorOfUserType(type) {
  return actorFrom((type ?? "").trim().toLowerCase() === "bot");
}
function actorOfIsBot(isBot) {
  return actorFrom(isBot);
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

// src/adapters/github/parent-issue.ts
function log(message) {
  console.error(`[atomaton-parent] ${message}`);
}
function parentIssueOf(repo, issue) {
  try {
    return { known: true, parent: replayedParent(repo, issue) };
  } catch (error) {
    const why = `could not read the parent of #${issue}: ${error.message}`;
    log(`WARN ${why}`);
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

// src/adapters/github/notify.ts
function log2(message) {
  console.error(`[atomaton-notify] ${message}`);
}
function repositoryOwner(repo) {
  const owner = repo.split("/")[0]?.trim() ?? "";
  if (!owner)
    log2(`WARN could not read an owner out of ${JSON.stringify(repo)}; nobody will be mentioned`);
  return owner;
}
function fetchIssueLookup(repo, number) {
  const { code, stderr, stdout } = ghRead("api", `repos/${repo}/issues/${number}`, "--jq", "{body: .body, login: .user.login, type: .user.type, is_pr: (.pull_request != null)}");
  if (code !== 0 || !stdout.trim()) {
    log2(`WARN could not read issue #${number} to resolve a mention: ${stderr.trim() || `gh exited ${code}`}`);
    return {};
  }
  try {
    return JSON.parse(stdout);
  } catch {
    log2(`WARN issue #${number} lookup was not valid JSON; no mention will be resolved from it`);
    return {};
  }
}
function nativeParentOf(repo, issue) {
  const found = parentIssueOf(repo, issue);
  return found.known && found.parent ? found.parent : undefined;
}
function resolveNotify(repo, number, knownParent, known) {
  const read = (current) => {
    const d = current === known?.number ? known : fetchIssueLookup(repo, current);
    const body = d.body ?? "";
    const parent = d.is_pr ? PARENT_ISSUE_TAG.readProse(body) : current === number && knownParent !== undefined ? knownParent || undefined : nativeParentOf(repo, current);
    return { data: d, parent: parent === undefined ? { known: false, why: "no parent" } : { known: true, parent } };
  };
  for (const hop of parentChain(number, read)) {
    const body = hop.data.body ?? "";
    const tagged = NOTIFY_TAG.readProse(body);
    if (tagged)
      return tagged;
    if (actorOfUserType(hop.data.type) === "person" && hop.data.login)
      return hop.data.login;
  }
  const owner = repositoryOwner(repo);
  if (owner)
    log2(`no requester found for #${number}; falling back to the repository owner @${owner}`);
  return owner;
}

// src/domain/delivery/auto-merge.ts
var PROVENANCE_CONTEXT = "atomaton/auto-merge";
var PROVENANCE_CREATOR = "github-actions[bot]";
var AUTO_MERGE_KINDS = {
  release: "workflow",
  update: "update"
};
function autoMergeEligibility(facts) {
  const refuse = (why) => ({
    ok: false,
    detail: `the machinery merges only a pull request marked for auto-merge and proven by its own job: ${why}`
  });
  const kindName = facts.markerKind;
  if (kindName === undefined)
    return refuse("the body carries no `atomaton:auto-merge=<kind>` marker");
  const token = Object.hasOwn(AUTO_MERGE_KINDS, kindName) ? AUTO_MERGE_KINDS[kindName] : undefined;
  if (token === undefined)
    return refuse(`the marker kind \`${kindName}\` is not one the machinery merges`);
  if (!facts.authoredByBot)
    return refuse("it was not opened by a bot");
  if (facts.statuses === undefined)
    return refuse("the head's commit statuses could not be read");
  const status = facts.statuses.find((s) => s.context === PROVENANCE_CONTEXT);
  if (status === undefined || status.state !== "success") {
    return refuse(`the head ${facts.headSha} has no successful \`${PROVENANCE_CONTEXT}\` status`);
  }
  if (status.creator === undefined) {
    return refuse(`who wrote the \`${PROVENANCE_CONTEXT}\` status could not be read`);
  }
  if (status.creator !== PROVENANCE_CREATOR) {
    return refuse(`the \`${PROVENANCE_CONTEXT}\` status was written by \`${status.creator}\`, not \`${PROVENANCE_CREATOR}\``);
  }
  return { ok: true, kind: kindName, token };
}

// src/domain/delivery/merge-queue.ts
function approvalOn(records, standing) {
  const newest = records.at(-1);
  if (newest?.kind !== "entered")
    return;
  if (newest.base !== standing.base || newest.head !== standing.head)
    return;
  if (standing.turnTakenAt !== undefined && standing.turnTakenAt > newest.approvedAt)
    return;
  return { head: newest.head, base: newest.base, approvedAt: newest.approvedAt };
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
function commandLabel(command) {
  return command.command.error !== "" ? command.line : command.command.control ? controlLabel(command.command.control) : `/${command.command.agent}`;
}
function commandsIn(body) {
  const found = [];
  if (!body)
    return found;
  for (const rawLine of body.split(`
`)) {
    const parsed = parseCommandLine(rawLine);
    if (parsed !== undefined)
      found.push({ line: rawLine.trim(), command: parsed });
  }
  return found;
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
import { readdirSync, readFileSync as readFileSync3 } from "fs";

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

// src/adapters/runner/machinery.ts
function machineryRoot() {
  return process.env[MACHINERY_ROOT_VAR]?.trim() || undefined;
}
function machineryPath(relative) {
  const root = machineryRoot();
  return root ? `${root}/${relative}` : relative;
}

// src/adapters/runner/agent-definitions.ts
function agentDefinitionsDir() {
  return machineryPath(AGENT_DEFINITIONS_DIR);
}
function agentResolver(defDir = agentDefinitionsDir()) {
  return resolver(() => definedAgents(defDir));
}
function definedAgents(defDir = agentDefinitionsDir()) {
  try {
    return readdirSync(defDir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".md")).map((entry) => entry.name.slice(0, -".md".length)).sort();
  } catch {
    return [];
  }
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

// src/domain/delivery/runner-health.ts
var QUEUED_ALERT_MINUTES = 15;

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
function readRunStatus(repo, runId) {
  const state = readRunState(repo, runId);
  return state.read ? { read: true, finished: runFinished(state.status) } : { read: false, why: state.why };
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
function validationStranded(repo, number, sinceMs, nowMs = Date.now()) {
  const found = startedValidationRun(repo, number, sinceMs);
  if (!found.read || found.run === null)
    return false;
  const { id, status, conclusion, createdAt } = found.run;
  const verdict = judgeRun({ status, conclusion, createdAt }, () => runHasJobs(repo, id), nowMs);
  return verdict.kind === "dead" && verdict.stranded;
}
var VALIDATION_WORKFLOW = "atomaton-validate-pr.yml";
var ROUTER_WORKFLOW = "atomaton-manual-comment.yml";
var TURN_WORKFLOWS = [RUNNER_WORKFLOW, "atomaton-entry.yml", ROUTER_WORKFLOW, VALIDATION_WORKFLOW];
function askingRunId() {
  const parsed = Number((process.env.GITHUB_RUN_ID ?? "").trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
function liveRunForNode(repo, number, ownRunId, listing) {
  const read = listing ?? listLiveRuns(repo);
  if (!read.read)
    return { read: false, why: read.why };
  const listed = liveRunsFor(TURN_WORKFLOWS, repo, number, ownRunId, read);
  if (!listed.read)
    return { read: false, why: listed.why };
  const lastEnded = newestEndedFor(read.ended, number);
  return { read: true, live: listed.runs.length > 0, ...lastEnded === undefined ? {} : { lastEnded } };
}
function newestEndedFor(ended, number) {
  let newest;
  for (const run of ended) {
    if (run.number !== number || run.workflow === VALIDATION_WORKFLOW)
      continue;
    if (newest === undefined || Date.parse(run.createdAt) > Date.parse(newest.createdAt))
      newest = run;
  }
  return newest === undefined ? undefined : { failure: newest.conclusion === "failure", at: newest.createdAt };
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
function runLivenessOn(repo, number, claim, listing) {
  const anchor = { source: "run-infrastructure" };
  return {
    ...claim === undefined ? anchor : claimLivenessOn(repo, claim.run),
    node: liveRunForNode(repo, number, askingRunId(), listing)
  };
}
function claimLivenessOn(repo, run) {
  return {
    source: "run-infrastructure",
    claim: run > 0 ? readRunStatus(repo, run) : { read: false, why: "the claim names no run" }
  };
}

// src/adapters/github/outcome.ts
function issueOutcome(reason) {
  const said = (reason ?? "").toLowerCase();
  return said === "not_planned" || said === "duplicate" ? "abandoned" : "done";
}
function pullRequestOutcome(merged) {
  return merged ? "done" : "abandoned";
}
function saysOpen(state) {
  return (state ?? "").toLowerCase() === "open";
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

// src/adapters/github/awaited-issues.ts
function readWaits(repo, number, list = listComments) {
  const awaited = new Set;
  const unreported = new Set;
  let claimed = false;
  const resumed = new Set;
  for (const { body = "", user } of list(repo, number)) {
    if (actorOfUserType(user?.type) === "person" || isQuotation(body))
      continue;
    const by = RESUMED_BY_TAG.readProse(body);
    if (by !== undefined) {
      resumed.add(by);
      unreported.clear();
    }
    if (TOOK_TAG.readProse(body) !== undefined) {
      claimed = true;
      for (const issue of resumed)
        awaited.delete(issue);
      resumed.clear();
    }
    const on = AWAITS_TAG.readProse(body);
    const ended = ENDED_TAG.readProse(body);
    if (on !== undefined || ended?.verb === "launched")
      claimed = false;
    if (on !== undefined) {
      awaited.add(on);
      unreported.add(on);
    } else if (ended === undefined || ended.verb === "launched" || ended.verb === "refused")
      continue;
    else if (ended.verb === "waiting" || ended.verb === "done" && ended.to === undefined && ended.run)
      claimed = false;
    else {
      awaited.clear();
      unreported.clear();
    }
  }
  return { awaited, unreported, claimed };
}
function stillOpen(repo, awaited) {
  return [...awaited].filter((issue) => {
    const state = readTargetState(issue, repo);
    if (!state.known)
      throw new Error(`could not read awaited issue #${issue}: ${state.why}`);
    return state.state === "open";
  });
}
function awaitedOn(repo, number, list = listComments) {
  return [...readWaits(repo, number, list).awaited];
}
function awaitedOpenOn(repo, number) {
  return stillOpen(repo, readWaits(repo, number).awaited);
}

// src/domain/work/issue-links.ts
function dedupeByNumber(...lists) {
  const seen = new Map;
  for (const list of lists)
    for (const item of list)
      if (!seen.has(item.number))
        seen.set(item.number, item);
  return [...seen.values()].sort((a, b) => a.number - b.number);
}

// src/adapters/github/issue-links.ts
function openUnderOf(repo, number) {
  const links = issueLinks(repo, Number(number));
  if (links.unavailable !== undefined)
    return;
  const open = (nodes) => nodes.filter((node) => node.state === "open").length;
  try {
    return open(links.children) + open(links.pullRequests) + awaitedOpenOn(repo, Number(number)).length;
  } catch (error) {
    console.error(`could not read what #${number} waits for: ${error.message}`);
    return;
  }
}
var LINK_LIMIT = 50;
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
function allOpenPrs(owner, name, first) {
  const nodes = [...first?.nodes ?? []];
  let pageInfo = first?.pageInfo;
  while (pageInfo?.hasNextPage) {
    const page = ghGraphqlRead(NEXT_OPEN_PRS, { owner, name, cursor: pageInfo.endCursor }).repository?.pullRequests;
    if (!page)
      throw new Error("a page of open pull requests came back empty");
    nodes.push(...page.nodes);
    pageInfo = page.pageInfo;
  }
  return nodes;
}
function normalise(node) {
  return {
    number: node.number,
    title: node.title,
    state: saysOpen(node.state) ? "open" : issueOutcome(node.stateReason)
  };
}
function asChild(node) {
  return {
    ...normalise(node.facts),
    labels: node.facts.labels,
    startedAt: node.startedAt,
    closedAt: node.facts.closedAt ?? undefined
  };
}
function asPr(node) {
  return {
    number: node.number,
    title: node.title,
    state: saysOpen(node.state) ? "open" : pullRequestOutcome(Boolean(node.merged)),
    mergedAt: node.mergedAt ?? undefined,
    closedAt: node.closedAt ?? undefined
  };
}
function issueLinks(repo, number) {
  const [owner, name] = repo.split("/");
  if (!owner || !name) {
    return { children: [], pullRequests: [], unavailable: `"${repo}" is not an owner/name repository` };
  }
  let issue = null;
  let openPrs = [];
  try {
    const repository = ghGraphqlRead(QUERY, { owner, name, number, limit: LINK_LIMIT }).repository;
    issue = repository?.issueOrPullRequest ?? null;
    if (issue?.__typename === "Issue")
      openPrs = allOpenPrs(owner, name, repository?.pullRequests);
  } catch (error) {
    const why = error.message;
    console.error(`[atomaton-github] WARN could not read links for #${number}: ${why}`);
    return { children: [], pullRequests: [], unavailable: `GitHub could not be reached: ${why}` };
  }
  if (!issue)
    return { children: [], pullRequests: [], unavailable: `#${number} was not found` };
  if (issue.__typename === "PullRequest") {
    const closes = issue.closingIssuesReferences?.nodes ?? [];
    return {
      kind: "pull_request",
      parent: closes[0] ? normalise(closes[0]) : undefined,
      children: [],
      pullRequests: []
    };
  }
  let replay;
  try {
    replay = replayLinks(repo, number, (issue.subIssues?.nodes ?? []).map((node) => node.number));
  } catch (error) {
    const why = error.message;
    console.error(`[atomaton-github] WARN could not replay the links of #${number}: ${why}`);
    return { children: [], pullRequests: [], unavailable: `the link history could not be read: ${why}` };
  }
  const declared = (issue.closedByPullRequestsReferences?.nodes ?? []).map(asPr);
  const tagged = [...(issue.timelineItems?.nodes ?? []).map((node) => node.source), ...openPrs].filter((source) => Boolean(source?.number) && PARENT_ISSUE_TAG.readProse(source?.body ?? "") === number).map(asPr);
  return {
    kind: "issue",
    parent: replay.parentHistory ? normalise(replay.parentHistory.facts) : undefined,
    children: replay.children.map(asChild),
    pullRequests: dedupeByNumber(declared, tagged)
  };
}

// src/adapters/github/reopened.ts
var QUERY2 = `
query($owner:String!, $name:String!, $number:Int!) {
  repository(owner:$owner, name:$name) {
    issueOrPullRequest(number:$number) {
      ... on Issue {
        timelineItems(last:1, itemTypes:[REOPENED_EVENT]) {
          nodes {
            ... on ReopenedEvent { createdAt }
          }
        }
      }
    }
  }
}`;
function reopenedAfter(repo, number, since) {
  const reopened = lastReopenedAt(repo, number);
  return reopened.known && reopened.at !== undefined && reopened.at >= since;
}
function lastReopenedAt(repo, number) {
  const [owner, name] = repo.split("/", 2);
  if (!owner || !name) {
    return { known: false, why: `'${repo}' is not an owner/name repository` };
  }
  try {
    const data = ghGraphqlRead(QUERY2, { owner, name, number });
    const nodes = data.repository?.issueOrPullRequest?.timelineItems?.nodes ?? [];
    const at = nodes[0]?.createdAt;
    return { known: true, at: at === undefined || at === "" ? undefined : at };
  } catch (error) {
    const why = `could not read when #${number} was last reopened: ${error.message}`;
    console.error(`[atomaton-aggregation] WARN ${why}`);
    return { known: false, why };
  }
}

// src/adapters/runner/config.ts
import { readFileSync as readFileSync4 } from "fs";

// src/domain/delivery/path-patterns.ts
function pathMatches(file, pattern) {
  return pattern.endsWith("/**") ? file.startsWith(pattern.slice(0, -2)) : file === pattern;
}
var NEGATION = "!";
function pathPatternNegates(pattern) {
  return pattern.startsWith(NEGATION);
}
function pathPatternTarget(pattern) {
  return pathPatternNegates(pattern) ? pattern.slice(NEGATION.length) : pattern;
}
function pathClaimedBy(file, patterns) {
  let claimed = false;
  for (const pattern of patterns) {
    if (pathMatches(file, pathPatternTarget(pattern)))
      claimed = !pathPatternNegates(pattern);
  }
  return claimed;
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

// src/domain/delivery/required-check.ts
var CHECK_JOB_NAME = "atomaton-check";

// src/domain/delivery/merge-readiness.ts
var DEFAULT_GOVERNED_PATHS = [".github/**"];
function governedPathsIn(files, patterns) {
  return files.filter((file) => pathClaimedBy(file, patterns));
}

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
var WAIT_MARGIN_MINUTES = 15;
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
function waitMinutes(totalMinutes) {
  return Math.min(totalMinutes, WAIT_CEILING_MINUTES);
}
function planMinutes(waves) {
  return waveMinutes(waves) + WAVE_QUEUE_MINUTES * Math.max(waves.length, 1);
}
function waitFor(entries) {
  return waitMinutes(planMinutes(wavePlan(entries)));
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
var ALL_STATUSES = ["added", "removed", "modified"];
function filesMatching(files, statuses, patterns) {
  if (patterns.length === 0)
    return [];
  return files.filter((file) => statuses.includes(file.status)).filter((file) => pathClaimedBy(file.path, patterns)).map((file) => file.path);
}
function matchMergeGates(gates, facts) {
  const matches = [];
  for (const gate of gates) {
    const { when } = gate;
    const evidence = [];
    const fileConditions = [
      { patterns: when.filesAdded, statuses: ["added"] },
      { patterns: when.filesRemoved, statuses: ["removed"] },
      { patterns: when.filesModified, statuses: ["modified"] },
      { patterns: when.filesChanged, statuses: ALL_STATUSES }
    ];
    let applies = true;
    for (const condition of fileConditions) {
      if (condition.patterns.length === 0)
        continue;
      const hits = filesMatching(facts.changedFiles, condition.statuses, condition.patterns);
      if (hits.length === 0) {
        applies = false;
        break;
      }
      evidence.push(...hits);
    }
    if (!applies)
      continue;
    if (when.labels.length > 0) {
      const hits = facts.labels.filter((label) => when.labels.includes(label));
      if (hits.length === 0)
        continue;
      evidence.push(...hits.map((label) => `label:${label}`));
    }
    if (when.titleMatches !== "") {
      if (!new RegExp(when.titleMatches, "i").test(facts.title))
        continue;
      evidence.push(`title:${facts.title}`);
    }
    matches.push({ reason: gate.reason, evidence });
  }
  return matches;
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
function isMergePolicy(value) {
  return typeof value === "string" && MERGE_POLICIES.includes(value);
}
var PATROL_MODES = ["on", "off"];
var CHAIN_LABELS = Object.keys(DEFAULT_LABELS);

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
  return RETIRED_CONFIG_KEYS.filter((path) => isRecord5(config) && valueAt(config, path) !== undefined).map((path) => `\`${path}\` in config.yaml is a setting Atomaton no longer reads. The line can be deleted.`);
}
function isRecord5(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function valueList(values) {
  const quoted = values.map((name) => `\`${name}\``);
  return quoted.length === 2 ? quoted.join(" or ") : quoted.join(", ");
}
function valueAt(config, path) {
  let node = config;
  for (const name of path.split(".")) {
    if (!isRecord5(node))
      return;
    node = node[name];
  }
  return node;
}
function unknownKeys(value, section, prefix) {
  if (!isRecord5(value))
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
  if (!isRecord5(config)) {
    return ["`config.yaml` must be a YAML mapping."];
  }
  for (const key of unknownKeys(config, declaration.schema, "").sort()) {
    problems.push(`\`${key}\` in config.yaml is not a setting Atomaton reads. Check the spelling.`);
  }
  for (const { section, lists } of declaration.alternatives) {
    const value = config[section];
    if (!isRecord5(value) || value.your_workflow === undefined)
      continue;
    const declared = lists.filter((list) => value[list] !== undefined);
    if (declared.length === 0)
      continue;
    const named = declared.map((list) => `\`${list}\``).join(" and ");
    problems.push(`\`${section}\` sets ${named} and \`your_workflow\`. They are alternatives: \`your_workflow\` ` + `dispatches a workflow of your own and nothing reads ${named}. Remove whichever you did not mean.`);
  }
  const merge = isRecord5(config.merge) ? config.merge : {};
  problems.push(...resolveMergeGates(merge.gates, declaration.entryKeys.gates).problems);
  problems.push(...resolveDeployJobs(config.deploy, declaration.entryKeys.deploy).problems);
  const checks = resolveChecks(config.checks, declaration.entryKeys.checks);
  problems.push(...checks.problems);
  const environment = isRecord5(config.environment) ? config.environment : {};
  const declaredExtras = resolveExtras(environment.extras);
  problems.push(...declaredExtras.problems);
  for (const job of checks.jobs) {
    for (const name of job.extras ?? []) {
      if (!Object.hasOwn(declaredExtras.extras, name)) {
        problems.push(`\`checks.jobs\` entry '${job.name}' names extra '${name}', which \`environment.extras\` does not declare.`);
      }
    }
  }
  const tools = isRecord5(config.tools) ? config.tools : {};
  problems.push(...resolveDeclaredSecrets(tools.secrets, TOOL_SECRETS).problems);
  if (agentNames.length === 0) {
    problems.push("No agent definitions were found. `.github/atomaton/agent-definitions/*.md` is empty or missing.");
  }
  const agents = isRecord5(config.agents) ? config.agents : {};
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
      const named = isRecord5(config[section]) ? config[section].your_workflow : undefined;
      const configured = typeof named === "string" ? named.trim() : "";
      const effective = configured || fallback;
      if (!present.has(effective)) {
        problems.push(`\`${section}.your_workflow\` resolves to '${effective}', which is not a file in .github/workflows/. ` + (configured ? "Check the name." : "The shipped default is missing from this repository."));
      }
    }
  }
  const chain = isRecord5(config.chain) ? config.chain : {};
  if (isRecord5(chain.labels)) {
    for (const [key, value] of Object.entries(chain.labels)) {
      if (typeof value !== "string" || value.trim() === "") {
        problems.push(`\`chain.labels.${key}\` must be a non-empty label name.`);
      }
    }
  }
  return problems;
}

// src/adapters/runner/deliverable-facts.ts
import { existsSync as existsSync3, readdirSync as readdirSync2, statSync } from "fs";
function entriesIn(dir, cannot) {
  if (!existsSync3(dir))
    return [];
  if (!statSync(dir).isDirectory()) {
    throw new Error(`\`${dir}\` exists but is not a directory, so ${cannot}`);
  }
  return readdirSync2(dir);
}
function agentNamesIn(agentDir) {
  return entriesIn(agentDir, "agent definitions cannot be read").filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -".md".length)).sort();
}
function workflowFilesIn(workflowDir) {
  return entriesIn(workflowDir, "workflow files cannot be listed").filter((file) => file.endsWith(".yml") || file.endsWith(".yaml")).sort();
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
  const config = isRecord5(read.config) ? read.config : {};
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
function getLabel(key) {
  return loadConfig().chain?.labels?.[key] ?? DEFAULT_LABELS[key];
}
function getMergePolicy(fallback = "auto") {
  const policy = loadConfig().merge?.policy;
  if (policy === undefined)
    return fallback;
  return isMergePolicy(policy) ? policy : "manual";
}
function getGovernedPaths() {
  return loadConfig().merge?.governed_paths ?? DEFAULT_GOVERNED_PATHS;
}
function getMergeGates() {
  return resolveMergeGates(loadConfig().merge?.gates);
}
function getChecks(defaultRunner) {
  return resolveChecks(loadConfig().checks, undefined, defaultRunner);
}
function checksWaitMinutes() {
  try {
    return waitFor(getChecks().jobs);
  } catch {
    return DEFAULT_CHECK_WAIT_MINUTES;
  }
}
function awaitingChecksGraceMinutes() {
  return checksWaitMinutes() + WAIT_MARGIN_MINUTES;
}
function getWorkflowName(kind, fallback) {
  const section = kind === "ci" ? loadConfig().checks : loadConfig().deploy;
  const named = (section?.your_workflow ?? "").trim();
  if (named)
    return dispatchableWorkflow(named);
  return fallback ?? null;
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
function listEntries(repo, number, excludeCommentId, list = listComments) {
  const excluded = String(excludeCommentId ?? "").trim();
  return list(repo, number).filter((comment) => String(comment.id) !== excluded).map((comment) => ({ id: comment.id, ...shapeComment(comment) }));
}
function readThread(repo, number, excludeCommentId) {
  const issue = ghRead("api", `repos/${repo}/issues/${number}`, "--jq", ".body");
  mustSucceed(issue, `read #${number}`);
  const entries = listEntries(repo, number, excludeCommentId);
  return { body: issue.stdout ?? "", entries, shaped: shapedThread(entries, readers) };
}
function lockOf(entries, shaped) {
  const park = shaped.events[shaped.events.length - 1] === "waiting" ? newestWaiting(entries) : undefined;
  const open = shaped.openClaim;
  const lock = park === undefined ? {} : { park };
  if (open === undefined)
    return lock;
  const at = newestWith(entries, (body) => {
    const claim = readers.claim(body);
    return claim !== undefined && claim.ask === open.ask && claim.run === open.run;
  });
  return { ...lock, claim: { ...open, at } };
}
function newestWith(entries, which) {
  for (let index = entries.length - 1;index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry.quoted)
      continue;
    if (which(entry.body))
      return entry.at ?? "";
  }
  return "";
}
function newestWaiting(entries) {
  for (let index = entries.length - 1;index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry.quoted)
      continue;
    if (!parksTurn(entry.body))
      continue;
    const ended = ENDED_TAG.readProse(entry.body);
    return { at: entry.at ?? "", answers: ended.answers, awaitingChecks: ended.checksSha !== undefined };
  }
  return;
}
function readAskState(repo, number, probeId, runListing, list = listComments) {
  const comments = list(repo, number);
  const probe = probeId === undefined ? undefined : String(probeId);
  const entries = comments.map((comment) => ({
    id: comment.id,
    createdAt: comment.created_at ?? "",
    ...shapeComment(comment)
  }));
  return {
    probeVisible: probe === undefined ? undefined : comments.some((comment) => String(comment.id) === probe),
    comments: healedThread(repo, number, entries, shapedThread(entries, readers), runListing).comments
  };
}
function requestRead(repo, number, forAgent, writtenOnly = false) {
  const { body, entries, shaped } = readThread(repo, number);
  const { hold, released, comments } = healedThread(repo, number, entries, shaped);
  const newest = latestRequest(body, comments, forAgent, released, writtenOnly);
  return { newest, hold };
}
function latestRequestOn(repo, number, resolve, writtenOnly = false) {
  const known = (name) => {
    const agent = addresseeOf(resolve(name));
    return agent === undefined ? "" : addresseeName(agent);
  };
  const read = requestRead(repo, number, {
    ...readers,
    requestedAgent: (text) => known(readers.requestedAgent(text))
  }, writtenOnly);
  const newest = read.newest;
  const agent = newest === undefined ? undefined : addresseeOf(resolve(newest.agent));
  const request = agent === undefined || newest === undefined ? undefined : { agent, claim: newest.claim };
  return {
    ...request === undefined ? {} : { newestRequest: request },
    hold: read.hold
  };
}
function healedThread(repo, number, entries, shaped, runListing) {
  const { hold, released } = holdHealed(repo, number, shaped, runListing);
  return { hold, released, comments: released ? entries : shaped.comments };
}
function holdHealed(repo, number, shaped, runListing) {
  const hold = verdictHold(shaped.events, shaped.openClaim);
  if (hold.kind !== "in-flight" && hold.kind !== "parked")
    return { hold, released: false };
  const lock = lockOf(shaped.comments, shaped);
  const openUnder = lock.park !== undefined ? openUnderOf(repo, number) : 0;
  const verdict = lockVerdict({
    claim: lock.claim,
    parked: lock.park !== undefined,
    parkedSince: lock.park?.at ?? "",
    awaitingChecks: lock.park?.awaitingChecks === true,
    awaitingChecksGraceMinutes: awaitingChecksGraceMinutes(),
    openUnder,
    reopenedSincePark: lock.park !== undefined && openUnder === 0 && reopenedAfter(repo, Number(number), lock.park.at),
    liveness: runLivenessOn(repo, Number(number), lock.claim, runListing),
    nowMs: Date.now()
  });
  return verdict === "release" ? { hold: { kind: "free" }, released: true } : { hold, released: false };
}

// src/adapters/github/merge-queue-thread.ts
function queueRecordBody(record, body) {
  return `${QUEUE_TAG.write(record)}
${body}`;
}
function queueThreadOf(comments) {
  const records = comments.filter((c) => c.user?.login === PROVENANCE_CREATOR).map((c) => QUEUE_TAG.read((c.body ?? "").split(`
`, 1)[0])).filter((r) => r !== undefined);
  const claimed = comments.map(shapeComment).filter((c) => !c.isHuman && !c.quoted && TOOK_TAG.readProse(c.body) !== undefined).map((c) => Math.floor(Date.parse(c.at ?? "") / 1000));
  if (claimed.some(Number.isNaN))
    throw new Error("a claim on the thread carries no time");
  return { records, turnTakenAt: claimed.length === 0 ? undefined : Math.max(...claimed) };
}
function readQueueThread(repo, number) {
  try {
    return queueThreadOf(listComments(repo, number));
  } catch (error) {
    console.error(`could not read the queue record of #${number}: ${error.message}`);
    return;
  }
}
function queuedApproval(repo, number, base, head) {
  const thread = readQueueThread(repo, number);
  return thread && approvalOn(thread.records, { base, head, turnTakenAt: thread.turnTakenAt });
}

// src/adapters/github/ops/check-run.ts
function saveCheckRun(verb, path, fields) {
  return gh("api", "--method", verb, path, ...Object.entries(fields).flatMap(([key, value]) => ["-f", `${key}=${value}`]));
}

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
function openUnder(siblings) {
  return [...siblings.children, ...siblings.pullRequests].filter((node) => node.state === "open").length;
}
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
function standingComments(standing) {
  return standing.readable ? standing.comments : [];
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
function holdSource(repo, number) {
  return {
    reads: holdReads,
    number,
    above: () => readStartChain(repo, number).slice(1).map((node) => node.read ? node : { number: node.number })
  };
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

// src/domain/work/launch-gate.ts
function gateStanding(entries) {
  const trusted = entries.filter((entry) => !entry.isHuman);
  const latest = trusted.findLast((entry) => entry.record !== undefined);
  if (latest?.record === undefined)
    return;
  const id = latest.record.id;
  const done = trusted.findLast((entry) => entry.done?.id === id)?.done;
  return { record: latest.record, recordedAt: latest.createdAt, done };
}

// src/domain/work/node-standing.ts
function standNode(snapshot, nowMs) {
  if (!snapshot.read)
    return { kind: "unreadable", why: snapshot.why };
  try {
    return { kind: "settled", ...judge(snapshot.node, nowMs) };
  } catch (error) {
    return { kind: "unreadable", why: error.message };
  }
}
var NOTHING2 = { kind: "nothing" };
var PERSON = { turn: { holder: "person" }, due: NOTHING2 };
var stranded = (ask) => ({ turn: PERSON.turn, due: { kind: "redispatch", ask } });
var machine = (on) => ({ turn: { holder: "machine", on }, due: NOTHING2 });
function judge(node, nowMs) {
  const claimed = openClaimRuns(node.comments);
  if (claimed.length > 0 && node.liveRun(claimed) !== undefined)
    return machine("run");
  if (!node.open)
    return PERSON;
  const { comments, request } = newestRequest(node);
  const ask = unstartedAsk(comments, request);
  if (ask !== undefined)
    return judgeAsk(node, ask, nowMs);
  if (node.heldLaunch !== undefined || node.queued)
    return machine("checks");
  const handed = node.isPullRequest ? -1 : handedBelow(comments);
  const handover = handed < 0 ? undefined : judgeHandover(node, comments, handed, nowMs);
  if (handover !== undefined)
    return handover;
  const last = comments.findLast((c) => c.tookAsk !== undefined && c.tookRun !== undefined);
  if (last !== undefined && claimed.includes(last.tookRun) && (request === undefined || request.state === "handed-over")) {
    return stranded(last.tookAsk);
  }
  if (request?.to === "agent" && wrappedOnly(comments, request.ask))
    return stranded(request.ask);
  return PERSON;
}
function wrappedOnly(comments, ask) {
  const later = comments.slice(comments.findIndex((c) => c.id === ask) + 1);
  return later.some((c) => c.wrappedAsk === ask) && !later.some((c) => c.tookAsk === ask || c.ended !== undefined);
}
function openClaimRuns(comments) {
  const open = comments.flatMap((claim, index) => {
    if (claim.tookRun === undefined)
      return [];
    const closed = comments.slice(index + 1).some((later) => later.endedRun === claim.tookRun || later.wrappedAsk === claim.tookAsk || later.ended?.answers === claim.tookAsk || later.ended !== undefined && recordsWorkBelow(later) && later.endedRun === undefined);
    return closed ? [] : [claim.tookRun];
  });
  return [...new Set(open)];
}
function newestRequest(node) {
  let comments = node.comments;
  for (;; ) {
    const request = requestOf(comments);
    if (!request?.command || comments.some((c) => c.tookAsk === request.ask))
      return { comments, request };
    const at = comments.findIndex((c) => c.id === request.ask);
    if (node.canWrite(comments[at].author))
      return { comments, request };
    const { command: _refused, ...rest } = comments[at];
    comments = comments.with(at, rest);
  }
}
function unstartedAsk(comments, request) {
  const requestIndex = request === undefined ? -1 : comments.findIndex((c) => c.id === request.ask);
  const markerIndex = comments.findLastIndex((c) => c.dispatchedAgent !== undefined && c.dispatchedFor === undefined);
  const bare = markerIndex > requestIndex;
  const index = bare ? markerIndex : requestIndex;
  if (index < 0)
    return;
  if (!bare && (request.to !== "agent" || request.state === "returned" || request.state === "withdrawn"))
    return;
  const { id, tookAsk, at } = comments[index];
  const later = comments.slice(index + 1);
  if (tookAsk === id || later.some((c) => c.tookAsk !== undefined || c.wrappedAsk === id || c.ended?.answers === id)) {
    return;
  }
  const mark = later.findLast((c) => c.dispatches || c.dispatchedFor === id);
  const since = mark?.at ?? at;
  return { id, ...since === undefined ? {} : { at: since }, marked: bare || mark !== undefined };
}
function judgeAsk(node, ask, nowMs) {
  const waiting = machine(node.isPullRequest && !ask.marked ? "checks" : "start");
  if (ask.at === undefined)
    return waiting;
  const young = nowMs - Date.parse(ask.at) < ASK_UNSEEN_GRACE_SECONDS * 1000;
  if (young && node.endingRun === undefined)
    return waiting;
  const runs = node.runsSince(ask.at);
  if (young && !runs.some((run) => run.id === node.endingRun && run.workflow === "agent"))
    return waiting;
  const live = runs.filter((run) => run.live);
  if (live.length > 0)
    return live.some((run) => run.workflow === "agent") ? machine("start") : waiting;
  if (runs.some((run) => run.workflow === "agent" || run.workflow === "router" && run.unsuccessful))
    return stranded(ask.id);
  return askExpired(ask.at, nowMs) ? stranded(ask.id) : waiting;
}
var recordsWorkBelow = (comment) => comment.launched === true || comment.awaits === true;
function newestIsOldWaiting(comments) {
  const index = comments.findLastIndex((c) => c.tookAsk !== undefined || c.ended !== undefined || c.command !== undefined || c.dispatches === true);
  return comments[index]?.ended?.verb === "waiting" ? index : -1;
}
function takesBack({ ended, endedRun }) {
  if (ended === undefined || ended.verb === "waiting")
    return false;
  const handedBack = ended.verb === "done" && ended.answers === 0 && endedRun === undefined;
  return ended.to !== undefined || ["handoff", "stopped", "refused"].includes(ended.verb) || handedBack;
}
function handedBelow(comments) {
  const aggregated = comments.findLastIndex((c) => c.aggregated === true);
  const merged = comments.findLastIndex((c) => c.mergeCollected === true);
  const collected = (c, i) => !c.awaits && i < (c.launchedChildren === true ? aggregated : merged);
  const record = comments.findLastIndex((c, i) => recordsWorkBelow(c) && !collected(c, i));
  const index = Math.max(record, newestIsOldWaiting(comments));
  if (index < 0)
    return -1;
  const since = Math.max(index, comments.findLastIndex((c) => c.tookAsk !== undefined));
  return comments.slice(since + 1).some((c) => !recordsWorkBelow(c) && takesBack(c)) ? -1 : index;
}
function judgeHandover(node, comments, index, nowMs) {
  const children = node.children();
  const open = children.filter((child) => child.open).map((child) => child.number);
  if (open.length > 0)
    return { turn: { holder: "child", open }, due: NOTHING2 };
  const claimed = comments.findLastIndex((c, i) => i > index && c.tookAsk !== undefined);
  const handedAt = comments[claimed < 0 ? index : claimed].at ?? "";
  const closed = children.filter((child) => child.closedAt === undefined || child.closedAt >= handedAt);
  if (closed.length > 0) {
    const agent = comments[index].agent ?? comments.findLast((c) => c.agent !== undefined)?.agent;
    if (agent === undefined)
      return PERSON;
    const last = closed.map((child) => child.closedAt ?? handedAt).sort().at(-1);
    const overdue = nowMs - Date.parse(last) >= PARK_COLLECTION_MINUTES * 60000;
    return overdue ? { turn: PERSON.turn, due: { kind: "resume", agent } } : machine("start");
  }
  const launched = comments.findLastIndex((c, i) => i >= index && c.launched);
  if (launched < 0 || launched < claimed)
    return;
  if (comments.slice(launched + 1).some((c) => c.escalated))
    return PERSON;
  return { turn: PERSON.turn, due: { kind: "notify", comment: comments[launched].id } };
}

// src/adapters/github/launch-gate-thread.ts
function gateEntries(comments) {
  return comments.map((comment) => {
    const body = comment.body ?? "";
    const record = LAUNCH_GATE_TAG.readProse(body);
    const done = LAUNCH_GATE_DONE_TAG.readProse(body);
    return {
      commentId: comment.id,
      isHuman: actorOfUserType(comment.user?.type) === "person",
      ...comment.created_at !== undefined ? { createdAt: comment.created_at } : {},
      ...record !== undefined ? { record } : {},
      ...done !== undefined ? { done } : {}
    };
  });
}

// src/adapters/github/node-snapshot.ts
function restandThread(repo, number) {
  return { repo, number: String(number), comments: listComments(repo, number), fresh: true };
}
function restandWear(repo, number) {
  return { repo, number: String(number), state: readTargetState(number, repo), fresh: true };
}
function restandSnapshot(repo, number, options = {}) {
  return { repo, number: String(number), read: readNodeSnapshot(repo, number, options), fresh: true };
}
function readNodeSnapshot(repo, number, options = {}) {
  try {
    const found = readThread2(repo, number);
    return { read: true, node: snapshotOf(repo, found, options), found };
  } catch (error) {
    return { read: false, why: error.message };
  }
}
var COMMENT_FIELDS = `pageInfo { hasNextPage endCursor }
  nodes { fullDatabaseId body createdAt author { __typename login } }`;
var nodeFields = (page) => `__typename
  ... on Issue { issueState: state stateReason body author { __typename login } comments(${page}) { ${COMMENT_FIELDS} } }
  ... on PullRequest { prState: state merged headRefOid baseRefName body author { __typename login } comments(${page}) { ${COMMENT_FIELDS} } }`;
var QUERY3 = `
query NodeThread($owner:String!, $name:String!, $number:Int!, $endCursor:String) {
  repository(owner:$owner, name:$name) {
    issueOrPullRequest(number:$number) {
      ${nodeFields("first:100, after:$endCursor")}
    }
  }
}`;
function userOf(author) {
  return { login: author.__typename === "Bot" ? `${author.login}[bot]` : author.login, type: author.__typename };
}
function commentOf(comment) {
  return {
    id: Number(comment.fullDatabaseId),
    body: comment.body,
    created_at: comment.createdAt,
    ...comment.author === null ? {} : { user: userOf(comment.author) }
  };
}
function nodeRead(number, node, comments) {
  const isPullRequest = node.__typename === "PullRequest";
  const state = isPullRequest ? node.prState : node.issueState;
  if (state === undefined)
    throw new Error(`#${number} could not be read: it reported no state`);
  return {
    number,
    isPullRequest,
    open: state === "OPEN",
    merged: node.merged === true,
    ...node.stateReason ? { stateReason: node.stateReason } : {},
    body: node.body ?? "",
    ...node.author ? { author: userOf(node.author) } : {},
    head: node.headRefOid ?? "",
    base: node.baseRefName ?? "",
    thread: comments.map(commentOf)
  };
}
function graphql(what, query, variables, ...flags) {
  const read = ghRead(...graphqlArgs(query, variables), ...flags);
  if (read.code !== 0)
    throw new Error(`${what} could not be read: ${(read.stderr || read.stdout).trim()}`);
  return splitConcatenatedJson(read.stdout);
}
function threadPages(repo, number, after) {
  const [owner = "", name = ""] = repo.split("/");
  const variables = { owner, name, number, ...after === undefined ? {} : { endCursor: after } };
  const pages = graphql(`#${number}`, QUERY3, variables, "--paginate");
  return pages.map((page) => {
    const node = page.data?.repository?.issueOrPullRequest;
    if (!node)
      throw new Error(`#${number} could not be read: no issue or pull request came back`);
    return node;
  });
}
function readThread2(repo, number) {
  const pages = threadPages(repo, number);
  if (pages.length === 0)
    throw new Error(`#${number} could not be read: nothing came back`);
  return nodeRead(number, pages[0], pages.flatMap((page) => page.comments.nodes));
}
function snapshotOf(repo, found, options = {}) {
  const { before, without, links, endingRun } = options;
  const live = options.liveRun ?? ((runs) => liveRun(repo, runs));
  const { number, isPullRequest } = found;
  const listed = found.thread.filter((comment) => comment.id !== without && (before === undefined || comment.id < before));
  const gate = gateStanding(gateEntries(listed));
  return {
    open: found.open,
    isPullRequest,
    comments: listed.map(nodeComment),
    ...gate === undefined || gate.done !== undefined ? {} : { heldLaunch: { sha: gate.record.sha } },
    ...isPullRequest && found.open && isQueued(listed, found) ? { queued: true } : {},
    ...endingRun === undefined ? {} : { endingRun },
    liveRun: (runs) => {
      const others = runs.filter((run) => run !== endingRun);
      return others.length === 0 ? undefined : live(others);
    },
    runsSince: options.runsSince ?? ((at) => runsSince(repo, number, at, endingRun)),
    children: () => children(repo, number, isPullRequest, listed, links),
    canWrite: (login) => authorCanWrite(repo, login)
  };
}
function isQueued(comments, node) {
  const queue = queueThreadOf(comments);
  const standing = { head: node.head, base: node.base, turnTakenAt: queue.turnTakenAt };
  return approvalOn(queue.records, standing) !== undefined;
}
function nodeComment(comment) {
  const body = comment.body ?? "";
  const isHuman = actorOfUserType(comment.user?.type) === "person";
  const common = {
    id: comment.id,
    isHuman,
    ...comment.user?.login === undefined ? {} : { author: comment.user.login },
    ...comment.created_at === undefined ? {} : { at: comment.created_at }
  };
  if (isHuman) {
    const command = commandNamedBy(body);
    return { ...common, ...command === undefined ? {} : { command } };
  }
  const entry = { ...common, ...requestFieldsOf(body) };
  if (isQuotation(body))
    return entry;
  const ended = ENDED_TAG.readProse(body);
  const tookRun = TOOK_TAG.readProse(body)?.run;
  const agent = entry.dispatches ? DISPATCH_TAG.readProse(body) : undefined;
  const launchedChildren = LAUNCH_GATE_DONE_TAG.readProse(body)?.outcome === "launched" || (ended === undefined || ended.verb === "waiting" || ended.verb === "launched") && body.includes("Atomaton: Launched sub-agent(s):");
  const launched = launchedChildren || ended?.verb === "launched";
  const aggregated = AGGREGATED_TAG.hasProse(body) && DISPATCH_TAG.readProse(body) !== undefined;
  const mergeCollected = DISPATCH_TAG.readProse(body) !== undefined && body.includes(MERGED_DIRECTIVE_OPENING);
  return {
    ...entry,
    ...tookRun === undefined ? {} : { tookRun },
    ...ended === undefined || !ended.run ? {} : { endedRun: ended.run },
    ...agent === undefined ? {} : { dispatchedAgent: agent },
    ...launched ? { launched: true } : {},
    ...launchedChildren ? { launchedChildren: true } : {},
    ...aggregated ? { aggregated: true } : {},
    ...mergeCollected ? { mergeCollected: true } : {},
    ...AWAITS_TAG.readProse(body) === undefined ? {} : { awaits: true },
    ...PATROL_TAG.readProse(body) === PATROL_ESCALATED ? { escalated: true } : {}
  };
}
function readJson(path, ...flags) {
  const read = ghRead("api", path, ...flags);
  if (read.code !== 0)
    throw new Error(`${path} could not be read: ${(read.stderr || read.stdout).trim()}`);
  return splitConcatenatedJson(read.stdout);
}
function liveRun(repo, runs) {
  if (runs.length === 1) {
    const state = readRunState(repo, runs[0]);
    if (!state.read)
      throw new Error(`run ${runs[0]} could not be read: ${state.why}`);
    return runFinished(state.status) ? undefined : runs[0];
  }
  const pages = readJson(`repos/${repo}/actions/runs?status=in_progress&per_page=100`, "--paginate");
  const going = new Set(pages.flatMap((page) => page.workflow_runs).map((run) => run.id));
  return runs.find((run) => going.has(run));
}
var WORKFLOWS = {
  [RUNNER_WORKFLOW]: "agent",
  "atomaton-entry.yml": "agent",
  "atomaton-manual-comment.yml": "router",
  [VALIDATION_WORKFLOW]: "validation"
};
function runsSince(repo, number, at, endingRun) {
  const since = encodeURIComponent(`>=${at}`);
  const pages = readJson(`repos/${repo}/actions/runs?created=${since}&per_page=100`, "--paginate");
  const asking = askingRunId();
  return pages.flatMap((page) => page.workflow_runs).flatMap((run) => {
    const workflow = WORKFLOWS[(run.path ?? "").split("/").at(-1).split("@")[0]];
    if (workflow === undefined || run.id === asking && run.id !== endingRun || parseRunTitle(run.display_title)?.number !== number)
      return [];
    if (run.conclusion === "skipped")
      return [];
    const status = run.status ?? "";
    const createdAt = run.created_at ?? "";
    const live = run.id !== endingRun && !runFinished(status);
    if (status === "queued" && judgeRun({ status, conclusion: "", createdAt }, () => runHasJobs(repo, run.id)).kind === "dead") {
      return [];
    }
    return [
      {
        id: run.id,
        workflow,
        live,
        running: status === "in_progress",
        createdAt,
        ...live || run.conclusion === "success" ? {} : { unsuccessful: true }
      }
    ];
  });
}
function children(repo, number, isPullRequest, listed, known) {
  const awaited = awaitedOn(repo, number, () => listed).map((issue) => {
    const state = readTargetState(issue, repo);
    if (!state.known)
      throw new Error(`awaited issue #${issue} could not be read: ${state.why}`);
    return { number: issue, open: state.state === "open" };
  });
  if (isPullRequest)
    return awaited;
  const links = known ?? issueLinks(repo, number);
  if (links.unavailable !== undefined)
    throw new Error(links.unavailable);
  const linked = [...links.children, ...links.pullRequests].map((child) => ({
    number: child.number,
    open: child.state === "open",
    ...child.closedAt === undefined ? {} : { closedAt: child.closedAt }
  }));
  return [...linked, ...awaited];
}

// src/adapters/github/sub-issue-report.ts
var REPORT_FOLD_OPEN = "<details><summary>Report</summary>";
var REPORT_OPENING = `${LLM_CONTEXT_TAG.write("include")}
${REPORT_FOLD_OPEN}

**Sub-issue #`;
var UNFINISHED_OPENING = `${LLM_CONTEXT_TAG.write("include")}
${REPORT_FOLD_OPEN}

**Unfinished sub-issue #`;

// src/adapters/github/repo-slug.ts
var GITHUB_REMOTE_PREFIXES = ["https://github.com/", "git@github.com:"];
function repoSlugFromRemoteUrl(url) {
  const trimmed = url.trim();
  const prefix = GITHUB_REMOTE_PREFIXES.find((candidate) => trimmed.startsWith(candidate));
  if (prefix === undefined)
    return;
  const path = trimmed.slice(prefix.length);
  const slug = path.endsWith(".git") ? path.slice(0, -4) : path;
  return slug || undefined;
}
function resolveRepoSlug() {
  const fromEnv = (process.env.GITHUB_REPOSITORY ?? "").trim();
  if (fromEnv)
    return fromEnv;
  try {
    const { code, stdout } = gitRun("remote", "get-url", "origin");
    if (code === 0 && stdout)
      return repoSlugFromRemoteUrl(stdout);
  } catch {}
  return;
}

// src/adapters/github/removed-comment.ts
var MAX_PRESERVED_CHARS = 30000;
function fenceFor(text) {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? [])
    longest = Math.max(longest, run.length);
  return "`".repeat(Math.max(3, longest + 1));
}
function preservedCommentBlock(original) {
  const truncated = original.length > MAX_PRESERVED_CHARS;
  const kept = truncated ? original.slice(0, MAX_PRESERVED_CHARS) : original;
  const fence = fenceFor(kept);
  return [
    "<details><summary>Your comment, as you wrote it</summary>",
    "",
    fence,
    kept,
    fence,
    ...truncated ? ["", `The comment was longer than ${MAX_PRESERVED_CHARS.toLocaleString("en-US")} characters; the rest is not preserved here.`] : [],
    "",
    "</details>"
  ];
}
function standingReason(standing) {
  return standing === "newer-ask" ? "A newer command on this issue/PR is the one the machinery took up, so this one was never going to be acted on." : "The machinery had already moved past this command by the time it could have been acted on, so it was never run.";
}
function takenDownNotice(opts) {
  const removed = opts.disposition === "removed";
  const claim = opts.supersededBy;
  const record = claim === undefined ? [] : [
    claim.ask === undefined || claim.run === undefined ? SUPERSEDE_TAG.write({ supersede: opts.commentId }) : SUPERSEDE_TAG.write({ supersede: opts.commentId, by: claim.ask, run: claim.run })
  ];
  const what = opts.disposition === "removed" ? `Your \`${opts.command}\` command will never be run, so the comment carrying it was removed.` : opts.disposition === "failed" ? `Your \`${opts.command}\` command will never be run, and the comment carrying it could not be removed.` : `Your \`${opts.command}\` command will never be run; the comment carrying it stays on the thread.`;
  const lines = [
    LLM_CONTEXT_TAG.write("exclude"),
    ...removed ? [QUOTES_TAG.write(opts.commentId)] : [],
    ...record,
    `${opts.mention}${what}`,
    opts.reason,
    "",
    "Comment again if you still want that run."
  ];
  if (removed && opts.original !== "")
    lines.push("", ...preservedCommentBlock(opts.original));
  return lines.join(`
`);
}
function closeAsk(opts) {
  const log = opts.log ?? ((message) => console.error(message));
  const repo = (opts.repo ?? "").trim();
  const apiPath = `repos/${repo || "{owner}/{repo}"}`;
  const read = ghRead("api", `${apiPath}/issues/comments/${opts.askId}`, "--jq", "{body: .body, login: .user.login, type: .user.type}");
  if (read.code !== 0) {
    log(`comment #${opts.askId} on #${opts.number} could not be read (${read.stderr || `gh exited ${read.code}`}); nothing closed`);
    return "gone";
  }
  let comment;
  try {
    comment = JSON.parse(read.stdout);
  } catch {
    log(`comment #${opts.askId} on #${opts.number} did not read back as JSON; nothing closed`);
    return "gone";
  }
  if (actorOfUserType(comment.type) !== "person") {
    log(`comment #${opts.askId} on #${opts.number} is the machinery's own; nothing closed`);
    return "kept";
  }
  const original = comment.body ?? "";
  const commands = commandsIn(proseOnly(original)).map(commandLabel);
  if (commands.length === 0) {
    log(`comment #${opts.askId} on #${opts.number} carries no command the machinery would read; nothing closed`);
    return "kept";
  }
  let standing;
  try {
    standing = askStanding(readAskState(repo || resolveRepoSlug() || "{owner}/{repo}", opts.number).comments, readers, opts.askId);
  } catch (e) {
    log(`the thread on #${opts.number} could not be read, so comment #${opts.askId} was kept: ${e}`);
    return "kept";
  }
  if (standing === "claimed" || standing === "answered" || standing === "superseded") {
    log(`comment #${opts.askId} on #${opts.number} has been ${standing}; nothing closed`);
    return "kept";
  }
  if (opts.closing.kind === "auto-merge") {
    if (standing !== "newest") {
      log(`comment #${opts.askId} on #${opts.number} is not the newest request; nothing closed`);
      return "kept";
    }
    const record = [
      LLM_CONTEXT_TAG.write("exclude"),
      ENDED_TAG.write({ verb: "done", answers: opts.askId, run: 0 }),
      `${mentionPrefix(comment.login)}Your \`${commands[0]}\` command was not run: this pull request went to the auto-merge job, which merges it or leaves it to a person.`,
      "",
      "Comment again if you still want that run."
    ].join(`
`);
    const posted = commentOn(repo, opts.number, record);
    if (!posted)
      log(`could not record comment #${opts.askId} on #${opts.number} as answered; it still reads as a request`);
    return posted ? "left" : "failed";
  }
  let reason;
  if (opts.closing.kind === "replaced") {
    if (standing === "newest") {
      log(`comment #${opts.askId} on #${opts.number} is still the newest request; nothing closed`);
      return "kept";
    }
    reason = standingReason(standing);
  } else {
    reason = opts.closing.reason;
  }
  const removed = opts.closing.kind === "never-run" && deleteComment(repo, opts.askId).ok;
  const disposition = opts.closing.kind === "replaced" ? "left" : removed ? "removed" : "failed";
  const notice = takenDownNotice({
    mention: mentionPrefix(comment.login),
    command: commands[0],
    reason,
    disposition,
    original,
    commentId: opts.askId,
    ...opts.closing.kind === "replaced" ? { supersededBy: opts.closing.by ?? {} } : {}
  });
  if (!commentOn(repo, opts.number, notice))
    log(`could not post the take-down notice on #${opts.number}`);
  const what = disposition === "removed" ? "was removed" : disposition === "left" ? "was left on the thread" : "could not be removed";
  log(`comment #${opts.askId} on #${opts.number} (${commands[0]}) ${what}; ` + `its author was told why no run will start from it`);
  return disposition;
}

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

// src/adapters/github/git-network.ts
import { chmodSync, mkdtempSync, readFileSync as readFileSync5, rmSync as rmSync2, statSync as statSync2, writeFileSync as writeFileSync2 } from "fs";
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

// src/domain/machinery/update-follow-up.ts
var FOLLOW_UP_MARKER_PREFIX = "<!-- atomaton:follow-up:";
function followUpMarker(branch, tag) {
  return `${FOLLOW_UP_MARKER_PREFIX}${branch}@${tag} -->`;
}
function followUpTitle(tag) {
  return `Restore the local changes ${tag} overwrote`;
}
function followUpTitleQuery(tag) {
  return `"${followUpTitle(tag)}" in:title`;
}
function restoreHint(difference, tag) {
  if (!difference.inParentTree) {
    return difference.upstream === "deleted" ? `nothing \u2014 ${tag} dropped this path too` : "remove it again \u2014 this repository had deleted it";
  }
  return difference.upstream === "deleted" ? `keep it \u2014 ${tag} no longer ships this path` : `write this repository's copy back, over ${tag}'s`;
}
function upstreamWords(upstream) {
  switch (upstream) {
    case "added":
      return "added it";
    case "modified":
      return "changed it";
    case "deleted":
      return "dropped it";
    case "unchanged":
      return "left it unchanged";
  }
}
function followUpBody(request) {
  const { tag, from, branch, pullRequest, parentCommit, overwriteCommit, differences, modified, refused } = request;
  const refusedOnly = refused.filter((path) => !modified.includes(path));
  const short = overwriteCommit.slice(0, 12);
  const rows = differences.map((difference) => {
    const had = difference.inParentTree ? `\`${parentCommit.slice(0, 12)}:${difference.path}\`` : "nothing \u2014 removed here";
    return `| \`${difference.path}\` | ${upstreamWords(difference.upstream)} | ${had} | ${restoreHint(difference, tag)} |`;
  });
  const overwritten = differences.length === 0 ? [] : [
    `\`${tag}\` was taken onto this repository by overwriting the delivery tree with that release's ` + `own files, and ${differences.length} path(s) differed from \`${from}\`, the release the tree came ` + `from. Those are paths this repository had written itself, and #${pullRequest} carries \`${tag}\`'s ` + "copy of each rather than theirs.",
    "",
    "## What was overwritten",
    "",
    "| path | what the release did | what this repository had | what to do |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    "`what this repository had` is a path inside this repository's history, at the commit the " + `overwrite was made on top of \u2014 \`git show ${parentCommit.slice(0, 12)}:<path>\` from any clone ` + "carrying the update branch. Those bytes were in the tree until the overwrite replaced them, and " + "they are the copy to restore.",
    "",
    `The other side of every difference is \`${from}\`'s own release asset, at the same path: ` + `\`gh release download ${from} --pattern atomaton-delivery.zip\`, then the member the path names. ` + `That is what this repository had edited, deleted or shadowed, and \`${tag}\`'s version of the same ` + "path is what stands on the branch now. Nothing here is unrecoverable; what is missing is the " + "decision, per path, which of the two this repository wants.",
    ""
  ];
  const toDelete = modified.length === 0 && refusedOnly.length === 0 ? [] : [
    "## Delete these (\u3053\u3053\u3092\u6D88\u3057\u3066\u304F\u3060\u3055\u3044)",
    "",
    ...modified.length === 0 ? [] : [
      `\`${tag}\` no longer ships the paths below, and \`${from}\` did. The update did not delete ` + "them because their content differs from that release's copy \u2014 somebody may have edited " + "them, and a deletion on that guess could lose work. If nothing here is needed any more, delete each " + `one in a commit on \`${branch}\` (\`git rm <path>\`); if one is, keep it and say so here.`,
      ""
    ],
    ...refusedOnly.length === 0 ? [] : [
      `\`${tag}\` no longer ships the paths marked \u6A29\u9650 below, and the update meant to delete them: their ` + "content is an unedited copy of the file your release shipped. The push was refused because the update " + "token's `workflow` scope was missing, so they stand on the branch. Delete each one in a commit on " + `\`${branch}\` (\`git rm <path>\`) with a token that has the scope.`,
      ""
    ],
    ...modified.map((path) => `- \`${path}\``),
    ...refusedOnly.map((path) => `- \`${path}\` \u2014 \u6A29\u9650 (the token's \`workflow\` scope was missing)`),
    ""
  ];
  const lines = [
    followUpMarker(branch, tag),
    "",
    ...overwritten,
    ...toDelete,
    "## Where the work goes",
    "",
    `Commit straight onto \`${branch}\`, the branch #${pullRequest} is on: \`git switch ${branch}\`, ` + "restore the paths above, commit and push. Not a branch of its own and not a second pull request \u2014 " + "the update is already in review on that one, and splitting the restore away from it leaves the " + "reviewer judging a tree nobody described.",
    "",
    `The first-stage verdict on #${pullRequest} is pinned to the overwrite commit \`${short}\`, not to the ` + "branch's head, so a commit on top of it does not turn that check red: the exemption says the " + "update wrote the release's machinery, and it goes on saying it however many follow-up commits " + "land above it. Push and let the checks run on the result.",
    "",
    "## Done when",
    "",
    `#${pullRequest} carries the restored paths${modified.length > 0 || refusedOnly.length > 0 ? " and the deletions above" : ""} and passes the ordinary CI and the reviewer like any other ` + "pull request. Nothing else judges this work: the follow-up commits are the last thing between an " + "update that replaced these paths and an update that did not lose them."
  ];
  return `${lines.join(`
`).trimEnd()}
`;
}

// src/adapters/github/branch-names.ts
var BRANCH_PREFIX = "atomaton/issue-";
var OWNED_SUFFIX = /^-(\d+)$/;
function ordinalOfBranch(name, issue) {
  const base = `${BRANCH_PREFIX}${issue}`;
  if (!name.startsWith(base))
    return 0;
  const rest = name.slice(base.length);
  if (rest === "")
    return 1;
  const match = OWNED_SUFFIX.exec(rest);
  return match ? Number(match[1]) : 0;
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
function ciDispatchArgs(repo, workflow, prHead, branch) {
  const target = ["--repo", repo];
  if (workflow !== DEFAULT_CI_WORKFLOW) {
    if (!branch.trim()) {
      return {
        form: "refused",
        kind: "machinery",
        reason: `no branch was given for ${workflow}, and \`--ref\` with nothing after it starts nothing.`
      };
    }
    return prHead.trim() && defaultBranchInputDeclaration(repo, workflow, "pr_head") === "declares" ? { form: "head", args: [...target, "-f", `pr_head=${prHead}`] } : { form: "branch", args: [...target, "--ref", branch] };
  }
  if (!prHead.trim()) {
    return {
      form: "refused",
      kind: "machinery",
      reason: "no head commit was given. `-f pr_head=` with an empty value would check out the ref the run " + "was dispatched at -- the default branch -- and report a verdict on a tree nobody asked about."
    };
  }
  const declaration = defaultBranchInputDeclaration(repo, workflow, "pr_head");
  if (declaration === "declares") {
    return { form: "head", args: [...target, "-f", `pr_head=${prHead}`] };
  }
  if (declaration === "absent") {
    return {
      form: "refused",
      kind: "workflow",
      reason: `the default branch's ${workflow} does not declare the pr_head input, so nothing can check ` + `${prHead} out: a dispatch at ${branch} would run this pull request's own copy of the workflow ` + "and judge itself. Merge this pull request by hand, or bring the release that declares pr_head " + "onto the default branch, and re-run validation."
    };
  }
  return {
    form: "refused",
    kind: "machinery",
    reason: `could not read ${workflow} at the default branch, so whether it accepts pr_head is unknown. ` + "Nothing was dispatched -- this read used to fall back to the pull request's own branch silently."
  };
}
function defaultBranchInputDeclaration(repo, workflow, input) {
  const viewed = ghRead("workflow", "view", workflow, ...repo ? ["--repo", repo] : [], "--yaml");
  if (viewed.code) {
    log4(`defaultBranchInputDeclaration: could not read ${workflow} at the default branch: ${viewed.stderr || viewed.stdout}`);
    return "unreadable";
  }
  return new RegExp(`^\\s+${input}:\\s*$`, "m").test(viewed.stdout) ? "declares" : "absent";
}
function dispatchMergeQueue(repo, base, number) {
  if (leftFrozen(repo, number, `walking the merge queue of ${base} for`))
    return true;
  return dispatchWorkflow(`dispatchMergeQueue: walking the merge queue of ${base}`, MERGE_QUEUE_WORKFLOW, ["--repo", repo, "-f", `base=${base}`], log4);
}

// src/domain/delivery/standing-verdict.ts
var MIRROR_EXTERNAL_ID = "atomaton-mirror";
var MIRROR_CI_PREFIX = "CI: ";
function mirrorCiTitle(ciConclusion) {
  return `${MIRROR_CI_PREFIX}${ciConclusion.trim() || "none"}`;
}
function recordedCiConclusion(mirror) {
  const title = mirror.output?.title ?? "";
  return title.startsWith(MIRROR_CI_PREFIX) ? title.slice(MIRROR_CI_PREFIX.length) : undefined;
}
function isMirrorCheckRun(run) {
  return run.external_id === MIRROR_EXTERNAL_ID;
}
function mirrorCheckRuns(runs) {
  return runs.filter((run) => isMirrorCheckRun(run));
}
function isPassingCheckRun(run) {
  return run.status === "completed" && conclusionPassed(run.conclusion);
}
var RANK = { passing: 0, pending: 1, failing: 2 };
var COMPLETED = "completed";
function standingOf(run) {
  if (run.status !== COMPLETED)
    return "pending";
  return conclusionPassed(run.conclusion) ? "passing" : "failing";
}
function ciRunJudged(ci) {
  const conclusion = (ci.conclusion ?? "").trim().toLowerCase();
  return ci.status === COMPLETED && (conclusionPassed(conclusion) || conclusion === "failure" || conclusion === "timed_out");
}
function verdictFor(runs, name, ci) {
  const ofName = runs.filter((run) => run.name === name);
  const mirrors = mirrorCheckRuns(ofName);
  const speaking = mirrors.length > 0 ? mirrors : ofName;
  const spoken = speaking.reduce((a, b) => RANK[standingOf(b)] > RANK[standingOf(a)] ? b : a);
  const standing = standingOf(spoken);
  const recorded = mirrors.length > 0 ? recordedCiConclusion(spoken) : undefined;
  const mirroredCiPassed = recorded === undefined ? standing === "passing" : conclusionPassed(recorded);
  const behindCiRun = ci !== undefined && ciRunJudged(ci) && standing !== "pending" && mirroredCiPassed !== (standingOf(ci) === "passing");
  const behindJobRun = standing !== "passing" && ofName.some((run) => !isMirrorCheckRun(run) && standingOf(run) === "passing" && (run.completed_at ?? "") > (spoken.completed_at ?? ""));
  return {
    name,
    standing,
    evidence: { status: spoken.status, conclusion: spoken.conclusion },
    ...spoken.details_url ? { detailsUrl: spoken.details_url } : {},
    stale: mirrors.length > 0 && (behindCiRun || behindJobRun)
  };
}
function standingVerdicts(runs, ci) {
  return [...new Set(runs.map((run) => run.name))].map((name) => verdictFor(runs, name, ci));
}
function standingVerdict(runs, name, ci) {
  return runs.some((run) => run.name === name) ? verdictFor(runs, name, ci) : { name, standing: "absent", stale: false };
}

// src/adapters/actions/ci-run.ts
function pickDispatchedRun(runs, headSha, since) {
  const candidates = runs.filter((run) => run.event === "workflow_dispatch").filter((run) => aboutHead(run, headSha)).filter((run) => run.created_at >= since).sort((a, b) => a.created_at < b.created_at ? 1 : -1);
  const run = candidates[0];
  return run ? { id: run.id, status: run.status, conclusion: run.conclusion } : undefined;
}
function aboutHead(run, prHead) {
  if (!prHead)
    return false;
  return run.head_sha === prHead || run.display_title.includes(prHead);
}
var startedAt = (run) => run.run_started_at ?? run.created_at;
var VERDICT_EVENTS = new Set(["workflow_dispatch", "pull_request"]);
function reusableVerdict(run) {
  return isPassingCheckRun(run);
}
function waitable(run) {
  return run.status !== "completed" && run.event === "workflow_dispatch";
}
function findReusableCiRun(runs, workflow, headSha, adoptFailure = false) {
  const onThisCommit = runs.filter((run) => VERDICT_EVENTS.has(run.event)).filter((run) => aboutHead(run, headSha)).filter((run) => run.path.endsWith(`/${workflow}`));
  const newest = (candidates) => [...candidates].sort((a, b) => startedAt(a) < startedAt(b) ? 1 : -1)[0];
  const latestJudged = newest(onThisCommit.filter((run) => run.display_title.includes(headSha) && ciRunJudged(run)));
  const failedAt = latestJudged !== undefined && !reusableVerdict(latestJudged) ? startedAt(latestJudged) : "";
  const run = newest(onThisCommit.filter((candidate) => reusableVerdict(candidate) && startedAt(candidate) > failedAt)) ?? newest(onThisCommit.filter(waitable)) ?? (adoptFailure ? newest(onThisCommit.filter((candidate) => ciRunJudged(candidate))) : undefined);
  return run ? { id: run.id, status: run.status, conclusion: run.conclusion } : undefined;
}
function listCiRuns(repo, workflow) {
  const listed = ghRead("api", `repos/${repo}/actions/workflows/${workflow}/runs?per_page=100`).stdout;
  const { workflow_runs = [] } = JSON.parse(listed || "{}");
  return workflow_runs;
}
function readCiRun(repo, id) {
  const read = ghRead("api", `repos/${repo}/actions/runs/${id}`);
  if (read.code)
    return;
  try {
    return JSON.parse(read.stdout);
  } catch {
    return;
  }
}
function readVerdictJob(repo, id) {
  const read = ghRead("api", "--paginate", `repos/${repo}/actions/runs/${id}/jobs?per_page=100`, "--jq", `.jobs[] | select(.name == "${CHECK_JOB_NAME}") | {status, conclusion}`);
  const line = read.code ? "" : read.stdout.trim().split(`
`)[0] ?? "";
  if (!line)
    return;
  try {
    const job = JSON.parse(line);
    return job.status === "completed" ? { conclusion: job.conclusion ?? "" } : undefined;
  } catch {
    return;
  }
}
function readRunJobs(repo, id) {
  const read = ghRead("api", "--paginate", `repos/${repo}/actions/runs/${id}/jobs?per_page=100`, "--jq", ".jobs[] | {name, conclusion, steps: [.steps[]? | {name, conclusion}]}");
  if (read.code)
    return [];
  try {
    return read.stdout.split(`
`).filter((line) => line.trim() !== "").map((line) => {
      const job = JSON.parse(line);
      return { ...job, steps: job.steps ?? [] };
    });
  } catch {
    return [];
  }
}

// src/domain/delivery/unfetched.ts
var FETCH_STEPS = new Set([
  "Restore Bun",
  "Setup Bun",
  "Restore Atoma CLI",
  "Install Atoma CLI",
  "Restore the environment extras' cache",
  "Receive the release's program, extracted from its asset",
  "Stop where the fetch for the update check did not finish"
]);
function isFetchStep(name) {
  return name.startsWith("Checkout ") || FETCH_STEPS.has(name);
}
var STOPPED = new Set(["failure", "cancelled", "timed_out"]);
var stopped = (conclusion) => STOPPED.has(conclusion ?? "");
function fetchStopOf(job) {
  const step = job.steps.find((candidate) => stopped(candidate.conclusion));
  if (step === undefined || !isFetchStep(step.name))
    return;
  const how = step.conclusion === "failure" ? "failed" : "was cancelled";
  return `the \`${step.name}\` step of the \`${job.name}\` job ${how}`;
}
var unfetched = (stop, rerun) => `CI did not run. The fetch did not finish: ${stop}. ${rerun} is expected to fix it`;
function reportedStopWhy(stop) {
  return unfetched(stop, "Re-running this validation");
}
function ownStopWhy(job, jobs) {
  const found = jobs.find((candidate) => candidate.name === job);
  const stop = found && fetchStopOf(found);
  return stop === undefined ? undefined : unfetched(stop, "Re-running this validation");
}
function unfinishedStage(machinery, definitions) {
  if (machinery !== "" && machinery !== "success")
    return { job: "machinery", result: machinery };
  if (!["", "success", "skipped"].includes(definitions))
    return { job: "definitions", result: definitions };
  return;
}
function ciFetchStopWhy(jobs, verdictJob) {
  const stops = jobs.filter((job) => stopped(job.conclusion)).map((job) => ({ job, stop: fetchStopOf(job) })).filter(({ job, stop }) => stop !== undefined || job.name !== verdictJob);
  const first = stops[0]?.stop;
  if (first === undefined || stops.some(({ stop }) => stop === undefined))
    return;
  return unfetched(first, "Re-running the failed jobs of the CI run, then this validation,");
}

// src/domain/delivery/ci-wait.ts
var PREFIX = "atomaton-ci-wait ";
function ciWaitSummary(record) {
  return `${PREFIX}${JSON.stringify(record)}`;
}
function readCiWaitSummary(summary) {
  if (!summary?.startsWith(PREFIX))
    return;
  try {
    const record = JSON.parse(summary.slice(PREFIX.length));
    return Number.isInteger(record.pr) && record.pr > 0 && typeof record.branch === "string" && record.branch !== "" ? record : undefined;
  } catch {
    return;
  }
}
function pendingCiWait(runs) {
  for (const run of runs) {
    if (run.name !== CHECK_JOB_NAME || !isMirrorCheckRun({ external_id: run.external_id ?? null }))
      continue;
    const record = readCiWaitSummary(run.output?.summary);
    if (record)
      return record;
  }
  return;
}
function ciWaitExpired(record, timeoutSeconds, nowMs) {
  return nowMs - Date.parse(record.since) >= timeoutSeconds * 1000;
}

// src/adapters/github/branch-rules.ts
var FEATURE_UNAVAILABLE = /upgrade to github|make this repository public/i;
function readBranchRules(repo, baseRef) {
  if (!baseRef)
    return { known: false, why: "no base branch was given" };
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/rules/branches/${baseRef}`);
  if (code) {
    if (FEATURE_UNAVAILABLE.test(`${stderr} ${stdout}`)) {
      return {
        known: true,
        enforceable: false,
        contexts: [],
        pullRequestRequired: false,
        why: "branch rules are not available on this repository (they are a paid feature on a " + "private one), so GitHub cannot require a status check or refuse a merge here"
      };
    }
    const error = (stderr || stdout || `gh exited ${code}`).trim();
    return { known: false, why: `the branch rules for ${baseRef} could not be read: ${error}` };
  }
  try {
    const rules = JSON.parse(stdout || "[]");
    return {
      known: true,
      enforceable: true,
      contexts: rules.filter((rule) => rule.type === "required_status_checks").flatMap((rule) => rule.parameters?.required_status_checks ?? []).map((check) => check.context),
      pullRequestRequired: rules.some((rule) => rule.type === "pull_request")
    };
  } catch {
    return { known: false, why: `the branch rules for ${baseRef} were not valid JSON` };
  }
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
function restandPullRequest(repo, number, fields) {
  return { repo, number: String(number), read: readPullRequest(repo, number, fields), fresh: true };
}

// src/adapters/github/turn-comment.ts
function turnHeader(h) {
  const context = h.audience === "model" ? "include" : "exclude";
  const agent = (h.agent ?? "").trim();
  return [
    LLM_CONTEXT_TAG.write(context),
    ...agent === "" ? [] : [AGENT_TAG.write(agent)],
    ENDED_TAG.write({
      verb: h.ended,
      answers: h.answers ?? 0,
      run: h.run ?? 0,
      ...h.to === undefined ? {} : { to: h.to },
      ...h.checksSha === undefined ? {} : { checksSha: h.checksSha }
    })
  ];
}
function turnCommentBody(h) {
  return [...turnHeader(h), ...h.mark === undefined ? [] : [h.mark], withoutTags(h.body)].join(`
`);
}

// src/domain/work/turn-labels.ts
function projectTurnLabels(standing, act) {
  switch (act) {
    case "closing":
      return { write: true, phase: "closed", why: "the node closed, so neither turn label belongs on it" };
    case "taking":
      return { write: true, phase: "running", why: "a run took the turn" };
    case "giving-back":
      return heldByOpenWork(standing) ?? { write: true, phase: "with-person", why: "the caller is handing the turn to a person" };
  }
}
function heldByOpenWork(standing) {
  if (standing?.readable !== true)
    return;
  const request = standing.request?.read === true ? standing.request.request : undefined;
  if (request?.state === "waiting" && request.to === "person")
    return;
  if (standing.siblings?.read !== true)
    return;
  if ((standing.siblings.awaited?.length ?? 0) > 0) {
    return { write: true, phase: "running", why: "the turn is parked on an open environment issue, not on a person" };
  }
  if (openUnder(standing.siblings) === 0)
    return;
  return { write: true, phase: "running", why: "work is still open under this node, so the turn waits on it, not on a person (#1850, #2060)" };
}

// src/adapters/github/ops/label.ts
var NOT_FOUND = /HTTP 404(?![0-9])/;
function labelsPath(repo, number) {
  return `repos/${repo || "{owner}/{repo}"}/issues/${number}/labels`;
}
function ensureLabel(repo, name, color, description) {
  return gh("label", "create", name, "--force", "-c", color, "-d", description, ...repo ? ["--repo", repo] : []);
}
function addLabel(repo, number, label) {
  return gh("api", "--method", "POST", labelsPath(repo, number), "-f", `labels[]=${label}`);
}
function removeLabel(repo, number, label) {
  const result = gh("api", "--method", "DELETE", `${labelsPath(repo, number)}/${encodeURIComponent(label)}`);
  return NOT_FOUND.test(result.stderr) ? { ...result, code: 0 } : result;
}

// src/entrypoints/machinery/lib/pr-head-branch.ts
function prHead(pr) {
  return {
    branch: typeof pr?.headRefName === "string" ? pr.headRefName.trim() : "",
    crossRepository: pr?.isCrossRepository === true
  };
}
function isBranchName(name) {
  if (!name)
    return false;
  return gitRun("check-ref-format", "--branch", name).code === 0;
}

// src/entrypoints/machinery/lib/handoff-validation.ts
var COMMIT_IS_FINAL = new Set(["CLEAN", "UNSTABLE", "BLOCKED"]);
function handoffValidationNeeded(signals) {
  if (signals.kind !== "pr") {
    return { dispatch: false, why: "the node is an issue, which nothing merges" };
  }
  const state = (signals.state ?? "").toUpperCase();
  if (state !== "OPEN") {
    return { dispatch: false, why: `the pull request is ${state ? state.toLowerCase() : "in an unknown state"}, not open` };
  }
  if (signals.isDraft)
    return { dispatch: false, why: "the pull request is a draft" };
  const mergeState = (signals.mergeStateStatus ?? "").toUpperCase();
  if (!COMMIT_IS_FINAL.has(mergeState)) {
    return {
      dispatch: false,
      why: `GitHub reports ${mergeState || "no merge state"}, so the head commit will change before it is merged`
    };
  }
  const { required } = signals;
  if (!required.known) {
    return { dispatch: false, why: `the required contexts on the base branch could not be read (${required.why})` };
  }
  if (!required.enforceable)
    return { dispatch: false, why: "this repository cannot require status checks" };
  if (required.contexts.length === 0) {
    return { dispatch: false, why: "the base branch requires no status checks" };
  }
  const unsatisfied = required.contexts.filter((context) => standingVerdict(signals.checks, context).standing !== "passing");
  if (unsatisfied.length === 0) {
    return { dispatch: false, why: `every required context has passed on the head commit (${required.contexts.join(", ")})` };
  }
  return {
    dispatch: true,
    why: `required context${unsatisfied.length === 1 ? "" : "s"} not satisfied on the head commit: ` + unsatisfied.join(", ")
  };
}
function log5(message) {
  console.error(`[atomaton-handoff] ${message}`);
}
function ensureMergeableAtHandoff(kind, repoArg, number) {
  try {
    ensure(kind, (repoArg ?? "").trim(), number);
  } catch (e) {
    log5(`WARN could not check the head commit before the handoff: ${e.message}`);
  }
}
function ensure(kind, repoArg, number) {
  if (kind !== "pr")
    return;
  const repo = repoArg || (process.env.GITHUB_REPOSITORY ?? "").trim();
  if (!repo) {
    log5("WARN cannot check the head commit before the handoff: no repository is named");
    return;
  }
  const read = readPullRequest(repo, Number(number), [
    "headRefOid",
    "headRefName",
    "isCrossRepository",
    "baseRefName",
    "isDraft",
    "state",
    "mergeStateStatus"
  ]);
  if (!read.known) {
    log5(`WARN could not read the pull request before the handoff: ${read.why}`);
    return;
  }
  const view = read.value;
  const headSha = (view.headRefOid ?? "").trim();
  if (!headSha) {
    log5("WARN could not check the head commit before the handoff: the pull request reports no head commit");
    return;
  }
  const decision = handoffValidationNeeded({
    kind,
    state: view.state ?? "",
    isDraft: view.isDraft === true,
    mergeStateStatus: view.mergeStateStatus ?? "",
    required: readBranchRules(repo, (view.baseRefName ?? "").trim()),
    checks: readChecks(repo, headSha)
  });
  if (!decision.dispatch) {
    log5(decision.why);
    return;
  }
  log5(`${decision.why}; dispatching a validation so the mirror lands on ${headSha.slice(0, 7)}`);
  const head = prHead({ headRefName: view.headRefName, isCrossRepository: view.isCrossRepository });
  if (head.crossRepository) {
    log5("WARN the head is a fork's branch, not a branch of this repository; nothing was dispatched");
    return;
  }
  if (!isBranchName(head.branch)) {
    log5(`WARN '${head.branch}' is not a branch name this repository can use; nothing was dispatched`);
    return;
  }
  if (dispatchPrValidation(repo, Number(number), head.branch, { head: headSha })) {
    log5(`dispatched validation for #${number} at the handoff, so the required check reaches ${headSha.slice(0, 7)}`);
  }
}
function readChecks(repo, sha) {
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/commits/${sha}/check-runs?filter=all&per_page=100`);
  if (code) {
    log5(`WARN could not read the check runs on ${sha.slice(0, 7)}: ${stderr || stdout}`);
    return [];
  }
  try {
    const { check_runs = [] } = JSON.parse(stdout || "{}");
    return check_runs.map((run) => ({
      name: run.name ?? "",
      status: run.status ?? "",
      conclusion: run.conclusion ?? null,
      external_id: run.external_id ?? null
    }));
  } catch {
    log5(`WARN the check runs on ${sha.slice(0, 7)} were not JSON`);
    return [];
  }
}
function checksOnHead(repo, pr) {
  const sha = (pr.headRefOid ?? "").trim();
  const base = (pr.baseRefName ?? "").trim();
  if (!sha || !base)
    return;
  const rules = readBranchRules(repo, base);
  if (!rules.known)
    return;
  const contexts = rules.contexts.length > 0 ? rules.contexts : [CHECK_JOB_NAME];
  const checks = readChecks(repo, sha);
  return contexts.map((context) => standingVerdict(checks, context));
}

// src/entrypoints/machinery/lib/turn-labels.ts
var VERIFY_DELAYS_MS = [1000, 2000, 4000];
function applyTurnLabels(phase, node, options = {}) {
  const { repo, number, state } = node;
  const inProgress = getLabel("in_progress");
  const waitingForPerson = getLabel("waiting_for_person");
  const waitingForRetry = getLabel("waiting_for_retry");
  const remove = (label) => {
    mustSucceed(removeLabel(repo, number, label), `remove '${label}' from #${number}`);
  };
  const present = state.known ? new Set(state.labels ?? []) : undefined;
  let effective = phase;
  if (phase === "closed") {
    if (state.known && state.state === "open")
      return;
  } else if (!state.known) {
    console.error(`::warning::could not read #${number}'s state (${state.why}); applying '${phase}' labels without the closed guard`);
  } else if (state.state !== "open") {
    console.error(`#${number} is closed; the turn labels come off and neither goes on (#352)`);
    effective = "closed";
  }
  const handoff = effective !== "untouched" && effective !== "waiting-for-retry" && options.handoffCheck !== false;
  const onto = effective === "running" ? { label: inProgress, color: "0366d6", description: "Issue is being worked on by an Atomaton agent" } : effective === "with-person" ? { label: waitingForPerson, color: "fbca04", description: "The turn is with a person on this issue or pull request" } : effective === "waiting-for-retry" ? { label: waitingForRetry, color: "d4c5f9", description: "Stopped; the patrol will restart it by itself" } : undefined;
  const target = onto === undefined ? [] : [onto.label];
  const ofInterest = [inProgress, waitingForPerson, waitingForRetry];
  const move = (worn) => {
    for (const label of ofInterest) {
      if (target.includes(label)) {
        mustSucceed(addLabel(repo, number, label), `add '${label}' to #${number}`);
      } else if (worn === undefined || worn.has(label)) {
        remove(label);
      }
    }
  };
  const wearer = (worn) => ofInterest.filter((label) => worn.has(label));
  const settled = (worn) => ofInterest.every((label) => worn.has(label) === target.includes(label));
  if (present !== undefined && settled(present)) {
    if (state.known && handoff)
      ensureMergeableAtHandoff(state.kind, repo, number);
    return;
  }
  if (options.unlessFrozen && leftFrozen(repo, Number(number), "relabelling"))
    return;
  if (onto !== undefined)
    ensureLabel(repo, onto.label, onto.color, onto.description);
  let worn = present;
  let why = "";
  for (let attempt = 0;; attempt += 1) {
    move(worn);
    const readBack = readTargetState(number, repo);
    if (readBack.known) {
      worn = new Set(readBack.labels ?? []);
      if (settled(worn)) {
        if (state.known && handoff)
          ensureMergeableAtHandoff(state.kind, repo, number);
        return;
      }
      why = `#${number} wears ${wearer(worn).map((label) => `'${label}'`).join(" and ") || "neither turn label"}, and '${effective}' is ${target.length > 0 ? `'${target[0]}' alone` : "neither label"}`;
    } else {
      worn = undefined;
      why = `the labels on #${number} could not be read back (${readBack.why})`;
    }
    const delay = VERIFY_DELAYS_MS[attempt];
    if (delay === undefined)
      break;
    console.error(`::warning::${why}; trying the move again`);
    pause(delay);
  }
  throw new Error(`could not move the turn labels on #${number} to '${effective}': ${why}`);
}

// src/entrypoints/machinery/lib/validation-failure.ts
function reportValidationFailure(failure) {
  const { repo, number, ask, why, cause } = failure;
  const view = restandSnapshot(repo, Number(number));
  const { read } = view;
  const head = read.read ? read.found.head : readHead(repo, number);
  const standing = standNode(read, Date.now());
  const handsBack = read.read && read.found.open && standing.kind === "settled" && !(standing.turn.holder === "machine" && standing.turn.on !== "checks");
  const answers = (read.read ? openAsk(repo, number, read.found.thread) : undefined) ?? (Number(ask) || undefined);
  const run = process.env.GITHUB_RUN_ID ?? "";
  const lines = [
    ...validationRefusalLines(head, `Atomaton: the validation of this pull request failed: ${why}.` + (run === "" ? "" : ` [The run](https://github.com/${repo}/actions/runs/${run}) has the log.`), cause),
    "",
    handsBack ? `${mentionPrefix(notifyOrNobody(repo, number))}Nothing is running now and the turn is yours. Comment \`/reviewer\` to have it validated again.` : "The turn is left where it is."
  ];
  const body = handsBack ? [...turnHeader({ ended: "done", audience: "person", ...answers ? { answers } : {} }), ...lines].join(`
`) : withLLMContext("exclude", lines.join(`
`));
  const posted = commentFromView(view, body);
  if (!posted.ok) {
    console.log(`::error::the failed validation could not be reported on #${number}: ${posted.stderr || posted.stdout}`);
    return false;
  }
  if (handsBack)
    applyTurnLabels(projectTurnLabels(undefined, "giving-back").phase, restandWear(repo, number), { handoffCheck: false });
  return true;
}
function openAsk(repo, number, comments) {
  const standing = readThreadStanding({
    readers,
    thread: () => threadOrUnreadable(repo, number, () => comments)
  });
  return standing.readable ? standing.openClaim?.ask : undefined;
}
function readHead(repo, number) {
  const read = readPullRequest(repo, Number(number), ["headRefOid"]);
  return read.known ? read.value.headRefOid ?? "" : "";
}
function notifyOrNobody(repo, number) {
  try {
    return resolveNotify(repo, Number(number));
  } catch (error) {
    console.log(`::warning::could not resolve who to notify: ${error.message}`);
    return "";
  }
}

// src/adapters/github/request-thread.ts
function requestEntryOfBody(id, body, isHuman, login, repo) {
  return { id, ...requestFieldsOf(body, { isHuman, login }, repo) };
}
function entryOfComment(comment, repo) {
  const isHuman = actorOfUserType(comment.user?.type) === "person";
  return requestEntryOfBody(comment.id, comment.body ?? "", isHuman, comment.user?.login, repo);
}
function readRequest(repo, number, list = listComments) {
  return requestOf(list(repo, number).map((comment) => entryOfComment(comment, repo)));
}

// src/entrypoints/machinery/lib/park-handback.ts
function claimAftermath(standing, anchor) {
  const open = standing.readable ? standing.openClaim : undefined;
  if (open === undefined)
    return { state: "none" };
  return anchor.ask === open.ask && anchor.run === open.run ? { state: "answered", ask: open.ask } : { state: "open" };
}
function endingAnchor(standing, ending) {
  const entry = standingComments(standing).find((comment) => comment.id === ending);
  const identity = entry === undefined ? undefined : ENDED_TAG.readProse(entry.body);
  return {
    newest: ending,
    ...identity !== undefined && identity.answers > 0 ? { ask: identity.answers } : {},
    ...identity !== undefined && identity.run > 0 ? { run: identity.run } : {}
  };
}

// src/entrypoints/machinery/lib/conflict-markers.ts
import { readFileSync as readFileSync6, readdirSync as readdirSync3, statSync as statSync3 } from "fs";
import { join as join3, relative, sep } from "path";
var START = /^<{7}(?: |$)/m;
var END = /^>{7}(?: |$)/m;
var SKIPPED_DIRS = new Set([".git", "node_modules"]);
var MAX_BYTES = 8 * 1024 * 1024;
function carriesConflictMarkers(text) {
  return START.test(text) && END.test(text);
}
function fileCarriesMarkers(path) {
  try {
    if (statSync3(path).size > MAX_BYTES)
      return false;
    const bytes = readFileSync6(path);
    if (bytes.includes(0))
      return false;
    return carriesConflictMarkers(bytes.toString("utf8"));
  } catch {
    return false;
  }
}
function findConflictMarkers(root) {
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync3(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join3(dir, entry.name);
      if (entry.isSymbolicLink())
        continue;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name))
          walk(full);
      } else if (entry.isFile() && fileCarriesMarkers(full)) {
        found.push(relative(root, full).split(sep).join("/"));
      }
    }
  };
  walk(root);
  return found.sort();
}

// src/adapters/github/ops/issue.ts
function createIssue(repo, issue) {
  return gh("issue", "create", "--repo", repo, "--title", issue.title, "--body", issue.body, ...(issue.labels ?? []).flatMap((label) => ["--label", label]));
}
function closeIssue(repo, number, options = {}) {
  const { reason, comment } = options;
  return gh("issue", "close", String(number), "--repo", repo, ...reason === undefined ? [] : ["--reason", reason], ...comment === undefined ? [] : ["--comment", comment]);
}

// src/adapters/github/merge-signals.ts
function log6(message) {
  console.error(`[atomaton-merge-signals] ${message}`);
}
function governedPathProblems() {
  const patterns = getGovernedPaths();
  const listProblem = pathPatternListProblem(patterns);
  return [
    ...patterns.map((pattern) => pathPatternProblem(pattern)),
    ...listProblem ? [listProblem] : []
  ].filter((problem) => problem !== "").map((problem) => `\`merge.governed_paths\`: ${problem}`);
}
var STATUS_MAP = {
  added: "added",
  copied: "added",
  renamed: "added",
  removed: "removed",
  modified: "modified",
  changed: "modified"
};
var NOT_A_CHANGE = new Set(["unchanged"]);
var MERGE_STATE_RETRY_DELAY_MS = [2000, 4000, 8000];
var MERGE_VERDICTS = {
  CLEAN: "clear",
  UNSTABLE: "unrequired-failure",
  DRAFT: "draft",
  DIRTY: "conflicting",
  BEHIND: "behind",
  BLOCKED: "blocked",
  UNKNOWN: "unknown"
};
function mergeVerdict(reported) {
  return MERGE_VERDICTS[reported.toUpperCase()] ?? "unknown";
}
function readBehindBy(repo, base, head) {
  if (!base || !head)
    return;
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/compare/${base}...${head}`, "--jq", ".behind_by");
  const behind = Number(stdout.trim());
  if (code || stdout.trim() === "" || !Number.isInteger(behind)) {
    log6(`WARN could not compare ${base} with ${head}: ${stderr.trim()}`);
    return;
  }
  return behind;
}
function readChangedFiles(repo, num) {
  const { code, stdout } = ghRead("api", `repos/${repo}/pulls/${num}/files?per_page=100`, "--paginate", "--jq", '.[] | [.status, .filename, (.previous_filename // "")] | @json');
  if (code) {
    log6(`WARN could not read changed files for #${num}; treating the merge as a person's`);
    return { files: [], problem: `the changed files of #${num} could not be read` };
  }
  const files = [];
  for (const line of stdout.split(`
`)) {
    if (line.trim() === "")
      continue;
    let status = "";
    let path = "";
    let previous = "";
    try {
      [status, path, previous] = JSON.parse(line);
    } catch {
      return { files: [], problem: `the changed-file list of #${num} could not be parsed` };
    }
    if (NOT_A_CHANGE.has((status ?? "").trim()))
      continue;
    const mapped = STATUS_MAP[(status ?? "").trim()];
    if (!mapped || !path) {
      return {
        files: [],
        problem: `GitHub reported file status '${status}' for #${num}, which Atomaton does not recognise`
      };
    }
    files.push({ path, status: mapped });
    if ((status ?? "").trim() === "renamed" && previous) {
      files.push({ path: previous, status: "removed" });
    }
  }
  return { files, problem: "" };
}
function readActiveRuns(repo, sha) {
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/actions/runs?head_sha=${sha}`);
  if (code) {
    log6(`WARN could not list the workflow runs for ${sha}: ${stderr || stdout}`);
    return [];
  }
  let answer;
  try {
    answer = stdout ? JSON.parse(stdout) : {};
  } catch {
    log6(`WARN could not parse the workflow runs for ${sha}`);
    return [];
  }
  return (answer?.workflow_runs ?? []).filter((run) => (run.status ?? "completed") !== "completed").map((run) => ({
    name: run.name ?? "(unnamed workflow)",
    evidence: { status: run.status ?? "unknown" }
  }));
}
var NO_CI_RUNS = { active: [], namesHead: false };
function readCiRunsNamingHead(repo, sha) {
  const workflow = getWorkflowName("ci", DEFAULT_CI_WORKFLOW);
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/actions/workflows/${workflow}/runs?per_page=100`);
  if (code) {
    log6(`WARN could not list the runs of ${workflow} that name ${sha}: ${stderr || stdout}`);
    return NO_CI_RUNS;
  }
  let answer;
  try {
    answer = stdout ? JSON.parse(stdout) : {};
  } catch {
    log6(`WARN could not parse the runs of ${workflow}`);
    return NO_CI_RUNS;
  }
  const naming = (answer?.workflow_runs ?? []).filter((run) => (run.display_title ?? "").includes(sha));
  return {
    active: naming.filter((run) => (run.status ?? "completed") !== "completed").map((run) => ({
      name: run.name ?? "(unnamed workflow)",
      evidence: { status: run.status ?? "unknown" }
    })),
    namesHead: naming.length > 0,
    latest: naming.map((run) => ({
      startedAt: run.run_started_at ?? run.created_at ?? "",
      status: run.status ?? "",
      conclusion: run.conclusion ?? null
    })).reduce((best, run) => best === undefined || run.startedAt > best.startedAt ? run : best, undefined)
  };
}
function stackedMergeOf(repo, body, baseRefName) {
  const deliveryIssue = PARENT_ISSUE_TAG.readProse(body);
  if (deliveryIssue === undefined)
    return null;
  const above = parentChain(deliveryIssue, (current) => ({
    data: current,
    parent: parentIssueOf(repo, current)
  }));
  for (const hop of above) {
    if (!hop.parent.known || hop.parent.parent === 0)
      return null;
    if (ordinalOfBranch(baseRefName, hop.parent.parent) > 0) {
      return { deliveryIssue, baseBranchOwner: hop.parent.parent, baseRefName };
    }
  }
  return null;
}
function readValidationInFlight(repo, number, thread) {
  let comments;
  try {
    comments = thread();
  } catch (e) {
    log6(`WARN could not read the thread on #${number} to see whether a validation is in flight: ${e}`);
    return false;
  }
  const newest = newestValidationHoldAt(comments);
  return newest !== undefined && !validationHoldStale(newest, Date.now()) && !validationStranded(repo, number, newest);
}
function newestValidationHoldAt(comments) {
  let newest;
  for (const comment of comments) {
    if (actorOfUserType(comment.user?.type) === "person")
      continue;
    if (!HOLD_TAG.hasProse(comment.body ?? ""))
      continue;
    const written = Date.parse(comment.created_at ?? "");
    if (!Number.isFinite(written))
      continue;
    if (newest === undefined || written > newest)
      newest = written;
  }
  return newest;
}
function gatherMergeSignals(repo, num, throwOnFailure) {
  let comments;
  const thread = () => comments ??= listComments(repo, num);
  const json = (...args) => {
    const { code, stdout, stderr } = ghRead(...args);
    if (code)
      throwOnFailure(`gh ${args.slice(0, 3).join(" ")}: ${stderr || stdout}`);
    return stdout ? JSON.parse(stdout) : null;
  };
  const fields = [
    "isDraft",
    "author",
    "state",
    "headRefOid",
    "headRefName",
    "baseRefName",
    "title",
    "labels",
    "body"
  ];
  let pr = readPullRequest(repo, num, [...fields, "mergeStateStatus"]);
  if (!pr.known)
    pr = readPullRequest(repo, num, fields);
  if (!pr.known)
    return throwOnFailure(pr.why);
  const view = pr.value;
  const readMergeState = () => readPullRequest(repo, num, "mergeStateStatus");
  let mergeState = view.mergeStateStatus === undefined ? readMergeState() : { known: true, value: view };
  for (const delay of MERGE_STATE_RETRY_DELAY_MS) {
    if (view.state !== "OPEN" || !mergeState.known || mergeState.value.mergeStateStatus !== "UNKNOWN")
      break;
    pause(delay);
    mergeState = readMergeState();
  }
  if (!mergeState.known)
    log6(`WARN ${mergeState.why}`);
  const mergeStateStatus = mergeState.known ? mergeState.value.mergeStateStatus ?? "UNKNOWN" : "UNKNOWN";
  const sha = view.headRefOid ?? "";
  const runs = sha ? json("api", `repos/${repo}/commits/${sha}/check-runs?filter=all&per_page=100`) : null;
  const ciRuns = sha ? readCiRunsNamingHead(repo, sha) : NO_CI_RUNS;
  const checks = standingVerdicts(runs?.check_runs ?? [], ciRuns.latest);
  const activeRuns = sha ? [...readActiveRuns(repo, sha), ...ciRuns.active] : [];
  const headStarted = checks.length > 0 || activeRuns.length > 0 || ciRuns.namesHead;
  const headVerdictWritten = (runs?.check_runs ?? []).some((run) => run.name === CHECK_JOB_NAME && isMirrorCheckRun(run) && run.status === "completed");
  const baseRefName = view.baseRefName ?? "";
  const state = view.state ?? "UNKNOWN";
  const required = readBranchRules(repo, baseRefName);
  if (!required.known)
    log6(`WARN ${required.why}; blockers will be less specific`);
  const behindBy = readBehindBy(repo, baseRefName, sha);
  const changed = readChangedFiles(repo, num);
  const gates = getMergeGates();
  const gateProblems = [...gates.problems, ...governedPathProblems()];
  if (changed.problem)
    gateProblems.push(changed.problem);
  const labels = (view.labels ?? []).map((label) => label.name ?? "").filter(Boolean);
  const gateMatches = changed.problem ? [] : [...matchMergeGates(gates.gates, { changedFiles: changed.files, labels, title: view.title ?? "" })];
  return {
    standing: {
      headSha: sha,
      verdict: mergeVerdict(mergeStateStatus),
      isOpen: state.toUpperCase() === "OPEN",
      isDraft: view.isDraft ?? false,
      authoredByAgent: actorOfIsBot(view.author?.is_bot) === "machinery",
      behindBy,
      requiredChecksEnforceable: required.known ? required.enforceable : true,
      checks,
      activeRuns,
      headStarted,
      validationInFlight: headStarted ? false : readValidationInFlight(repo, num, thread),
      requiredChecks: required.known ? required.contexts : [],
      labels
    },
    declared: {
      stackedMerge: stackedMergeOf(repo, view.body ?? "", baseRefName),
      mergePolicy: getMergePolicy(),
      governancePaths: changed.problem ? [] : governedPathsIn(changed.files.map((file) => file.path), getGovernedPaths()),
      governanceUnknown: changed.problem || undefined,
      gateMatches,
      gateProblems
    },
    refs: {
      headRefName: view.headRefName ?? "",
      baseRefName,
      headRefOid: sha,
      body: view.body ?? ""
    },
    headVerdictWritten,
    thread
  };
}

// src/adapters/github/merge-execution.ts
function log7(message) {
  console.error(`[atomaton-merge] ${message}`);
}
function autoMergeEligibilityOn(repo, pull) {
  const markerKind = AUTO_MERGE_TAG.readProse(pull.body);
  return autoMergeEligibility({
    markerKind,
    authoredByBot: pull.authoredByBot,
    headSha: pull.headSha,
    statuses: markerKind === undefined ? [] : readProvenance(repo, pull.headSha)
  });
}
function readProvenance(repo, sha) {
  const read = ghRead("api", `repos/${repo}/commits/${sha}/statuses?per_page=100`, "--paginate");
  if (read.code) {
    log7(`WARN could not read the statuses on ${sha}: ${read.stderr || read.stdout}`);
    return;
  }
  try {
    const pages = splitConcatenatedJson(read.stdout);
    if (pages.length === 0 || !pages.every(Array.isArray)) {
      log7(`WARN the statuses on ${sha} were not a list`);
      return;
    }
    return pages.flat().map((s) => ({
      context: s.context ?? "",
      state: s.state ?? "",
      creator: s.creator?.login
    }));
  } catch {
    log7("WARN the statuses were not JSON");
    return;
  }
}

// src/entrypoints/machinery/lib/flags.ts
function isTrue(value) {
  return value === "true";
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}
// src/domain/machinery/data-layout.ts
var SESSIONS_TREE = "sessions/";
function sessionDir(type, number) {
  return `${SESSIONS_TREE}${type}-${number}`;
}

// src/entrypoints/machinery/lib/atomaton-data.ts
var DATA_BRANCH = "atomaton-data";
function listSessionRefs(dir) {
  const head = dataGit("ls-remote", "--exit-code", "origin", DATA_BRANCH);
  if (head.code !== 0) {
    if (head.code === 2)
      return { kind: "found", refs: [] };
    return {
      kind: "failed",
      why: `could not reach ${DATA_BRANCH}: ${head.stderr || head.stdout || `git exited ${head.code}`}`
    };
  }
  const fetched = dataGit("fetch", "origin", DATA_BRANCH, "--depth=1");
  if (fetched.code !== 0) {
    return { kind: "failed", why: `could not fetch ${DATA_BRANCH}: ${fetched.stderr || fetched.stdout || "(no output)"}` };
  }
  const prefix = dir.endsWith("/") ? dir : `${dir}/`;
  const listed = dataGit("ls-tree", "--name-only", `origin/${DATA_BRANCH}`, "--", prefix);
  if (listed.code !== 0) {
    return { kind: "failed", why: `could not list ${prefix}: ${listed.stderr || listed.stdout || "(no output)"}` };
  }
  return {
    kind: "found",
    refs: listed.stdout.split(`
`).map((line) => line.trim()).filter((line) => line.endsWith(".json"))
  };
}
function dataGit(...args) {
  return dataRepo().git(args);
}
var DATA_REFSPEC = `+refs/heads/${DATA_BRANCH}:refs/remotes/origin/${DATA_BRANCH}`;

// src/entrypoints/machinery/lib/thread-standing.ts
function threadStandingOn(source) {
  return standingFrom(source, () => threadOrUnreadable(source.repo, source.number), () => nodeIsClosed(source.repo, String(source.number)));
}
function restandThreadStanding(source) {
  return { repo: source.repo, number: String(source.number), standing: threadStandingOn(source), fresh: true };
}
function standingFrom(source, thread, closed) {
  const number = String(source.number);
  const sessions = source.sessions;
  return readThreadStanding({
    readers,
    thread,
    hold: holdSource(source.repo, Number(source.number)),
    ...source.nodeClosed === false ? {} : { nodeClosed: closed },
    ...source.checks === true ? { checks: () => checksHaveConclusion(source.repo, number) } : {},
    ...besideReads(source),
    ...sessions !== undefined ? { sessions: () => sessionsOn(sessions, number) } : {},
    ...source.mergeSignals === true ? { mergeSignals: () => mergeStandingOn(source.repo, Number(number)) } : {},
    request: (facts) => requestOf(facts.comments.map((c) => ({ id: c.id, ...requestFieldsOf(c.body, { isHuman: c.isHuman, login: c.authorLogin }, source.repo) })))
  });
}
function besideReads(source) {
  const number = Number(source.number);
  return {
    ...source.runLiveness === true ? { runLiveness: (facts) => runLivenessOn(source.repo, number, facts.openClaim, source.runListing) } : {},
    ...source.siblings === true ? { siblings: () => siblingsOn(source.repo, number) } : {}
  };
}
function nodeIsClosed(repo, number) {
  const state = readTargetState(number, repo);
  return state.known && state.state !== "open";
}
function checksHaveConclusion(repo, number) {
  const pr = readPullRequest(repo, Number(number), [
    "headRefOid",
    "baseRefName"
  ]);
  if (!pr.known)
    return;
  return checksOnHead(repo, pr.value);
}
function sessionsOn(type, number) {
  const listed = listSessionRefs(sessionDir(type, number));
  return listed.kind === "failed" ? { source: "session-store", read: false, why: listed.why } : { source: "session-store", read: true, refs: listed.refs };
}
function mergeStandingOn(repo, number) {
  const { standing } = gatherMergeSignals(repo, number, (why) => {
    throw new Error(why);
  });
  return { source: "merge-signals", read: true, signals: standing };
}
function siblingsOn(repo, parent) {
  const links = issueLinks(repo, parent);
  if (links.unavailable !== undefined) {
    return { source: "issue-tree", read: false, why: links.unavailable };
  }
  return {
    source: "issue-tree",
    read: true,
    awaited: awaitedOpenOn(repo, parent),
    children: links.children.map((child) => ({ number: child.number, state: child.state })),
    pullRequests: links.pullRequests.map((pr) => ({ number: pr.number, state: pr.state }))
  };
}

// src/entrypoints/machinery/lib/step-output.ts
import { appendFileSync as appendFileSync3 } from "fs";
function stepOutputPath() {
  return process.env.GITHUB_OUTPUT;
}
function writeStepOutput(outputs, options = {}) {
  let text = "";
  for (const [name, value] of Object.entries(outputs)) {
    text += typeof value === "object" ? block(name, value.multiline) : `${name}=${value}
`;
  }
  const path = stepOutputPath();
  if (path)
    appendFileSync3(path, text);
  else if (options.stdout)
    process.stdout.write(text);
}
function block(name, value) {
  const delimiter = Array.from(crypto.getRandomValues(new Uint8Array(15))).map((b) => b.toString(16).padStart(2, "0")).join("");
  const body = value === "" || value.endsWith(`
`) ? value : `${value}
`;
  return `${name}<<${delimiter}
${body}${delimiter}
`;
}

// src/entrypoints/machinery/lib/follow-up-issue.ts
function log8(message) {
  console.error(`[follow-up-issue] ${message}`);
}
function numberOf(url) {
  const match = /\/issues\/(\d+)\s*$/.exec(url.trim());
  return match?.[1] === undefined ? 0 : Number(match[1]);
}
function isThisFollowUp(entry, marker) {
  const issue = entry;
  return typeof issue.body === "string" && issue.body.includes(marker) && (issue.state === undefined || issue.state === "OPEN");
}
function ensureFollowUpIssue(request) {
  const found = findStanding(request);
  if ("why" in found)
    return { done: false, why: found.why };
  if (found.number > 0) {
    log8(`#${found.number} already carries this update's follow-up; nothing was opened`);
    return { done: true, number: found.number, opened: false };
  }
  const created = createIssue(request.repo, { title: request.title, body: request.body });
  if (created.code !== 0) {
    const why = created.stderr.trim() || `gh exited ${created.code}`;
    log8(`WARN could not open the follow-up issue in ${request.repo}: ${why}`);
    return { done: false, why };
  }
  const number = numberOf(created.stdout);
  log8(`opened${number > 0 ? ` #${number}` : ""}: ${created.stdout.trim()}`);
  return { done: true, number, opened: true };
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

// src/entrypoints/machinery/lib/definition-diff.ts
function changedDefinitionPaths(from, to) {
  const paths = new Set([...from.keys(), ...to.keys()]);
  return [...paths].filter((path) => isDefinitionPath(path) && from.get(path) !== to.get(path)).sort();
}
function changesAgentInstructions(from, to) {
  return changedDefinitionPaths(from, to).some(isAgentInstructionPath);
}

// src/entrypoints/machinery/lib/git-read.ts
var OVERWRITE_TRAILER = "Atomaton-Overwrite";
var FROM_TRAILER = "Atomaton-From";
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
function trailerOf(root, commit, key) {
  return trailersOf(root, commit, key).join(`
`);
}
function trailersOf(root, commit, key) {
  const read = git(root, ["log", "-1", `--format=%(trailers:key=${key},valueonly)`, commit]);
  return read.code === 0 ? read.text.split(`
`).map((line) => line.trim()).filter((line) => line !== "") : [];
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

// src/entrypoints/machinery/lib/overwrite-plan.ts
function overwritePlan(base, target, baseFiles, targetFiles, ours) {
  return restrictPlan(planUpdate(base, target, baseFiles, targetFiles, ours), isOverwrittenByUpdate);
}

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync as existsSync4, mkdtempSync as mkdtempSync2, readFileSync as readFileSync8, rmSync as rmSync3 } from "fs";
import { tmpdir as tmpdir2 } from "os";
import { join as join4 } from "path";

// src/entrypoints/machinery/lib/zip-read.ts
import { readFileSync as readFileSync7 } from "fs";
import { inflateRawSync } from "zlib";
var EOCD_SIG = 101010256;
var CENTRAL_SIG = 33639248;
var LOCAL_SIG = 67324752;
var EOCD_MAX_SEARCH = 22 + 65535;
function readFileEntries(path) {
  let buf;
  try {
    buf = readFileSync7(path);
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
  const dir = mkdtempSync2(join4(tmpdir2(), "atomaton-release-"));
  try {
    const downloaded = ghRead("release", "download", tag, "-R", UPSTREAM_REPOSITORY, "-p", ASSET_NAME, "-D", dir);
    if (downloaded.code !== 0) {
      const said = downloaded.stderr.trim() || `gh exited ${downloaded.code}`;
      return { why: `could not download ${tag}'s ${ASSET_NAME}: ${said}`, unfetched: !NO_SUCH_ASSET.test(said) };
    }
    const asset = join4(dir, ASSET_NAME);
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

// src/entrypoints/machinery/lib/overwritten-paths.ts
function downloadRelease(tag) {
  const read = releaseFiles(tag);
  return "why" in read ? read : read.files;
}
function overwriteTrail(root) {
  const found = gitOrFail(root, ["log", "-1", "--format=%H", "--", RELEASE_MANIFEST], `find the commit that wrote ${RELEASE_MANIFEST}`);
  if ("why" in found)
    return found;
  const commit = found.stdout.trim();
  if (commit === "") {
    return { why: `no commit in this tree's history touches ${RELEASE_MANIFEST}, so it carries no overwrite to read` };
  }
  const tag = trailerOf(root, commit, OVERWRITE_TRAILER);
  const from = trailerOf(root, commit, FROM_TRAILER);
  if (tag === "" || from === "") {
    const missing = [tag === "" ? OVERWRITE_TRAILER : "", from === "" ? FROM_TRAILER : ""].filter((key) => key !== "");
    return {
      why: `${commit.slice(0, 12)} wrote ${RELEASE_MANIFEST} and carries no \`${missing.join("` or `")}: <tag>\` ` + "trailer, so the release it came from is not something this tree can say"
    };
  }
  const parent = gitOrFail(root, ["rev-parse", `${commit}^`], `read ${commit.slice(0, 12)}'s parent`);
  if ("why" in parent)
    return parent;
  const parentCommit = parent.stdout.trim();
  if (parentCommit === "")
    return { why: `${commit.slice(0, 12)} has no parent, so there is no tree it replaced` };
  return { trail: { commit, parent: parentCommit, tag, from, refused: trailersOf(root, commit, REFUSED_TRAILER) } };
}
function releaseAt(lookup, tag) {
  const read = lookup(tag);
  if ("why" in read)
    return read;
  if (read.manifest.version !== tag) {
    return { why: `${tag}'s release asset says it is ${read.manifest.version}, so its files are not ${tag}'s` };
  }
  return read;
}
function overwrittenPaths(input) {
  const lookup = input.release ?? downloadRelease;
  const { trail } = input;
  const base = releaseAt(lookup, trail.from);
  if ("why" in base)
    return base;
  const target = releaseAt(lookup, trail.tag);
  if ("why" in target)
    return target;
  const paths = [...new Set([...base.files.keys(), ...target.files.keys()])].filter(isOverwrittenByUpdate).sort();
  const ours = treeContents(input.root, trail.parent, paths);
  if ("why" in ours)
    return ours;
  const plan = overwritePlan(trail.from, trail.tag, base.files, target.files, ours);
  return {
    differences: plan.localDifferences.map((entry) => ({
      path: entry.path,
      upstream: entry.upstream,
      inParentTree: ours.has(entry.path)
    })),
    base,
    target
  };
}
function overwrittenByTheUpdate(input) {
  const read = overwriteTrail(input.root);
  if ("why" in read)
    return read;
  const replaced = overwrittenPaths({ root: input.root, trail: read.trail, ...input.release ? { release: input.release } : {} });
  if ("why" in replaced)
    return replaced;
  return { trail: read.trail, ...replaced };
}
function modifiedLeftovers(input) {
  const listed = committedPaths(input.root, "HEAD", ".github");
  if ("why" in listed)
    return listed;
  const leftovers = leftoversOf(input.target.manifest, listed.paths);
  if (leftovers.length === 0)
    return { modified: [] };
  const contents = treeContents(input.root, "HEAD", leftovers);
  if ("why" in contents)
    return contents;
  return { modified: classifyLeftovers(leftovers, input.base.files, contents).modified };
}

// src/entrypoints/machinery/lib/update-follow-up.ts
function log9(message) {
  console.error(`[update-follow-up] ${message}`);
}
function fileUpdateFollowUp(filing) {
  const read = overwrittenByTheUpdate({
    root: filing.headTree,
    ...filing.release ? { release: filing.release } : {}
  });
  if ("why" in read) {
    log9(`WARN the paths this update replaced could not be established in ${filing.headTree}: ${read.why} \u2014 ` + `no follow-up issue was opened for #${filing.pullRequest}`);
    return { done: false, why: read.why };
  }
  const changed = changesAgentInstructions(read.base.files, read.target.files) ? { instructionsChanged: true } : {};
  const nothing = { done: true, number: 0, opened: false, ...changed };
  const left = modifiedLeftovers({ root: filing.headTree, base: read.base, target: read.target });
  if ("why" in left) {
    log9(`WARN the files the update left for a person could not be established: ${left.why}`);
    return { done: false, why: left.why };
  }
  const { modified } = left;
  const refused = read.trail.refused.filter((path) => git(filing.headTree, ["cat-file", "-e", `HEAD:${path}`]).code === 0);
  if (read.differences.length === 0 && modified.length === 0 && refused.length === 0) {
    log9(`#${filing.pullRequest} replaced nothing this repository had written and left nothing for a person; there is nothing to follow up`);
    closeStandingFollowUp({
      repo: filing.repo,
      query: followUpTitleQuery(read.trail.tag),
      marker: followUpMarker(filing.branch, read.trail.tag)
    }, `No machinery path was overwritten by ${read.trail.tag}; this issue was a false positive of the earlier detection, which listed definition paths the update never writes.`);
    return nothing;
  }
  const request = {
    pullRequest: filing.pullRequest,
    branch: filing.branch,
    tag: read.trail.tag,
    from: read.trail.from,
    overwriteCommit: read.trail.commit,
    parentCommit: read.trail.parent,
    differences: read.differences,
    modified,
    refused
  };
  const filed = ensureFollowUpIssue({
    repo: filing.repo,
    title: followUpTitle(request.tag),
    query: followUpTitleQuery(request.tag),
    marker: followUpMarker(request.branch, request.tag),
    body: followUpBody(request)
  });
  return { ...filed, ...changed };
}

// src/adapters/github/mirror-checks.ts
function mirrorCheckRunOutput(ciConclusion) {
  const title = mirrorCiTitle(ciConclusion);
  return { "output[title]": title, "output[summary]": title };
}
function mirrorCheckRunBody(name, headSha, status, conclusion, ciConclusion) {
  return {
    name,
    head_sha: headSha,
    status,
    conclusion,
    external_id: MIRROR_EXTERNAL_ID,
    ...mirrorCheckRunOutput(ciConclusion)
  };
}
function pendingMirrorBody(name, headSha, summary) {
  return {
    name,
    head_sha: headSha,
    status: "in_progress",
    external_id: MIRROR_EXTERNAL_ID,
    ...pendingMirrorOutput(mirrorCiTitle("waiting"), summary)
  };
}
function pendingMirrorOutput(title, summary) {
  return { "output[title]": title, "output[summary]": summary };
}

// src/entrypoints/machinery/validate-pull-request.ts
var ref = defineScript(import.meta.url);
function log10(message) {
  console.error(`[atomaton-validate-pr] ${message}`);
}
function reportCommentFor(repo, number, headSha) {
  let view;
  try {
    view = restandThread(repo, Number(number));
  } catch (error) {
    log10("WARN could not read this pull request's thread, so the report is posted as a new comment: " + error.message);
    return {};
  }
  const standing = view.comments.filter((comment) => actorOfUserType(comment.user?.type) !== "person" && REPORT_HEAD_TAG.readProse(comment.body ?? "") === headSha);
  return { view, standing: standing[standing.length - 1] };
}
function postReport(repo, number, headSha, text, what, owner = "") {
  const mention = mentionPrefix(owner);
  const bodyWith = (lead) => withLLMContext("include", [REPORT_HEAD_TAG.write(headSha), lead + text].join(`
`));
  const { view, standing } = reportCommentFor(repo, number, headSha);
  const told = mention !== "" && (standing?.body ?? "").includes(mention.trim());
  if (standing !== undefined) {
    const updated = updateCommentFromView(view, standing.id, bodyWith(mention));
    if (updated.ok)
      return;
    log10(`WARN could not update this head's ${what} comment ${standing.id}, so a new one is posted: ` + `${updated.stderr || updated.stdout}`);
  }
  const last = bodyWith(told ? "" : mention);
  const posted = view ? commentFromView(view, last) : commentOnDetailed(repo, number, last);
  if (!posted.ok)
    log10(`WARN could not post the ${what} comment: ${posted.stderr}`);
}
function reportFailure(repo, number, headSha, runUrl, summary, details = [], runLabel = "Failing run", owner = "") {
  const runId = process.env.GITHUB_RUN_ID;
  const validateRunUrl = runId ? `https://github.com/${repo}/actions/runs/${runId}` : "";
  postReport(repo, number, headSha, [
    `Atomaton: ${summary}`,
    ...details.length > 0 ? ["", ...details.map((detail) => `- ${detail}`)] : [],
    "",
    runUrl ? `${runLabel}: ${runUrl}` : "",
    runUrl && validateRunUrl ? `To re-check, re-run this validation, not the run above (re-running that alone does not update the pull request's \`atomaton-check\`): ${validateRunUrl}` : ""
  ].filter(Boolean).join(`
`), "failure", owner);
}
var REPAIR_LOG_TAIL_LINES = 80;
var REPAIR_INSTRUCTIONS = [
  "This is an update pull request and its CI is red. Fix it on this branch.",
  "- Change only `.github/atomaton/` and this repository's own code. `.github/atomaton-runtime/` and `.github/workflows/` are the release's: touching them fails the first stage.",
  "- Look for the cause first in this pull request's body, under `## \u5B9A\u7FA9\u306E\u5DEE\u5206`, as a change the definitions have to take in.",
  "- If the cause is the machinery itself (a defect in the release), do not work around it: say so and hand the pull request back to a person."
].join(`
`);
var ADOPT_INSTRUCTIONS = [
  "This release changes what the agents are instructed by, and an update does not write this repository's definitions. Take the changes in on this branch.",
  "- Read this pull request's body under `## \u5B9A\u7FA9\u306E\u5DEE\u5206`, the comments that continue it, and the definitions as they are now.",
  "- Bring the release's changes into the current definitions. Keep what this repository added and what it changed on purpose; where the two cannot both stand, keep this repository's side and report it.",
  "- Search all of `.github/atomaton/`, including skills and definitions this repository added, for calls to tools or arguments the release removed, and fix them.",
  "- Add the files the release added. A file the release changed that is not here was deleted by this repository: do not restore it. A file the release deleted: delete it if it is identical to the old release's, otherwise keep it and report it.",
  `- Change \`config.yaml\` or \`models.yaml\` only where one of the following requires it: (1) definition validation, (2) this pull request's body under \`## config.yaml \u306E\u8B66\u544A\` or \`\`## \`setup_commands\` \u304B\u3089\u79FB\u3059\u884C\`\`, or (3) the setup/migration steps at the top of release notes for releases after the old version through the target version (read them at \`https://github.com/${UPSTREAM_REPOSITORY}/releases\` with the web \`fetch\` tool; this repository does not contain upstream \`docs/setup/upgrade-notes.md\`). Do not make any change to \`config.yaml\` or \`models.yaml\` that is not backed by one of those instructions. Do not touch \`.github/atomaton-runtime/\` or \`.github/workflows/\`.`,
  "- Report what you took in, what you left out, and why; for every change to `config.yaml` or `models.yaml`, cite the validation error, pull request body section, or release note version and step that backs it. If you changed anything, hand it to `reviewer`; if nothing needed changing, say why and hand it to a person, who merges this pull request either way."
].join(`
`);
function alreadyCalled(repo, number, tag) {
  try {
    return listComments(repo, number).some((comment) => actorOfUserType(comment.user?.type) !== "person" && tag.hasProse(comment.body ?? ""));
  } catch (error) {
    log10(`WARN could not read the thread to see whether the agent was called, so it is not: ${error.message}`);
    return true;
  }
}
function postUpdateRequest(repo, number, agent, asks, runId, summary) {
  let tail = "";
  if (asks.repair && runId > 0) {
    const log_ = ghRead("run", "view", String(runId), "--repo", repo, "--log-failed");
    if (log_.code === 0)
      tail = log_.stdout.split(`
`).slice(-REPAIR_LOG_TAIL_LINES).join(`
`).trim();
  }
  const body = [
    ...asks.adopt ? [UPDATE_ADOPT_TAG.write("requested")] : [],
    ...asks.repair ? [UPDATE_REPAIR_TAG.write("requested")] : [],
    `Atomaton: ${summary}`,
    "",
    `/${agent}`,
    ...asks.adopt ? [ADOPT_INSTRUCTIONS] : [],
    ...asks.repair ? [REPAIR_INSTRUCTIONS] : [],
    ...tail === "" ? [] : ["", "<details><summary>End of the failed job's log</summary>", "", "```", tail, "```", "", "</details>"]
  ].join(`
`);
  const posted = commentOnWithIdDetailed(repo, number, withLLMContext("include", body));
  if (!posted.ok)
    log10(`WARN could not post the request to the update pull request's agent: ${posted.stderr}`);
  const id = Number(posted.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}
function reportAdoptUnstarted(repo, number, why) {
  const said = "Atomaton: this release changes what the agents are instructed by, and nobody was started to take the changes " + `into this repository's definitions: ${why}. A person takes them in and merges; the body's \`## \u5B9A\u7FA9\u306E\u5DEE\u5206\`, or the two releases, show them.`;
  let mention = "";
  let view;
  try {
    view = restandThread(repo, Number(number));
    if (view.comments.some((comment) => (comment.body ?? "").includes(said)))
      return;
    mention = mentionPrefix(resolveNotify(repo, Number(number)));
  } catch (error) {
    log10(`WARN posting without a mention or a duplicate check: ${error.message}`);
  }
  const body = withLLMContext("include", `${mention}${said}`);
  const posted = view ? commentFromViewWithId(view, body) : commentOnWithIdDetailed(repo, number, body);
  if (!posted.ok)
    log10(`WARN could not tell anyone on #${number}: ${posted.stderr}`);
}
var LISTED_MARKERS = 20;
var LATE_CONCLUSION_READS = 2;
function scannedHeadIsStillTheHead(repo, number, headSha) {
  const read = readPullRequest(repo, Number(number), ["headRefOid"]);
  if (!read.known) {
    log10(`WARN could not read #${number}'s head again, so the marker notice is posted for ${headSha}: ${read.why}`);
    return true;
  }
  const now = (read.value.headRefOid ?? "").trim();
  if (now === headSha)
    return true;
  log10(`#${number}'s head moved to ${now || "(nothing)"} while CI ran, so the conflict-marker notice for ` + `${headSha} is not posted: that commit is no longer the head, and the tree that was scanned is not the one a reader sees`);
  return false;
}
function reportConflictMarkers(repo, number, headSha, markers, failingRunUrl, runLabel = "Failing run") {
  const shown = markers.slice(0, LISTED_MARKERS);
  const rest = markers.length - shown.length;
  postReport(repo, number, headSha, [
    "Atomaton: this pull request is waiting for its conflict markers to be resolved, so the checks on this tree are not a verdict on the work. Resolve them and push \u2014 the checks run their real judgement on the resolved tree.",
    "",
    "Files still carrying markers:",
    ...shown.map((marker) => `- \`${marker}\``),
    ...rest > 0 ? [`- ...and ${rest} more`] : [],
    ...failingRunUrl ? ["", `${runLabel}: ${failingRunUrl}`] : []
  ].join(`
`), "conflict-marker");
}
function listCheckRuns(repo, headSha, name) {
  const path = `repos/${repo}/commits/${headSha}/check-runs` + `?check_name=${encodeURIComponent(name)}&filter=all&per_page=100`;
  const { code, stdout, stderr } = ghRead("api", path);
  if (code) {
    log10(`WARN could not list the check runs named "${name}" on ${headSha.slice(0, 7)}: ${stderr || stdout}`);
    return null;
  }
  try {
    const { check_runs = [] } = JSON.parse(stdout || "{}");
    return check_runs.filter((run) => run.name === name);
  } catch {
    log10(`WARN the check runs named "${name}" on ${headSha.slice(0, 7)} were not JSON`);
    return null;
  }
}
function sendCheckRun(repo, headSha, name, conclusion, verb, path, fields) {
  const send = () => saveCheckRun(verb, path, fields);
  let written = send();
  for (const seconds of writeBackoffSeconds()) {
    if (!written.code)
      break;
    log10(`WARN could not write check "${name}" as ${conclusion}: ${written.stderr || written.stdout}; retrying in ${seconds}s`);
    if (seconds > 0)
      Bun.sleepSync(seconds * 1000);
    written = send();
  }
  if (written.code) {
    console.error(`::error::could not write the required check "${name}" on ${headSha.slice(0, 7)}: ` + `${written.stderr || written.stdout}`);
    return written.stderr || written.stdout || "gh said nothing";
  }
  log10(verb === "PATCH" ? `updated check "${name}" as ${conclusion}` : `wrote check "${name}" as ${conclusion}`);
  return "";
}
function writeBackoffSeconds() {
  const configured = process.env.ATOMATON_CHECK_WRITE_BACKOFF_SECONDS;
  if (configured === undefined)
    return [5, 15, 45];
  return configured.split(",").map((part) => Number(part.trim()) || 0);
}
function mirrorNames(requiredContexts) {
  return [...new Set([CHECK_JOB_NAME, ...requiredContexts])];
}
function writeCheckRun(repo, headSha, name, conclusion, ciConclusion) {
  const listed = listCheckRuns(repo, headSha, name);
  const mirrors = listed === null ? [] : mirrorCheckRuns(listed);
  const recorded = mirrorCheckRunOutput(ciConclusion);
  const stale = mirrors.filter((run) => run.status !== "completed" || run.conclusion !== conclusion || run.output?.title !== recorded["output[title]"] || readCiWaitSummary(run.output?.summary) !== undefined);
  if (stale.length > 0) {
    const landed = stale.map((run) => sendCheckRun(repo, headSha, name, conclusion, "PATCH", `repos/${repo}/check-runs/${run.id}`, {
      conclusion,
      ...recorded
    }));
    return landed.find(Boolean) ?? "";
  }
  if (mirrors.length > 0) {
    log10(`check "${name}" is already ${conclusion} on ${headSha.slice(0, 7)}`);
    return "";
  }
  return sendCheckRun(repo, headSha, name, conclusion, "POST", `repos/${repo}/check-runs`, mirrorCheckRunBody(name, headSha, "completed", conclusion, ciConclusion));
}
function recordCiWait(repo, headSha, summary) {
  const mirrors = mirrorCheckRuns(listCheckRuns(repo, headSha, CHECK_JOB_NAME) ?? []);
  if (mirrors.length === 0) {
    return sendCheckRun(repo, headSha, CHECK_JOB_NAME, "pending", "POST", `repos/${repo}/check-runs`, pendingMirrorBody(CHECK_JOB_NAME, headSha, summary));
  }
  return mirrors.map((run) => sendCheckRun(repo, headSha, CHECK_JOB_NAME, "pending", "PATCH", `repos/${repo}/check-runs/${run.id}`, pendingMirrorOutput(run.output?.title || "CI: waiting", summary))).find(Boolean) ?? "";
}
function notifyCiWaiting(repo, number, askedByPerson, runUrl) {
  if (!askedByPerson)
    return;
  const body = withLLMContext("exclude", `Atomaton: CI is running on this pull request (${runUrl}). Its result decides who works next.`);
  const posted = commentOnDetailed(repo, number, body);
  if (!posted.ok)
    log10(`WARN could not post the CI-waiting comment: ${posted.stderr}`);
}
function runStatusLabel(conclusion, runStatus) {
  const status = runStatus.trim().toLowerCase();
  if (conclusion !== "" || status === "")
    return "Failing run";
  if (status === "completed")
    return "Run finished without a conclusion";
  return `Run still ${status.replace(/_/g, " ")}`;
}
var OWN_CI_POLL_SECONDS = 60;
function ownCiPollSeconds() {
  return Number(process.env.ATOMATON_CI_POLL_SECONDS) || OWN_CI_POLL_SECONDS;
}
var LATE_CONCLUSION_POLL_SECONDS = 10;
function runCiAndWait(repo, number, workflow, branch, headSha, timeoutSeconds, askedByPerson, ask, ciRunId, adoptFailure) {
  const runUrlFor = (id) => `https://github.com/${repo}/actions/runs/${id}`;
  const found = (run, conclusion) => ({
    conclusion: conclusion ?? "",
    runId: run.id,
    runStatus: run.status,
    runUrl: runUrlFor(run.id),
    refused: ""
  });
  const listRuns = () => listCiRuns(repo, workflow);
  const signalled = workflow === DEFAULT_CI_WORKFLOW;
  const headRuns = signalled ? listCheckRuns(repo, headSha, CHECK_JOB_NAME) : null;
  const waiting = pendingCiWait(headRuns ?? []);
  const answerOf = (run) => {
    const job = readVerdictJob(repo, run.id);
    if (job)
      return found({ id: run.id, status: "completed" }, job.conclusion);
    return run.status === "completed" ? found(run, run.conclusion) : undefined;
  };
  const park = (since, run) => {
    const summary = ciWaitSummary({
      pr: Number(number),
      branch,
      ask,
      askedByPerson,
      since,
      ...run === undefined ? {} : { run }
    });
    const refusal = recordCiWait(repo, headSha, summary);
    if (refusal) {
      throw new ValidationFailed("the record that resumes it after CI could not be written", refusal);
    }
    return { conclusion: "", runId: run ?? 0, runStatus: "in_progress", runUrl: "", refused: "", parked: true };
  };
  const waitFor = (run) => {
    const since = waiting?.since ?? new Date().toISOString();
    if (ciWaitExpired({ since }, timeoutSeconds, Date.now())) {
      return answerOf(run) ?? {
        conclusion: "",
        runId: run.id,
        runStatus: run.status,
        runUrl: runUrlFor(run.id),
        refused: ""
      };
    }
    const parked = park(since, run.id);
    return answerOf(run) ?? parked;
  };
  if (signalled && ciRunId > 0) {
    const named = readCiRun(repo, ciRunId);
    if (named === undefined) {
      throw new ValidationFailed(`CI run ${ciRunId} could not be read`, "", 2);
    }
    if (named.event === "workflow_dispatch" && named.path.endsWith(`/${workflow}`) && aboutHead(named, headSha)) {
      const answer = answerOf(named);
      if (answer) {
        log10(`CI run ${named.id} concluded ${answer.conclusion}`);
        return answer;
      }
      return waitFor(named);
    }
    log10(`run ${ciRunId} is not ${workflow} on ${headSha.slice(0, 7)}, so it is not adopted`);
  }
  const existing = findReusableCiRun(listRuns(), workflow, headSha, adoptFailure);
  if (existing?.status === "completed") {
    log10(`reusing CI run ${existing.id} for ${headSha.slice(0, 7)}: ${existing.conclusion}`);
    return found(existing, existing.conclusion);
  }
  const alreadyRunning = existing !== undefined && existing.status !== "completed";
  if (signalled && alreadyRunning) {
    log10(`CI run ${existing.id} is already ${existing.status} for ${headSha.slice(0, 7)}`);
    const waited = waitFor(existing);
    if (waited.parked && !waiting)
      notifyCiWaiting(repo, number, askedByPerson, runUrlFor(existing.id));
    return waited;
  }
  const since = new Date().toISOString();
  let notified = alreadyRunning;
  if (alreadyRunning) {
    log10(`CI run ${existing.id} is already ${existing.status} for ${headSha.slice(0, 7)}; waiting for it`);
    notifyCiWaiting(repo, number, askedByPerson, runUrlFor(existing.id));
  } else {
    const dispatch = ciDispatchArgs(repo, workflow, headSha, branch);
    if (dispatch.form === "refused") {
      if (dispatch.kind === "machinery") {
        throw new ValidationFailed("there is no form to start CI in", dispatch.reason, 2);
      }
      log10(`::error::${dispatch.reason}`);
      return { conclusion: "", runId: 0, runStatus: "", runUrl: "", refused: dispatch.reason };
    }
    const parked = signalled ? park(since) : undefined;
    const started = dispatchWorkflowRetrying(`validate-pull-request: CI for ${branch}`, workflow, dispatch.args, { log: log10 });
    if (!started.started) {
      throw new ValidationFailed(`CI was not started for ${branch} after ${started.attempts} attempt(s)`, started.cause);
    }
    if (parked) {
      notifyCiWaiting(repo, number, askedByPerson, `https://github.com/${repo}/actions/workflows/${workflow}`);
      return parked;
    }
  }
  const deadline = Date.now() + timeoutSeconds * 1000;
  let lateConclusionReads = 0;
  while (Date.now() < deadline) {
    const interval = lateConclusionReads > 0 ? LATE_CONCLUSION_POLL_SECONDS : ownCiPollSeconds();
    const intervalMs = lateConclusionReads > 0 ? capped(interval * 1000) : interval * 1000;
    Bun.sleepSync(Math.max(0, Math.min(intervalMs, deadline - Date.now())));
    const run = alreadyRunning ? listRuns().find((candidate) => candidate.id === existing.id) : pickDispatchedRun(listRuns(), headSha, since);
    if (!run)
      continue;
    if (!notified && run.status !== "completed") {
      notifyCiWaiting(repo, number, askedByPerson, runUrlFor(run.id));
      notified = true;
    }
    if (run.status !== "completed")
      continue;
    const concluded = run.conclusion ?? "";
    if (concluded === "" && lateConclusionReads < LATE_CONCLUSION_READS) {
      lateConclusionReads += 1;
      log10(`CI run ${run.id} is completed with no conclusion yet; reading it again (${lateConclusionReads}/${LATE_CONCLUSION_READS})`);
      continue;
    }
    log10(`CI run ${run.id} concluded ${concluded}`);
    return found(run, concluded);
  }
  const finishedLate = alreadyRunning ? listRuns().find((candidate) => candidate.id === existing.id) : pickDispatchedRun(listRuns(), headSha, since);
  if (finishedLate) {
    if (finishedLate.status === "completed") {
      log10(`CI run ${finishedLate.id} concluded ${finishedLate.conclusion}, found after the wait had ended`);
      return found(finishedLate, finishedLate.conclusion);
    }
    log10(`no conclusion within ${timeoutSeconds}s; run ${finishedLate.id} is still ${finishedLate.status}`);
    return {
      conclusion: "",
      runId: finishedLate.id,
      runStatus: finishedLate.status,
      runUrl: runUrlFor(finishedLate.id),
      refused: ""
    };
  }
  log10(`no conclusion within ${timeoutSeconds}s, and the run this dispatch started was not found`);
  return { conclusion: "", runId: 0, runStatus: "", runUrl: "", refused: "" };
}
function holdReleasedRecord(answers) {
  return [
    ...turnHeader({ ended: "done", audience: "person", ...answers === undefined ? {} : { answers } }),
    "The validation of this commit is over and no agent was dispatched: the turn is a person's. `/<agent>` asks for the next run once you have decided what it should be."
  ].join(`
`);
}
function leaveUnstartedQueueToPerson(repo, number) {
  let mention = "";
  try {
    mention = mentionPrefix(resolveNotify(repo, Number(number)));
  } catch (error) {
    log10(`WARN could not resolve who to notify: ${error.message}`);
  }
  const view = restandWear(repo, number);
  const posted = commentFromView(view, turnCommentBody({
    ended: "done",
    audience: "person",
    body: `${mention}Atomaton: this pull request is queued to merge, but the merge queue could not be started. It is yours to take up.`
  }));
  applyTurnLabels("with-person", view, { handoffCheck: false });
  if (!posted.ok)
    throw new Error(`could not hand #${number} to a person: ${posted.stderr}`);
}
function leaveQueueUnfetched(view) {
  const { repo, number } = view;
  let mention = "";
  try {
    mention = mentionPrefix(resolveNotify(repo, Number(number)));
  } catch (error) {
    log10(`WARN could not resolve who to notify: ${error.message}`);
  }
  const posted = commentFromView(view, queueRecordBody({ kind: "left" }, turnCommentBody({
    ended: "done",
    audience: "person",
    body: `${mention}Atomaton: this pull request left the merge queue, because CI did not run. It is yours to take up.`
  })));
  if (!posted.ok)
    throw new Error(`could not take #${number} out of the merge queue: ${posted.stderr}`);
}
function liftChecksPark(view, askId) {
  const { number, standing } = view;
  if (!standing.readable) {
    log10("could not read the thread to write off the park this verdict ended, so it stands");
    return;
  }
  const park = standing.newestTurnEvent;
  if (park === undefined || park.event !== "waiting")
    return;
  if (askId > 0 && askId !== park.id) {
    log10(`the park on #${number} is not the wait this validation was armed for (ask ${askId}, park ${park.id}), so it stands`);
    return;
  }
  const anchor = endingAnchor(standing, park.id);
  const verdict = handbackStands({ standing, checksScope: "none", anchor });
  if (!verdict.stands) {
    log10(`the park is left as it is: ${verdict.why}`);
    return;
  }
  const claim = claimAftermath(standing, anchor);
  const posted = commentFromViewWithId(view, holdReleasedRecord(claim.state === "answered" ? claim.ask : park.id));
  if (!posted.ok) {
    log10(`could not write the park off: ${posted.stderr || posted.stdout}`);
    return;
  }
  return posted.id ?? undefined;
}
function validationRequestOf(request, resolve) {
  const addressee = addresseeOf(resolve(request.addressee ?? ""));
  return {
    claim: { kind: "comment", id: request.ask },
    to: request.to,
    ...addressee === undefined ? {} : { addressee },
    ...request.onRed === undefined ? {} : { onRed: addresseeOf(resolve(request.onRed)) }
  };
}
function namesRedAgent(repo, number, headSha) {
  try {
    return waitingForChecks(readRequest(repo, number), headSha)?.onRed !== undefined;
  } catch (e) {
    log10(`could not read the thread for the request, so a failed CI run is not reused: ${e.message}`);
    return false;
  }
}

class ValidationFailed extends Error {
  detail;
  exitCode;
  constructor(why, detail, exitCode = 1) {
    super(why);
    this.detail = detail;
    this.exitCode = exitCode;
  }
}
function readRulesWaiting(repo, baseRef) {
  let rules = readBranchRules(repo, baseRef);
  for (const seconds of writeBackoffSeconds()) {
    if (rules.known || classifyDispatchRejection(rules.why) !== "transient")
      break;
    log10(`${rules.why}; reading them again in ${seconds}s`);
    Bun.sleepSync(seconds * 1000);
    rules = readBranchRules(repo, baseRef);
  }
  return rules;
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      repo: { type: "string" },
      number: { type: "string" },
      branch: { type: "string" },
      "def-dir": { type: "string" },
      "deliverable-report": { type: "string" },
      "cannot-check": { type: "string" },
      "update-report": { type: "string" },
      "update-exempt": { type: "string" },
      "update-unfetched": { type: "string" },
      "head-tree": { type: "string" },
      "definitions-report": { type: "string" },
      "machinery-result": { type: "string" },
      "definitions-result": { type: "string" },
      "asked-by-person": { type: "string" },
      ask: { type: "string" },
      "ci-run": { type: "string" },
      "timeout-seconds": { type: "string" }
    }
  });
  try {
    validate(values);
  } catch (error) {
    const failed = error instanceof ValidationFailed ? error : undefined;
    const why = failed ? failed.message : "the validation script stopped on an unexpected error";
    const cause = failed ? failed.detail : String(error.stack ?? error);
    log10(`::error::validation failed: ${why}: ${cause}`);
    const reported = reportValidationFailure({
      repo: values.repo ?? "",
      number: values.number ?? "",
      ask: (values.ask ?? "").trim(),
      why,
      cause
    });
    if (reported)
      writeStepOutput({ failure_reported: true });
    process.exit(failed?.exitCode ?? 1);
  }
}
function validate(values) {
  const repo = values.repo ?? "";
  const branch = values.branch ?? "";
  const defDir = values["def-dir"] ?? "";
  if (!repo || !branch || !defDir) {
    console.error("usage: validate-pull-request.ts --repo owner/name --number N --branch B " + "--def-dir DIR --deliverable-report FILE --cannot-check FILE --head-tree DIR " + "--update-report FILE --update-exempt FILE --update-unfetched FILE --definitions-report FILE");
    process.exit(1);
  }
  const workflow = getWorkflowName("ci", DEFAULT_CI_WORKFLOW);
  const resolver = agentResolver(defDir);
  const updateReportPath = values["update-report"] ?? "";
  if (!updateReportPath) {
    console.error("usage: validate-pull-request.ts ... --update-report FILE");
    process.exit(1);
  }
  if (!existsSync5(updateReportPath)) {
    log10(`cannot validate: no update overwrite report at ${updateReportPath}`);
    process.exit(1);
  }
  const machineryProblems = readFileSync9(updateReportPath, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (machineryProblems.length > 0) {
    log10(`the update overwrite check refused this pull request's machinery ` + `(${machineryProblems.length} problem(s)); CI will not be dispatched`);
  }
  const updateExemptPath = values["update-exempt"] ?? "";
  if (!updateExemptPath) {
    console.error("usage: validate-pull-request.ts ... --update-exempt FILE");
    process.exit(1);
  }
  if (!existsSync5(updateExemptPath)) {
    log10(`cannot validate: no update exemption at ${updateExemptPath}`);
    process.exit(1);
  }
  const updateExempt = readFileSync9(updateExemptPath, "utf8").trim();
  if (updateExempt !== "")
    log10(`the deliverable check does not apply: ${updateExempt}`);
  const updateUnfetchedPath = values["update-unfetched"] ?? "";
  if (!updateUnfetchedPath) {
    console.error("usage: validate-pull-request.ts ... --update-unfetched FILE");
    process.exit(1);
  }
  if (!existsSync5(updateUnfetchedPath)) {
    log10(`cannot validate: no update fetch report at ${updateUnfetchedPath}`);
    process.exit(1);
  }
  const updateUnfetched = readFileSync9(updateUnfetchedPath, "utf8").trim();
  const deliverableRan = machineryProblems.length === 0 && updateExempt === "" && updateUnfetched === "";
  let deliverableProblems = [];
  let cannotCheck = "";
  if (deliverableRan) {
    const reportPath = values["deliverable-report"] ?? "";
    if (!reportPath) {
      console.error("usage: validate-pull-request.ts ... --deliverable-report FILE");
      process.exit(1);
    }
    if (!existsSync5(reportPath)) {
      log10(`cannot validate: no deliverable report at ${reportPath}`);
      process.exit(1);
    }
    deliverableProblems = readFileSync9(reportPath, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (deliverableProblems.length > 0) {
      log10(`the deliverable is inconsistent (${deliverableProblems.length} problem(s)); CI will not be dispatched`);
    }
    const cannotCheckPath = values["cannot-check"] ?? "";
    if (!cannotCheckPath) {
      console.error("usage: validate-pull-request.ts ... --cannot-check FILE");
      process.exit(1);
    }
    if (!existsSync5(cannotCheckPath)) {
      log10(`cannot validate: no deliverable check report at ${cannotCheckPath}`);
      process.exit(1);
    }
    cannotCheck = readFileSync9(cannotCheckPath, "utf8").trim();
    if (cannotCheck !== "") {
      log10(`the deliverable could not be checked (${cannotCheck}); CI will not be dispatched`);
    }
  }
  const headTree = values["head-tree"] ?? "";
  if (!headTree || !existsSync5(headTree)) {
    log10(`cannot check for conflict markers: no pull request tree at ${headTree || "(nothing given)"}`);
    process.exit(1);
  }
  const conflictMarkers = findConflictMarkers(headTree);
  if (conflictMarkers.length > 0) {
    log10(`the pull request's tree carries conflict markers in ${conflictMarkers.length} file(s): ` + "the checks are reporting on a half-merged tree, not on the work");
  }
  const definitionsPath = values["definitions-report"] ?? "";
  if (!definitionsPath) {
    console.error("usage: validate-pull-request.ts ... --definitions-report FILE");
    process.exit(1);
  }
  if (!existsSync5(definitionsPath)) {
    log10(`cannot validate: no second-stage definitions report at ${definitionsPath}`);
    process.exit(1);
  }
  const definitionsProblems = readFileSync9(definitionsPath, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (definitionsProblems.length > 0) {
    log10(`the release's own check found the definitions inconsistent (${definitionsProblems.length} problem(s)); ` + "CI will not be dispatched");
    deliverableProblems.push(...definitionsProblems);
  }
  let unfinished = "";
  const stage = unfinishedStage(values["machinery-result"] ?? "", values["definitions-result"] ?? "");
  if ((updateUnfetched !== "" || stage !== undefined) && machineryProblems.length === 0 && deliverableProblems.length === 0) {
    const ownRun = Number(process.env.GITHUB_RUN_ID ?? "");
    if (updateUnfetched !== "") {
      unfinished = reportedStopWhy(updateUnfetched);
    } else if (stage !== undefined) {
      unfinished = ownStopWhy(stage.job, readRunJobs(repo, ownRun)) ?? `CI did not run: the \`${stage.job}\` job did not finish (${stage.result}), so the release's definitions were not judged`;
    }
    unfinished += `. [This validation](https://github.com/${repo}/actions/runs/${ownRun}) has the log`;
    log10(unfinished);
  }
  const prRead = readPullRequest(repo, Number(values.number), ["headRefOid", "baseRefName"]);
  if (!prRead.known)
    log10(prRead.why);
  const headSha = prRead.known ? prRead.value.headRefOid ?? "" : "";
  const baseRef = prRead.known ? prRead.value.baseRefName ?? "" : "";
  if (!headSha) {
    throw new ValidationFailed("the pull request's head commit could not be read", prRead.known ? "" : prRead.why);
  }
  const required = readRulesWaiting(repo, baseRef);
  if (!required.known)
    throw new ValidationFailed(`the branch rules for ${baseRef} could not be read`, required.why);
  const requiredContexts = required.contexts;
  log10(`required contexts on ${baseRef}: ${requiredContexts.join(", ") || "(none)"}`);
  if (!required.enforceable) {
    log10(`::notice::${required.why}. Atomaton enforces the CI result itself when merging.`);
  } else if (requiredContexts.length === 0) {
    log10(`::warning::${baseRef} requires no status checks, so CI results gate nothing here. ` + "Import .github/atomaton/rulesets/main.json if that was not intended.");
  }
  let instructionsChanged = false;
  if (updateExempt !== "") {
    const followUp = fileUpdateFollowUp({ repo, pullRequest: Number(values.number ?? 0), branch, headTree });
    instructionsChanged = followUp.instructionsChanged === true;
    if (!followUp.done) {
      const why = `the follow-up issue for what this update replaced could not be established: ${followUp.why}`;
      log10(`${why}`);
      if (machineryProblems.length === 0 && deliverableProblems.length === 0)
        cannotCheck = why;
    }
  }
  const ci = machineryProblems.length > 0 || deliverableProblems.length > 0 || cannotCheck !== "" || unfinished !== "" ? { conclusion: "", runId: 0, runStatus: "", runUrl: "", refused: "" } : runCiAndWait(repo, values.number ?? "", workflow, branch, headSha, Number(values["timeout-seconds"] ?? "") || checksWaitMinutes() * 60, isTrue(values["asked-by-person"]), (values.ask ?? "").trim(), Number((values["ci-run"] ?? "").trim()) || 0, namesRedAgent(repo, values.number ?? "", headSha));
  if (ci.parked) {
    log10(`waiting for CI on ${headSha.slice(0, 7)}; its last job starts the validation again`);
    writeStepOutput({ parked: true, next_agent: "", conclusion: "", hand_to_person: false, auto_merge: false });
    return;
  }
  const { conclusion, runId, runStatus, runUrl } = ci;
  if (runId > 0 && conclusion !== "" && conclusion !== "success") {
    const why = ciFetchStopWhy(readRunJobs(repo, runId), CHECK_JOB_NAME);
    if (why !== undefined) {
      const validation = `https://github.com/${repo}/actions/runs/${process.env.GITHUB_RUN_ID ?? ""}`;
      unfinished = `${why}. [The CI run](${runUrl}), [this validation](${validation})`;
      log10(unfinished);
    }
  }
  const runLabel = runStatusLabel(conclusion, runStatus);
  const askId = Number((values.ask ?? "").trim());
  let asked;
  try {
    asked = readRequest(repo, values.number ?? "");
  } catch (e) {
    log10(`could not read the thread for the request this verdict would advance: ${e.message}`);
  }
  let latest;
  try {
    latest = latestRequestOn(repo, values.number ?? "", resolver, true);
  } catch (e) {
    log10(`could not read the thread for whose turn a written command would be starting in: ${e.message}`);
  }
  const waiting = waitingForChecks(asked, headSha);
  const command = asked?.command === true && asked.state === "waiting" ? asked : undefined;
  const inBody = asked?.to !== "agent" && latest?.newestRequest?.claim.kind === "body" ? latest.newestRequest : undefined;
  const waitsElsewhere = asked?.state === "waiting" && asked.when.kind === "checks" && waiting === undefined;
  let stillTheHead = false;
  if (waitsElsewhere) {
    const head = readPullRequest(repo, Number(values.number), ["headRefOid"]);
    stillTheHead = head.known && head.value.headRefOid === headSha;
  }
  const stale = waiting === undefined && asked?.state === "waiting" && asked.when.kind === "checks" && asked.to === "agent" && stillTheHead ? { claim: { kind: "comment", id: asked.ask }, to: "agent", staleSha: asked.when.sha } : undefined;
  const current = requestToStart(waiting === undefined ? undefined : validationRequestOf(waiting, resolver), command !== undefined ? validationRequestOf(command, resolver) : inBody === undefined ? undefined : { claim: inBody.claim, to: "agent", addressee: inBody.agent }, latest?.hold ?? { kind: "unreadable" });
  const request = current ?? stale;
  const asRead = restandPullRequest(repo, Number(values.number), [
    "body",
    "author"
  ]);
  const bodyRead = asRead.read;
  const prBody = bodyRead.known ? bodyRead.value.body ?? "" : "";
  const diffUnread = !bodyRead.known || DEFINITION_DIFF_TAG.readProse(prBody) === "incomplete";
  const engineerAgent = addresseeOf(resolver(ORIGIN_AGENT_TAG.readProse(prBody) ?? ""));
  const decisionInput = {
    conclusion,
    ...request === undefined ? {} : { request },
    engineerAgent,
    deliverableProblems,
    machineryProblems,
    deliverableExempt: updateExempt,
    cannotCheck,
    unfinished,
    dispatchRefused: ci.refused,
    ciRunStatus: runStatus,
    updatePull: updateExempt !== "",
    repairAgent: diffUnread ? undefined : addresseeOf(resolver("engineer")),
    hold: latest?.hold ?? { kind: "unreadable" },
    repairCalled: updateExempt !== "" && alreadyCalled(repo, values.number ?? "", UPDATE_REPAIR_TAG),
    instructionsChanged,
    adoptCalled: instructionsChanged && alreadyCalled(repo, values.number ?? "", UPDATE_ADOPT_TAG)
  };
  const nothingJudged = unfinished !== "";
  const approved = (nothingJudged || conclusion !== "" && !isTrue(values["asked-by-person"])) && queuedApproval(repo, Number(values.number), baseRef, headSha) !== undefined;
  const queued = approved && !nothingJudged;
  if (approved && nothingJudged)
    leaveQueueUnfetched(asRead);
  let outcome = decideValidationOutcome(decisionInput);
  let adoptUnstartedWhy = !outcome.adoptUnstarted ? "" : diffUnread ? "the definitions' diff is not all on the pull request, or its body could not be read" : "there is no `engineer` definition";
  const starting = outcome.adopt ?? outcome.repair;
  if (starting !== undefined && !queued) {
    const asks = { adopt: outcome.adopt !== undefined, repair: outcome.repair !== undefined };
    const id = postUpdateRequest(repo, values.number ?? "", addresseeName(starting), asks, runId, outcome.summary);
    if (id === null) {
      if (asks.adopt)
        adoptUnstartedWhy = "the request could not be posted";
      outcome = decideValidationOutcome({ ...decisionInput, repairCalled: true, adoptCalled: true });
    } else {
      outcome = { ...outcome, next: { agent: starting, claim: { kind: "comment", id } } };
    }
  }
  if (adoptUnstartedWhy !== "" && !queued)
    reportAdoptUnstarted(repo, values.number ?? "", adoptUnstartedWhy);
  let autoMerge = false;
  if (contextsPassed(outcome.verdict) && !queued) {
    const eligibility = autoMergeEligibilityOn(repo, {
      body: prBody,
      authoredByBot: bodyRead.known && actorOfIsBot(bodyRead.value.author?.is_bot) === "machinery",
      headSha
    });
    autoMerge = eligibility.ok;
    if (!eligibility.ok)
      log10(eligibility.detail);
  }
  if (autoMerge || queued) {
    const { next: _dropped, ...unhanded } = outcome;
    outcome = unhanded;
  }
  const conclusionForContexts = contextsPassed(outcome.verdict) ? "success" : "failure";
  const mirrorRefusal = mirrorNames(requiredContexts).map((name) => writeCheckRun(repo, headSha, name, conclusionForContexts, conclusion)).find(Boolean);
  const queueNotStarted = queued && !dispatchMergeQueue(repo, baseRef, Number(values.number));
  const brief = queued ? queueNotStarted ? "CI did not pass on a queued head, and the merge queue could not be started." : "CI did not pass on a queued head. The merge queue decides what happens next." : outcome.handOver === undefined ? outcome.summary : failureBrief(outcome.handOver, threadStandingOn({ repo, number: values.number ?? "", nodeClosed: false }), Number.isInteger(askId) && askId > 0 ? { newest: askId, ask: askId } : {});
  let parkRecord;
  if (outcome.next === undefined && !queued && !(waitsElsewhere && !stillTheHead)) {
    const view = restandThreadStanding({ repo, number: values.number ?? "" });
    const { standing } = view;
    const answers = stale !== undefined && request === stale && standing.readable && standing.openClaim === undefined ? asked?.ask : undefined;
    const holding = standing.readable && standing.machineryHold !== undefined && standing.newestTurnEvent?.id === standing.machineryHold;
    if (holding || answers !== undefined) {
      const released = commentFromViewWithId(view, holdReleasedRecord(answers));
      if (!released.ok)
        log10(`could not give the turn back after the hold: ${released.stderr || released.stdout}`);
      parkRecord = released.id ?? undefined;
    } else if (conclusion !== "") {
      parkRecord = liftChecksPark(view, askId);
    }
  }
  if (conflictMarkers.length > 0) {
    if (scannedHeadIsStillTheHead(repo, values.number ?? "", headSha)) {
      reportConflictMarkers(repo, values.number ?? "", headSha, conflictMarkers, outcome.verdict !== "passed" ? runUrl : "", outcome.verdict !== "passed" ? runLabel : "");
    }
  } else if (outcome.verdict !== "passed") {
    let owner = "";
    if (owedToPerson(outcome, decisionInput.request) && brief === outcome.summary) {
      try {
        owner = resolveNotify(repo, Number(values.number));
      } catch (error) {
        log10(`WARN could not resolve who to notify, so the brief is posted without a mention: ${error.message}`);
      }
    }
    reportFailure(repo, values.number ?? "", headSha, nothingJudged ? "" : runUrl, brief, [...machineryProblems, ...deliverableProblems], runLabel, owner);
  } else if (request !== undefined && request === stale && outcome.next === undefined) {
    let owner = "";
    try {
      owner = resolveNotify(repo, Number(values.number));
    } catch (error) {
      log10(`WARN could not resolve who to notify: ${error.message}`);
    }
    reportFailure(repo, values.number ?? "", headSha, "", outcome.summary, [], "", owner);
  }
  if (outcome.next === undefined && isTrue(values["asked-by-person"]) && Number.isInteger(askId) && askId > 0) {
    const closing = autoMerge ? { kind: "auto-merge" } : { kind: "never-run", reason: outcome.summary };
    closeAsk({ repo, number: values.number ?? "", askId, closing, log: log10 });
  }
  if (queueNotStarted)
    leaveUnstartedQueueToPerson(repo, values.number ?? "");
  writeStepOutput({
    next_agent: outcome.next === undefined ? "" : addresseeName(outcome.next.agent),
    next_claim_kind: outcome.next?.claim.kind ?? "",
    next_claim_id: outcome.next?.claim.kind === "comment" ? String(outcome.next.claim.id) : "",
    conclusion,
    ci_run: runId > 0 ? String(runId) : "",
    verdict_passed: contextsPassed(outcome.verdict),
    hand_to_person: !autoMerge && !queued && (handsToPerson(outcome, decisionInput.request) || (parkRecord !== undefined || adoptUnstartedWhy !== "") && contextsPassed(outcome.verdict)),
    park_record: parkRecord ?? "",
    auto_merge: autoMerge,
    summary: outcome.summary,
    cannot_check: cannotCheck !== "" || unfinished !== "",
    parked: false
  });
  if (mirrorRefusal)
    throw new ValidationFailed("the required check could not be written", mirrorRefusal);
}
if (import.meta.main)
  main();
export {
  LATE_CONCLUSION_POLL_SECONDS,
  OWN_CI_POLL_SECONDS,
  findReusableCiRun,
  holdReleasedRecord,
  mirrorNames,
  pickDispatchedRun,
  ref
};
