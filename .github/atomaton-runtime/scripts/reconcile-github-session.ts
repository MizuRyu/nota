#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/reconcile-github-session.ts
import { createHash } from "crypto";
import { existsSync as existsSync2, readFileSync as readFileSync2, writeFileSync } from "fs";
import { parseArgs } from "util";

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
    appendFileSync(path, text);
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
import { appendFileSync as appendFileSync2, existsSync, readFileSync } from "fs";
function appendGhCallLine(line, env = process.env) {
  const file = env[GH_CALLS_FILE_ENV];
  if (file)
    tryAppend(file, line);
}
function tryAppend(file, line) {
  try {
    appendFileSync2(file, `${line}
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
var VALUE_FLAGS2 = new Set(["--jq", "-q", "-H", "--header"]);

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
var REST_DISPATCH = /(?:^|\/)actions\/workflows\/[^/]+\/dispatches(?:[?#]|$)/;
function refuseDispatch(args) {
  const runs = args.some((arg, index) => arg === "workflow" && args[index + 1] === "run");
  const rest = args.find((arg) => REST_DISPATCH.test(arg));
  if (!runs && rest === undefined)
    return;
  const shape = runs ? "`gh workflow run`" : `\`gh api ${rest}\``;
  throw new Error(`${shape} would start a workflow run behind dispatchWorkflow's back. Dispatch through ` + "`dispatchWorkflow` (adapters/github/gh.ts). Its callers are the stand-ins in " + "`adapters/actions/dispatch-targets.ts`, `dispatch.ts` for an agent hand-off and " + "`entrypoints/machinery/validate-pull-request.ts` for CI, and they are what refuse a " + "closed target, write the ops-log entry and stand in for the event GitHub did not deliver. " + "An argv built here does none of that.");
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

// src/adapters/github/issue-images.ts
var MAX_IMAGE_BYTES = 4000000;
var MAX_IMAGES = 4;
var IMAGE_MARKDOWN = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/g;
var IMAGE_HTML = /<img[^>]+src=["'](https?:\/\/[^"']+)["']/gi;
function sniffMimeType(bytes) {
  const starts = (...sig) => sig.every((b, i) => bytes[i] === b);
  if (starts(137, 80, 78, 71))
    return "image/png";
  if (starts(255, 216, 255))
    return "image/jpeg";
  if (starts(71, 73, 70, 56))
    return "image/gif";
  if (starts(82, 73, 70, 70) && [87, 69, 66, 80].every((b, i) => bytes[8 + i] === b)) {
    return "image/webp";
  }
  return "";
}
function extractImageUrls(body, max = MAX_IMAGES) {
  const urls = [];
  for (const pattern of [IMAGE_MARKDOWN, IMAGE_HTML]) {
    pattern.lastIndex = 0;
    for (const match of body.matchAll(pattern)) {
      const url = match[1];
      if (url && !urls.includes(url))
        urls.push(url);
    }
  }
  return urls.slice(0, Math.min(max, MAX_IMAGES));
}
function fetchImageBlock(url) {
  const { code, bytes } = ghBytes("api", url, "--method", "GET", "--header", "Accept: application/vnd.github.raw");
  if (code !== 0 || bytes.length === 0)
    return;
  const mimeType = sniffMimeType(bytes);
  if (!mimeType)
    return;
  const data = Buffer.from(bytes).toString("base64");
  if (!data || data.length > MAX_IMAGE_BYTES)
    return;
  return { type: "image", data, mimeType };
}
function contentWithImages(text, max = MAX_IMAGES) {
  const urls = extractImageUrls(text, max);
  if (urls.length === 0)
    return text;
  const images = urls.map(fetchImageBlock).filter((block) => block !== undefined);
  if (images.length === 0)
    return text;
  return [{ type: "text", text }, ...images];
}

// src/entrypoints/machinery/lib/rebuild-budget.ts
var NEWEST_COMMENTS_KEPT = 5;
var CHARS_PER_TOKEN = 3;
function budgetChars(contextLimitTokens) {
  return Math.floor(contextLimitTokens / 3 * CHARS_PER_TOKEN);
}
var COMMENT_TYPES = new Set(["issue_comment", "pr_comment", "pr_review", "pr_review_comment"]);
var byAge = (a, b) => a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
function mustKeep(events) {
  const keep = new Set;
  if (events.length === 0)
    return keep;
  keep.add(events[0]);
  for (const e of events.filter((e) => e.pinned))
    keep.add(e);
  const prs = events.filter((e) => e.event_type === "pr_opened");
  const current = events[0].event_type === "pr_opened" ? events[0] : [...prs].sort(byAge).at(-1);
  if (current)
    keep.add(current);
  for (const e of events.filter((e) => COMMENT_TYPES.has(e.event_type)).sort(byAge).slice(-NEWEST_COMMENTS_KEPT))
    keep.add(e);
  return keep;
}
function fitToBudget(events, budget) {
  let total = events.reduce((n, e) => n + e.content.length, 0);
  const keep = mustKeep(events);
  const droppable = events.filter((e) => !keep.has(e)).sort(byAge);
  const dropOrder = [...droppable.filter((e) => e.event_type !== "pr_diff"), ...droppable.filter((e) => e.event_type === "pr_diff")];
  const omitted = new Set;
  for (const e of dropOrder) {
    if (total <= budget)
      break;
    omitted.add(e);
    total -= e.content.length;
  }
  return { kept: events.filter((e) => !omitted.has(e)), omitted: events.filter((e) => omitted.has(e)) };
}
function omissionNote(omitted, repo, threadNumber) {
  const urls = [];
  if (repo && threadNumber)
    urls.push(`https://github.com/${repo}/issues/${threadNumber}`);
  const prs = new Set(omitted.map((e) => /^pr-(\d+)/.exec(String(e.id))?.[1]).filter((n) => n !== undefined));
  if (repo)
    for (const n of prs)
      urls.push(`https://github.com/${repo}/pull/${n}`);
  const where = urls.length > 0 ? ` ${urls.join(" ")}` : "";
  return `[${omitted.length} older GitHub events omitted to fit the context budget. Read them with the github tools:${where}]`;
}

// src/entrypoints/machinery/reconcile-github-session.ts
var REBUILD_MAX_IMAGES = 8;
var ref = defineScript(import.meta.url);
var GITHUB_CONTEXT_LAYER = "github-context";
function githubEventKey(message) {
  const metadata = message.atoma_metadata;
  if (metadata?.source !== "github" || metadata.layer !== GITHUB_CONTEXT_LAYER)
    return;
  if (metadata.event_type === undefined || metadata.id === undefined)
    return;
  return `${String(metadata.event_type)}:${String(metadata.id)}`;
}
function githubEventKeyFromEvent(event) {
  return `${event.event_type}:${String(event.id)}`;
}
function deletedGithubMessage(message) {
  if (message.atoma_metadata?.deleted === true)
    return message;
  return {
    role: "user",
    content: `[Deleted GitHub ${String(message.atoma_metadata?.event_type ?? "event")}]`,
    atoma_metadata: { ...message.atoma_metadata, deleted: true }
  };
}
function reconcilePersistedGithubContext(session, messages, fetchedEventKeys, complete) {
  const incomingByKey = new Map(messages.map((message) => [githubEventKey(message), message]));
  const seen = new Set;
  const reconciled = [];
  for (const message of session.messages ?? []) {
    const key = githubEventKey(message);
    if (key === undefined) {
      reconciled.push(message);
      continue;
    }
    const replacement = incomingByKey.get(key);
    if (replacement !== undefined && !seen.has(key)) {
      reconciled.push(replacement);
      seen.add(key);
    } else if (!fetchedEventKeys.has(key) && !seen.has(key)) {
      reconciled.push(complete ? deletedGithubMessage(message) : message);
      seen.add(key);
    }
  }
  for (const message of messages) {
    const key = githubEventKey(message);
    if (!seen.has(key)) {
      reconciled.push(message);
      seen.add(key);
    }
  }
  return { ...session, messages: reconciled };
}
function mergeGithubContext(session, messages, options = {}) {
  const fetchedEventKeys = options.fetchedEventKeys ?? new Set(messages.map((message) => githubEventKey(message)));
  const complete = options.complete ?? false;
  const existingMessages = session.messages ?? [];
  if (session.metadata?.github_context?.version === 1) {
    return reconcilePersistedGithubContext(session, messages, fetchedEventKeys, complete);
  }
  const firstHistoryIndex = existingMessages.findIndex((message) => message.role !== "system");
  const insertionIndex = firstHistoryIndex === -1 ? existingMessages.length : firstHistoryIndex;
  return {
    ...session,
    messages: [
      ...existingMessages.slice(0, insertionIndex),
      ...messages,
      ...existingMessages.slice(insertionIndex)
    ]
  };
}
function normalizeId(val) {
  return val === undefined ? undefined : String(val);
}
function buildOwnCommentIds(session, agentName) {
  const ownIds = new Set;
  for (const msg of session.messages ?? []) {
    const meta = msg.atoma_metadata;
    if (msg.role !== "assistant" || !meta || meta.github_comment_id === undefined)
      continue;
    if (meta.agent !== undefined && meta.agent !== agentName)
      continue;
    const id = normalizeId(meta.github_comment_id);
    if (id !== undefined)
      ownIds.add(id);
  }
  return ownIds;
}
function extractResultCommentAgent(event) {
  if (actorOfUserType(event.author_type) === "person")
    return;
  return event.agent;
}
function isSelfEvent(event, agentName, ownCommentIds) {
  const eventId = normalizeId(event.id);
  if (eventId !== undefined && ownCommentIds.has(eventId))
    return true;
  return extractResultCommentAgent(event) === agentName;
}
function filterEventsForAgent(events, agentName, ownCommentIds) {
  const filtered = [];
  for (const event of events) {
    if (actorOfUserType(event.author_type) === "machinery" && event.llm_context === "exclude") {
      console.error(`  Skipping operational notification from LLM context: id=${event.id}`);
      continue;
    }
    if (isSelfEvent(event, agentName, ownCommentIds)) {
      console.error(`  Skipping current agent comment from shared context: id=${event.id}`);
      continue;
    }
    filtered.push(event);
  }
  return filtered;
}
function agentReadsImages(agentDefPath) {
  if (!agentDefPath || !existsSync2(agentDefPath))
    return false;
  return /^vision:\s*true\s*$/m.test(readFileSync2(agentDefPath, "utf8"));
}
function contextLimitOf(agentDefPath) {
  if (!agentDefPath || !existsSync2(agentDefPath))
    return;
  const n = /^context_limit:\s*(\d+)\s*$/m.exec(readFileSync2(agentDefPath, "utf8"))?.[1];
  return n === undefined ? undefined : Number(n);
}
function eventToUserMessage(event, content) {
  return {
    role: "user",
    content,
    atoma_metadata: {
      source: "github",
      layer: GITHUB_CONTEXT_LAYER,
      event_type: event.event_type,
      id: event.id,
      author: event.author ?? "unknown",
      created_at: event.created_at ?? "",
      ...event.sha !== undefined ? { sha: event.sha } : {}
    }
  };
}
function canonicalStringify(value) {
  if (value === null || typeof value !== "object")
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map(canonicalStringify).join(",")}]`;
  const obj = value;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`).join(",")}}`;
}
function snapshotHashForEvents(events) {
  return createHash("sha256").update(canonicalStringify(events)).digest("hex");
}
function previousSnapshotHash(session) {
  return session.metadata?.github_context?.snapshot_hash;
}
function threadNumberOf(event) {
  const n = /#(\d+)/.exec(event?.content.split(`
