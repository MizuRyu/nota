#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/request-stop.ts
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
function canBeReopened(target) {
  return target.known && !isMerged(target);
}
function recoveryAdvice(state, number, command) {
  if (state.known && !canBeReopened(state)) {
    return `#${number} is merged, and GitHub cannot reopen a merged pull request. ` + `Open an issue for the follow-up instead.`;
  }
  return `Reopen #${number}, then comment \`${command}\` on it.`;
}
function mentionList(logins) {
  return logins.length > 0 ? `${logins.map((l) => `@${l}`).join(" ")} ` : "";
}
function dispatchRefusedNotice(refused) {
  const { agent, number, context, state, notify, blocker } = refused;
  const toOpen = blocker?.toOpen ?? [];
  if (blocker !== undefined && (blocker.node !== number || blocker.reason === "stopped" || blocker.reason === "frozen" || toOpen.some((n) => n !== number))) {
    const what = blocker.reason === "stopped" ? "stopped with `!stop`" : blocker.reason === "frozen" ? "frozen" : blocker.reason === "merged" ? "merged" : "closed";
    return [
      `${mentionList(notify ? [notify] : [])}Atomaton: \`${agent}\` was not started on #${number}, because #${blocker.node} is ${what}.`,
      "",
      `What was about to happen: ${context}.`,
      "",
      "Nothing will retry this.",
      "",
      blocker.reason === "stopped" ? `Comment \`/${agent}\` on #${number} to ask again, which lifts the stop for #${number} and what is under it, ` + `or \`!resume\` on #${blocker.node}, which wakes #${blocker.node} only and opens or starts nothing under it.` : blocker.reason === "frozen" ? `Comment \`!unfreeze\` on #${blocker.node}, then \`/${agent}\` on #${number} to ask again.` : `Reopen ${(toOpen.length > 0 ? toOpen : [blocker.node]).map((n) => `#${n}`).join(", then ")} and comment \`/${agent}\` on #${number} to ask again, or file the work as a new issue.`
    ].join(`
`);
  }
  const why = !state.known ? `the state of #${number} could not be read (${state.why})` : `#${number} is closed`;
  return [
    `${mentionList(notify ? [notify] : [])}Atomaton: \`${agent}\` was not started on #${number}, because ${why}.`,
    "",
    `What was about to happen: ${context}.`,
    "",
    "Nothing will retry this.",
    "",
    !state.known ? `Start it by hand once #${number} can be read: comment \`/${agent}\` on it.` : recoveryAdvice(state, number, `/${agent}`)
  ].join(`
`);
}
function dispatchUnidentifiedNotice(unidentified) {
  const { agent, number, context, notify, why } = unidentified;
  return [
    `${mentionList(notify ? [notify] : [])}Atomaton: \`${agent}\` was not started on #${number}, because the request it was dispatched for could not be identified.`,
    "",
    `What was about to happen: ${context}.`,
    "",
    why + ".",
    "",
    `Nothing will retry this. Comment \`/${agent}\` on #${number} to start it.`
  ].join(`
`);
}
var TRANSIENT_REJECTION = /HTTP (?:429|5[0-9][0-9])(?![0-9])|rate limit|abuse detection|timeout|timed out|connection reset|unexpected EOF|TLS handshake|context deadline exceeded/i;
function classifyDispatchRejection(error) {
  return TRANSIENT_REJECTION.test(error) ? "transient" : "permanent";
}
var LOST_RESPONSE = /HTTP 5[0-9][0-9](?![0-9])|timeout|timed out|connection reset|unexpected EOF|TLS handshake|context deadline exceeded/i;
function dispatchOutcomeUnknown(rejection) {
  return LOST_RESPONSE.test(rejection);
}
function dispatchFailedNotice(failed) {
  const { agent, number, context, notify, rejection, attempts, standing, advice } = failed;
  const said = rejection.trim();
  const unknown = dispatchOutcomeUnknown(rejection);
  return [
    unknown ? `${mentionList(notify ? [notify] : [])}Atomaton: \`${agent}\` may have been started on #${number}: GitHub did not answer the dispatch call, so whether a run is on its way could not be told.` : `${mentionList(notify ? [notify] : [])}Atomaton: \`${agent}\` was not started on #${number}, because GitHub rejected the dispatch call.`,
    "",
    `What was about to happen: ${context}.`,
    "",
    ...attempts > 1 ? [
      unknown ? `It was tried ${attempts} times and no answer came back.` : `It was tried ${attempts} times without success. A rate limit or a 5xx is the kind of refusal that clears, and this one did not.`,
      ""
    ] : [],
    ...said === "" ? ["`gh` exited non-zero without printing a reason, so there is nothing to quote here."] : ["What `gh workflow run` answered, verbatim:", "", ...said.split(`
`).map((line) => `> ${line}`.trimEnd())],
    "",
    ...unknown ? standingLines(standing, agent) : [
      failed.advice ?? "Nothing will retry this. Start it by hand: comment `/" + agent + "` on this issue."
    ]
  ].join(`
`);
}
function standingLines(standing, agent) {
  if (standing === undefined || standing.kind === "unreadable") {
    return [
      "The thread could not be read, so whether a run is coming could not be told either: read it before asking again."
    ];
  }
  if (standing.kind === "claimed") {
    return [
      `A run has taken the turn since (\`atomaton:took=${standing.ask}\`, run ${standing.run}), so nothing here needs starting by hand.`
    ];
  }
  return [
    `Nothing on this issue shows a claim yet. A run that was started claims the turn within seconds, so read the thread before commenting \`/${agent}\` \u2014 a second request would be a second run.`
  ];
}
function dispatchUnconfirmedNotice(unconfirmed) {
  const { agent, number, context, nothingToRestart } = unconfirmed;
  const tail = nothingToRestart === undefined ? "This is usually transient, and it mentions nobody: the patrol starts a request that nothing takes up, and a person is told only if it does not get going. To start it sooner, comment `/" + agent + "` on this issue." : `${mentionPrefix(nothingToRestart.notify)}No request comment stands on this thread, so the patrol has nothing to restart and will not retry this. Comment \`/${agent}\` on this issue to start it.`;
  return [
    `Atomaton: \`${agent}\` was not started on #${number}, because the dispatch could not be confirmed.`,
    "",
    `What was about to happen: ${context}.`,
    "",
    "The comment that records a dispatch could not be posted or was not visible in the thread, so the machinery could not tell whether another run had already been asked for. Starting one anyway would leave a run nothing on this issue accounts for.",
    "",
    tail
  ].join(`
`);
}
function dispatchBusyNotice(refused) {
  const { agent, number, busy, why, notify } = refused;
  const reason = busy.length > 0 ? `work under it is still running: ${busy.map((n) => `#${n}`).join(", ")}` : `it could not tell whether work under it is still running (${why ?? "unknown"})`;
  return [
    `${mentionList(notify ? [notify] : [])}Atomaton: \`${agent}\` was not started on #${number}, because ${reason}.`,
    "",
    `Comment \`/${agent}\` on #${number} again once that work has finished, or comment \`!stop\` on #${number} ` + "to stop it first."
  ].join(`
`);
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
function commentOnWithId(repo, number, body) {
  return commentOnWithIdDetailed(repo, number, body).id;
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
var READ_BACK_DELAYS_MS = [500, 1000, 2000];
function commentOnVerified(repo, number, body) {
  const posted = commentOnWithIdDetailed(repo, number, body);
  const id = posted.id;
  if (id === null) {
    const why = posted.stderr.trim() || posted.stdout.trim();
    return {
      code: 1,
      stdout: "",
      stderr: `the comment on #${number} was not posted${why === "" ? "" : `: ${why}`}`,
      ok: false,
      id: null,
      readBack: "",
      readOk: false,
      readError: why
    };
  }
  const wanted = body.trim();
  let readBack = "";
  let readOk = false;
  let readError = "";
  for (let attempt = 0;; attempt += 1) {
    const read = ghRead("api", `repos/${repo}/issues/comments/${id}`, "--jq", ".body");
    readOk = read.code === 0;
    readBack = read.code === 0 ? read.stdout : "";
    readError = read.code === 0 ? "" : read.stderr.trim() || read.stdout.trim() || `exit ${read.code}`;
    if (read.code === 0 && readBack.trim() === wanted) {
      return { code: 0, stdout: id, stderr: "", ok: true, id, readBack, readOk: true, readError: "" };
    }
    const delay = READ_BACK_DELAYS_MS[attempt];
    if (delay === undefined)
      break;
    pause(delay);
  }
  return {
    code: 1,
    stdout: id,
    stderr: `the comment on #${number} did not read back as it was written`,
    ok: false,
    id,
    readBack,
    readOk,
    readError
  };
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
function deleteCommentFromView(view, commentId) {
  return deleteComment(view.repo, commentId);
}

// src/domain/work/agent-name.ts
var AGENT_NAME_PATTERN = "[a-z][a-z0-9-]*";
var AGENT_NAME_RE = new RegExp(`^${AGENT_NAME_PATTERN}$`);
function isAgentName(value) {
  return AGENT_NAME_RE.test(value);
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
var PATROL_REDISPATCHED = "redispatched";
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
var STOP_REQUEST_NOTICE = "Atomaton: stop requested.";
function stopRequestTagsOnly(from) {
  const copied = from === undefined ? [] : [STOP_FROM_TAG.write(from)];
  return withLLMContext("exclude", [STOP_TAG.write("requested"), ...copied, STOP_REQUEST_NOTICE].join(`
`));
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
function commitCiStranded(repo, sha, nowMs = Date.now()) {
  const read = ghRead("api", `repos/${repo}/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=50`);
  if (read.code !== 0)
    return false;
  let runs;
  try {
    runs = JSON.parse(read.stdout || "{}").workflow_runs;
  } catch {
    return false;
  }
  if (!Array.isArray(runs) || runs.length === 0)
    return false;
  return runs.every((raw) => {
    const run = typeof raw === "object" && raw !== null ? raw : {};
    if (typeof run.id !== "number" || typeof run.status !== "string")
      return false;
    const id = run.id;
    const facts = {
      status: run.status,
      conclusion: typeof run.conclusion === "string" ? run.conclusion : "",
      createdAt: typeof run.created_at === "string" ? run.created_at : ""
    };
    const verdict = judgeRun(facts, () => runHasJobs(repo, id), nowMs);
    return verdict.kind === "dead" && verdict.stranded;
  });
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
function liveRunIdsFor(listing, number, ownRunId) {
  if (!listing.read)
    return [];
  const ids = [];
  for (const run of listing.runs) {
    if (run.number === number && run.id !== undefined && run.id !== ownRunId && !ids.includes(run.id))
      ids.push(run.id);
  }
  return ids;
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
function unreportedAwaitedOn(repo, number) {
  return [...readWaits(repo, number).unreported];
}
function awaitedOpenOn(repo, number) {
  return stillOpen(repo, readWaits(repo, number).awaited);
}
function parkedAwaiting(repo, number, issue) {
  const { awaited, claimed } = readWaits(repo, number);
  return awaited.has(issue) && !claimed;
}
function heldFromAutoWake(repo, number, list = listComments) {
  return stillOpen(repo, readWaits(repo, number, list).awaited).length > 0;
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
function startedAtOf(repo, number, read = ghGraphqlRead) {
  const reading = { repo, read, histories: new Map, asked: new Set };
  readMissing(reading, [number]);
  return reading.histories.get(number)?.startedAt;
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
function issueLinksOnce() {
  const kept = new Map;
  return (repo, number) => {
    const key = `${repo}#${number}`;
    const links = kept.get(key) ?? issueLinks(repo, number);
    if (links.unavailable === undefined)
      kept.set(key, links);
    return links;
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
function resolveAgentIssueLauncher(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (raw === AGENT_ISSUE_OFF)
    return { agent: "" };
  if (isAgentName(raw))
    return { agent: raw };
  return {
    agent: "",
    problem: raw === "" ? `\`agents.on_agent_issue\` is unset, so no agent could be started; set it to an agent name or \`${AGENT_ISSUE_OFF}\`` : `\`agents.on_agent_issue\` is '${raw}', which is neither an agent name nor \`${AGENT_ISSUE_OFF}\``
  };
}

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
function getAgentIssueLauncher() {
  return resolveAgentIssueLauncher(loadConfig().agents?.on_agent_issue);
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
function newestEventEntry(entries, readers) {
  for (let i = entries.length - 1;i >= 0; i--) {
    const entry = entries[i];
    if (entry === undefined)
      break;
    if (eventOf(entry, readers) !== undefined)
      return entry;
  }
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
function askSuperseded(comments, readers, askId, agent, verdictPassed) {
  let answeredHere;
  let answeredBy = "";
  const answeredAsks = new Set;
  const claimedAsks = new Set;
  const asks = [];
  const carriers = new Set;
  for (const entry of comments) {
    if (entry.quoted)
      continue;
    if (dispatchedFor(entry, readers) === askId && readers.requestedAgent(entry.body) === agent)
      carriers.add(entry.id);
    if (isRequest(entry.body, readers)) {
      asks.push({ id: entry.id, marker: readers.isDispatchMarker(entry.body) });
    }
    const claim = readers.claim(entry.body);
    if (claim !== undefined)
      claimedAsks.add(claim.ask);
    const answer = readers.answeredAsk(entry.body);
    if (answer !== undefined && answer > 0) {
      answeredAsks.add(answer);
      if (answer === askId || carriers.has(answer)) {
        answeredHere = readers.ending(entry.body) || undefined;
        answeredBy = readers.endingAgent(entry.body);
      }
    }
  }
  const quoted = asks.find((ask) => ask.id === askId);
  if (quoted?.marker === true && !claimedAsks.has(askId))
    return "run-coming";
  if ([...carriers].some((id) => !claimedAsks.has(id) && !answeredAsks.has(id)))
    return "run-coming";
  if (answeredHere === "handed-off")
    return "handed-off";
  if (answeredHere === "waiting")
    return "waiting";
  if (answeredHere === "returned") {
    const own = answeredBy === "" || answeredBy === agent;
    if (own && verdictPassed !== false)
      return "own-verdict";
  }
  for (let index = asks.length - 1;index >= 0; index -= 1) {
    const ask = asks[index];
    if (ask.id <= askId)
      break;
    if (answeredAsks.has(ask.id))
      continue;
    if (claimedAsks.has(ask.id))
      return "newer-claimed-ask";
    return "newer-open-ask";
  }
  return;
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

// src/adapters/github/thread.ts
function claimOf(body) {
  if (ENDED_TAG.readProse(body) !== undefined)
    return;
  return TOOK_TAG.readProse(body);
}
function leftForPatrolBy(comments, runId) {
  return comments.some((comment) => !isQuotation(comment.body) && LEFT_FOR_PATROL_TAG.readProse(comment.body)?.run === runId);
}
function askLeftForPatrol(comments, ask) {
  const claim = comments.filter((comment) => !isQuotation(comment.body)).map((comment) => claimOf(comment.body)).findLast((found) => found?.ask === ask);
  return claim !== undefined && leftForPatrolBy(comments, claim.run);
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
function readComments(repo, number, excludeCommentId, list = listComments) {
  return shapedThread(listEntries(repo, number, excludeCommentId, list), readers);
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
function parkReading(shaped) {
  const neither = { parked: false, claimed: false, awaitingChecks: false };
  if (shaped.events[shaped.events.length - 1] !== "waiting")
    return neither;
  const comments = shaped.comments;
  let ending = comments.length - 1;
  for (;ending >= 0; ending -= 1) {
    const entry = comments[ending];
    if (entry.quoted)
      continue;
    if (parksTurn(entry.body))
      break;
  }
  const park = comments[ending];
  if (park === undefined)
    return neither;
  const awaitingChecks = ENDED_TAG.readProse(park.body)?.checksSha !== undefined;
  for (let index = ending + 1;index < comments.length; index += 1) {
    const entry = comments[index];
    if (entry.quoted)
      continue;
    if (readers.claim(entry.body) !== undefined)
      return { parked: false, claimed: true, awaitingChecks };
  }
  return { parked: true, claimed: false, awaitingChecks };
}
function openClaimOn(repo, number, list = listComments) {
  const shaped = readComments(repo, number, undefined, list);
  if (shaped.openClaim === undefined)
    return;
  const { parked, claimed } = parkReading(shaped);
  return { ...shaped.openClaim, parked, claimed };
}
function wasLaunchedByAgentOn(repo, number) {
  return readComments(repo, number).comments.some((comment) => readers.isDispatchMarker(comment.body) && DISPATCHED_BY_TAG.readProse(comment.body) !== undefined);
}
function requestOutstandingOn(repo, number, excludeCommentId) {
  const { waitingAsk, events } = readThread(repo, number, excludeCommentId).shaped;
  return waitingAsk !== undefined || events[events.length - 1] === "asked";
}
function checkDispatchMarker(repo, number, markerId, peersWith, servedAsk, deadThrough = 0) {
  const comments = listComments(repo, number);
  const marker = String(markerId);
  const markerVisible = comments.some((comment) => String(comment.id) === marker);
  const entries = comments.filter((comment) => String(comment.id) !== marker).map((comment) => ({ id: comment.id, createdAt: comment.created_at ?? "", ...shapeComment(comment) }));
  const peerIds = peersWith === undefined ? [] : standingPeers(entries, peersWith);
  const own = comments.find((comment) => String(comment.id) === marker);
  const agent = own === undefined ? "" : readers.requestedAgent(own.body ?? "");
  const carried = entries.find((entry) => entry.id > deadThrough && entry.id < Number(marker) && !entry.quoted && dispatchedFor(entry, readers) === servedAsk && servedAsk !== undefined && readers.requestedAgent(entry.body) === agent);
  const shaped = shapedThread(entries, readers);
  const waiting = entries.find((entry) => entry.id === shaped.waitingAsk && entry.id !== servedAsk);
  const newestEvent = newestEventEntry(shaped.comments, readers);
  return {
    markerVisible,
    ...waiting === undefined ? {} : { outstanding: { ask: waiting.id, agent: readers.requestedAgent(waiting.body), human: waiting.isHuman } },
    held: newestEvent !== undefined && readers.isMachineryHold(newestEvent.body),
    ...peerIds.length === 0 ? {} : { peer: peerOf(peerIds, marker) },
    ...carried === undefined ? {} : { carried: carried.id }
  };
}
function peerOf(peerIds, marker) {
  const oldest = Math.min(...peerIds);
  return { senior: Number(marker) < oldest, other: oldest };
}
function standingPeers(entries, peerMark) {
  const ids = [];
  for (let index = entries.length - 1;index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry.quoted)
      continue;
    if (readers.claim(entry.body) !== undefined)
      break;
    if (!peerMark(entry.body, entry.createdAt))
      break;
    ids.push(entry.id);
  }
  return ids.reverse();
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
function isAskSuperseded(repo, number, args) {
  const read = readAskState(repo, number, args.probeId);
  return {
    superseded: askSuperseded(read.comments, readers, args.askId, args.agent, args.verdictPassed),
    probeVisible: read.probeVisible
  };
}
function readThreadRequest(repo, number) {
  return requestRead(repo, number, readers);
}
function requestRead(repo, number, forAgent, writtenOnly = false) {
  const { body, entries, shaped } = readThread(repo, number);
  const { hold, released, comments } = healedThread(repo, number, entries, shaped);
  const newest = latestRequest(body, comments, forAgent, released, writtenOnly);
  return { newest, hold };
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
function viewOf(repo, number, read) {
  return { ...read, repo, number: String(number), fresh: true };
}
function restandDispatchMarker(...args) {
  return viewOf(args[0], args[1], checkDispatchMarker(...args));
}
function restandAskState(...args) {
  return viewOf(args[0], args[1], isAskSuperseded(...args));
}
function restandThreadRequest(repo, number) {
  return viewOf(repo, number, readThreadRequest(repo, number));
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
function stoppedLaunchDone(standing) {
  if (standing === undefined || standing.done !== undefined)
    return;
  return { id: standing.record.id, outcome: "stopped", reds: standing.record.reds };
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
function doneBody(done, text) {
  return withLLMContext("exclude", `${LAUNCH_GATE_DONE_TAG.write(done)}

${text}`);
}

// src/domain/delivery/auto-merge.ts
var PROVENANCE_CREATOR = "github-actions[bot]";

// src/adapters/github/ops/pull-request.ts
function closePullRequest(repo, number, comment) {
  return gh("pr", "close", String(number), "--repo", repo, ...comment === undefined ? [] : ["--comment", comment]);
}
function searchPullRequests(repo, search, limit, json) {
  return ghRead("pr", "list", "--repo", repo, "--state", "all", "--limit", String(limit), "--search", search, "--json", json);
}

// src/adapters/github/merge-queue-thread.ts
function queueThreadOf(comments) {
  const records = comments.filter((c) => c.user?.login === PROVENANCE_CREATOR).map((c) => QUEUE_TAG.read((c.body ?? "").split(`
`, 1)[0])).filter((r) => r !== undefined);
  const claimed = comments.map(shapeComment).filter((c) => !c.isHuman && !c.quoted && TOOK_TAG.readProse(c.body) !== undefined).map((c) => Math.floor(Date.parse(c.at ?? "") / 1000));
  if (claimed.some(Number.isNaN))
    throw new Error("a claim on the thread carries no time");
  return { records, turnTakenAt: claimed.length === 0 ? undefined : Math.max(...claimed) };
}

// src/adapters/github/node-snapshot.ts
function restandThread(repo, number) {
  return { repo, number: String(number), comments: listComments(repo, number), fresh: true };
}
function restandWear(repo, number) {
  return { repo, number: String(number), state: readTargetState(number, repo), fresh: true };
}
function restand(repo, number, options = {}) {
  return { ...standNode(readNodeSnapshot(repo, number, options), Date.now()), fresh: true };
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
var manyQuery = (numbers) => `
query NodeThreads($owner:String!, $name:String!) {
  repository(owner:$owner, name:$name) {
    ${numbers.map((number) => `n${number}: issueOrPullRequest(number:${number}) { ${nodeFields("first:100")} }`).join(`
    `)}
  }
}`;
var PER_QUERY = 20;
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
function readThreads(repo, numbers) {
  const [owner = "", name = ""] = repo.split("/");
  const found = new Map;
  if (numbers.length === 1) {
    try {
      found.set(numbers[0], readThread2(repo, numbers[0]));
    } catch (error) {
      found.set(numbers[0], { why: error.message });
    }
    return found;
  }
  for (let from = 0;from < numbers.length; from += PER_QUERY) {
    const chunk = numbers.slice(from, from + PER_QUERY);
    let nodes = {};
    let failed;
    try {
      const [page] = graphql(chunk.map((number) => `#${number}`).join(", "), manyQuery(chunk), { owner, name });
      nodes = page?.data?.repository ?? {};
    } catch (error) {
      failed = error.message;
    }
    for (const number of chunk) {
      try {
        const node = nodes[`n${number}`];
        if (!node)
          throw new Error(failed ?? `#${number} could not be read: no issue or pull request came back`);
        const { pageInfo } = node.comments;
        const rest = pageInfo?.hasNextPage ? threadPages(repo, number, pageInfo.endCursor ?? "") : [];
        found.set(number, nodeRead(number, node, [node, ...rest].flatMap((page) => page.comments.nodes)));
      } catch (error) {
        found.set(number, { why: error.message });
      }
    }
  }
  return found;
}
function standFound(repo, found, options = {}) {
  if ("why" in found)
    return standNode({ read: false, why: found.why }, Date.now());
  try {
    return standNode({ read: true, node: snapshotOf(repo, found, options) }, Date.now());
  } catch (error) {
    return standNode({ read: false, why: error.message }, Date.now());
  }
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
function rememberingRuns(repo, keep) {
  const finished = new Set;
  const live = new Set;
  return (runs) => {
    const unknown = runs.filter((run) => !finished.has(run));
    const known = unknown.find((run) => live.has(run));
    if (known !== undefined)
      return known;
    if (unknown.length === 0)
      return;
    const found = liveRun(repo, unknown);
    if (found === undefined)
      for (const run of unknown)
        finished.add(run);
    else if (keep === "every-answer")
      live.add(found);
    return found;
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

// src/adapters/github/agent-on-issue.ts
function agentNamedBy(entry, canWrite) {
  if (entry.quoted === true)
    return "";
  const reported = entry.isHuman ? undefined : AGENT_TAG.readProse(entry.body);
  if (reported !== undefined)
    return reported;
  const agent = parseCommentCommand(proseOnly(entry.body)).agent;
  if (agent !== "" && entry.isHuman && !canWrite(entry.authorLogin))
    return "";
  return agent;
}
function mostRecentAgent(comments, canWrite) {
  for (let i = comments.length - 1;i >= 0; i--) {
    const named = agentNamedBy(shapeComment(comments[i]), canWrite);
    if (named !== "")
      return named;
  }
  return "";
}
function mostRecentAgentOn(repo, number, list = listComments) {
  try {
    return mostRecentAgent(list(repo, number), (login) => authorCanWrite(repo, login));
  } catch {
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

// src/domain/work/handover.ts
function handoverOf(bodies, readers, ask) {
  if (ask <= 0)
    return { state: "unclaimed", ask: 0, run: 0 };
  let settled = { state: "unclaimed", ask, run: 0 };
  for (const body of bodies) {
    if (readers.quoted(body))
      continue;
    const claim = readers.claim(body);
    if (claim !== undefined && claim.ask === ask) {
      settled = { state: "claimed", ask, run: claim.run };
      continue;
    }
    const record = readers.handover(body);
    if (record !== undefined && record.ask === ask) {
      settled = { state: "wrapped-up", ask, run: record.run };
    }
  }
  return settled;
}
function handoverOfRun(bodies, readers, run) {
  if (run <= 0)
    return;
  let settled;
  for (const body of bodies) {
    if (readers.quoted(body))
      continue;
    const record = readers.handover(body);
    if (record !== undefined && record.run === run)
      settled = record;
  }
  return settled;
}
function wrapUpHandover(args) {
  const { ask, run, readers } = args;
  const asked = ask > 0 ? handoverOf(args.bodies, readers, ask) : undefined;
  const recorded = asked?.state === "wrapped-up" || handoverOfRun(args.bodies, readers, run) !== undefined;
  const answered = ask > 0 && args.bodies.some((body) => !readers.quoted(body) && readers.ended(body)?.answers === ask);
  if (recorded)
    return { write: false, why: "already-recorded" };
  if (asked?.state === "claimed")
    return { write: false, why: "taken" };
  if (answered)
    return { write: false, why: "answered" };
  if (!args.taker.read)
    return { write: false, why: "unreadable" };
  if (!args.taker.finished)
    return { write: false, why: "taker-still-live" };
  return { write: true, record: { state: "wrapped-up", ask, run } };
}
// src/adapters/github/node-lock.ts
function standingAskOn(repo, number, presence, excludeCommentId, runListing, list) {
  const comments = readAskState(repo, number, undefined, runListing, list).comments;
  const newestEvent = newestEventEntry(comments, readers);
  if (newestEvent !== undefined && readers.isMachineryHold(newestEvent.body))
    return;
  const ask = newestRequest2(comments, excludeCommentId);
  if (ask === undefined)
    return;
  const status = askStanding(comments, readers, ask.id);
  const bodies = comments.map((comment) => comment.body);
  return {
    ask: ask.id,
    agent: readers.requestedAgent(ask.body),
    human: ask.isHuman,
    at: ask.createdAt,
    claimed: status === "claimed",
    answered: comments.some((comment) => comment.quoted !== true && readers.answeredAsk(comment.body) === ask.id),
    settled: handoverOf(bodies, endingWalkReaders, ask.id).state === "wrapped-up",
    leftForPatrol: askLeftForPatrol(comments, ask.id),
    run: presence
  };
}
function newestRequest2(comments, excludeCommentId) {
  const excluded = String(excludeCommentId ?? "").trim();
  for (let index = comments.length - 1;index >= 0; index -= 1) {
    const entry = comments[index];
    if (excluded !== "" && String(entry.id) === excluded)
      continue;
    if (entry.quoted === true)
      continue;
    if (isRequest(entry.body, readers))
      return entry;
  }
  return;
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

// src/adapters/github/handover-record.ts
function handoverRecordBody(record, body) {
  return [LLM_CONTEXT_TAG.write("exclude"), HANDOVER_TAG.write(record), body].join(`
`);
}

// src/adapters/github/ops/issue.ts
function closeIssue(repo, number, options = {}) {
  const { reason, comment } = options;
  return gh("issue", "close", String(number), "--repo", repo, ...reason === undefined ? [] : ["--reason", reason], ...comment === undefined ? [] : ["--comment", comment]);
}

// src/adapters/github/ops/workflow-run.ts
function cancelRun(repo, runId) {
  return gh("run", "cancel", String(runId), "--repo", repo);
}

// src/adapters/github/node-writes.ts
function cancelRunFromView(view, run) {
  return cancelRun(view.repo, run);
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
function requesterLookup(repo, actor, read) {
  if (actor.trim() === "")
    return () => "";
  const found = new Map;
  return (node) => {
    const had = found.get(node);
    if (had !== undefined)
      return had;
    let requester = "";
    try {
      requester = resolveNotify(repo, node, undefined, read);
    } catch {
      requester = "";
    }
    found.set(node, requester);
    return requester;
  };
}

// src/adapters/github/unfinished.ts
var STOPPED = 0;
function standingUnfinishedMarker(repo, issue) {
  let needs;
  let markedAt = "";
  for (const { body = "", user, created_at = "" } of listComments(repo, issue)) {
    if (actorOfUserType(user?.type) === "person" || isQuotation(body))
      continue;
    if (UNFINISHED_LIFTED_TAG.readProse(body) !== undefined)
      needs = undefined;
    const marked = UNFINISHED_TAG.readProse(body);
    if (marked !== undefined)
      [needs, markedAt] = [marked, created_at];
  }
  if (needs === undefined)
    return;
  return markedAt !== "" && reopenedAfter(repo, issue, markedAt) ? undefined : needs;
}

// src/domain/work/stop-receipt.ts
function sameLogin(a, b) {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  return left !== "" && right !== "" && left === right;
}
function receiptRepeatsRunReport(subject) {
  return subject.aRunReports && sameLogin(subject.actor, subject.requester);
}

// src/domain/work/work-tree.ts
var MAX_DEPTH = 10;
function subtree(nodes, root) {
  const byParent = new Map;
  const byNumber = new Map;
  for (const node of nodes) {
    byNumber.set(node.number, node);
    if (node.parent === undefined)
      continue;
    const siblings = byParent.get(node.parent) ?? [];
    siblings.push(node);
    byParent.set(node.parent, siblings);
  }
  const start = byNumber.get(root);
  if (!start)
    return [];
  const found = [start];
  const seen = new Set([root]);
  let frontier = [root];
  for (let depth = 0;depth < MAX_DEPTH && frontier.length > 0; depth += 1) {
    const next = [];
    for (const parent of frontier) {
      for (const child of byParent.get(parent) ?? []) {
        if (seen.has(child.number))
          continue;
        seen.add(child.number);
        found.push(child);
        next.push(child.number);
      }
    }
    frontier = next;
  }
  return found;
}
function descendants(nodes, root) {
  return nodes.filter((node) => node.number !== root);
}
function stopReachedNotice(root) {
  return [
    `Atomaton: a stop on #${root} reached this work, so the run here has been asked to stop.`,
    "",
    "It stops after its current step, so it may take a minute, and it will report here when it has.",
    "",
    "Until a person asks again, nothing is started here automatically.",
    "",
    `To pick the work back up, reopen this if it is closed and comment a \`/<agent>\` here, or tell the agent on #${root} to launch it again.`
  ].join(`
`);
}

// src/adapters/github/work-tree.ts
function parseListed(stdout) {
  try {
    return JSON.parse(stdout || "[]");
  } catch {
    return null;
  }
}
function placeRoot(repo, number, found) {
  const isPr = found.isPullRequest;
  return {
    number,
    kind: isPr ? "pr" : "issue",
    state: found.open ? "open" : isPr ? pullRequestOutcome(found.merged) : issueOutcome(found.stateReason),
    parent: isPr ? PARENT_ISSUE_TAG.readProse(found.body) : undefined
  };
}
function readChildren(repo, parent) {
  const nodes = [];
  const problems = [];
  const prs = searchPullRequests(repo, `${PARENT_ISSUE_TAG.search(parent)} in:body`, 200, "number,body,state,labels");
  if (prs.code !== 0)
    problems.push(`could not list the pull requests for #${parent}`);
  const listedPrs = parseListed(prs.stdout);
  if (listedPrs === null)
    problems.push(`the pull request listing for #${parent} was not readable`);
  for (const found of listedPrs ?? []) {
    if (PARENT_ISSUE_TAG.readProse(found.body ?? "") !== parent)
      continue;
    nodes.push({
      number: found.number,
      kind: "pr",
      state: saysOpen(found.state) ? "open" : pullRequestOutcome(found.state === "MERGED"),
      parent
    });
  }
  const links = issueLinks(repo, parent);
  if (links.unavailable) {
    problems.push(`could not read GitHub's own links for #${parent}: ${links.unavailable}`);
  }
  const already = new Set(nodes.map((node) => node.number));
  for (const child of links.children) {
    if (already.has(child.number))
      continue;
    already.add(child.number);
    nodes.push({
      number: child.number,
      kind: "issue",
      state: child.state,
      parent,
      startedAt: child.startedAt
    });
  }
  for (const linked of links.pullRequests) {
    if (already.has(linked.number))
      continue;
    already.add(linked.number);
    nodes.push({ number: linked.number, kind: "pr", state: linked.state, parent });
  }
  return { nodes, links, problems };
}
function readWorkTree(repo, root, liveRun = rememberingRuns(repo, "every-answer")) {
  const rootRead = readThreads(repo, [root]).get(root);
  if ("why" in rootRead)
    return { nodes: [], problems: [`could not read the thread on #${root}: ${rootRead.why}`] };
  const node = placeRoot(repo, root, rootRead);
  const nodes = [node];
  const links = new Map;
  const problems = [];
  if (node.kind === "issue") {
    try {
      node.startedAt = startedAtOf(repo, root);
    } catch (e) {
      problems.push(`could not read when work started on #${root}: ${e.message}`);
    }
  }
  const seen = new Set([root]);
  let frontier = [root];
  for (let depth = 0;depth < MAX_DEPTH && frontier.length > 0; depth += 1) {
    const next = [];
    for (const parent of frontier) {
      const found = readChildren(repo, parent);
      problems.push(...found.problems);
      links.set(parent, found.links);
      for (const child of found.nodes) {
        if (seen.has(child.number))
          continue;
        seen.add(child.number);
        nodes.push(child);
        if (child.kind === "issue")
          next.push(child.number);
      }
    }
    frontier = next;
  }
  const threads = readThreads(repo, nodes.map((placed) => placed.number).filter((number) => number !== root));
  threads.set(root, rootRead);
  const judged = [];
  for (const placed of nodes) {
    const found = threads.get(placed.number);
    const standing = standFound(repo, found, { liveRun, links: links.get(placed.number) });
    if (standing.kind === "unreadable") {
      problems.push(`could not read whose turn #${placed.number} is: ${standing.why}`);
      continue;
    }
    judged.push({ ...placed, running: standing.turn.holder === "machine" });
  }
  return { nodes: judged, problems };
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
function logDispatch(target, agent, extra = {}) {
  const { elsewhere, ...rest } = extra;
  logOp(elsewhere === true ? "dispatch-elsewhere" : "dispatch", { target, agent, ...rest });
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

// src/adapters/runner/run-node.ts
function nodeNumber() {
  const parsed = Number((process.env.NUMBER ?? "").trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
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
function restandStartChain(repo, number) {
  return { repo, number: String(number), chain: readStartChain(repo, number), fresh: true };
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

// src/adapters/github/sub-issue-report.ts
var REPORT_FOLD_OPEN = "<details><summary>Report</summary>";
var REPORT_OPENING = `${LLM_CONTEXT_TAG.write("include")}
${REPORT_FOLD_OPEN}

**Sub-issue #`;
var UNFINISHED_OPENING = `${LLM_CONTEXT_TAG.write("include")}
${REPORT_FOLD_OPEN}

**Unfinished sub-issue #`;
function reportedChildren(repo, parent) {
  const reported = new Set;
  for (const comment of listComments(repo, parent)) {
    if (actorOfUserType(comment.user?.type) === "person")
      continue;
    const child = reportedChildOf(comment.body ?? "");
    if (child !== undefined)
      reported.add(child);
  }
  return reported;
}
function reportedChildOf(body) {
  const text = body.trimStart();
  if (!text.startsWith(REPORT_OPENING))
    return;
  const digits = /^(\d+)\*\*/.exec(text.slice(REPORT_OPENING.length));
  return digits === null ? undefined : Number(digits[1]);
}

// src/adapters/github/sibling-check.ts
function heldLaunchTasks(repo, parent) {
  const standing = gateStanding(gateEntries(listComments(repo, parent)));
  if (standing === undefined || standing.done !== undefined)
    return [];
  return commitCiStranded(repo, standing.record.sha) ? [] : standing.record.tasks.map((task) => task.issue);
}
function startedOpenChildren(repo, children) {
  return children.filter((child) => child.state === "open" && wasLaunchedByAgentOn(repo, child.number)).map((child) => child.number);
}
function workingChildren(repo, parent, readLinks = issueLinks) {
  const links = readLinks(repo, parent);
  if (links.unavailable)
    throw new Error(`could not read the sub-issues of #${parent}: ${links.unavailable}`);
  const started = startedOpenChildren(repo, links.children);
  if (started.length === 0)
    return [];
  const reported = reportedChildren(repo, parent);
  return started.filter((child) => !reported.has(child) && !(mergedPullRequestOf(repo, child) && !goingOnAfterMerge(repo, child)));
}
function runsOn(repo, node) {
  const claim = openClaimOn(repo, node);
  return claim !== undefined && !claim.parked;
}
function goingOnAfterMerge(repo, child) {
  return runsOn(repo, child) || requestOutstandingOn(repo, child) || issueLinks(repo, child).pullRequests.some((pr) => pr.state === "open") || workingChildren(repo, child).length > 0;
}
function mergedPullRequestOf(repo, child) {
  const links = issueLinks(repo, child);
  if (links.unavailable !== undefined)
    return false;
  return links.pullRequests.some((pr) => pr.state === "done");
}

// src/domain/work/start-blocker.ts
function startBlocker(chain, since) {
  const read = chain.map((node) => node.read ? node : { number: node.number });
  const hold = treeHold(read, since);
  if (hold.kind === "frozen")
    return { kind: "blocked", node: hold.node, reason: "frozen" };
  let unreadable;
  for (const node of chain) {
    if (node.read && node.state === "closed") {
      const toOpen = chain.flatMap((other) => other.read && other.state === "closed" ? [other.number] : []).reverse();
      return { kind: "blocked", node: node.number, reason: "closed", toOpen };
    }
    if (node.read && node.state === "merged")
      return { kind: "blocked", node: node.number, reason: "merged" };
    if (hold.kind !== "none" && hold.node === node.number)
      return { kind: "blocked", node: node.number, reason: hold.kind };
    if (!node.read)
      unreadable ??= { kind: "unreadable", node: node.number, of: node.of, why: node.why };
  }
  return unreadable ?? { kind: "clear" };
}

// src/adapters/github/busy-descendants.ts
function busyDescendants(repo, root, ownRunId = askingRunId(), readLinks = issueLinks) {
  try {
    let listing;
    const runs = () => listing ??= listLiveRuns(repo);
    const busy = new Set;
    const seen = new Set([root]);
    const queue = [{ number: root, open: true }];
    const known = new Map;
    const linksOf = (number) => {
      const links = known.get(number) ?? readLinks(repo, number);
      known.set(number, links);
      return links;
    };
    const remembered = rememberingRuns(repo, "finished");
    const liveRun = (claimed) => remembered(claimed.filter((run) => run !== ownRunId));
    for (let at = 0;at < queue.length; at += 1) {
      const node = queue[at];
      const links = linksOf(node.number);
      if (links.unavailable !== undefined)
        throw new Error(`the links of #${node.number}: ${links.unavailable}`);
      if (node.open)
        for (const task of heldLaunchTasks(repo, node.number))
          busy.add(task);
      for (const pr of links.pullRequests) {
        if (pr.state !== "open" || seen.has(pr.number))
          continue;
        seen.add(pr.number);
        if (working(repo, pr.number, ownRunId, runs, { liveRun }))
          busy.add(pr.number);
      }
      const reported = links.children.some((child) => child.state === "open") ? reportedChildren(repo, node.number) : new Set;
      for (const child of links.children) {
        if (seen.has(child.number))
          continue;
        seen.add(child.number);
        queue.push({ number: child.number, open: child.state === "open" });
        if (child.state !== "open" || reported.has(child.number))
          continue;
        if (working(repo, child.number, ownRunId, runs, { liveRun, links: linksOf(child.number) }))
          busy.add(child.number);
      }
    }
    return busy.size === 0 ? { kind: "idle" } : { kind: "busy", numbers: [...busy].sort((a, b) => a - b) };
  } catch (error) {
    return { kind: "unreadable", why: error.message };
  }
}
function working(repo, number, ownRunId, runs, options) {
  const read = readNodeSnapshot(repo, number, options);
  const judged = standNode(read, Date.now());
  if (!read.read || judged.kind === "unreadable") {
    throw new Error(`#${number}: ${judged.kind === "unreadable" ? judged.why : "it could not be read"}`);
  }
  const { turn } = judged;
  if (turn.holder === "machine" && turn.on === "run")
    return true;
  const parked = read.node.heldLaunch !== undefined || handedBelow(read.node.comments) >= 0;
  if (parked && requestOf(read.node.comments)?.state !== "waiting")
    return false;
  const thread = readThreadStanding({
    readers,
    thread: () => threadOrUnreadable(repo, number, () => read.found.thread),
    hold: holdSource(repo, number)
  });
  if (!thread.readable)
    throw new Error(`the thread of #${number} could not be read`);
  if (thread.newestTurnEvent === undefined) {
    const presence = liveRunForNode(repo, number, ownRunId, runs());
    if (!presence.read)
      throw new Error(`the runs of #${number}: ${presence.why}`);
    if (presence.live)
      return true;
  }
  if (thread.machineryHold !== undefined && thread.machineryHold === thread.newestTurnEvent?.id) {
    const validation = liveValidationRun(repo, number, ownRunId);
    if (!validation.read)
      throw new Error(`the validation of #${number}: ${validation.why}`);
    return validation.live;
  }
  return turn.holder === "machine" && thread.standingStop === undefined;
}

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

// src/adapters/actions/dispatch.ts
function runnerWorkflow() {
  return dispatchableWorkflow(process.env.ATOMATON_DISPATCH_WORKFLOW || RUNNER_WORKFLOW);
}
function repoOf(d) {
  return d.repo ?? resolveRepoSlug() ?? "{owner}/{repo}";
}
function refusalEndingLines(d) {
  if (d.refusalEnding === undefined)
    return [];
  return [
    LLM_CONTEXT_TAG.write("exclude"),
    ENDED_TAG.write({ verb: "refused", answers: d.refusalEnding.answers, run: d.refusalEnding.run })
  ];
}
function refuseClosedTarget(d, seen, state, blocker, commandedByPerson) {
  if (!state.known)
    d.onUnreadable?.(state.why);
  const outcome = state.known ? "refused-closed" : "refused-unreadable";
  const what = state.known ? "not open" : "state not readable";
  const log = d.log ?? ((message) => console.error(message));
  if (!state.known && d.directive !== undefined && d.markerCommentId !== undefined) {
    const notice = dispatchRefusedNotice({
      agent: d.agent,
      number: Number(d.number),
      context: d.context,
      state,
      notify: d.notify ?? ""
    });
    rewriteRefusedDirective(seen, d, d.markerCommentId, d.directive, notice);
    log(`${d.context}: refused to dispatch onto #${d.number} (${describeBlock(blocker, state)})`);
    return outcome;
  }
  if (!commandedByPerson && d.refusalEnding === undefined) {
    log(`${d.context}: refused to dispatch onto #${d.number} (${describeBlock(blocker, state)}); no notice posted`);
    closeAskOf(d, {
      kind: "never-run",
      reason: state.known ? "Nothing is started while the issue, or an issue above it, is closed or stopped, so this command was never going to run." : "The state of the issue could not be read, so this command was not run. Ask again to run it."
    });
    return outcome;
  }
  if (state.known && state.kind === "pr" && (blocker === undefined || blocker.node === Number(d.number))) {
    log(`${d.context}: refused to dispatch onto #${d.number} (pull request, not open); no notice posted`);
  } else {
    const body = [
      ...refusalEndingLines(d),
      dispatchRefusedNotice({
        agent: d.agent,
        number: Number(d.number),
        context: d.context,
        state,
        ...blocker === undefined ? {} : { blocker },
        notify: d.notify ?? ""
      })
    ].join(`
`);
    const { code, stdout, stderr } = postRefusal(seen, d, body);
    if (code !== 0) {
      log(`${d.context}: refused to dispatch onto #${d.number} (${what}), and could not post the notice: ${stderr || stdout}`);
    } else {
      log(`${d.context}: refused to dispatch onto #${d.number} (${what}); notice posted`);
    }
  }
  closeAskOf(d, {
    kind: "never-run",
    reason: state.known ? "Nothing is started on a closed issue or pull request, so this command was never going to run." : "The state of the issue or pull request could not be read, so this command was not run. Ask again to run it."
  });
  return outcome;
}
function describeBlock(blocker, state) {
  if (blocker !== undefined)
    return `#${blocker.node} is ${blocker.reason}`;
  return state.known ? "not open" : `state not readable: ${state.why}`;
}
function postRefusal(seen, d, body) {
  return commentOnDetailed(d.repo, seen.number, body);
}
function rewriteRefusedDirective(seen, d, markerId, directive, notice) {
  const log = d.log ?? ((message) => console.error(message));
  const body = withLLMContext("include", `${notice}

---

The request that was not run:

${withoutTags(directive)}`);
  const patched = updateCommentFromView(seen, markerId, body);
  if (patched.code !== 0)
    log(`${d.context}: could not rewrite the request on #${d.number}: ${patched.stderr || patched.stdout}`);
}
function refuseBusyTarget(d, seen, under, commandedByPerson) {
  const log = d.log ?? ((message) => console.error(message));
  const busy = under.kind === "busy" ? under.numbers : [];
  const why = under.kind === "busy" ? `#${busy.join(", #")} still running` : under.why;
  log(`${d.context}: refused to dispatch onto #${d.number} (${why})`);
  const notice = dispatchBusyNotice({
    agent: d.agent,
    number: Number(d.number),
    busy,
    ...under.kind === "unreadable" ? { why: under.why } : {},
    notify: d.notify ?? ""
  });
  if (d.directive !== undefined && d.markerCommentId !== undefined) {
    rewriteRefusedDirective(seen, d, d.markerCommentId, d.directive, notice);
  } else if (commandedByPerson || d.refusalEnding !== undefined) {
    const body = [...refusalEndingLines(d), notice].join(`
`);
    const posted = postRefusal(seen, d, body);
    if (posted.code !== 0)
      log(`${d.context}: could not post the notice on #${d.number}: ${posted.stderr || posted.stdout}`);
  }
  const askId = askIdOf(d) ?? d.fulfils;
  if (askId !== undefined) {
    closeAsk({
      ...d.repo === undefined ? {} : { repo: d.repo },
      number: d.number,
      askId,
      closing: {
        kind: "never-run",
        reason: "Nothing is started on an issue while work under it is running, so this command was not run."
      },
      log
    });
  }
  return "refused-busy";
}
function personCommandAt(d) {
  if (d.commandedAt !== undefined)
    return d.commandedAt;
  const id = askIdOf(d) ?? d.fulfils;
  if (id === undefined)
    return;
  try {
    const found = listComments(repoOf(d), d.number).find((comment) => comment.id === id);
    if (found === undefined || actorOfUserType(found.user?.type) !== "person")
      return;
    return Date.parse(found.created_at ?? "");
  } catch {
    return;
  }
}
function defers(d, cause) {
  return (d.refusalEnding !== undefined || d.onDeferred !== undefined) && classifyDispatchRejection(cause) === "transient";
}
function deferDispatch(d, cause) {
  const log = d.log ?? ((message) => console.error(message));
  logOp("dispatch-deferred", { target: d.type, agent: d.agent, number: Number(d.number), cause });
  log(`${d.context}: GitHub refused for a reason that can pass (${cause}), so ${d.agent} on #${d.number} is left for the patrol`);
  d.onDeferred?.(cause);
  return "deferred";
}
function askIdOf(d) {
  const raw = d.claim === undefined ? d.ask : d.claim.kind === "comment" ? d.claim.id : undefined;
  const askId = Number(raw);
  return Number.isInteger(askId) && askId > 0 ? askId : undefined;
}
function closeAskOf(d, closing) {
  const askId = askIdOf(d);
  if (askId === undefined)
    return;
  closeAsk({
    ...d.repo === undefined ? {} : { repo: d.repo },
    number: d.number,
    askId,
    closing,
    log: d.log ?? ((message) => console.error(message))
  });
}
function servedBy(d) {
  if (d.claim !== undefined)
    return d.claim.kind === "comment" ? { kind: "comment", id: d.claim.id } : { kind: "body" };
  if (d.fulfils !== undefined)
    return { kind: "comment", id: d.fulfils };
  return d.fulfilsBody === true ? { kind: "body" } : undefined;
}
function postDispatchMarker(seen, d) {
  const log = d.log ?? ((message) => console.error(message));
  const served = servedBy(d);
  const startedBy = (d.dispatchedBy ?? "").trim();
  const body = withLLMContext("exclude", [
    ...d.restart === undefined ? [] : [`/${d.agent}`],
    DISPATCH_TAG.write(d.agent),
    ...d.commandedAt === undefined ? [] : [PERSON_ASKED_TAG.write(d.commandedAt)],
    ...d.restart === undefined ? [] : [PATROL_TAG.write(PATROL_REDISPATCHED)],
    ...startedBy === "" ? [] : [DISPATCHED_BY_TAG.write(startedBy)],
    ...served === undefined ? [] : [DISPATCHES_TAG.write(served)],
    d.restart === undefined ? `Atomaton: \`${d.agent}\` starting on this ${d.type === "pr" ? "pull request" : "issue"}.` : `Atomaton: nothing was going to start \`${d.agent}\` from [the request above](#issuecomment-${d.restart.ask}), ` + `so the patrol started it (attempt ${d.restart.attempt} of ${d.restart.limit}).`
  ].join(`
`));
  const { code, stdout, stderr } = commentFromViewWithId(seen, body);
  if (code !== 0) {
    const cause = (stderr || stdout).trim();
    log(`${d.context}: could not post the dispatch marker on #${d.number}: ${cause}`);
    return { ok: false, cause };
  }
  return { ok: true, id: stdout.trim() };
}
function othersLive(repo) {
  const live = rememberingRuns(repo, "finished");
  const own = askingRunId();
  return (runs) => live(runs.filter((run) => run !== own));
}
function takeDownDeadCommand(d, ask) {
  closeAsk({
    ...d.repo === undefined ? {} : { repo: d.repo },
    number: d.number,
    askId: ask,
    closing: {
      kind: "never-run",
      reason: "No run exists for this request: it was never taken up, so nothing is coming to execute it."
    },
    log: d.log ?? ((message) => console.error(message))
  });
}
function refuseOutstandingRequest(d, markerId, ownMarker, started) {
  const log = d.log ?? ((message) => console.error(message));
  const repoPath = repoOf(d);
  const takeBackMarker = () => {
    if (markerId === undefined)
      return;
    deleteComment(repoPath, markerId);
  };
  const removeMarker = (seen) => {
    if (markerId !== undefined)
      deleteCommentFromView(seen, markerId);
  };
  if (markerId === undefined) {
    const ownAsk = d.ask === undefined ? "" : String(d.ask).trim();
    if (ownAsk === "") {
      return refuseUnconfirmed(d, `the dispatch marker on #${d.number} could not be posted, so nothing on the thread would record this dispatch`);
    }
    return started;
  }
  const delays = [1000, 2000, 4000];
  let check;
  for (let attempt = 0;attempt <= delays.length; attempt++) {
    try {
      check = restandDispatchMarker(repoPath, d.number, markerId, d.peerMark, d.fulfils, d.restart?.judgedThrough);
    } catch (e) {
      takeBackMarker();
      log(`${d.context}: could not read the thread on #${d.number}, so ${d.agent} was not started: ${e}`);
      return "refused-outstanding";
    }
    if (check.markerVisible)
      break;
    const delay = delays[attempt];
    if (delay === undefined)
      break;
    log(`${d.context}: the dispatch marker on #${d.number} is not visible yet; waiting ${delay}ms and reading again`);
    pause(delay);
  }
  if (check === undefined || !check.markerVisible) {
    if (ownMarker) {
      const reposted = postDispatchMarker(check ?? started, d);
      if (reposted.ok) {
        try {
          const again = restandDispatchMarker(repoPath, d.number, reposted.id, undefined, d.fulfils, d.restart?.judgedThrough);
          if (again.markerVisible) {
            removeMarker(again);
            if (again.carried === undefined || String(again.carried) === markerId)
              return again;
            deleteCommentFromView(again, reposted.id);
            log(`${d.context}: the marker #${again.carried} already dispatched ${d.agent} for this request, so it was not started again`);
            return "refused-peer";
          }
        } catch (e) {
          log(`${d.context}: could not read the thread on #${d.number} after reposting the marker: ${e}`);
        }
        deleteComment(repoPath, reposted.id);
      }
    }
    takeBackMarker();
    return refuseUnconfirmed(d, `the dispatch marker on #${d.number} never became visible, so the ordering check could not be trusted`);
  }
  if (check.carried !== undefined) {
    removeMarker(check);
    log(`${d.context}: the marker #${check.carried} already dispatched ${d.agent} for this request, ` + "so it was not started again and this dispatch's marker was removed");
    return "refused-peer";
  }
  if (check.peer !== undefined) {
    if (check.peer.senior) {
      log(`${d.context}: the peer marker #${check.peer.other} standing on #${d.number} was written after this ` + `dispatch's own, so it is the same completion being aggregated twice and this one \u2014 the older \u2014 goes ahead`);
      return check;
    }
    removeMarker(check);
    log(`${d.context}: the peer marker #${check.peer.other} standing on #${d.number} was written first, so it is ` + `the one carrying this completion; ${d.agent} was not started and this dispatch's marker was removed`);
    return "refused-peer";
  }
  const { outstanding } = check;
  if (outstanding === undefined)
    return check;
  if (!check.held) {
    const standing = restand(repoPath, Number(d.number), {
      without: Number(markerId),
      liveRun: othersLive(repoPath)
    });
    if (standing.kind === "unreadable") {
      takeBackMarker();
      log(`${d.context}: could not read the request standing on #${d.number}, so ${d.agent} was not started: ${standing.why}`);
      return "refused-outstanding";
    }
    if (standing.turn.holder === "person") {
      if (outstanding.human && outstanding.agent === d.agent) {
        log(`${d.context}: the request #${outstanding.ask} standing on #${d.number} asks for ${d.agent}, ` + `which is the run this dispatch is starting, so it is left on the thread and ${d.agent} was started`);
        return check;
      }
      takeDownDeadCommand(d, outstanding.ask);
      log(`${d.context}: the request #${outstanding.ask} standing on #${d.number} has no run coming for it, ` + `so it does not hold the node and ${d.agent} was started`);
      return check;
    }
  }
  removeMarker(check);
  log(`${d.context}: #${d.number} already has an agent asked for on it, so ${d.agent} was not started; ` + "the dispatch marker was removed");
  return "refused-outstanding";
}
function refuseUnconfirmed(d, why) {
  const log = d.log ?? ((message) => console.error(message));
  log(`${d.context}: ${why}; ${d.agent} was not started`);
  const body = [
    ...refusalEndingLines(d),
    dispatchUnconfirmedNotice({
      agent: d.agent,
      number: Number(d.number),
      context: d.context,
      ...d.fulfils === undefined ? { nothingToRestart: { notify: d.notify ?? "" } } : {}
    })
  ].join(`
`);
  const { code, stdout, stderr } = commentOnDetailed(d.repo, d.number, body);
  if (code !== 0) {
    log(`${d.context}: could not post the unconfirmed notice on #${d.number}: ${stderr || stdout}`);
  }
  return "unconfirmed";
}
function verifyClaim(d, claim) {
  return claim.kind === "comment" ? verifyCommentClaim(d, claim.id) : verifyBodyClaim(d, claim);
}
function verifyCommentClaim(d, askId) {
  const log = d.log ?? ((message) => console.error(message));
  const repoPath = repoOf(d);
  const delays = [1000, 2000, 4000];
  let read;
  for (let attempt = 0;attempt <= delays.length; attempt++) {
    try {
      read = restandAskState(repoPath, d.number, {
        askId,
        agent: d.agent,
        verdictPassed: d.verdictPassed,
        probeId: d.freshnessProbeId
      });
    } catch (e) {
      log(`${d.context}: could not read the thread on #${d.number}, so ${d.agent} was not started: ${e}`);
      return "superseded";
    }
    if (d.freshnessProbeId === undefined || read.probeVisible)
      break;
    const delay = delays[attempt];
    if (delay === undefined)
      break;
    log(`${d.context}: the comment this dispatch answers on #${d.number} is not visible yet; ` + `waiting ${delay}ms and reading again`);
    pause(delay);
  }
  if (read === undefined || d.freshnessProbeId !== undefined && !read.probeVisible) {
    log(`${d.context}: whether #${d.number} still waits for ${d.agent} could not be established ` + "(the thread would not confirm it had caught up), so nothing was started");
    return "superseded";
  }
  const why = read.superseded;
  if (why === undefined)
    return read;
  log(`${d.context}: the ask this dispatch answers on #${d.number} is no longer waiting ` + `(${why}), so ${d.agent} was not started`);
  if (why === "newer-open-ask")
    closeAskOf(d, { kind: "replaced" });
  return "superseded";
}
function verifyBodyClaim(d, claim) {
  const log = d.log ?? ((message) => console.error(message));
  const repo = repoOf(d);
  let read;
  try {
    read = restandThreadRequest(repo, d.number);
  } catch (e) {
    return refuseUnidentified(d, undefined, `the thread on #${d.number} could not be read, so whether its body still asks for \`${claim.agent}\` could not be established (${e.message})`);
  }
  const newest = read.newest;
  if (newest !== undefined && newest.claim.kind === "comment") {
    log(`${d.context}: a newer request stands on #${d.number} (comment #${newest.claim.id} names \`${newest.agent}\`), ` + `so ${d.agent} was not started`);
    return "superseded";
  }
  if (newest === undefined || newest.agent !== claim.agent) {
    return refuseUnidentified(d, read, newest === undefined ? `#${d.number} stands behind no request for any agent, so the \`/${claim.agent}\` line this dispatch was answering is spent \u2014 served by a dispatch before this one \u2014 or gone from the body` : `#${d.number}'s body asks for \`${newest.agent}\` now, not the \`${claim.agent}\` this dispatch was answering`);
  }
  if (read.hold.kind === "free" || read.hold.kind === "parked")
    return read;
  if (read.hold.kind === "unreadable") {
    return refuseUnidentified(d, read, `where the turn on #${d.number} sits could not be read, so ${d.agent} was not started`);
  }
  log(`${d.context}: the turn on #${d.number} is no longer waiting (${read.hold.kind}), ` + `so ${d.agent} was not started`);
  return "superseded";
}
function refuseUnidentified(d, seen, why) {
  const log = d.log ?? ((message) => console.error(message));
  log(`${d.context}: ${why}; ${d.agent} was not started`);
  const body = [
    ...refusalEndingLines(d),
    dispatchUnidentifiedNotice({
      agent: d.agent,
      number: Number(d.number),
      context: d.context,
      notify: d.notify ?? "",
      why
    })
  ].join(`
`);
  const { code, stderr, stdout } = seen === undefined ? commentOnDetailed(d.repo, d.number, body) : postRefusal(seen, d, body);
  if (code !== 0) {
    log(`${d.context}: could not post the unidentified-request notice on #${d.number}: ${stderr || stdout}`);
  }
  return "unidentified";
}
function startRun(seen, d, ask) {
  const log = d.log ?? ((message) => console.error(message));
  let maybeStarted = false;
  const args = [
    ...d.repo ? ["--repo", d.repo] : [],
    "--field",
    `agent=${d.agent}`,
    "--field",
    `number=${seen.number}`,
    "--field",
    `type=${d.type}`,
    "--field",
    `notify=${d.notify ?? ""}`,
    "--field",
    `ask=${ask ?? ""}`,
    "--field",
    `reload_count=${d.reloadCount ?? 0}`,
    "--field",
    `dispatched_by=${d.dispatchedBy ?? ""}`
  ];
  const result = dispatchWorkflowRetrying(d.context, runnerWorkflow(), args, {
    ...d.log !== undefined ? { log: d.log } : {},
    onRefused: ({ attempt, rejection, error }) => {
      maybeStarted ||= dispatchOutcomeUnknown(error);
      logOp("dispatch-attempt", {
        target: d.type,
        agent: d.agent,
        number: Number(d.number),
        attempt,
        rejection
      });
    }
  });
  if (result.started)
    return result;
  d.onStartFailed?.(result.cause);
  log(`${d.context}: GitHub rejected the dispatch of ${d.agent} on #${d.number} ` + `(${result.rejection === "permanent" ? "permanently" : `still, after ${result.attempts} attempts`}), so nothing was started`);
  return { started: false, cause: result.cause, attempts: result.attempts, maybeStarted };
}
function settleHandover(d, ending) {
  const log = d.log ?? ((message) => console.error(message));
  try {
    const seen = restandThread(repoOf(d), d.number);
    const wrapUp = wrapUpHandover({
      bodies: seen.comments.map((comment) => shapeComment(comment).body),
      readers: endingWalkReaders,
      ask: ending.answers,
      run: ending.run,
      taker: { read: true, finished: true }
    });
    return { seen, wrapUp };
  } catch (e) {
    log(`${d.context}: could not read the thread on #${d.number}, so the handover of #${ending.answers} was not recorded: ${e}`);
    return;
  }
}
function dispatchStandingAt(d, log) {
  try {
    const standing = readThreadStanding({
      readers,
      thread: () => readRunWatchThread(repoOf(d), d.number).entries
    });
    if (!standing.readable)
      return { kind: "unreadable" };
    const claim = standing.openClaim;
    return claim === undefined ? { kind: "empty" } : { kind: "claimed", ask: claim.ask, run: claim.run };
  } catch (error) {
    log(`${d.context}: could not read the thread on #${d.number} while writing the dispatch notice: ${error}`);
    return { kind: "unreadable" };
  }
}
function refuseRejectedDispatch(d, markerId, failed) {
  const log = d.log ?? ((message) => console.error(message));
  const ending = d.refusalEnding;
  if (markerId !== undefined && (d.claim === undefined ? ending !== undefined : !failed.maybeStarted)) {
    deleteComment(repoOf(d), markerId);
  }
  if (ending === undefined) {
    d.onRejected?.(failed);
    return "failed";
  }
  const settled = settleHandover(d, ending);
  const settlement = settled?.wrapUp;
  if (settlement !== undefined && !settlement.write && (settlement.why === "taken" || settlement.why === "answered")) {
    log(`${d.context}: GitHub reported an error for the dispatch of ${d.agent} on #${d.number}, but the ask ` + `#${ending.answers} was ${settlement.why === "taken" ? "claimed" : "answered"} anyway, so nothing was declared failed`);
    return "failed";
  }
  const standing = dispatchOutcomeUnknown(failed.cause) ? dispatchStandingAt(d, log) : undefined;
  const notice = dispatchFailedNotice({
    agent: d.agent,
    number: Number(d.number),
    context: d.context,
    notify: d.notify ?? "",
    rejection: failed.cause,
    attempts: failed.attempts,
    standing
  });
  if (settled?.wrapUp.write === true) {
    postRefusal(settled.seen, d, handoverRecordBody(settled.wrapUp.record, notice));
  } else {
    commentOnDetailed(d.repo, d.number, withLLMContext("exclude", notice));
  }
  return "failed";
}
function refuseWhileChildrenWork(d, seen, commandedByPerson, readLinks) {
  const { chain } = seen;
  if (commandedByPerson || d.resumedByPerson === true)
    return;
  const target = Number(d.number);
  if (d.type === "issue" && target === nodeNumber())
    return;
  const above = d.type === "issue" ? target : chain[1]?.number;
  if (above === undefined)
    return;
  let working;
  try {
    if (above === 0)
      throw new Error(`the issue #${target} delivers could not be read`);
    const repo = d.repo ?? resolveRepoSlug();
    if (repo === undefined)
      throw new Error("no repository is named, so the sub-issues could not be read");
    working = workingChildren(repo, above, readLinks);
  } catch (error) {
    const why = error.message;
    if (defers(d, why))
      return deferDispatch(d, why);
    return refuseClosedTarget(d, seen, { known: false, why }, undefined, false);
  }
  if (working.length === 0)
    return;
  const log = d.log ?? ((message) => console.error(message));
  log(`${d.context}: ${working.map((n) => `#${n}`).join(", ")} still working under #${above}, ` + `so ${d.agent} was not started on #${target}`);
  if (d.markerCommentId !== undefined && String(d.markerCommentId).trim() !== "") {
    deleteCommentFromView(seen, d.markerCommentId);
  }
  return "refused-working-children";
}
function dispatchRunner(d) {
  if (!d.agent.trim()) {
    const log = d.log ?? ((message) => console.error(message));
    log(`${d.context}: no agent was named, so nothing was dispatched (an empty agent is not a run).`);
    return "failed";
  }
  const target = Number(d.number);
  const commandedAt = personCommandAt(d);
  const started = d.chain ?? restandStartChain(repoOf(d), target);
  const { chain } = started;
  const verdict = startBlocker(chain, commandedAt ?? Number.NEGATIVE_INFINITY);
  const commandedByPerson = commandedAt !== undefined;
  if (verdict.kind === "unreadable") {
    if (defers(d, verdict.why))
      return deferDispatch(d, verdict.why);
    if (verdict.of === "state" && verdict.node === target)
      return refuseClosedTarget(d, started, { known: false, why: verdict.why }, undefined, commandedByPerson);
  } else if (verdict.kind === "blocked" && verdict.reason === "frozen") {
    (d.log ?? ((message) => console.error(message)))(`${d.context}: #${verdict.node} is frozen, so nothing was dispatched onto #${d.number} or written`);
    return "refused-frozen";
  } else if (verdict.kind === "blocked") {
    const node = chain.find((entry) => entry.number === verdict.node);
    const kind = node?.read ? node.kind : "issue";
    const state = { known: true, kind, state: verdict.reason === "merged" ? "done" : "abandoned" };
    return refuseClosedTarget(d, started, state, verdict, commandedByPerson);
  }
  const readLinks = issueLinksOnce();
  const refusedForChildren = refuseWhileChildrenWork(d, started, commandedByPerson, readLinks);
  if (refusedForChildren !== undefined)
    return refusedForChildren;
  if (d.type === "issue") {
    const under = busyDescendants(repoOf(d), target, undefined, readLinks);
    if (under.kind === "unreadable" && defers(d, under.why))
      return deferDispatch(d, under.why);
    if (under.kind !== "idle")
      return refuseBusyTarget(d, started, under, commandedByPerson);
  }
  let ask;
  let markerId;
  let seen;
  if (d.claim !== undefined) {
    const verified = verifyClaim(d, d.claim);
    if (typeof verified === "string")
      return verified;
    seen = verified;
    const posted = postDispatchMarker(seen, d);
    if (!posted.ok) {
      if (defers(d, posted.cause))
        return deferDispatch(d, posted.cause);
      return refuseUnconfirmed(d, `could not post the dispatch marker on #${d.number}: ${posted.cause}`);
    }
    markerId = posted.id;
    ask = markerId;
  } else {
    const provided = d.markerCommentId === undefined ? "" : String(d.markerCommentId).trim();
    const marked = commandedAt === undefined ? d : { ...d, commandedAt };
    if (provided === "") {
      const posted = postDispatchMarker(started, marked);
      markerId = posted.ok ? posted.id : undefined;
    } else {
      markerId = provided;
    }
    const checked = refuseOutstandingRequest(marked, markerId, provided === "", started);
    if (typeof checked === "string")
      return checked;
    seen = checked;
    ask = markerId;
  }
  const start = startRun(seen, d, ask);
  if (!start.started) {
    if (!defers(d, start.cause))
      return refuseRejectedDispatch(d, markerId, start);
    if (d.restart !== undefined && markerId !== undefined && !start.maybeStarted) {
      deleteComment(repoOf(d), markerId);
    }
    return deferDispatch(d, start.cause);
  }
  const here = nodeNumber();
  const elsewhere = d.continuesChain !== true && here !== undefined && String(d.number) !== String(here);
  logDispatch(d.type, d.agent, { number: Number(d.number), ...elsewhere ? { elsewhere: true } : {} });
  return "dispatched";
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
function dispatchAgentOnResumedIssue(repo, issue, agent, waitedFor, what) {
  return dispatchDirective(repo, issue, agent, {
    context: `#${waitedFor} was closed, so ${agent} was asked to resume waiting issue #${issue}`,
    directive: `${RESUMED_BY_TAG.write(waitedFor)}
` + `\`${agent}\` is asked to take up this issue again.

` + what
  });
}
function dispatchDirective(repo, number, agent, request) {
  const started = restandStartChain(repo, number);
  const verdict = startBlocker(started.chain, Number.NEGATIVE_INFINITY);
  if (verdict.kind === "blocked") {
    log4(`${request.context}: #${verdict.node} is ${verdict.reason}, so ${agent} was not started on #${number}`);
    return verdict.reason === "frozen" ? "refused-frozen" : "refused-closed";
  }
  const body = withLLMContext("include", `${DISPATCH_TAG.write(agent)}
${DISPATCHES_TAG.write({ kind: "self" })}

${request.directive}`);
  const markerCommentId = commentOnWithId(repo, number, body);
  if (markerCommentId === null) {
    log4(`${request.context}: could not post the directive on #${number}, so ${agent} was not started`);
    return "failed";
  }
  return dispatchRunner({
    context: request.context,
    agent,
    type: request.type ?? "issue",
    number,
    notify: request.notify ?? "",
    repo,
    markerCommentId,
    chain: started,
    directive: request.directive,
    ...request.continuesChain === true ? { continuesChain: true } : {},
    log: log4
  });
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/resume-waiting-issue.ts
var ref = defineScript(import.meta.url);
function describeClosed(completed, dropped) {
  const list = (issues) => issues.map((n) => `#${n}`).join(", ");
  if (dropped.length === 0) {
    return `This issue was waiting for ${list(completed)}, which has been closed as completed. ` + "Check that the change it made is in place, then continue the work that was held.";
  }
  return `This issue was waiting for ${list([...dropped, ...completed])}. ` + `Closed as \`not planned\` or \`duplicate\`, not completed: ${list(dropped)}. ` + (completed.length === 0 ? "" : `Closed as completed: ${list(completed)}. `) + "Do not assume that what was not completed is in place: read why it was closed, then either continue the held " + "work without it or change the plan. Where that choice is a person's, ask them.";
}
function settleWaiter(repo, closed, waiting, { fromPatrol = false } = {}) {
  const state = readTargetState(waiting, repo);
  if (!state.known) {
    console.error(`::error::Could not read waiting issue #${waiting}: ${state.why}`);
    return "failed";
  }
  if (state.state !== "open") {
    console.error(`Waiting issue #${waiting} is not open (${state.state}). Nothing to do.`);
    return "nothing";
  }
  if (heldFromAutoWake(repo, waiting)) {
    console.error(`#${waiting} is still waiting for another environment issue. Left alone.`);
    return "nothing";
  }
  const completed = [];
  const dropped = [];
  for (const awaited of new Set([...unreportedAwaitedOn(repo, waiting), closed])) {
    const outcome = readTargetState(awaited, repo);
    if (!outcome.known) {
      console.error(`::error::Could not read #${awaited}, which #${waiting} waits for: ${outcome.why}`);
      return "failed";
    }
    if (outcome.state === "open") {
      console.error(`#${awaited} is open again. #${waiting} goes on waiting.`);
      return "nothing";
    }
    if (outcome.state !== "abandoned") {
      completed.push(awaited);
      continue;
    }
    if (standingUnfinishedMarker(repo, awaited) !== undefined) {
      console.error(`#${awaited} is unfinished. #${waiting} goes on waiting.`);
      return "nothing";
    }
    dropped.push(awaited);
  }
  if (dropped.includes(closed) && !parkedAwaiting(repo, waiting, closed)) {
    console.error(`#${waiting} is no longer waiting on #${closed}. Nothing to do.`);
    return "nothing";
  }
  const thread = listComments(repo, waiting);
  const parked = thread.findLastIndex((c) => actorOfUserType(c.user?.type) !== "person" && AWAITS_TAG.readProse(c.body ?? "") !== undefined);
  const resumed = thread.slice(parked + 1).some((c) => {
    const by = RESUMED_BY_TAG.read(c.body ?? "");
    return by !== undefined && (parked >= 0 || by === closed);
  });
  if (resumed) {
    console.error(`#${waiting} was already resumed for #${closed}. Nothing to do.`);
    return "nothing";
  }
  const { agent } = getAgentIssueLauncher();
  if (agent === "") {
    console.error(`agents.on_agent_issue names no agent, so #${waiting} was not resumed.`);
    return "nothing";
  }
  if (fromPatrol && workingChildren(repo, waiting).length === 0 && busyDescendants(repo, waiting).kind !== "idle") {
    console.error(`Work under #${waiting} is running. Left for a later pass.`);
    return "nothing";
  }
  const what = describeClosed(completed, dropped);
  const outcome = dispatchAgentOnResumedIssue(repo, waiting, agent, closed, what);
  console.error(`Resumed #${waiting} for #${closed}: ${outcome}`);
  if (outcome === "refused-working-children") {
    const noted = commentOn(repo, waiting, withLLMContext("include", `${RESUMED_BY_TAG.write(closed)}
Atomaton: ${what}

No agent was started, because sub-issues here are still working.`));
    return noted ? "nothing" : "failed";
  }
  if (outcome === "failed" || outcome === "unconfirmed")
    return "failed";
  return outcome === "dispatched" ? "resumed" : "nothing";
}
function resumeWaiters(repo, closed) {
  const read = ghRead("api", `repos/${repo}/issues/${closed}`);
  if (read.code !== 0) {
    console.error(`::error::Could not read #${closed}: ${(read.stderr || read.stdout).trim()}`);
    return false;
  }
  const issue = JSON.parse(read.stdout);
  let fromComments;
  try {
    fromComments = listComments(repo, closed).filter((c) => actorOfUserType(c.user?.type) !== "person").map((c) => WAITING_ISSUE_TAG.readProse((c.body ?? "").split(`
`)[0]));
  } catch (error) {
    console.error(`::error::Could not read who waits for #${closed}: ${error.message}`);
    return false;
  }
  const waiters = new Set([WAITING_ISSUE_TAG.readProse(issue.body ?? ""), ...fromComments].filter((n) => n !== undefined));
  if (waiters.size === 0) {
    console.error(`#${closed} names no waiting issue. Nothing to do.`);
    return true;
  }
  let failed = false;
  for (const waiting of waiters) {
    try {
      if (settleWaiter(repo, closed, waiting) === "failed")
        failed = true;
    } catch (error) {
      console.error(`::error::Could not settle waiting issue #${waiting}: ${error.message}`);
      failed = true;
    }
  }
  return !failed;
}
if (false)
  ;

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

// src/domain/work/pr-validation.ts
var PASSING = new Set(["success", "skipped", "neutral"]);
function conclusionPassed(conclusion) {
  return PASSING.has((conclusion ?? "").trim().toLowerCase());
}

// src/domain/delivery/standing-verdict.ts
var MIRROR_EXTERNAL_ID = "atomaton-mirror";
var MIRROR_CI_PREFIX = "CI: ";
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

// src/entrypoints/machinery/lib/stop-close.ts
var PASSES = 3;
function deepestFirst(nodes) {
  const parentOf = new Map(nodes.map((node) => [node.number, node.parent]));
  const depth = (number) => {
    let at = number;
    let steps = 0;
    for (const seen = new Set;!seen.has(at) && parentOf.get(at) !== undefined; steps += 1) {
      seen.add(at);
      at = parentOf.get(at);
    }
    return steps;
  };
  return [...nodes].sort((a, b) => depth(b.number) - depth(a.number));
}
function stopAndClose(repo, root, request) {
  const result = {
    mark: "posted",
    root: "failed",
    released: true,
    holding: "unknown",
    reached: [],
    unreached: [],
    closed: [],
    unclosed: [],
    problems: []
  };
  const marked = commentOnVerified(repo, root, stopRequestTagsOnly());
  if (!marked.ok) {
    result.mark = marked.id === null ? "failed" : "unverified";
    result.root = result.mark;
    return result;
  }
  const requester = requesterLookup(repo, request.actor);
  const seen = new Set([root]);
  let rootRepeats = false;
  for (let pass = 0;; pass += 1) {
    const tree = readWorkTree(repo, root);
    for (const problem of tree.problems)
      if (!result.problems.includes(problem))
        result.problems.push(problem);
    const all = subtree(tree.nodes, root);
    if (pass === 0 && request.receiptOnlyRepeats && all.some((node) => node.running)) {
      const rootRequester = requester(root);
      rootRepeats = receiptRepeatsRunReport({
        actor: request.actor,
        requester: rootRequester,
        aRunReports: rootRequester !== "" && all.some((node) => node.running && sameLogin(rootRequester, requester(node.number)))
      });
    }
    const fresh = descendants(all, root).filter((node) => !seen.has(node.number) && !(node.kind === "pr" && node.state === "done"));
    if (fresh.length === 0)
      break;
    if (pass === PASSES) {
      result.unclosed.push(...fresh.filter((node) => node.state === "open").map((node) => node.number));
      break;
    }
    const marks = [];
    for (const node of fresh) {
      seen.add(node.number);
      const open = node.state === "open";
      const quiet = !(open || node.running) || node.running && receiptRepeatsRunReport({ actor: request.actor, requester: requester(node.number), aRunReports: true });
      const tags = quiet ? stopRequestTagsOnly(root) : withLLMContext("exclude", [STOP_TAG.write("requested"), STOP_FROM_TAG.write(root), stopReachedNotice(root)].join(`
`));
      const body = open ? `${tags}
${UNFINISHED_TAG.write(STOPPED)}` : tags;
      if (!commentOn(repo, node.number, body)) {
        result.unreached.push(node.number);
        continue;
      }
      if (node.running)
        result.reached.push(node.number);
      marks.push(node);
    }
    const standing = marks.filter((node) => node.state === "open" || node.running);
    for (const node of standing) {
      try {
        if (!request.release(node.number))
          result.released = false;
      } catch (e) {
        console.error(`::error::could not release #${node.number}: ${e}`);
        result.released = false;
      }
    }
    const open = deepestFirst(all).filter((node) => node.state === "open" && marks.some((mark) => mark.number === node.number));
    for (const node of [...open.filter((n) => n.kind === "pr"), ...open.filter((n) => n.kind === "issue")]) {
      const close = node.kind === "pr" ? closePullRequest(repo, node.number) : closeIssue(repo, node.number, { reason: "not planned" });
      if (close.code !== 0) {
        result.unclosed.push(node.number);
        continue;
      }
      result.closed.push(node.number);
      try {
        applyTurnLabels("closed", restandWear(repo, node.number));
        if (node.kind === "issue" && !resumeWaiters(repo, node.number))
          result.released = false;
      } catch (e) {
        console.error(`::error::could not finish closing #${node.number}: ${e}`);
        result.released = false;
      }
    }
  }
  result.holding = request.runHoldingRoot();
  const onlyRepeats = rootRepeats && result.holding !== "unknown" && [result.unreached, result.closed, result.unclosed, result.problems].every((list) => list.length === 0);
  if (onlyRepeats) {
    result.root = "suppressed";
    return result;
  }
  const posted = commentOnVerified(repo, root, request.receipt(result));
  result.root = posted.ok ? "posted" : posted.id === null ? "failed" : "unverified";
  return result;
}

// src/entrypoints/machinery/lib/run-holding.ts
function runHoldingOn(source) {
  const standing = restand(source.repo, Number(source.number), { liveRun: source.liveRun });
  if (standing.kind === "unreadable") {
    console.error(`::warning::could not read the thread on #${source.number}: ${standing.why}`);
    return { repo: source.repo, number: String(source.number), holding: "unknown", fresh: standing.fresh };
  }
  const holding = standing.turn.holder === "machine" && standing.turn.on === "run" ? "run" : "idle";
  return { repo: source.repo, number: String(source.number), holding, fresh: standing.fresh };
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

// src/entrypoints/machinery/request-stop.ts
var ref2 = defineScript(import.meta.url);
function commandsAfterStop(original) {
  return commandsIn(proseOnly(original)).slice(1).map(commandLabel);
}
function parkExit(openClaim) {
  if (openClaim === undefined || !openClaim.parked || openClaim.claimed)
    return;
  return { ask: openClaim.ask, run: 0 };
}
function parkEndedNotice(park, agent) {
  const wording = agent === "" ? "Atomaton: the turn this node's agent parked on its subtree came back to you \u2014 your stop ended the park. " + "Nothing is running on this node. Comment again to start new work." : `Atomaton: stopped. Nothing is running here now. Comment \`/${agent}\` to start it again.`;
  return [
    LLM_CONTEXT_TAG.write("exclude"),
    ENDED_TAG.write({ verb: "stopped", answers: park.ask, run: 0 }),
    wording
  ].join(`
`);
}
function withdrawalNotice(ask) {
  return [LLM_CONTEXT_TAG.write("exclude"), ENDED_TAG.write({ verb: "stopped", answers: ask, run: 0 })].join(`
`);
}
function strandedAskExit(standing) {
  if (standing === undefined || standing.claimed || standing.answered || standing.settled)
    return;
  return { state: "wrapped-up", ask: standing.ask, run: 0 };
}
function strandedAskNotice(record) {
  return handoverRecordBody(record, "Atomaton: the request this node was waiting on never reached a run \u2014 your stop ended the wait. " + "Nothing is running on this node. Comment again to start new work.");
}
function stopRequestedNotice(commenter, facts, commands) {
  const list = (numbers) => numbers.map((n) => `#${n}`).join(", ");
  const lines = [LLM_CONTEXT_TAG.write("exclude"), STOP_TAG.write("requested"), STOP_REQUEST_NOTICE];
  if (commands.length > 0) {
    const named = commands.map((line) => `\`${line}\``).join(", ");
    lines.push("", `${commenter ? `${commenter}'s` : "The"} comment also carried ${named}, which was not acted on. Atomaton acts on ` + `one command per comment, so comment ${commands.length > 1 ? "each of them" : "it"} on its own` + `${facts.holding === "run" ? " once the run has reported" : ""}.`);
  }
  lines.push("", stopLagNotice(facts.holding));
  if (facts.reached.length > 0)
    lines.push("", `The runs on ${list(facts.reached)} were also asked to stop.`);
  if (facts.closed.length > 0) {
    lines.push("", `Closed under this issue, with every branch kept: ${list(facts.closed)}. This issue stays open.`, "", "`!resume` here lifts the stop on this issue only; it opens nothing. To go on with a closed sub-issue, " + "reopen it and comment a command on it, or tell the agent here to launch it again with `reopen_note`.");
  }
  if (facts.unclosed.length > 0) {
    lines.push("", `Could not close ${list(facts.unclosed)}. Nothing starts there while the stop stands.`);
  }
  if (facts.unreached.length > 0) {
    lines.push("", `The stop could not be written on ${list(facts.unreached)}, so nothing there was asked to stop or closed. ` + "Comment `!stop` here again.");
  }
  if (facts.problems.length > 0) {
    lines.push("", "Not everything under this issue could be read, so something may still be open:", ...facts.problems.map((p) => `- ${p}`));
  }
  return lines.join(`
`);
}
function stopReleasedNotice(released) {
  return [
    LLM_CONTEXT_TAG.write("exclude"),
    "The stop also released what the machinery was holding on this node, whether or not a run was alive:",
    ...released.map((item) => `- ${item}`)
  ].join(`
`);
}
function stopLagNotice(holding) {
  if (holding === "idle") {
    return "No run was working on this node when the stop arrived, so there is nothing here to stop.";
  }
  if (holding === "unknown") {
    return "Whether a run was working on this node could not be read, so this receipt cannot say " + "whether anything here has to stop. The stop went out anyway, in case one is there.";
  }
  return "The run will stop after its current step, so it may take a minute, and it will report here when it has.";
}
function stopUnconfirmedNotice() {
  return [
    LLM_CONTEXT_TAG.write("exclude"),
    "The stop could not be confirmed on this thread, so nothing was closed. Comment `!stop` again."
  ].join(`
`);
}
function readWaits2(repo, number, liveRuns) {
  let view;
  const list = () => (view ??= restandThread(repo, number)).comments;
  let park;
  let claim = undefined;
  try {
    claim = openClaimOn(repo, number, list);
    park = parkExit(claim);
  } catch (e) {
    console.error(`::warning::could not read the thread on #${number}, so a parked turn could not be ended by this stop: ${e}`);
    park = undefined;
  }
  let waiting;
  try {
    const request = claim === undefined || park !== undefined ? readRequest(repo, number, list) : undefined;
    waiting = request?.state === "waiting" ? request : undefined;
  } catch (e) {
    console.error(`::warning::could not read the request on #${number}, so this stop could not withdraw it: ${e}`);
  }
  const parkedAgent = park === undefined ? "" : mostRecentAgentOn(repo, number, list);
  let stranded;
  if (park === undefined) {
    try {
      stranded = strandedAskExit(standingAskOn(repo, number, liveRunForNode(repo, number, askingRunId(), liveRuns()), undefined, undefined, list));
    } catch (e) {
      console.error(`::warning::could not read the standing request on #${number}, so this stop could not end a wait no run was coming for: ${e}`);
      stranded = undefined;
    }
  }
  return { view, park, parkedAgent, stranded, waiting };
}
function releaseNode(repo, number, waits, liveRuns) {
  const { view, park, parkedAgent, stranded, waiting } = waits;
  let ok = true;
  const released = [];
  let launch;
  try {
    launch = restandThread(repo, number);
    const done = stoppedLaunchDone(gateStanding(gateEntries(launch.comments)));
    if (done !== undefined) {
      const text = "A person stopped this node, so the launch waiting for CI was dropped: no child starts and no agent restarts on its result.";
      if (commentFromView(launch, doneBody(done, text)).ok)
        released.push("the launch waiting for CI");
      else {
        console.error(`::error::could not settle the pending launch record on #${number}`);
        ok = false;
      }
    }
  } catch (e) {
    console.error(`::warning::could not read the launch record on #${number}: ${e}`);
  }
  if (park !== undefined && view !== undefined) {
    const ending = commentFromView(view, parkEndedNotice(park, parkedAgent));
    if (ending.code !== 0) {
      console.error(`::error::could not post the ending on #${number}, so the park still holds the node: ${ending.stderr || ending.stdout}`);
      ok = false;
    } else {
      applyTurnLabels(projectTurnLabels(undefined, "giving-back").phase, restandWear(repo, number));
      console.error(`#${number} was parked; the stop ended the park and returned the turn.`);
    }
  } else if (stranded !== undefined) {
    const judged = restandThreadStanding({ repo, number });
    const verdict = handbackStands({
      standing: judged.standing,
      checksScope: "none",
      anchor: { newest: stranded.ask, ask: stranded.ask, run: 0 }
    });
    if (verdict.stands) {
      const record = commentFromView(judged, strandedAskNotice(stranded));
      if (record.code !== 0) {
        console.error(`::error::could not post the record on #${number}, so the wait it settles is still standing: ${record.stderr || record.stdout}`);
        ok = false;
      } else {
        applyTurnLabels(projectTurnLabels(undefined, "giving-back").phase, restandWear(repo, number));
        console.error(`#${number}'s last request never reached a run; the stop ended the wait and returned the turn.`);
        for (const id of liveRunIdsFor(liveRuns(), number, askingRunId())) {
          const cancel = cancelRunFromView(judged, id);
          if (cancel.code !== 0)
            console.error(`::warning::could not cancel run ${id} for #${number}: ${cancel.stderr || cancel.stdout}`);
        }
      }
    } else {
      console.error(`#${number}'s stranded-ask handback stands down: ${verdict.why}`);
    }
  }
  if (waiting !== undefined && view !== undefined) {
    const withdrawn = commentFromView(view, withdrawalNotice(waiting.ask));
    if (withdrawn.code !== 0) {
      console.error(`::error::could not withdraw the request on #${number}, so it still reads as waiting: ${withdrawn.stderr || withdrawn.stdout}`);
      ok = false;
    }
  }
  if (released.length > 0 && launch !== undefined)
    commentFromView(launch, stopReleasedNotice(released));
  return ok;
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      number: { type: "string" },
      commenter: { type: "string" }
    }
  });
  if (!values.number) {
    console.error("usage: request-stop.ts --number N --commenter LOGIN");
    process.exit(2);
  }
  const repo = process.env.GITHUB_REPOSITORY ?? "";
  const number = String(values.number);
  const root = Number(number);
  const commenter = values.commenter ?? "";
  const commands = commandsAfterStop(process.env.ATOMATON_COMMENT_BODY ?? "");
  let listing;
  const liveRuns = () => listing ??= listLiveRuns(repo);
  const rootWaits = readWaits2(repo, root, liveRuns);
  const liveRun = rememberingRuns(repo, "every-answer");
  const result = stopAndClose(repo, root, {
    actor: commenter,
    receipt: (facts) => stopRequestedNotice(commenter, facts, commands),
    receiptOnlyRepeats: commands.length === 0,
    runHoldingRoot: () => runHoldingOn({ repo, number: root, liveRun }).holding,
    release: (node) => releaseNode(repo, node, readWaits2(repo, node, liveRuns), liveRuns)
  });
  for (const problem of result.problems)
    console.error(`::warning::${problem}`);
  if (result.mark !== "posted") {
    console.error(`::error::the stop mark on #${root} did not land, so nothing was closed`);
    if (result.mark === "unverified")
      commentOn(repo, number, stopUnconfirmedNotice());
    process.exit(1);
  }
  let failed = !result.released;
  if (!releaseNode(repo, root, rootWaits, liveRuns))
    failed = true;
  if (result.root === "failed" || result.root === "unverified") {
    console.error(`::error::the receipt on #${root} did not land`);
    failed = true;
  }
  if (result.unclosed.length > 0 || result.unreached.length > 0 || result.problems.length > 0)
    failed = true;
  console.error(`Stop requested across #${root}: closed ${result.closed.map((n) => `#${n}`).join(", ") || "nothing"}`);
  if (failed)
    process.exit(1);
}
if (import.meta.main)
  main();
export {
  commandsAfterStop,
  parkEndedNotice,
  parkExit,
  ref2 as ref,
  stopReleasedNotice,
  stopRequestedNotice,
  stopUnconfirmedNotice,
  strandedAskExit,
  strandedAskNotice,
  withdrawalNotice
};
