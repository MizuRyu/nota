#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/guard-comment-during-run.ts
import { parseArgs } from "util";

// src/adapters/github/gh.ts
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

// src/adapters/github/comments.ts
function commentOnDetailed(repo, number, body) {
  const result = gh("issue", "comment", String(number), "--repo", repo, "--body", body);
  return { ...result, ok: result.code === 0 };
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
function mentionPrefix(login) {
  const name = (login ?? "").trim();
  return name ? `@${name} ` : "";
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
var NOTIFY_TAG = stringTag("notify", LOGIN_PATTERN);
var ORIGIN_AGENT_TAG = stringTag("origin-agent", AGENT_NAME_PATTERN);
var DISPATCH_TAG = stringTag("dispatch", AGENT_NAME_PATTERN);
var DISPATCHED_BY_TAG = stringTag("dispatched-by", AGENT_NAME_PATTERN);
var NEXT_TAG = stringTag("next", AGENT_NAME_PATTERN);
var AGENT_TAG = stringTag("agent", AGENT_NAME_PATTERN);
var EXPIRY_HEAD_TAG = stringTag("expiry-head", "[0-9a-f]{7,40}");
var REPORT_HEAD_TAG = stringTag("report-head", "[0-9a-f]{7,40}");
var CHANGED_TAG = stringTag("changed", "yes|no");
var LLM_CONTEXT_TAG = stringTag("llm-context", "include|exclude");
var AGGREGATED_TAG = numericTag("aggregated");
var SUB_RESULT_TAG = numericTag("sub-result");
var HOLD_TAG = stringTag("hold", "validation");
var WORKFLOW_NOTICE_TAG = stringTag("workflow-notice", "posted");
var DECLINED_UPDATE_TAG = stringTag("update-declined", "[A-Za-z0-9][A-Za-z0-9._+-]*");
var SESSION_UNSAVED_TAG = stringTag("session", "unsaved");
var PATROL_TAG = stringTag("patrol", "redispatched|escalated");
var QUOTES_TAG = numericTag("quotes");
function isQuotation(body) {
  return QUOTES_TAG.has(body) && ENDED_TAG.readProse(body) === undefined;
}
function isResultComment(body) {
  if (isQuotation(body))
    return false;
  if (!AGENT_TAG.hasProse(body))
    return false;
  const verb = ENDED_TAG.readProse(body)?.verb;
  return verb !== "waiting" || CHANGED_TAG.hasProse(body);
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
var CONTROL_COMMAND_NAMES = ["stop", "resume", "upgrade"];
function isControlCommand(name) {
  return CONTROL_COMMAND_NAMES.includes(name);
}
function controlLabel(name) {
  return name ? `!${name}` : "";
}

// src/domain/work/comment-command.ts
var COMMAND_RE = new RegExp(`^\\/(${AGENT_NAME_PATTERN})(?:\\s+(.*))?$`);
var CONTROL_RE = /^!([a-z][a-z0-9-]*)(?:\s+(.*))?$/;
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

// src/domain/work/handover.ts
function holderOf(state) {
  if (state === "claimed")
    return "agent";
  if (state === "wrapped-up")
    return "person";
  return "machine";
}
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

// src/domain/work/run-report.ts
function parseRunTitle(displayTitle) {
  const match = /^(?:(\S+) on )?#(\d+)$/.exec((displayTitle ?? "").trim());
  if (!match)
    return;
  const number = Number(match[2]);
  if (!Number.isInteger(number) || number <= 0)
    return;
  return { agent: match[1], number };
}
var DIED = new Set(["failure", "cancelled", "timed_out", "startup_failure", "stale"]);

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
    return { read: false, status: "", conclusion: "", why };
  }
  let body;
  try {
    body = JSON.parse(read.stdout || "{}");
  } catch {
    return { read: false, status: "", conclusion: "", why: "the run read did not answer JSON" };
  }
  const status = typeof body.status === "string" ? body.status.trim() : "";
  if (status === "")
    return { read: false, status: "", conclusion: "", why: "the run read returned no status" };
  const conclusion = typeof body.conclusion === "string" ? body.conclusion.trim() : "";
  return { read: true, status, conclusion, why: "" };
}
function readRunStatus(repo, runId) {
  const state = readRunState(repo, runId);
  return state.read ? { read: true, finished: runFinished(state.status) } : { read: false, why: state.why };
}
var TURN_WORKFLOWS = ["atomaton-runner.yml", "atomaton-entry.yml", "atomaton-manual-comment.yml"];
function askingRunId() {
  const parsed = Number((process.env.GITHUB_RUN_ID ?? "").trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
function liveRunForNode(repo, number, ownRunId) {
  for (const workflow of TURN_WORKFLOWS) {
    const read = ghRead("run", "list", "--repo", repo, "--workflow", workflow, "--limit", "50", "--json", "databaseId,displayTitle,status");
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
      if (typeof run.databaseId === "number" && run.databaseId === ownRunId)
        continue;
      if (parseRunTitle(run.displayTitle)?.number !== number)
        continue;
      if (!runFinished(run.status))
        return { read: true, live: true };
    }
  }
  return { read: true, live: false };
}
function runLivenessOn(repo, number, claim) {
  const anchor = { source: "run-infrastructure" };
  return {
    ...claim === undefined ? anchor : claimLivenessOn(repo, claim.run),
    node: liveRunForNode(repo, number, askingRunId())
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
  return open(links.children) + open(links.pullRequests);
}
var LINK_LIMIT = 50;
var LABEL_LIMIT = 20;
var QUERY = `
query($owner:String!, $name:String!, $number:Int!, $limit:Int!, $labelLimit:Int!) {
  repository(owner:$owner, name:$name) {
    issueOrPullRequest(number:$number) {
      __typename
      ... on Issue {
        parent { number title state stateReason }
        subIssues(first:$limit) { nodes { number title state stateReason labels(first:$labelLimit) { nodes { name } } } }
        closedByPullRequestsReferences(first:$limit, includeClosedPrs:true) {
          nodes { number title state merged body }
        }
        timelineItems(last:$limit, itemTypes:[CROSS_REFERENCED_EVENT]) {
          nodes { ... on CrossReferencedEvent { source { ... on PullRequest { number title state merged body } } } }
        }
      }
      ... on PullRequest {
        closingIssuesReferences(first:$limit) { nodes { number title state stateReason } }
      }
    }
  }
}`;
function normalise(node) {
  return {
    number: node.number,
    title: node.title,
    state: saysOpen(node.state) ? "open" : issueOutcome(node.stateReason)
  };
}
function asChild(node) {
  return { ...normalise(node), labels: (node.labels?.nodes ?? []).map((label) => label.name) };
}
function asPr(node) {
  return {
    number: node.number,
    title: node.title,
    state: saysOpen(node.state) ? "open" : pullRequestOutcome(Boolean(node.merged))
  };
}
function issueLinks(repo, number) {
  const [owner, name] = repo.split("/");
  if (!owner || !name) {
    return { children: [], pullRequests: [], unavailable: `"${repo}" is not an owner/name repository` };
  }
  let issue = null;
  try {
    issue = ghGraphqlRead(QUERY, { owner, name, number, limit: LINK_LIMIT, labelLimit: LABEL_LIMIT }).repository?.issueOrPullRequest ?? null;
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
  const declared = (issue.closedByPullRequestsReferences?.nodes ?? []).map(asPr);
  const referenced = (issue.timelineItems?.nodes ?? []).map((node) => node.source).filter((source) => Boolean(source?.number) && PARENT_ISSUE_TAG.readProse(source?.body ?? "") === number).map(asPr);
  return {
    kind: "issue",
    parent: issue.parent ? normalise(issue.parent) : undefined,
    children: (issue.subIssues?.nodes ?? []).map(asChild),
    pullRequests: dedupeByNumber(declared, referenced)
  };
}

// src/domain/work/addressee.ts
var resolvedAgainstRoster = Symbol("atomaton.addressee");

// src/domain/work/stale-lock.ts
var CLAIM_WITHOUT_RUN_MINUTES = 360;
var PARK_COLLECTION_MINUTES = 30;
var AWAITING_CHECKS_GRACE_MINUTES = 50;
var ASK_RUN_GRACE_MINUTES = AWAITING_CHECKS_GRACE_MINUTES;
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
function askFreshness(ask, nowMs) {
  if (ask.claimed || ask.answered || ask.settled)
    return "fresh";
  if (!ask.run.read)
    return "unknown";
  if (ask.run.live)
    return "fresh";
  const age = ageMinutes(ask.at, nowMs);
  if (age === undefined)
    return "unknown";
  return age >= ASK_RUN_GRACE_MINUTES ? "stale" : "fresh";
}
function parkOverdue(parkedSince, nowMs, graceMinutes = PARK_COLLECTION_MINUTES) {
  const age = ageMinutes(parkedSince, nowMs);
  return age !== undefined && age >= graceMinutes;
}
function lockVerdict(args) {
  if (args.parked) {
    if (args.openUnder === undefined)
      return "undetermined";
    if (args.openUnder > 0)
      return "hold";
    const grace = args.awaitingChecks === true ? AWAITING_CHECKS_GRACE_MINUTES : PARK_COLLECTION_MINUTES;
    if (!parkOverdue(args.parkedSince, args.nowMs, grace))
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

// src/domain/work/actor.ts
function actorFrom(declaresMachinery) {
  return declaresMachinery ? "machinery" : "person";
}

// src/adapters/github/actor.ts
function actorOfUserType(type) {
  return actorFrom((type ?? "").trim().toLowerCase() === "bot");
}

// src/domain/work/author-membership.ts
var MEMBER_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"];
function isMemberAssociation(value) {
  if (typeof value !== "string")
    return false;
  return MEMBER_ASSOCIATIONS.includes(value.trim().toUpperCase());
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
function handoverAfter(event) {
  switch (event) {
    case "asked":
    case "handed-off":
      return "unclaimed";
    case "waiting":
      return "claimed";
    case "wrapped-up":
      return "wrapped-up";
    default:
      return;
  }
}
function whoseTurn(events) {
  const handover = handoverAfter(events[events.length - 1]);
  if (handover === undefined)
    return "person";
  return holderOf(handover) === "person" ? "person" : "agent";
}
function isRequest(body, readers) {
  return readers.requestedAgent(body) !== "" || readers.isDispatchMarker(body);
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
function shapedThread(comments, readers) {
  const kept = [];
  const events = [];
  let openClaim;
  let openClaimRun;
  for (const entry of comments) {
    if (entry.isHuman && (openClaim !== undefined || whoseTurn(events) === "agent"))
      continue;
    kept.push(entry);
    if (!entry.quoted) {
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
  const handover = openClaim !== undefined ? "claimed" : events[events.length - 1] === "wrapped-up" ? "wrapped-up" : "unclaimed";
  const holding = holderOf(handover);
  return {
    comments: kept,
    events,
    holder: holding === "machine" && whoseTurn(events) === "person" ? "person" : holding,
    ...openClaim !== undefined ? { openClaim: { ask: openClaim, run: openClaimRun ?? 0 } } : {}
  };
}

// src/adapters/github/thread.ts
function claimOf(body) {
  if (ENDED_TAG.readProse(body) !== undefined)
    return;
  return TOOK_TAG.readProse(body);
}
var readers = {
  ending: (body) => {
    const ended = ENDED_TAG.readProse(body)?.verb;
    if (ended === "handoff")
      return "handed-off";
    if (ended === "waiting")
      return "waiting";
    if (ended === "stopped" || ended === "limit" || ended === "done" || ended === "refused")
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
  isMachineryHold: (body) => HOLD_TAG.hasProse(body)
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
    authorIsMember: isMemberAssociation(comment.author_association),
    at: comment.created_at
  };
}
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
    const ended = ENDED_TAG.readProse(entry.body);
    if (ended?.verb === "waiting")
      return { at: entry.at ?? "", answers: ended.answers, awaitingChecks: isResultComment(entry.body) };
  }
  return;
}
function commentWouldBeRemoved(repo, number, commentId) {
  const entries = listComments(repo, number).map((comment) => ({ id: comment.id, ...shapeComment(comment) }));
  const shaped = shapedThread(entries, readers);
  const lock = lockOf(entries, shaped);
  const listed = entries.find((entry) => String(entry.id) === String(commentId));
  const awaitingChecks = lock.park?.awaitingChecks === true;
  const parked = lock.park !== undefined && !awaitingChecks;
  if (listed === undefined)
    return { removed: shaped.holder !== "person", parked, awaitingChecks, holder: shaped.holder, lock };
  return { removed: !shaped.comments.includes(listed), parked, awaitingChecks, holder: shaped.holder, lock };
}
function readAskState(repo, number, probeId) {
  const comments = listComments(repo, number);
  const probe = probeId === undefined ? undefined : String(probeId);
  const entries = comments.map((comment) => ({
    id: comment.id,
    createdAt: comment.created_at ?? "",
    ...shapeComment(comment)
  }));
  return {
    probeVisible: probe === undefined ? undefined : comments.some((comment) => String(comment.id) === probe),
    comments: shapedThread(entries, readers).comments
  };
}

// src/adapters/github/node-lock.ts
function lockAbandoned(repo, number, lock, liveness, nowMs, excludeCommentId) {
  if (lock.claim === undefined && lock.park === undefined) {
    return standingAskVerdict(repo, number, liveness, excludeCommentId).verdict === "release";
  }
  return lockVerdict({
    claim: lock.claim,
    parked: lock.park !== undefined,
    parkedSince: lock.park?.at ?? "",
    awaitingChecks: lock.park?.awaitingChecks === true,
    openUnder: lock.park !== undefined ? openUnderOf(repo, number) : 0,
    liveness,
    nowMs
  }) === "release";
}
function standingAskOn(repo, number, presence, excludeCommentId) {
  const comments = readAskState(repo, number).comments;
  const newestEvent = newestEventEntry(comments, readers);
  if (newestEvent !== undefined && readers.isMachineryHold(newestEvent.body))
    return;
  const ask = newestRequest(comments, excludeCommentId);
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
    answered: status === "answered",
    settled: handoverOf(bodies, endingWalkReaders, ask.id).state === "wrapped-up",
    run: presence
  };
}
function standingAskVerdict(repo, number, liveness, excludeCommentId) {
  const standing = standingAskOn(repo, number, liveness.node, excludeCommentId);
  return {
    standing,
    verdict: lockVerdict({
      claim: undefined,
      parked: false,
      parkedSince: "",
      openUnder: 0,
      ...standing === undefined ? {} : { standing },
      liveness,
      nowMs: Date.now()
    })
  };
}
function newestRequest(comments, excludeCommentId) {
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

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";

// src/domain/machinery/machinery-layout.ts
var USER_ROOT = ".github/atomaton";
var RUNTIME_ROOT = ".github/atomaton-runtime";
var CONFIG_FILE = `${USER_ROOT}/config.yaml`;
var AGENT_DEFINITIONS_DIR = `${USER_ROOT}/agent-definitions`;
var PROMPT_TEMPLATE = `${USER_ROOT}/prompt-template.md`;
var SKILLS_DIR = `${USER_ROOT}/skills`;
var TOOLS_DIR = `${RUNTIME_ROOT}/tools`;
var TOOL_DEFAULTS_FILE = `${TOOLS_DIR}/defaults.yaml`;
var DELEGATES_DIR = `${USER_ROOT}/delegates`;
var DELEGATES_FILE = `${DELEGATES_DIR}/delegates.yaml`;
var TOOL_HOOKS_DIR = `${TOOLS_DIR}/hooks`;
var TOOL_PACKAGES_FILE = `${TOOLS_DIR}/packages.json`;
var RULESETS_DIR = `${USER_ROOT}/rulesets`;
var SCRIPTS_DIR = `${RUNTIME_ROOT}/scripts`;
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

// src/entrypoints/machinery/guard-comment-during-run.ts
var ref = defineScript(import.meta.url);
function standingOn(repo, number, commentId) {
  const hold = commentWouldBeRemoved(repo, number, commentId);
  let abandoned = false;
  if ((hold.removed || hold.holder !== "person") && hold.lock !== undefined) {
    try {
      abandoned = lockAbandoned(repo, number, hold.lock, runLivenessOn(repo, Number(number), hold.lock.claim), Date.now());
    } catch (e) {
      console.error(`Could not check whether the run holding #${number} is still going: ${e}`);
    }
  }
  return {
    removed: hold.removed && !abandoned,
    holder: hold.holder,
    parked: hold.parked,
    awaitingChecks: hold.awaitingChecks,
    abandoned
  };
}
function heldNow(now) {
  return now.known && now.standing.holder !== "person" && !now.standing.abandoned;
}
function opening(opts) {
  const what = opts.deleted ? "Your comment was removed because" : "Your comment could not be removed, and will not be acted on, because";
  if (opts.several)
    return `${opts.mention}${what} it carries more than one command (${opts.commands.join(", ")}). Atomaton acts on one command per ` + "comment: it acts on the first and drops the rest, and which one won is not visible on the page. " + "Comment each command on its own, with what you want done on the lines under it.";
  if (!opts.now.known)
    return `${opts.mention}${what} the turn was held when it arrived. The thread could not be read again before this ` + `notice was written, so nothing here can say whether it is still held (${opts.now.why}).`;
  if (!heldNow(opts.now))
    return `${opts.mention}${what} the turn was held when it arrived. Nothing holds it now, so comment again.`;
  return `${opts.mention}${what} ${holdReason(opts.now.standing)}`;
}
function holdReason(standing) {
  if (standing.parked)
    return "this node's agent parked the turn on the agents working under it, and the ball comes back when " + "they finish and the parent resumes. Nothing here reaches anyone before then, so please comment " + "again once the parent has picked the work back up.";
  if (standing.awaitingChecks)
    return "the machinery is holding the turn on this issue/PR for the checks a validation is waiting on, " + "and what happens next is their verdict. Please comment again once the turn is back with a person.";
  return standing.holder === "machine" ? "the machinery holds the turn on this issue/PR: a run has been asked for here and has not taken " + "it up yet. Please wait until the turn is back with a person, then comment again." : "the ball is with an agent on this issue/PR: a run has claimed the turn and has not handed it back yet. " + "Please wait for that to finish, then comment again.";
}
function turnLine(now) {
  if (!now.known)
    return "The thread could not be read again before this notice was written, so this cannot say whether a run also holds the turn now.";
  return heldNow(now) ? "A run also holds the turn on this issue/PR right now, so a comment would not reach anyone until it comes back." : "Nothing holds the turn on this issue/PR now, so a comment posted now would reach someone.";
}
function noticeBody(opts) {
  const quote = opts.deleted && !opts.couldNotRead && opts.original !== "";
  const lines = [
    LLM_CONTEXT_TAG.write("exclude"),
    ...quote ? [QUOTES_TAG.write(Number(opts.commentId))] : [],
    opening({ mention: opts.mention, deleted: opts.deleted, several: opts.several, commands: opts.commands, now: opts.now })
  ];
  if (opts.several && opts.heldAtArrival)
    lines.push("", turnLine(opts.now));
  if (quote) {
    lines.push("", ...preservedCommentBlock(opts.original));
  } else if (opts.deleted && opts.couldNotRead) {
    lines.push("The text of that comment could not be read back before it was removed, so it is not preserved here.");
  }
  return lines.join(`
`);
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      number: { type: "string" },
      "comment-id": { type: "string" },
      commenter: { type: "string" },
      parsed: { type: "string" },
      state: { type: "string" }
    }
  });
  if (!values.number || !values["comment-id"]) {
    console.error("usage: guard-comment-during-run.ts --number N --comment-id ID --commenter LOGIN [--parsed true] [--state open]");
    process.exit(2);
  }
  const repo = process.env.GITHUB_REPOSITORY ?? "";
  const readBack = ghRead("api", `repos/${repo}/issues/comments/${values["comment-id"]}`, "--jq", ".body");
  const couldNotRead = readBack.code !== 0;
  const original = couldNotRead ? "" : readBack.stdout ?? "";
  const commands = commandsIn(proseOnly(original)).map(commandLabel);
  const parsed = values.parsed === "true";
  const closed = values.state === "closed";
  const several = parsed && !closed && commands.length > 1;
  let arrived;
  try {
    arrived = standingOn(repo, values.number, values["comment-id"]);
  } catch (e) {
    if (!several) {
      console.error(`Could not read the thread on #${values.number}, so this cannot tell whose turn it is: ${e}`);
      process.exit(1);
    }
    console.error(`Could not read the thread on #${values.number} (${e}); removing the comment for its commands`);
  }
  const removed = arrived?.removed === true;
  if (arrived?.abandoned === true && !several) {
    const stale = arrived.holder === "machine" ? "the request standing on the node has no run behind it" : "the run that claimed the node's turn has finished with its claim still standing";
    console.error(`#${values.number}'s lock is stale \u2014 ${stale} \u2014 so the lock is abandoned and this ` + "comment is kept; the next dispatch heals the thread on read");
  }
  if (!removed && !several) {
    writeStepOutput({ blocked: false });
    return;
  }
  const { code: delCode, stdout: delOut, stderr: delErr } = gh("api", "--method", "DELETE", `repos/${repo}/issues/comments/${values["comment-id"]}`);
  const deleted = delCode === 0;
  if (!deleted) {
    console.error(`Warning: failed to delete comment #${values["comment-id"]} on #${values.number}: ${delErr || delOut}`);
  }
  let now;
  try {
    now = { known: true, standing: standingOn(repo, values.number, values["comment-id"]) };
  } catch (e) {
    console.error(`Could not read the thread on #${values.number} again before writing the notice: ${e}`);
    now = { known: false, why: e instanceof Error ? e.message : String(e) };
  }
  const mention = mentionPrefix(values.commenter);
  const notice = commentOnDetailed(repo, values.number, noticeBody({
    mention,
    several,
    commands,
    heldAtArrival: removed,
    now,
    deleted,
    couldNotRead,
    original,
    commentId: values["comment-id"]
  }));
  writeStepOutput({ blocked: true });
  if (!notice.ok) {
    console.error(`::error::comment #${values["comment-id"]} on #${values.number} was removed ` + `(${several ? "more than one command" : "in-progress guard"}), but the notice telling ` + `${values.commenter || "(unknown)"} could not be posted: ${notice.stderr || notice.stdout}`);
    process.exit(1);
  }
  console.error(`Deleted comment #${values["comment-id"]} on #${values.number} ` + `(${several ? "more than one command" : "in-progress guard"}) and notified ${values.commenter || "(unknown)"}.`);
}
if (import.meta.main)
  main();
export {
  ref
};