`, 1)[0] ?? "")?.[1];
  return n === undefined ? undefined : Number(n);
}
function reconcileGithubSession(session, events, agentName, options = {}) {
  const ownCommentIds = buildOwnCommentIds(session, agentName);
  const filteredEvents = filterEventsForAgent(events, agentName, ownCommentIds);
  const currentHash = snapshotHashForEvents(filteredEvents);
  const previousHash = previousSnapshotHash(session);
  const persisted = session.metadata?.github_context?.version === 1;
  const rebuilding = !persisted;
  let shown = filteredEvents;
  let omittedKeys = session.metadata?.github_context?.omitted_event_keys ?? [];
  let omittedNote = session.metadata?.github_context?.omitted_note;
  if (rebuilding && options.contextLimit !== undefined) {
    const { kept, omitted } = fitToBudget(filteredEvents, budgetChars(options.contextLimit));
    shown = kept;
    omittedKeys = omitted.map(githubEventKeyFromEvent);
    omittedNote = omitted.length > 0 ? omissionNote(omitted, options.repo, threadNumberOf(filteredEvents[0])) : undefined;
  } else if (omittedKeys.length > 0) {
    const gone = new Set(omittedKeys);
    shown = filteredEvents.filter((event) => !gone.has(githubEventKeyFromEvent(event)));
  }
  const fetchImages = options.imageContent ?? contentWithImages;
  const contents = new Map;
  let imagesLeft = REBUILD_MAX_IMAGES;
  const newestFirst = [...shown].sort((a, b) => a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0);
  for (const event of newestFirst) {
    const text = event === shown[0] && omittedNote !== undefined ? `${event.content}

