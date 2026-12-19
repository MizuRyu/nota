#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/write-issue-tree-dashboard.ts
import { parseArgs } from "util";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";

// src/domain/work/actor.ts
function actorFrom(declaresMachinery) {
  return declaresMachinery ? "machinery" : "person";
}

// src/adapters/github/actor.ts
function actorOfUserType(type) {
  return actorFrom((type ?? "").trim().toLowerCase() === "bot");
}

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
  record(args) {
    const key = endpointKey(args);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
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
    return `[gh-calls] total=${this.total} ${rows.map(([key, n]) => `${key}=${n}`).join(" ")}`;
  }
}

// src/adapters/github/gh.ts
var calls = new CallCounter;
var exitHookRegistered = false;
function countCall(args) {
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.on("exit", () => {
      const line = calls.summary();
      if (line !== "")
        console.error(line);
    });
  }
  calls.record(args);
}
function run(cmd, env) {
  const proc = Bun.spawnSync({
    cmd,
    stdout: "pipe",
    stderr: "pipe",
    ...env === undefined ? {} : { env }
  });
  return {
    code: proc.exitCode ?? 1,
    stdout: proc.stdout ? proc.stdout.toString("utf8").trim() : "",
    stderr: proc.stderr ? proc.stderr.toString("utf8").trim() : ""
  };
}
function ghCommand() {
  const fake = (process.env.ATOMATON_FAKE_GH ?? "").trim();
  return fake ? [process.execPath, fake] : ["gh"];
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
function runGh(args, env) {
  refuseDispatch(args);
  countCall(args);
  return run([...ghCommand(), ...args], env);
}
function ghRead(...args) {
  return retryRead(args, () => gh(...args));
}
var READ_RETRY_DELAY_MS = [2000, 6000];
function retryRead(argv, attempt) {
  let result = attempt();
  for (const delay of READ_RETRY_DELAY_MS) {
    if (result.code === 0 || !looksTransient(result))
      return result;
    console.error(`::warning::gh ${argv.slice(0, 2).join(" ")} failed transiently, retrying: ${result.stderr || result.stdout}`);
    Bun.sleepSync(delay);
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
  return run(["git", ...args]);
}

// src/domain/work/agent-name.ts
var AGENT_NAME_PATTERN = "[a-z][a-z0-9-]*";
var AGENT_NAME_RE = new RegExp(`^${AGENT_NAME_PATTERN}$`);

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
var ENDED_TAG = makeCompoundTag("ended", String.raw`(stopped|limit|done|handoff|waiting|refused) answers=(\d+) run=(\d+)`, (match) => {
  const verb = match[1];
  const answers = match[2];
  const run = match[3];
  if (verb === undefined || answers === undefined || run === undefined)
    return;
  return { verb, answers: Number(answers), run: Number(run) };
}, ({ verb, answers, run }) => `${verb} answers=${answers} run=${run}`, ({ verb }) => `atomaton:ended=${verb}`);
var TOOK_TAG = makeCompoundTag("took", String.raw`(\d+) run=(\d+)`, (match) => {
  const ask = match[1];
  const run = match[2];
  if (ask === undefined || run === undefined)
    return;
  return { ask: Number(ask), run: Number(run) };
}, ({ ask, run }) => `${ask} run=${run}`, ({ ask }) => `atomaton:took=${ask}`);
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
var RESUMED_BY_TAG = numericTag("resumed-by");
var NOTIFY_TAG = stringTag("notify", LOGIN_PATTERN);
var ORIGIN_AGENT_TAG = stringTag("origin-agent", AGENT_NAME_PATTERN);
var DISPATCH_TAG = stringTag("dispatch", AGENT_NAME_PATTERN);
var DISPATCHED_BY_TAG = stringTag("dispatched-by", AGENT_NAME_PATTERN);
var DISPATCHES_TAG = makeTag("dispatches", String.raw`\d+|self`, (raw) => raw === "self" ? { kind: "self" } : Number(raw) === 0 ? { kind: "body" } : { kind: "comment", id: Number(raw) }, (value) => value.kind === "self" ? "self" : value.kind === "body" ? "0" : String(value.id));
var NEXT_TAG = stringTag("next", AGENT_NAME_PATTERN);
var AGENT_TAG = stringTag("agent", AGENT_NAME_PATTERN);
var EXPIRY_HEAD_TAG = stringTag("expiry-head", "[0-9a-f]{7,40}");
var REPORT_HEAD_TAG = stringTag("report-head", "[0-9a-f]{7,40}");
var CHANGED_TAG = stringTag("changed", "yes|no");
var LLM_CONTEXT_TAG = stringTag("llm-context", "include|exclude");
var AGGREGATED_TAG = numericTag("aggregated");
var LINK_INVALIDATED_TAG = stringTag("link-invalidated", "[A-Za-z0-9_:@.+-]+");
var SUB_RESULT_TAG = numericTag("sub-result");
var HOLD_TAG = makeCompoundTag("hold", String.raw`validation(?: head=(\S+))?(?: ask=(\d+) run=(\d+))?`, (match) => {
  const head = match[1];
  const ask = match[2];
  const run = match[3];
  return {
    ...head !== undefined ? { head } : {},
    ...ask !== undefined ? { ask: Number(ask) } : {},
    ...run !== undefined ? { run: Number(run) } : {}
  };
}, (hold) => [
  "validation",
  hold.head !== undefined ? `head=${hold.head}` : "",
  hold.ask !== undefined && hold.run !== undefined ? `ask=${hold.ask} run=${hold.run}` : ""
].filter((part) => part !== "").join(" "), () => "atomaton:hold=validation");
var WORKFLOW_NOTICE_TAG = stringTag("workflow-notice", "posted");
var VALIDATION_REFUSED_TAG = stringTag("validation-refused", "[0-9a-f]{7,64}");
var DECLINED_UPDATE_TAG = stringTag("update-declined", "[A-Za-z0-9][A-Za-z0-9._+-]*");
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
    number title state stateReason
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
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/script-ref.ts
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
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
    people: "atomaton-dash.people",
    folded: "atomaton-dash.folded",
  };
  const SHOW_WORD = { active: "Active", needs: "Needs you", running: "Running", open: "Open", done: "Done", all: "All" };
  const SORT_WORD = { needs: "Needs you first", newest: "Newest first", oldest: "Oldest first", title: "Title A-Z" };
  const RANK = { needs: 3, running: 2, open: 1, done: 0 };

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

  const rememberedFolds = read(KEY.folded);
  const state = {
    show: read(KEY.show) || "active",
    sort: read(KEY.sort) || "needs",
    search: read(KEY.search) || "",
    people: json(read(KEY.people), { mode: "author", login: "" }),
    folded: new Set(json(rememberedFolds, [])),
  };
  let totals = { issues: 0, prs: 0 };
  let visible = { issues: 0, prs: 0 };

  const board = () => document.querySelector('[data-live="board"]');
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
    return row ? RANK[row.dataset.state] || 0 : 0;
  };

  /* ---------- what a row has to pass ---------- */
  function matches(row, ignoreShow) {
    const query = state.search.trim().toLowerCase().replace(/^#/, "");
    if (query) {
      const ttl = row.querySelector(".ttl");
      const title = ttl ? ttl.textContent.toLowerCase() : "";
      if (!title.includes(query) && row.dataset.num !== query) return false;
    }
    if (!ignoreShow && state.show !== "all") {
      const shown = row.dataset.state;
      if (state.show === "active" ? shown === "done" : shown !== state.show) return false;
    }
    if (state.people.login) {
      if (state.people.mode === "author") {
        if ((row.dataset.author || "") !== state.people.login) return false;
      } else if (!(row.dataset.commenters || "").split(/\s+/).includes(state.people.login)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Walk the tree bottom-up: a row shows when it matches, or when something under it
   * does. A row that is only there to hold a match is drawn as context, so the eye
   * can tell the answer from the path to it.
   */
  function visitNode(el) {
    if (!el) return false;
    const row = el.matches("details.node") ? el.querySelector(":scope > summary.row") : el;
    const self = matches(row, false);
    let shown = self;
    const box = el.querySelector(":scope > .children");
    if (box) {
      for (const child of [...box.children]) {
        if (child.matches("details.prfold") ? visitPrGroup(child) : visitNode(child)) shown = true;
      }
    }
    el.hidden = !shown;
    row.classList.toggle("context", shown && !self);
    if (self) visible.issues += 1;
    return shown;
  }

  function visitPrGroup(el) {
    let shown = 0;
    for (const row of el.querySelectorAll(":scope > .row.prrow")) {
      const ok = matches(row, false);
      row.hidden = !ok;
      if (ok) shown += 1;
    }
    el.hidden = shown === 0;
    const label = el.querySelector(".prsum b");
    if (label) label.textContent = String(shown);
    visible.prs += shown;
    return shown > 0;
  }

  /**
   * A tree with a match in it is shown whole \u2014 parents, children and pull requests \u2014
   * so the match is read in its context. Rows that did not match are drawn as context.
   */
  function revealTree(tree) {
    for (const el of tree.querySelectorAll("[hidden]")) el.hidden = false;
    for (const row of tree.querySelectorAll(".row")) {
      row.classList.toggle("context", !matches(row, false));
    }
    for (const group of tree.querySelectorAll("details.prfold")) {
      const label = group.querySelector(".prsum b");
      if (label) label.textContent = String(group.querySelectorAll(":scope > .row.prrow").length);
    }
  }

  function applyFilter() {
    visible = { issues: 0, prs: 0 };
    for (const tree of document.querySelectorAll("section.tree")) {
      const shown = visitNode(tree.firstElementChild);
      tree.hidden = !shown;
      if (shown) revealTree(tree);
    }
    drawCounts();
  }

  function countTotals() {
    totals = { issues: issueRows().length, prs: document.querySelectorAll(".row.prrow").length };
  }

  function drawCounts() {
    const line = document.querySelector('[data-live="counts"]');
    if (line) {
      line.innerHTML = "<b>" + visible.issues + "</b> of " + totals.issues + " issues \u00B7 <b>" +
        visible.prs + "</b> of " + totals.prs + " pull requests";
    }
    // The menu's own numbers follow the search and the person, so they say what the
    // Show filter is about to show rather than what the page was generated with.
    for (const item of document.querySelectorAll("#show .mitem")) {
      const want = item.dataset.show;
      let count = 0;
      for (const row of issueRows()) {
        const shown = row.dataset.state;
        if (!matches(row, true)) continue;
        if (want === "all" || (want === "active" ? shown !== "done" : shown === want)) count += 1;
      }
      const badge = item.querySelector(".n");
      if (badge) badge.textContent = String(count);
    }
    const empty = document.getElementById("empty");
    if (empty) empty.hidden = visible.issues + visible.prs > 0;
  }

  /* ---------- order ---------- */
  const COMPARE = {
    needs: (a, b) => rankOf(b) - rankOf(a) || updatedOf(b) - updatedOf(a),
    newest: (a, b) => updatedOf(b) - updatedOf(a),
    oldest: (a, b) => updatedOf(a) - updatedOf(b),
    title: (a, b) => (titleOf(a) < titleOf(b) ? -1 : titleOf(a) > titleOf(b) ? 1 : 0),
  };

  function sortChildren(parent, compare, roots) {
    const kids = [...parent.children].filter((child) =>
      roots ? child.matches("section.tree") : child.matches("details.node, details.prfold, .row"));
    const sorted = kids.slice().sort(compare);
    if (sorted.every((kid, i) => kid === kids[i])) return;
    // Whatever is not being sorted -- the footer, the empty notice -- stays last.
    const anchor = [...parent.children].find((child) => !kids.includes(child)) || null;
    for (const kid of sorted) parent.insertBefore(kid, anchor);
  }

  function applySort() {
    const compare = COMPARE[state.sort] || COMPARE.needs;
    const main = board();
    if (main) sortChildren(main, compare, true);
    for (const box of document.querySelectorAll(".children")) sortChildren(box, compare, false);
  }

  /* ---------- folds ---------- */
  const foldKey = (details) => {
    const head = details.querySelector(":scope > summary .num") || details.querySelector(".num");
    return (details.classList.contains("prfold") ? "p:" : "n:") + (head ? head.textContent.replace("#", "") : "");
  };
  const rememberFolds = () => write(KEY.folded, JSON.stringify([...state.folded]));

  function applyFolds() {
    for (const details of document.querySelectorAll("details.node, details.prfold")) {
      const open = !state.folded.has(foldKey(details));
      if (details.open !== open) details.open = open;
    }
  }

  document.addEventListener("toggle", (event) => {
    const details = event.target;
    if (!details || !details.matches || !details.matches("details.node, details.prfold")) return;
    if (details.open) state.folded.delete(foldKey(details));
    else state.folded.add(foldKey(details));
    rememberFolds();
  }, true);

  for (const [id, open] of [["expandall", true], ["collapseall", false]]) {
    const button = document.getElementById(id);
    if (!button) continue;
    button.addEventListener("click", () => {
      state.folded.clear();
      if (!open) for (const details of document.querySelectorAll("details.node, details.prfold")) state.folded.add(foldKey(details));
      rememberFolds();
      applyFolds();
    });
  }

  /* ---------- the controls ---------- */
  function drawControls() {
    for (const item of document.querySelectorAll("#show .mitem")) item.classList.toggle("on", item.dataset.show === state.show);
    const showValue = document.querySelector("#show .val");
    if (showValue) showValue.textContent = SHOW_WORD[state.show] || "Active";
    for (const item of document.querySelectorAll("#sort .mitem")) item.classList.toggle("on", item.dataset.sort === state.sort);
    const sortValue = document.querySelector("#sort .val");
    if (sortValue) sortValue.textContent = SORT_WORD[state.sort] || SORT_WORD.needs;
    for (const tab of document.querySelectorAll("#people .pm")) tab.classList.toggle("on", tab.dataset.mode === state.people.mode);
    for (const list of document.querySelectorAll("#people .mlist")) list.hidden = list.dataset.mode !== state.people.mode;
    for (const item of document.querySelectorAll("#people .mitem")) {
      item.classList.toggle("on", (item.dataset.login || "") === (state.people.login || ""));
    }
  }

  function closeMenus() {
    for (const details of document.querySelectorAll(".filters details[open]")) details.open = false;
  }

  const savePeople = () => write(KEY.people, JSON.stringify(state.people));

  const search = document.querySelector(".search input");
  if (search) {
    search.value = state.search;
    search.addEventListener("input", () => {
      state.search = search.value;
      write(KEY.search, state.search);
      applyFilter();
    });
  }

  document.addEventListener("click", (event) => {
    const target = event.target;
    const control = target.closest ? target.closest("[data-show], [data-sort], [data-mode], [data-login], #clearall") : null;
    if (!control) {
      // A click anywhere but a control closes an open menu -- unless it is the menu's
      // own summary being clicked, which the browser has just opened.
      if (!(target.closest && target.closest("details.scope"))) closeMenus();
      return;
    }
    event.preventDefault();
    if (control.id === "clearall") {
      state.search = "";
      state.show = "active";
      state.people = { mode: "author", login: "" };
      if (search) search.value = "";
      write(KEY.search, "");
      write(KEY.show, state.show);
      savePeople();
    } else {
      if (control.dataset.show) {
        state.show = control.dataset.show;
        write(KEY.show, state.show);
      }
      if (control.dataset.sort) {
        state.sort = control.dataset.sort;
        write(KEY.sort, state.sort);
      }
      if (control.dataset.mode) {
        state.people.mode = control.dataset.mode;
        savePeople();
      }
      if (control.hasAttribute("data-login")) {
        const login = control.dataset.login || "";
        state.people.login = state.people.login === login ? "" : login;
        savePeople();
      }
    }
    closeMenus();
    applyAll();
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

  /* ---------- one pass, and one after every swap ---------- */
  function applyAll() {
    countTotals();
    applySort();
    applyFolds();
    drawControls();
    applyFilter();
  }

  // A phone's first visit folds the pull-request groups; from then on the remembered
  // set is the answer to what is open, and no default is applied over it.
  if (rememberedFolds === null && matchMedia("(max-width: 900px)").matches) {
    for (const details of document.querySelectorAll("details.prfold")) state.folded.add(foldKey(details));
    rememberFolds();
  }
  applyAll();

  /* ---------- keeping the page current without a reload ----------
     Every 10s, and the moment the tab comes back, fetch this same URL and compare the
     build stamp on <body>. When it moved, replace the regions the generator owns and
     run the pass above over the new DOM, so the search, the sort and the folds the
     person chose survive the new data. */
  (function keepCurrent() {
    const POLL = 10000;
    const MAX = 300000;
    const REGIONS = ["meta", "counts", "board"];
    let timer;
    let fails = 0;
    let swaps = 0;
    window.__atomatonSwaps = 0;

    const stamp = (root) => {
      const body = (root || document).body;
      return body ? body.dataset.build || "" : "";
    };

    async function tick() {
      clearTimeout(timer);
      if (!document.hidden) {
        try {
          // 'no-cache' revalidates rather than trusting the cache: an unchanged page
          // answers 304 and costs a few hundred bytes, not the whole board.
          const response = await fetch(location.href, { cache: "no-cache" });
          if (!response.ok) throw new Error(String(response.status));
          const next = new DOMParser().parseFromString(await response.text(), "text/html");
          if (stamp(next) !== stamp()) swap(next);
          fails = 0;
        } catch (error) {
          fails += 1;
        }
      }
      timer = setTimeout(tick, Math.min(POLL * Math.pow(2, fails), MAX));
    }

    function swap(next) {
      const y = window.scrollY;
      // a menu open in the old DOM has nowhere to be in the new one
      closeMenus();
      for (const name of REGIONS) {
        const here = document.querySelector('[data-live="' + name + '"]');
        const theirs = next.querySelector('[data-live="' + name + '"]');
        if (here && theirs) here.replaceWith(document.importNode(theirs, true));
      }
      document.body.dataset.build = stamp(next);
      applyAll();
      window.scrollTo(0, y);
      window.__atomatonSwaps = ++swaps;
      const dot = document.getElementById("live-dot");
      if (dot) {
        dot.classList.add("swap");
        setTimeout(() => dot.classList.remove("swap"), 900);
      }
    }

    document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
    tick();
  })();
})();
`;

// src/domain/record/issue-tree-dashboard.ts
var STATE_ORDER = ["done", "open", "running", "needs"];
var IN_PROGRESS_LABEL = "atomaton/in-progress";
var WAITING_LABEL = "atomaton/waiting-for-person";
var STATE_WORD = {
  needs: "needs you",
  running: "running",
  open: "open",
  done: "done"
};
var STATE_VAR = {
  needs: "--need",
  running: "--run",
  open: "--open",
  done: "--done"
};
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
function ageOf(updatedAt, now) {
  const minutes = Math.max(1, Math.round((now - Date.parse(updatedAt)) / 60000));
  if (minutes < 60)
    return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24)
    return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}
function escapeHtml(s) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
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
  return { issue, state, dominant: state, children: [] };
}
function recomputeDominant(node) {
  node.dominant = strongestState([node.state, ...node.children.map(recomputeDominant)]);
  return node.dominant;
}
function rowAttributes(kind, row) {
  return [
    `data-kind="${kind}"`,
    `data-num="${row.number}"`,
    `data-state="${row.state}"`,
    `data-updated="${Date.parse(row.updatedAt)}"`,
    `data-author="${escapeHtml(row.author?.login ?? "")}"`,
    `data-commenters="${escapeHtml(row.commenters.map((c) => c.login).join(" "))}"`
  ].join(" ");
}
function stateChip(state) {
  const color = STATE_VAR[state];
  return `<span class="state ${state}"><span class="pip" style="background:var(${color})"></span>${STATE_WORD[state]}</span>`;
}
function agentCell(agent, labels) {
  const live = labels.includes(IN_PROGRESS_LABEL);
  if (!agent)
    return `<span class="agent none">\u2014</span>`;
  const title = live ? `${agent} is on it now` : `no run is on it. Last run: ${agent}`;
  return `<span class="agent${live ? " live" : ""}" title="${escapeHtml(title)}"><span class="dot"></span>${escapeHtml(agent)}</span>`;
}
function ciChip(pr) {
  if (pr.state === "MERGED")
    return `<span class="ci ci-merged"><span class="mark">\u2713</span>merged</span>`;
  if (pr.state === "CLOSED")
    return `<span class="ci ci-draft"><span class="mark">\u2715</span>closed</span>`;
  if (pr.draft)
    return `<span class="ci ci-draft"><span class="mark">\u25CC</span>draft</span>`;
  if (pr.checks === "FAILURE")
    return `<span class="ci ci-fail"><span class="mark">\u2717</span>CI failing</span>`;
  if (pr.checks === "SUCCESS")
    return `<span class="ci ci-green"><span class="mark">\u2713</span>CI green</span>`;
  return `<span class="ci ci-run"><span class="mark">\u25F7</span>CI running</span>`;
}
function avatar(person, small, what) {
  const cls = `av${small === " full" ? "" : small}`;
  const href = `https://github.com/${escapeHtml(person.login)}`;
  const title = `${what} @${person.login}`;
  const url = person.avatarUrl ?? "";
  const inner = url.startsWith("https://") ? `<img src="${escapeHtml(url)}" alt="" loading="lazy">` : escapeHtml(person.login.slice(0, 1).toUpperCase());
  return `<a class="${cls}" href="${href}" title="${escapeHtml(title)}">${inner}</a>`;
}
function whoCell(author, commenters) {
  const people = [
    author ? avatar(author, " full", "opened by") : "",
    ...commenters.filter((c) => c.login !== author?.login).slice(0, 2).map((c) => avatar(c, " sm", "comment by"))
  ].filter((s) => s !== "");
  return `<span class="who">${people.join("")}</span>`;
}
function meter(children) {
  if (children.length === 0)
    return "";
  const perState = new Map;
  for (const child of children)
    perState.set(child.state, (perState.get(child.state) ?? 0) + 1);
  const segments = STATE_ORDER.slice().reverse().map((state) => {
    const count = perState.get(state);
    if (!count)
      return "";
    const cssVar = { needs: "need-bar", running: "run-bar", open: "open-bar", done: "done-bar" }[state];
    return `<i style="flex:${count};background:var(--${cssVar})"></i>`;
  }).join("");
  const done = perState.get("done") ?? 0;
  return `<span class="meter">${segments}</span><span class="t">${done}/${children.length}</span>`;
}
function hasBody(node) {
  return node.children.length > 0 || node.issue.prs.length > 0;
}
function issueNode(node, page, isRoot) {
  const { issue, dominant } = node;
  const classes = `row${isRoot ? " root" : ""} ${dominant}`;
  const attrs = rowAttributes("issue", {
    number: issue.number,
    state: dominant,
    author: issue.author,
    commenters: issue.commenters,
    updatedAt: issue.updatedAt
  });
  const cells = [
    `<span class="caret"></span>`,
    `<span class="id"><a class="num" href="${issueUrl(page.repo, issue.number)}">#${issue.number}</a></span>`,
    stateChip(dominant),
    `<span class="issue"><a class="ttl" href="${issueUrl(page.repo, issue.number)}">${escapeHtml(issue.title)}</a></span>`,
    `<span class="on">${agentCell(issue.agent, issue.labels)}</span>`,
    `<span class="prog">${meter(node.children)}</span>`,
    whoCell(issue.author, issue.commenters),
    `<span class="age">${ageOf(issue.updatedAt, page.now)}</span>`
  ].join(`
`);
  if (!hasBody(node))
    return `<div class="${classes}" ${attrs}>
${cells}
</div>`;
  const body = [
    issue.prs.length > 0 ? prGroup(issue.prs, page) : "",
    ...node.children.map((child) => issueNode(child, page, false))
  ].filter((s) => s !== "").join(`
`);
  return [
    `<details class="node" open>`,
    `<summary class="${classes}" ${attrs}>`,
    cells,
    `</summary>`,
    `<div class="children">`,
    body,
    `</div>`,
    `</details>`
  ].join(`
`);
}
function prGroup(prs, page) {
  const ordered = prs.slice().sort((a, b) => STATE_ORDER.indexOf(classifyPr(b)) - STATE_ORDER.indexOf(classifyPr(a)) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.number - a.number);
  return [
    `<details class="prfold" open>`,
    `<summary class="prsum"><span class="tri"></span>Pull requests \xB7 <b>${ordered.length}</b></summary>`,
    ...ordered.map((pr) => prRow(pr, page)),
    `</details>`
  ].join(`
`);
}
function prRow(pr, page) {
  const state = classifyPr(pr);
  const url = prUrl(page.repo, pr.number);
  const classes = `row prrow${state === "done" ? " done" : ""}`;
  const attrs = rowAttributes("pr", {
    number: pr.number,
    state,
    author: pr.author,
    commenters: pr.commenters,
    updatedAt: pr.updatedAt
  });
  const cells = [
    `<span class="caret"></span>`,
    `<span class="id"><a class="plabel" href="${url}" title="${escapeHtml(pr.title)}">PR</a><a class="num" href="${url}">#${pr.number}</a></span>`,
    stateChip(state),
    `<span class="issue"><a class="ttl" href="${url}" title="${escapeHtml(pr.title)}">${escapeHtml(pr.title)}</a></span>`,
    `<span class="on">${agentCell(pr.agent, pr.labels)}${ciChip(pr)}</span>`,
    `<span class="prog"></span>`,
    whoCell(pr.author, pr.commenters),
    `<span class="age">${ageOf(pr.updatedAt, page.now)}</span>`
  ].join(`
`);
  return `<div class="${classes}" ${attrs}>
${cells}
</div>`;
}
function peopleOf(issues) {
  const authors = new Map;
  const commenters = new Map;
  const add = (into, person) => {
    if (!person.login)
      return;
    const seen = into.get(person.login);
    if (seen) {
      seen.count += 1;
      seen.person = { login: person.login, avatarUrl: person.avatarUrl ?? seen.person.avatarUrl };
    } else {
      into.set(person.login, { person, count: 1 });
    }
  };
  for (const issue of issues) {
    if (issue.author)
      add(authors, issue.author);
    for (const c of issue.commenters)
      add(commenters, c);
    for (const pr of issue.prs) {
      if (pr.author)
        add(authors, pr.author);
      for (const c of pr.commenters)
        add(commenters, c);
    }
  }
  const rank = (list) => [...list.values()].sort((a, b) => b.count - a.count || a.person.login.localeCompare(b.person.login)).slice(0, 15);
  return { authors: rank(authors), commenters: rank(commenters) };
}
function peopleItems(tallies, selected) {
  return tallies.map(({ person, count }) => [
    `<a class="mitem${person.login === selected ? " on" : ""}" href="#" data-login="${escapeHtml(person.login)}">`,
    avatar(person, " sm", "select"),
    `<span class="mname">${escapeHtml(person.login)}</span><span class="n">${count}</span>`,
    `</a>`
  ].join("")).join(`
`);
}
var SHOW_ITEMS = [
  { id: "active", word: "Active" },
  { id: "needs", word: "Needs you", pip: "var(--need)" },
  { id: "running", word: "Running", pip: "var(--run)" },
  { id: "open", word: "Open", pip: "var(--open)" }
];
var SHOW_MORE = [
  { id: "done", word: "Done", pip: "#A2AAB6" },
  { id: "all", word: "All" }
];
var SORT_ITEMS = [
  { id: "needs", word: "Needs you first" },
  { id: "newest", word: "Newest first" },
  { id: "oldest", word: "Oldest first" },
  { id: "title", word: "Title A\u2013Z" }
];
function menuItem(item, count, on, attr) {
  const pip = item.pip ? `<span class="pip" style="background:${item.pip}"></span>` : "";
  const badge = count === undefined ? "" : `<span class="n">${count}</span>`;
  return `<a class="mitem${on ? " on" : ""}" href="#" ${attr}="${item.id}">${pip}<span class="mname">${item.word}</span>${badge}</a>`;
}
function renderDashboard(issues, meta, now) {
  const forest = buildForest(issues);
  const page = { repo: meta.repo, now };
  const byState = { needs: 0, running: 0, open: 0, done: 0 };
  let prTotal = 0;
  const tally = (node) => {
    byState[node.dominant] += 1;
    prTotal += node.issue.prs.length;
    node.children.forEach(tally);
  };
  forest.forEach(tally);
  const showCount = (id) => id === "all" ? issues.length : id === "active" ? byState.needs + byState.running + byState.open : byState[id];
  const people = peopleOf(issues);
  const repoUrl = `https://github.com/${meta.repo}`;
  const [owner, name] = meta.repo.split("/");
  const runNumber = meta.runNumber === undefined ? "" : escapeHtml(meta.runNumber);
  const runUrl = meta.runNumber !== undefined && /^\d+$/.test(meta.runNumber) ? `${repoUrl}/actions/runs/${meta.runNumber}` : "";
  const runLabel = runNumber === "" ? "" : ` \xB7 ${runUrl ? `<a href="${runUrl}">run #${runNumber}</a>` : `run #${runNumber}`}`;
  const generated = escapeHtml(meta.generatedAtUtc);
  const trees = forest.length === 0 ? `  <p class="lede">No issues yet.</p>` : forest.map((node) => `  <section class="tree">
${issueNode(node, page, true)}
  </section>`).join(`
`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(meta.repo)} \u2014 issue trees</title>
${faviconLink(meta.logoSvg)}
<style>${CSS}</style>
</head>
<body data-build="${runNumber}-${now}">

<header class="bar">
  <div class="wrap bar-inner" data-live="meta">
    <div>
      <a class="repo" href="${repoUrl}">${escapeHtml(owner ?? "")} / ${escapeHtml(name ?? "")}</a>
      <div class="headline">
        <h1>Issue trees</h1>
        <a class="needpill" href="#" data-show="needs"><span class="pip"></span>${byState.needs} need you</a>
      </div>
    </div>
    <div class="head-right">
      <a class="btn-new" href="${repoUrl}/issues/new">
        <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><path d="M6.5 1v11M1 6.5h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        New issue
      </a>
      <div class="bar-meta">
        Updated ${generated} UTC${runLabel}
        \xB7 <span class="live" id="live-dot"><span class="pulse"></span>auto</span><br>
        ${forest.length} trees \xB7 ${issues.length} issues \xB7 ${prTotal} pull requests
      </div>
    </div>
  </div>
</header>

<div class="filters">
  <div class="wrap" style="position:relative">
    <div class="fbar">
      <details class="scope" id="show">
        <summary class="ctl">Show: <span class="val">Active</span> <span class="n">${showCount("active")}</span> <span class="caret-d"></span></summary>
        <div class="menu">
${SHOW_ITEMS.map((item) => `          ${menuItem(item, showCount(item.id), item.id === "active", "data-show")}`).join(`
`)}
          <div class="mrule"></div>
${SHOW_MORE.map((item) => `          ${menuItem(item, showCount(item.id), false, "data-show")}`).join(`
`)}
        </div>
      </details>
      <span class="result" data-live="counts"><b>${issues.length}</b> of ${issues.length} issues \xB7 <b>${prTotal}</b> of ${prTotal} pull requests</span>
    </div>
    <div class="fbar">
      <label class="search">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.4 9.4L13 13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        <input type="search" placeholder="Search titles and #numbers" aria-label="Search issues by title or number">
        <kbd>/</kbd>
      </label>
      <details class="scope" id="people" style="margin-left:auto">
        <summary class="ctl">
          <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true"><circle cx="6.5" cy="4.2" r="2.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M1.6 12c.5-2.4 2.5-3.8 4.9-3.8s4.4 1.4 4.9 3.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
          People <span class="caret-d"></span>
        </summary>
        <div class="menu">
          <div class="pmodes">
            <a class="pm on" href="#" data-mode="author">Author</a>
            <a class="pm" href="#" data-mode="commenter">Commenter</a>
          </div>
          <div class="mrule"></div>
          <a class="mitem on" href="#" data-login=""><span class="mname">Anyone</span></a>
          <div class="mlist" data-mode="author">
${peopleItems(people.authors, "")}
          </div>
          <div class="mlist" data-mode="commenter" hidden>
${peopleItems(people.commenters, "")}
          </div>
        </div>
      </details>
      <details class="scope" id="sort">
        <summary class="ctl"><span class="pre">Sort: </span><span class="val">Needs you first</span> <span class="caret-d"></span></summary>
        <div class="menu">
${SORT_ITEMS.map((item) => `          ${menuItem(item, undefined, item.id === "needs", "data-sort")}`).join(`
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

<main class="wrap" data-live="board">
${trees}

  <footer>
    <div class="legend">
      <span><i style="background:var(--need)"></i>needs you</span>
      <span><i style="background:var(--run)"></i>running</span>
      <span><i style="background:var(--open)"></i>open</span>
      <span><i style="background:#A2AAB6"></i>done</span>
      <span><span class="prlbl">PR</span>pull request</span>
    </div>
    <span>Click a row to fold it \xB7 the bar counts that issue's own sub-issues</span>
    <span style="margin-left:auto">Generated by Atomaton \xB7 as of ${generated} UTC</span>
  </footer>
  <div class="empty" id="empty" hidden>
    <p>Nothing matches this search and filter.</p>
    <a class="ctl" href="#" id="clearall">Clear the filters</a>
  </div>
</main>

<script>${DASHBOARD_SCRIPT}</script>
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

  /* the scope dropdown \u2014 one control, six views */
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

  /* the people popover */
  .pop{position:absolute;z-index:30;width:260px;padding:10px;border:1px solid var(--line);border-radius:10px;
       background:var(--paper);box-shadow:var(--shadow)}
  .pop h4{margin:0 0 6px;padding:0 6px;font:10.5px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink3)}
  .pmodes{display:flex;gap:2px;padding:0 4px}
  .pm{display:inline-block;padding:3px 7px;border-radius:6px;font-size:11.5px;color:var(--ink2);text-decoration:none}
  .pm.on{background:var(--ink);color:var(--paper)}
  .pm:hover{background:var(--hover)}
  .pm.on:hover{filter:brightness(.92)}
  .prow{display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:6px;text-decoration:none;color:var(--ink)}
  .prow:hover{background:var(--hover)}
  .prow .login{flex:1;font-size:12.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .prow .c{font:11px/1 var(--mono);color:var(--ink3)}
  .prow .tick{width:14px;height:14px;border-radius:4px;border:1.5px solid var(--edge);flex:none}
  .prow.on .tick{background:var(--run);border-color:var(--run);box-shadow:inset 0 0 0 2px var(--paper)}
  .pop .rule{height:1px;background:var(--line-soft);margin:8px 0}
  .pop .foot{padding:4px 6px 0;font-size:11.5px;color:var(--ink3)}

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
  .prsum{display:none}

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
    .pop{left:14px;right:14px;width:auto}
    .scope .menu{width:min(260px,calc(100vw - 28px))}
    main.wrap{padding-top:10px}
    .row{grid-template-columns:14px auto minmax(0,1fr);align-items:start;gap:4px 8px;padding:9px 12px 9px 8px}
    .row > .caret{grid-column:1;grid-row:1;padding-top:7px}
    .row > .state{grid-column:2;grid-row:1}
    .row > .id{grid-column:2;grid-row:2;padding-left:2px}
    .row > .issue{grid-column:3;grid-row:1 / 3}
    .row > .on{grid-column:2 / 4;grid-row:3;margin-top:4px}
    .row > .prog{grid-column:2;grid-row:4;margin-top:2px}
    .row > .who{grid-column:2 / 4;grid-row:4;justify-self:end}
    .row > .age{grid-column:3;grid-row:2;justify-self:end;font-size:11px}
    .issue .ttl{white-space:normal}
    .children{margin-left:14px}
    .children .row{padding-left:8px}
    .children .children{margin-left:8px}
    .av{width:18px;height:18px}.av.sm{width:16px;height:16px}
    /* the pull requests of an issue fold under one line */
    .prsum{display:flex;align-items:center;gap:8px;padding:8px 12px 8px 10px;font-size:11.5px;color:var(--ink3);
           cursor:pointer;list-style:none;border-top:1px solid var(--line-soft)}
    .prsum::-webkit-details-marker{display:none}
    .prsum .tri{width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;
                border-top:5px solid var(--ink3);transition:transform .12s}
    details.prfold:not([open]) > .prsum .tri{transform:rotate(-90deg)}
    .prsum b{font-weight:600;color:var(--pr);font-family:var(--mono);font-size:11px}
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
    /* no agent and no CI: the row does not need its third band */
    .row:not(:has(.agent:not(.none))) > .on{display:none}
    .row:not(:has(.agent:not(.none))) > .who{grid-area:1 / 3;justify-self:end;margin:0}
    .row:not(:has(.agent:not(.none))) > .age{grid-area:1 / 4}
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
  /* The People menu lists up to fifteen logins; it scrolls rather than covering the tree. */
  #people .menu{max-height:60vh;overflow:auto}
`;

// src/domain/record/issue-tree-dashboard-data.ts
var DASHBOARD_DATA_SCHEMA_VERSION = 1;
function issueOf(node, repo) {
  const { issue } = node;
  return {
    number: issue.number,
    title: issue.title,
    url: issueUrl(repo, issue.number),
    state: classifyState(issue),
    parent: issue.parentNumber ?? null,
    children: node.children.map((child) => issueOf(child, repo)),
    progress: {
      done: node.children.filter((child) => child.state === "done").length,
      total: node.children.length
    },
    updatedAt: issue.updatedAt,
    prs: issue.prs.map((pr) => ({
      number: pr.number,
      title: pr.title,
      url: prUrl(repo, pr.number),
      state: pr.state,
      draft: pr.draft,
      checks: pr.checks,
      updatedAt: pr.updatedAt
    }))
  };
}
function renderDashboardData(issues, meta, generatedAt) {
  return {
    schemaVersion: DASHBOARD_DATA_SCHEMA_VERSION,
    repo: meta.repo,
    generatedAt,
    ...meta.runNumber === undefined ? {} : { runNumber: meta.runNumber },
    issues: buildForest(issues).map((node) => issueOf(node, meta.repo))
  };
}

// assets/logo.svg
var logo_default = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><style> .ink { stroke: #15191F } @media (prefers-color-scheme: dark) { .ink { stroke: #F7F7F5 } } </style><g class="ink" fill="none" stroke-width="17" stroke-linecap="round"><circle cx="47.25" cy="48" r="27.5"/><path d="M74.75 12 V84" stroke-linecap="butt"/></g></svg>
`;

// src/entrypoints/machinery/write-issue-tree-dashboard.ts
var ref = defineScript(import.meta.url);
var BRANCH = "atomaton-dashboard";
var PAGE_PATH = "index.html";
var DATA_PATH = "data.json";
var CLOSED_CEILING = 400;
var MAX_PAGES2 = 60;
var COMMENTS = 3;
var COMMENTERS_SHOWN = 2;
function repoCoordinates(repo) {
  const [owner, name] = repo.split("/", 2);
  if (!owner || !name)
    throw new Error(`--repo must be OWNER/REPO, got ${repo}`);
  return { owner, name };
}
var ISSUES_QUERY = `
  query($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      issues(first: 80, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, CLOSED]) {
        pageInfo { hasNextPage endCursor }
        nodes {
          number title state updatedAt
          labels(first: 40) { nodes { name } }
          author { login avatarUrl }
          comments(last: ${COMMENTS}) { nodes { author { login avatarUrl } body } }
        }
      }
    }
  }`;
var PRS_QUERY = `
  query($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequests(first: 80, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, MERGED, CLOSED]) {
        pageInfo { hasNextPage endCursor }
        nodes {
          number title state isDraft updatedAt body headRefName
          labels(first: 40) { nodes { name } }
          author { login avatarUrl }
          comments(last: ${COMMENTS}) { nodes { author { login avatarUrl } body } }
          commits(last: 1) { nodes { commit { status { state } checkSuites(first: 10) { nodes { conclusion } } } } }
        }
      }
    }
  }`;
function walk(kind, coords, read) {
  const issues = [];
  const prs = [];
  let cursor = null;
  for (let page = 0;page < MAX_PAGES2; page++) {
    const data = read(kind === "issues" ? ISSUES_QUERY : PRS_QUERY, {
      owner: coords.owner,
      name: coords.name,
      cursor: cursor ?? ""
    });
    const conn = data.repository?.[kind];
    if (!conn)
      break;
    if (kind === "issues")
      issues.push(...conn.nodes);
    else
      prs.push(...conn.nodes);
    if (!conn.pageInfo.hasNextPage || conn.pageInfo.endCursor === null)
      break;
    cursor = conn.pageInfo.endCursor;
    if (kind === "issues") {
      const closed = issues.filter((i) => i.state === "CLOSED").length;
      if (closed >= CLOSED_CEILING)
        break;
    }
  }
  return { issues, prs };
}
function checksOf(pr) {
  const commit = pr.commits.nodes[0]?.commit;
  const status = commit?.status?.state ?? "PENDING";
  const conclusions = commit?.checkSuites?.nodes.map((s) => s.conclusion) ?? [];
  if (status === "FAILURE" || status === "ERROR" || conclusions.some((c) => c === "FAILURE" || c === "TIMED_OUT" || c === "CANCELLED" || c === "ACTION_REQUIRED")) {
    return "FAILURE";
  }
  if (status === "SUCCESS" && (conclusions.length === 0 || conclusions.every((c) => c === "SUCCESS" || c === "SKIPPED" || c === "NEUTRAL"))) {
    return "SUCCESS";
  }
  if (status === "PENDING" || status === "EXPECTED" || conclusions.length === 0)
    return "PENDING";
  return "PENDING";
}
function issuesForPr(pr) {
  const found = new Set;
  const branch = /(?:^|\/)issue-(\d+)(?:$|-)/.exec(pr.headRefName);
  if (branch)
    found.add(Number(branch[1]));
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
function issueDataOf(issue, parentNumber) {
  return {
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
  return {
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
function collectIssues(coords, read = ghGraphqlRead) {
  const { issues: rawIssues } = walk("issues", coords, read);
  const { prs: rawPrs } = walk("pullRequests", coords, read);
  const byIssue = new Map(rawIssues.map((i) => [i.number, []]));
  for (const pr of rawPrs) {
    const data = prDataOf(pr);
    for (const number of issuesForPr(pr))
      byIssue.get(number)?.push(data);
  }
  const parents = replayedParents(`${coords.owner}/${coords.name}`, rawIssues.map((i) => i.number), read);
  return rawIssues.map((issue) => ({
    ...issueDataOf(issue, parents.get(issue.number)),
    prs: byIssue.get(issue.number) ?? []
  }));
}
function utcClock(now) {
  return new Date(now).toISOString().slice(11, 16);
}
function log(message) {
  console.error(`[dashboard] ${message}`);
}
function pushPage(files, message) {
  const worktreeDir = mkdtempSync(`${tmpdir()}/atomaton-dashboard-wt-`);
  const inTree = (...args) => gitRun("-C", worktreeDir, ...args);
  const writeAndCommit = () => {
    for (const [path, content] of Object.entries(files))
      writeFileSync(`${worktreeDir}/${path}`, content);
    inTree("add", ...Object.keys(files));
    if (inTree("diff", "--cached", "--quiet").code === 0)
      return;
    if (inTree("commit", "-m", message).code !== 0)
      return "could not commit the page";
    return;
  };
  try {
    if (gitRun("ls-remote", "--exit-code", "origin", BRANCH).code !== 0) {
      gitRun("config", "user.email", "action@github.com");
      gitRun("config", "user.name", "GitHub Actions");
      const treeCommit = gitRun("commit-tree", "4b825dc642cb6eb9a060e54bf8d69288fbee4904", "-m", `init: ${BRANCH} dashboard`);
      if (treeCommit.code !== 0 || !treeCommit.stdout) {
        return `could not start ${BRANCH}: commit-tree failed ${treeCommit.stderr || treeCommit.stdout || "(no output)"}`;
      }
      const created = gitRun("push", "origin", `${treeCommit.stdout}:refs/heads/${BRANCH}`);
      if (created.code !== 0)
        return `could not create ${BRANCH}: ${created.stderr || created.stdout}`;
    }
    const fetched = gitRun("fetch", "origin", BRANCH);
    if (fetched.code !== 0)
      return `could not fetch ${BRANCH}: ${fetched.stderr || fetched.stdout}`;
    if (gitRun("worktree", "add", "--detach", worktreeDir, `origin/${BRANCH}`).code !== 0) {
      return `could not check out ${BRANCH}`;
    }
    inTree("config", "user.email", "action@github.com");
    inTree("config", "user.name", "GitHub Actions");
    const committed = writeAndCommit();
    if (committed)
      return committed;
    const pushed = inTree("push", "origin", `HEAD:${BRANCH}`);
    if (pushed.code !== 0) {
      inTree("fetch", "origin", BRANCH);
      inTree("reset", "--hard", `origin/${BRANCH}`);
      const again = writeAndCommit();
      if (again)
        return again;
      const retried = inTree("push", "origin", `HEAD:${BRANCH}`);
      if (retried.code !== 0)
        return `could not push to ${BRANCH}: ${retried.stderr || retried.stdout}`;
    }
    return;
  } finally {
    rmSync(worktreeDir, { recursive: true, force: true });
  }
}
async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      repo: { type: "string" },
      "run-number": { type: "string" },
      stdout: { type: "boolean", default: false },
      json: { type: "boolean", default: false }
    }
  });
  const repo = values.repo ?? process.env.GITHUB_REPOSITORY ?? "";
  if (!repo)
    throw new Error("no --repo and no GITHUB_REPOSITORY: nowhere to read the issues from");
  const runNumber = values["run-number"];
  const now = Date.now();
  const coords = repoCoordinates(repo);
  const issues = collectIssues(coords);
  const meta = {
    repo,
    logoSvg: logo_default,
    generatedAtUtc: utcClock(now),
    runNumber
  };
  const html = renderDashboard(issues, meta, now);
  const data = `${JSON.stringify(renderDashboardData(issues, meta, new Date(now).toISOString()), null, 2)}
`;
  if (values.stdout) {
    console.log(values.json ? data : html);
    return;
  }
  const message = runNumber === undefined ? `dashboard: between runs (${issues.length} issues)` : `dashboard: after run ${runNumber} (${issues.length} issues)`;
  const why = pushPage({ [PAGE_PATH]: html, [DATA_PATH]: data }, message);
  if (why) {
    console.log(`::warning::Issue tree dashboard not written: ${why}`);
    log(`not written: ${why}`);
  } else {
    log(`wrote ${PAGE_PATH} and ${DATA_PATH} to ${BRANCH} (${issues.length} issues)`);
  }
}
if (import.meta.main) {
  main().catch((error) => {
    console.log(`::warning::Issue tree dashboard not written: ${error instanceof Error ? error.message : String(error)}`);
  });
}
export {
  agentOf,
  checksOf,
  collectIssues,
  commentersOf,
  issueDataOf,
  issuesForPr,
  personOf,
  prDataOf,
  ref,
  repoCoordinates
};