${omittedNote}` : event.content;
    if (!options.vision || rebuilding && imagesLeft <= 0) {
      contents.set(event, text);
      continue;
    }
    const content = fetchImages(text, rebuilding ? imagesLeft : undefined);
    if (rebuilding && Array.isArray(content))
      imagesLeft -= content.length - 1;
    contents.set(event, content);
  }
  const contextMessages = shown.map((event) => eventToUserMessage(event, contents.get(event)));
  const fetchedEventKeys = new Set(events.map(githubEventKeyFromEvent));
  let changedCount;
  if (previousHash === currentHash)
    changedCount = 0;
  else if (previousHash === undefined)
    changedCount = filteredEvents.length;
  else
    changedCount = 1;
  const mergedSession = mergeGithubContext(session, contextMessages, { fetchedEventKeys, complete: options.complete });
  mergedSession.metadata = {
    ...mergedSession.metadata,
    github_context: {
      ...mergedSession.metadata?.github_context,
      version: 1,
      snapshot_hash: currentHash,
      event_count: filteredEvents.length,
      agent: agentName,
      ...omittedKeys.length > 0 ? { omitted_event_keys: omittedKeys, omitted_note: omittedNote } : {}
    }
  };
  return {
    mergedSession,
    changedCount,
    snapshotHash: currentHash,
    eventCount: filteredEvents.length
  };
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      events: { type: "string" },
      "agent-name": { type: "string" },
      "agent-def": { type: "string" },
      session: { type: "string" },
      out: { type: "string" },
      "context-complete": { type: "string" }
    }
  });
  if (!values.events || !values["agent-name"] || !values.session || !values.out) {
    console.error("usage: reconcile-github-session.ts --events events.json --agent-name AGENT --session session.json --out session.json");
    process.exit(2);
  }
  const session = existsSync2(values.session) ? JSON.parse(readFileSync2(values.session, "utf8")) : { messages: [] };
  const events = JSON.parse(readFileSync2(values.events, "utf8"));
  const { mergedSession, changedCount, snapshotHash, eventCount } = reconcileGithubSession(session, events, values["agent-name"], {
    vision: agentReadsImages(values["agent-def"]),
    contextLimit: contextLimitOf(values["agent-def"]),
    repo: process.env.GITHUB_REPOSITORY,
    complete: values["context-complete"] === "true"
  });
  writeFileSync(values.out, JSON.stringify(mergedSession, null, 2) + `
`);
  writeStepOutput({
    new_event_count: changedCount,
    context_snapshot_hash: snapshotHash,
    context_event_count: eventCount,
    messages_before: mergedSession.messages?.length ?? 0,
    runs_before: Array.isArray(mergedSession.atoma_runs) ? mergedSession.atoma_runs.length : 0
  });
  console.error(`Context build complete: ${events.length} events fetched, ${eventCount} shared messages, changed=${changedCount}`);
}
if (import.meta.main)
  main();
export {
  agentReadsImages,
  contextLimitOf,
  mergeGithubContext,
  reconcileGithubSession,
  ref
};
