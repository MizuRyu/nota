#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/update-atomaton.ts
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
function runDispatch(argv) {
  return run([...ghCommand(), ...argv]);
}
function ghAs(token, ...args) {
  return runGh(args, { ...process.env, GH_TOKEN: token });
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
function ghReadAs(token, ...args) {
  return retryRead(args, () => ghAs(token, ...args));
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

// src/adapters/github/update-token.ts
function updateTokenFromEnv(env = process.env) {
  const secret = (env.ATOMATON_UPDATE_TOKEN ?? "").trim();
  if (secret === "")
    return null;
  return secret;
}

// src/domain/work/agent-name.ts
var AGENT_NAME_PATTERN = "[a-z][a-z0-9-]*";
var AGENT_NAME_RE = new RegExp(`^${AGENT_NAME_PATTERN}$`);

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

// src/domain/work/handover.ts
function holderOf(state) {
  if (state === "claimed")
    return "agent";
  if (state === "wrapped-up")
    return "person";
  return "machine";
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
function shapedThread(comments, readers, lockReleased = false) {
  const kept = [];
  const events = [];
  let openClaim;
  let openClaimRun;
  for (const entry of comments) {
    if (entry.isHuman && !lockReleased && (openClaim !== undefined || whoseTurn(events) === "agent"))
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
  return {
    readable: true,
    ...facts,
    nodeClosed,
    checks,
    runLiveness,
    sessions,
    mergeSignals,
    siblings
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
  const stop = reads.stopRequested;
  if (stop === undefined)
    return;
  for (let index = comments.length - 1;index >= 0; index -= 1) {
    const entry = comments[index];
    if (eventOf(entry, reads.readers) !== undefined)
      return;
    if (reads.readers.claim(entry.body) !== undefined)
      return;
    if (stop(entry.body))
      return { id: entry.id };
  }
  return;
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
var DISPATCHES_TAG = makeTag("dispatches", String.raw`\d+|self`, (raw) => raw === "self" ? { kind: "self" } : Number(raw) === 0 ? { kind: "body" } : { kind: "comment", id: Number(raw) }, (value) => value.kind === "self" ? "self" : value.kind === "body" ? "0" : String(value.id));
var NEXT_TAG = stringTag("next", AGENT_NAME_PATTERN);
var AGENT_TAG = stringTag("agent", AGENT_NAME_PATTERN);
var EXPIRY_HEAD_TAG = stringTag("expiry-head", "[0-9a-f]{7,40}");
var REPORT_HEAD_TAG = stringTag("report-head", "[0-9a-f]{7,40}");
var CHANGED_TAG = stringTag("changed", "yes|no");
var LLM_CONTEXT_TAG = stringTag("llm-context", "include|exclude");
var AGGREGATED_TAG = numericTag("aggregated");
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
var DECLINED_UPDATE_TAG = stringTag("update-declined", "[A-Za-z0-9][A-Za-z0-9._+-]*");
var SESSION_UNSAVED_TAG = stringTag("session", "unsaved");
var PATROL_TAG = stringTag("patrol", "redispatched|escalated");
var QUOTES_TAG = numericTag("quotes");
function isQuotation(body) {
  return QUOTES_TAG.has(body) && ENDED_TAG.readProse(body) === undefined;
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
var VALIDATION_WORKFLOW = "atomaton-validate-pr.yml";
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
function liveRunsFor(workflows, repo, number, ownRunId) {
  const found = [];
  for (const workflow of workflows) {
    const read = ghRead("run", "list", "--repo", repo, "--workflow", workflow, "--limit", "50", "--json", "databaseId,displayTitle,status,createdAt");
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
      if (runFinished(run.status))
        continue;
      found.push({ createdAt: typeof run.createdAt === "string" ? run.createdAt : "" });
    }
  }
  return { read: true, runs: found };
}

// src/adapters/runner/config.ts
import { readFileSync } from "fs";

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
var HEAD_WILL_CHANGE = new Set([
  "not-open",
  "draft",
  "conflicting",
  "behind",
  "mergeability-unknown"
]);
var CI_WOULD_BE_WASTED = new Set([
  ...HEAD_WILL_CHANGE,
  "checks-pending",
  "checks-failing"
]);
var DEFAULT_GOVERNED_PATHS = [".github/**"];
function isGeneratedWorkflow(path) {
  return path.startsWith(".github/workflows/");
}
function governedPathsIn(files, patterns) {
  return files.filter((file) => pathClaimedBy(file, patterns));
}
var RUNS_NAMED = 2;
function describeActiveRuns(activeRuns) {
  const named = activeRuns.slice(0, RUNS_NAMED).map((run) => `"${run.name}" (${run.evidence.status})`);
  const rest = activeRuns.length - named.length;
  const more = rest > 0 ? `, +${rest} more` : "";
  return `${named.length === 1 ? "workflow run" : "workflow runs"} ${named.join(", ")}${more}`;
}
function checkOn(checks, context) {
  return checks.find((check) => check.name === context) ?? { name: context, standing: "absent" };
}
function explainRequiredChecks(signals) {
  const blockers = [];
  for (const context of signals.requiredChecks) {
    const check = checkOn(signals.checks, context);
    if (check.standing === "absent") {
      if (signals.activeRuns.length > 0) {
        blockers.push({
          kind: "checks-pending",
          detail: `required check "${context}" has not registered yet; ${describeActiveRuns(signals.activeRuns)} ` + "unfinished on this commit, and dispatching CI would duplicate it"
        });
      } else {
        blockers.push({
          kind: "checks-missing",
          detail: `required check "${context}" has not run on the head commit`
        });
      }
    } else if (check.standing === "pending") {
      blockers.push({
        kind: "checks-pending",
        detail: `required check "${context}" is ${check.evidence?.status ?? "pending"}`
      });
    } else if (check.standing === "failing") {
      const where = check.detailsUrl ? ` (${check.detailsUrl})` : "";
      blockers.push({
        kind: "checks-failing",
        detail: `required check "${context}" concluded ${check.evidence?.conclusion ?? "failure"}${where}`
      });
    }
  }
  return blockers;
}
function machineryCheckBlockers(signals) {
  const why = `the machinery merges only a head "${CHECK_JOB_NAME}" has passed, and no rule of this pull request's base ` + "requires it: a ruleset names the contexts it wants and covers the default branch only, so on a base it " + "does not cover the check on the head is what stands in";
  const check = checkOn(signals.checks, CHECK_JOB_NAME);
  if (check.standing === "absent") {
    if (signals.activeRuns.length > 0) {
      return [
        {
          kind: "checks-pending",
          detail: `"${CHECK_JOB_NAME}" has not registered on this head yet; ` + `${describeActiveRuns(signals.activeRuns)} unfinished on it, and dispatching CI would duplicate it. ` + why
        }
      ];
    }
    return [
      {
        kind: "checks-missing",
        detail: `the head commit carries no "${CHECK_JOB_NAME}" run, so nothing has validated what this merge would land. ${why}`
      }
    ];
  }
  if (check.stale === true) {
    return [
      {
        kind: "checks-stale",
        detail: `"${CHECK_JOB_NAME}" on this head is an older verdict than CI's own run of that name, so the run ` + `that speaks for it is not CI's answer. ${why}`
      }
    ];
  }
  switch (check.standing) {
    case "passing":
      return [];
    case "pending":
      return [{ kind: "checks-pending", detail: `"${CHECK_JOB_NAME}" is ${check.evidence?.status ?? "pending"}. ${why}` }];
    case "failing": {
      const where = check.detailsUrl ? ` (${check.detailsUrl})` : "";
      return [
        {
          kind: "checks-failing",
          detail: `"${CHECK_JOB_NAME}" concluded ${check.evidence?.conclusion ?? "failure"}${where}. ${why}`
        }
      ];
    }
  }
}
function stoodDown(blocker) {
  return { ready: false, blockers: [blocker], needsCiDispatch: false, needsValidationDispatch: false };
}
function decideMergeReadiness(standing, declared, actor) {
  if (!standing.readable) {
    return stoodDown({
      kind: "thread-unreadable",
      detail: "the pull request's thread could not be read, so what it says now is unknown; " + "nothing is merged on a guess \u2014 ask again once the read works"
    });
  }
  const read = standing.mergeSignals;
  if (read === undefined) {
    return stoodDown({
      kind: "mergeability-unknown",
      detail: "the pull request's own state was not read on this path, so no verdict is possible"
    });
  }
  if (read.read === false) {
    return stoodDown({
      kind: "mergeability-unknown",
      detail: `the pull request could not be read (${read.why}); retry shortly`
    });
  }
  const signals = read.signals;
  const blockers = [];
  if (!signals.isOpen) {
    blockers.push({
      kind: "not-open",
      detail: "the pull request is closed, not open"
    });
  }
  if (signals.isDraft) {
    blockers.push({ kind: "draft", detail: "pull request is a draft; mark it ready for review first" });
  }
  switch (signals.verdict) {
    case "clear":
      break;
    case "unrequired-failure":
      if (!signals.requiredChecksEnforceable) {
        for (const run of signals.checks) {
          if (run.standing !== "failing")
            continue;
          const where = run.detailsUrl ? ` (${run.detailsUrl})` : "";
          blockers.push({
            kind: "checks-failing",
            detail: `check "${run.name}" concluded ${run.evidence?.conclusion ?? "failure"}${where}. ` + "Branch rules are unavailable on this repository, so GitHub does not " + "block this merge and Atomaton does."
          });
        }
      }
      break;
    case "draft":
      if (!signals.isDraft) {
        blockers.push({ kind: "draft", detail: "pull request is a draft; mark it ready for review first" });
      }
      break;
    case "conflicting":
      blockers.push({
        kind: "conflicting",
        detail: "branch conflicts with the base; call merge_base_into_branch, resolve the conflicts it leaves, " + "then commit_and_push before merging"
      });
      break;
    case "behind":
      blockers.push({
        kind: "behind",
        detail: "branch is behind the base and the ruleset requires it current; call merge_base_into_branch " + "(sync_branch only fast-forwards this branch from its own remote branch)"
      });
      break;
    case "blocked": {
      const explained = explainRequiredChecks(signals);
      if (explained.length > 0)
        blockers.push(...explained);
      else
        blockers.push({
          kind: "blocked",
          detail: "branch protection blocks this merge for a reason outside the required checks " + "(for example a required review or an unresolved conversation); inspect the pull request"
        });
      break;
    }
    default:
      blockers.push({
        kind: "mergeability-unknown",
        detail: "GitHub could not compute a merge state for this pull request; retry shortly"
      });
  }
  for (const context of signals.requiredChecks) {
    if (checkOn(signals.checks, context).stale !== true)
      continue;
    blockers.push({
      kind: "checks-stale",
      detail: `required check "${context}" on the head commit is an older verdict than CI's own run of that name, ` + "which concluded passing later; the ruleset reads the mirror and not that run, so this merge is " + "refused until the mirror is written again with the newer conclusion"
    });
  }
  if (actor === "machinery" && !signals.requiredChecks.includes(CHECK_JOB_NAME)) {
    blockers.push(...machineryCheckBlockers(signals));
  }
  if (actor === "agent" && !signals.authoredByAgent) {
    blockers.push({
      kind: "human-authored",
      detail: "a person opened this pull request; review it and report, but leave the merge to them"
    });
  }
  const handedBack = standing.holder === "person" && standing.newestTurnEvent !== undefined;
  if (actor === "agent" && handedBack) {
    blockers.push({
      kind: "awaiting-person",
      detail: "the thread's newest turn event handed this pull request back to a person; " + "review it and report, but leave the merge to them"
    });
  }
  if (actor === "agent" && !declared.stackedMerge) {
    if (declared.mergePolicy !== "auto") {
      blockers.push({
        kind: "merge-policy",
        detail: `merge.policy is '${declared.mergePolicy}', not 'auto'; a human performs the merge`
      });
    }
    if (declared.governanceUnknown) {
      blockers.push({
        kind: "governance-unknown",
        detail: "whether this pull request changes how agents themselves run could not be determined " + `(${declared.governanceUnknown}), so the merge falls to a person`
      });
    }
    if (declared.governancePaths.length > 0) {
      const shown = declared.governancePaths.slice(0, 5).join(", ");
      const rest = declared.governancePaths.length - 5;
      blockers.push({
        kind: "governance-change",
        detail: `this pull request changes how agents themselves run (${shown}${rest > 0 ? `, +${rest} more` : ""}); ` + "review it and report, but leave the merge to a person" + (declared.governancePaths.some(isGeneratedWorkflow) ? ". If the intent was to change what CI or deployment does, that belongs in " + "`.github/atomaton/config.yaml` (`checks.jobs`, `deploy.on_merge`) rather than in a " + "workflow file \u2014 an agent can write config and cannot write a workflow. If this is an " + "upgrade of the generated deliverable, it is exactly what a person should be merging" : "")
      });
    }
    for (const match of declared.gateMatches) {
      const shown = match.evidence.slice(0, 5).join(", ");
      const rest = match.evidence.length - 5;
      const because = shown ? ` (matched ${shown}${rest > 0 ? `, +${rest} more` : ""})` : "";
      blockers.push({
        kind: "merge-gate",
        detail: `a merge gate declared by this project applies${because}: ${match.reason}` + " \u2014 review it and report, but leave the merge to a person"
      });
    }
    for (const problem of declared.gateProblems) {
      blockers.push({
        kind: "gate-config-invalid",
        detail: `a declared merge gate could not be evaluated, so this merge falls to a person: ${problem}`
      });
    }
  }
  const needsCiDispatch = blockers.some((b) => b.kind === "checks-missing") && !blockers.some((b) => CI_WOULD_BE_WASTED.has(b.kind));
  const needsValidationDispatch = !needsCiDispatch && !signals.validationInFlight && (blockers.some((b) => b.kind === "checks-stale") || !signals.headStarted) && !blockers.some((b) => HEAD_WILL_CHANGE.has(b.kind));
  return { ready: blockers.length === 0, blockers, needsCiDispatch, needsValidationDispatch };
}
function formatBlockers(blockers) {
  return blockers.map((b, i) => `${i + 1}. [${b.kind}] ${b.detail}`).join(`
`);
}

// src/domain/machinery/machinery-layout.ts
var USER_ROOT = ".github/atomaton";
var RUNTIME_ROOT = ".github/atomaton-runtime";
var CONFIG_FILE = `${USER_ROOT}/config.yaml`;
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
  "GH_TOKEN"
];
var AGENT_ENV_NAMES = [
  "HOME",
  "PATH",
  "AGENT",
  "ATOMATON_UNTRUSTED_USER",
  MACHINERY_ROOT_VAR,
  "GITHUB_REPOSITORY",
  "BRANCH",
  "NUMBER",
  "NOTIFY",
  "TYPE",
  "ATOMATON_RELOAD_COUNT",
  "ATOMATON_OPS_LOG",
  "ATOMATON_RUN_DIR",
  "ATOMATON_RUN_URL",
  "ATOMATON_DISPATCHED_BY",
  "ATOMATON_ASK_ID",
  "GITHUB_RUN_ID",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "BUN_INSTALL_CACHE_DIR",
  "npm_config_cache",
  "PIP_CACHE_DIR",
  "CARGO_HOME",
  "OPENAI_BASE_URL",
  "ATOMA_PROVIDER",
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
  "ATOMA_PROVIDER_IN",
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
var DEFAULT_DEPLOY_WAIT_MINUTES = DEFAULT_DEPLOY_TIMEOUT_MINUTES + WAVE_QUEUE_MINUTES;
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
    const wait = waitProblem(jobs);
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

// src/domain/delivery/check-jobs.ts
var CHECKS = {
  where: "checks.jobs",
  secrets: CHECK_JOB_RESERVED,
  defaultTimeoutMinutes: DEFAULT_CHECK_TIMEOUT_MINUTES
};
function resolveChecks(section, keys, defaultRunner) {
  const container = typeof section === "object" && section !== null ? section : {};
  return resolveDeclaredJobs(container.jobs, { ...CHECKS, keys, defaultRunner });
}
var NO_CHECKS = "This check verified nothing: `checks.jobs` in .github/atomaton/config.yaml is empty, " + "so a pull request satisfying it has not been tested. Add the commands that check this project, " + "or point `checks.your_workflow` at a workflow of your own.";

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
function isRecord2(value) {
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
    if (!isRecord2(entry)) {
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
    if (!isRecord2(entry.when)) {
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
function refMatches(pattern, ref) {
  return pattern.endsWith("*") ? ref.startsWith(pattern.slice(0, -1)) : ref === pattern;
}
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
function isRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function resolveDeployJobs(deploy, keys, defaultRunner) {
  const section = isRecord3(deploy) ? deploy : {};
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
function mergeMightDeploy(jobs, branch) {
  return jobs.some((job) => job.trigger === "merge" && (job.branches.length === 0 || !branch || job.branches.some((pattern) => refMatches(pattern, branch))));
}

// src/domain/delivery/declared-config.ts
var NEW_RELEASE_MODES = ["issue", "pr"];
var NEW_RELEASE_SCOPES = ["all", "marked"];
var MERGE_POLICIES = ["auto", "manual"];
function isMergePolicy(value) {
  return typeof value === "string" && MERGE_POLICIES.includes(value);
}
var PATROL_MODES = ["on", "off"];
var CHAIN_LABELS = ["in_progress", "waiting_for_person", "sub_issue", "launched"];
function isRecord4(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function sectionFrom(value) {
  if (value === null)
    return null;
  if (!isRecord4(value))
    return;
  const section = {};
  for (const [name, child] of Object.entries(value)) {
    if (name === "children") {
      if (!isRecord4(child))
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
  if (!isRecord4(value))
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
    if (!isRecord4(rule))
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
    if (!isRecord4(entry) || typeof entry.key !== "string")
      return null;
    if (entry.also !== undefined && typeof entry.also !== "string")
      return null;
    required.push(entry.also === undefined ? { key: entry.key } : { key: entry.key, also: entry.also });
  }
  if (!Array.isArray(alternatives))
    return null;
  const sections = [];
  for (const entry of alternatives) {
    if (!isRecord4(entry) || typeof entry.section !== "string")
      return null;
    const lists = strings(entry.lists);
    if (lists === null)
      return null;
    sections.push({ section: entry.section, lists });
  }
  if (!isRecord4(entryKeys))
    return null;
  const checks = strings(entryKeys.checks);
  if (checks === null || !isRecord4(entryKeys.deploy) || !isRecord4(entryKeys.gates))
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
    environment: { children: { setup_commands: null, max_reloads: null } },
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
        after_runs_without_change: null,
        labels: { children: Object.fromEntries(CHAIN_LABELS.map((name) => [name, null])), anyName: null }
      }
    },
    patrol: { children: { mode: null } },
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
    schema: CONFIG_SCHEMA,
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
  problems.push(...resolveChecks(config.checks, declaration.entryKeys.checks).problems);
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
import { existsSync, readdirSync, statSync } from "fs";
function entriesIn(dir, cannot) {
  if (!existsSync(dir))
    return [];
  if (!statSync(dir).isDirectory()) {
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
    text = readFileSync(path, "utf8");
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
  for (const problem of problems)
    console.error(`::warning::${read.path}: ${problem}`);
  found = problems;
  loaded = { config };
  return config;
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
function getDeploySection() {
  return loadConfig().deploy;
}
function getWorkflowName(kind, fallback) {
  const section = kind === "ci" ? loadConfig().checks : loadConfig().deploy;
  const named = (section?.your_workflow ?? "").trim();
  if (named)
    return dispatchableWorkflow(named);
  return fallback ?? null;
}

// src/domain/work/addressee.ts
var resolvedAgainstRoster = Symbol("atomaton.addressee");

// src/domain/work/author-membership.ts
var MEMBER_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"];
function isMemberAssociation(value) {
  if (typeof value !== "string")
    return false;
  return MEMBER_ASSOCIATIONS.includes(value.trim().toUpperCase());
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
    authorIsMember: isMemberAssociation(comment.author_association),
    at: comment.created_at
  };
}
function readRunWatchThread(repo, number) {
  const listed = listComments(repo, number);
  const entries = listed.map((comment) => ({
    ...shapeComment(comment),
    createdAt: comment.created_at ?? "",
    id: comment.id
  }));
  return {
    dated: entries.map((entry) => ({ body: entry.body, createdAt: entry.createdAt })),
    entries,
    events: shapedThread(entries, readers).events
  };
}
function threadOrUnreadable(repo, number) {
  try {
    return readRunWatchThread(repo, number).entries;
  } catch (error) {
    console.error(`::warning::could not read the thread on #${number}: ${error.message}`);
    return;
  }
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
function commentBodies(repo, number) {
  return listComments(repo, number).map((comment) => comment.body ?? "");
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

// src/adapters/github/branch-rules.ts
var FEATURE_UNAVAILABLE = /upgrade to github|make this repository public/i;
function readBranchRules(repo, baseRef) {
  if (!baseRef)
    return { known: false, why: "no base branch was given" };
  const { code, stdout, stderr } = gh("api", `repos/${repo}/rules/branches/${baseRef}`);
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
    return { known: false, why: `the branch rules for ${baseRef} could not be read` };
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

// src/adapters/github/branch-names.ts
var BRANCH_PREFIX = "atomaton/issue-";
var OWNED_SUFFIX = /^-(\d+)$/;
function isIssueBranch(name) {
  return name.startsWith(BRANCH_PREFIX);
}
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

// src/adapters/github/parent-issue.ts
function log(message) {
  console.error(`[atomaton-parent] ${message}`);
}
function parentIssueOf(repo, issue) {
  const [owner, name] = repo.split("/", 2);
  if (!owner || !name) {
    const why = `'${repo}' is not an owner/name repository, so #${issue}'s parent could not be asked for`;
    log(`WARN ${why}`);
    return { known: false, why };
  }
  try {
    const data = ghGraphqlRead("query($owner:String!,$repo:String!,$num:Int!){repository(owner:$owner,name:$repo){issue(number:$num){parent{number}}}}", { owner, repo: name, num: issue });
    return { known: true, parent: data.repository.issue.parent?.number ?? 0 };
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

// src/domain/work/pr-validation.ts
var PASSING = new Set(["success", "skipped", "neutral"]);
function conclusionPassed(conclusion) {
  return PASSING.has((conclusion ?? "").trim().toLowerCase());
}

// src/domain/delivery/standing-verdict.ts
var MIRROR_EXTERNAL_ID = "atomaton-mirror";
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
function verdictFor(runs, name) {
  const ofName = runs.filter((run) => run.name === name);
  const mirrors = mirrorCheckRuns(ofName);
  const speaking = mirrors.length > 0 ? mirrors : ofName;
  const spoken = speaking.reduce((a, b) => RANK[standingOf(b)] > RANK[standingOf(a)] ? b : a);
  const standing = standingOf(spoken);
  return {
    name,
    standing,
    evidence: { status: spoken.status, conclusion: spoken.conclusion },
    ...spoken.details_url ? { detailsUrl: spoken.details_url } : {},
    stale: mirrors.length > 0 && standing !== "passing" && ofName.some((run) => !isMirrorCheckRun(run) && standingOf(run) === "passing" && (run.completed_at ?? "") > (spoken.completed_at ?? ""))
  };
}
function standingVerdicts(runs) {
  return [...new Set(runs.map((run) => run.name))].map((name) => verdictFor(runs, name));
}

// src/adapters/github/merge-signals.ts
function log2(message) {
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
function readChangedFiles(repo, num) {
  const { code, stdout } = ghRead("api", `repos/${repo}/pulls/${num}/files?per_page=100`, "--paginate", "--jq", '.[] | [.status, .filename, (.previous_filename // "")] | @json');
  if (code) {
    log2(`WARN could not read changed files for #${num}; treating the merge as a person's`);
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
    log2(`WARN could not list the workflow runs for ${sha}: ${stderr || stdout}`);
    return [];
  }
  let answer;
  try {
    answer = stdout ? JSON.parse(stdout) : {};
  } catch {
    log2(`WARN could not parse the workflow runs for ${sha}`);
    return [];
  }
  return (answer?.workflow_runs ?? []).filter((run) => (run.status ?? "completed") !== "completed").map((run) => ({
    name: run.name ?? "(unnamed workflow)",
    evidence: { status: run.status ?? "unknown" }
  }));
}
function readCiRunsNamingHead(repo, sha) {
  const workflow = getWorkflowName("ci", DEFAULT_CI_WORKFLOW);
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/actions/workflows/${workflow}/runs?per_page=100`);
  if (code) {
    log2(`WARN could not list the runs of ${workflow} that name ${sha}: ${stderr || stdout}`);
    return { active: [], namesHead: false };
  }
  let answer;
  try {
    answer = stdout ? JSON.parse(stdout) : {};
  } catch {
    log2(`WARN could not parse the runs of ${workflow}`);
    return { active: [], namesHead: false };
  }
  const naming = (answer?.workflow_runs ?? []).filter((run) => (run.display_title ?? "").includes(sha));
  return {
    active: naming.filter((run) => (run.status ?? "completed") !== "completed").map((run) => ({
      name: run.name ?? "(unnamed workflow)",
      evidence: { status: run.status ?? "unknown" }
    })),
    namesHead: naming.length > 0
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
var VALIDATION_IN_FLIGHT_MS = 20 * 60000;
function readValidationInFlight(repo, number) {
  let comments;
  try {
    comments = listComments(repo, number);
  } catch (e) {
    log2(`WARN could not read the thread on #${number} to see whether a validation is in flight: ${e}`);
    return false;
  }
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
  return newest !== undefined && Date.now() - newest < VALIDATION_IN_FLIGHT_MS;
}
function gatherMergeSignals(repo, num, throwOnFailure) {
  const json = (...args) => {
    const { code, stdout, stderr } = ghRead(...args);
    if (code)
      throwOnFailure(`gh ${args.slice(0, 3).join(" ")}: ${stderr || stdout}`);
    return stdout ? JSON.parse(stdout) : null;
  };
  const pr = readPullRequest(repo, num, [
    "isDraft",
    "author",
    "state",
    "headRefOid",
    "headRefName",
    "baseRefName",
    "title",
    "labels",
    "body"
  ]);
  if (!pr.known)
    return throwOnFailure(pr.why);
  const view = pr.value;
  const mergeState = readPullRequest(repo, num, "mergeStateStatus");
  if (!mergeState.known)
    log2(`WARN ${mergeState.why}`);
  const mergeStateStatus = mergeState.known ? mergeState.value.mergeStateStatus ?? "UNKNOWN" : "UNKNOWN";
  const sha = view.headRefOid ?? "";
  const runs = sha ? json("api", `repos/${repo}/commits/${sha}/check-runs?filter=all&per_page=100`) : null;
  const checks = standingVerdicts(runs?.check_runs ?? []);
  const ciRuns = sha ? readCiRunsNamingHead(repo, sha) : { active: [], namesHead: false };
  const activeRuns = sha ? [...readActiveRuns(repo, sha), ...ciRuns.active] : [];
  const headStarted = checks.length > 0 || activeRuns.length > 0 || ciRuns.namesHead;
  const baseRefName = view.baseRefName ?? "";
  const state = view.state ?? "UNKNOWN";
  const required = readBranchRules(repo, baseRefName);
  if (!required.known)
    log2(`WARN ${required.why}; blockers will be less specific`);
  const changed = readChangedFiles(repo, num);
  const gates = getMergeGates();
  const gateProblems = [...gates.problems, ...governedPathProblems()];
  if (changed.problem)
    gateProblems.push(changed.problem);
  const labels = (view.labels ?? []).map((label) => label.name ?? "").filter(Boolean);
  const gateMatches = changed.problem ? [] : [...matchMergeGates(gates.gates, { changedFiles: changed.files, labels, title: view.title ?? "" })];
  return {
    standing: {
      verdict: mergeVerdict(mergeStateStatus),
      isOpen: state.toUpperCase() === "OPEN",
      isDraft: view.isDraft ?? false,
      authoredByAgent: actorOfIsBot(view.author?.is_bot) === "machinery",
      requiredChecksEnforceable: required.known ? required.enforceable : true,
      checks,
      activeRuns,
      headStarted,
      validationInFlight: headStarted ? false : readValidationInFlight(repo, num),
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
      authorLogin: view.author?.login ?? ""
    }
  };
}

// src/adapters/github/merge-standing.ts
function mergeInputOn(repo, number, throwOnFailure) {
  const { standing, declared, refs } = gatherMergeSignals(repo, number, throwOnFailure);
  const signals = standing;
  return {
    standing: readThreadStanding({
      readers,
      thread: () => threadOrUnreadable(repo, number),
      mergeSignals: () => ({ source: "merge-signals", read: true, signals })
    }),
    declared,
    refs
  };
}

// src/adapters/github/comments.ts
function commentOnDetailed(repo, number, body) {
  const result = gh("issue", "comment", String(number), "--repo", repo, "--body", body);
  return { ...result, ok: result.code === 0 };
}

// src/adapters/runner/ops-log.ts
var OPS_LOG_PATH = process.env.ATOMATON_OPS_LOG ?? "/tmp/atomaton_ops.log";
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
  if (noticeAlreadyPosted(repo, prNumber) !== false)
    return;
  const posted = commentOnDetailed(repo, prNumber, noticeBody());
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
function noticeAlreadyPosted(repo, prNumber) {
  try {
    return listComments(repo, prNumber).map(shapeComment).some((entry) => !entry.isHuman && WORKFLOW_NOTICE_TAG.hasProse(entry.body));
  } catch (error) {
    log3(`WARN could not read the thread of #${prNumber}; leaving the workflow-change notice for a later entry: ${String(error)}`);
    return;
  }
}

// src/domain/machinery/update-follow-up.ts
var UPDATE_BRANCH_PREFIX = "atomaton/update-";
// src/adapters/github/branch-placement.ts
var NO_BRANCH_MESSAGE = "This run is on a detached checkout with no local branch, so there is no branch to push: " + "commit_and_push and create_pr cannot publish this run's work. Report the work on the issue instead.";

// src/adapters/actions/dispatch-targets.ts
function log4(message) {
  console.error(`[atomaton-github] ${message}`);
}
function dispatchPrValidation(repo, prNumber, branch, options = {}) {
  notifyWorkflowChanges(repo, prNumber);
  if (options.head !== undefined && validationAlreadyRunning(repo, prNumber, options.head)) {
    log4(`dispatchPrValidation: PR #${prNumber} at ${options.head.slice(0, 7)} is already being validated, ` + "so no second run was started");
    return true;
  }
  return dispatchWorkflow(`dispatchPrValidation: validating PR #${prNumber}`, PR_VALIDATION_WORKFLOW, [
    "--repo",
    repo,
    "-f",
    `number=${prNumber}`,
    "-f",
    `branch=${branch}`,
    "-f",
    `asked_by_person=${options.askedByPerson === true ? "true" : "false"}`,
    "-f",
    `ask=${options.ask ?? ""}`
  ], log4);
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
function defaultBranchInputDeclaration(repo, workflow, input) {
  const viewed = ghRead("workflow", "view", workflow, ...repo ? ["--repo", repo] : [], "--yaml");
  if (viewed.code) {
    log4(`defaultBranchInputDeclaration: could not read ${workflow} at the default branch: ${viewed.stderr || viewed.stdout}`);
    return "unreadable";
  }
  return new RegExp(`^\\s+${input}:\\s*$`, "m").test(viewed.stdout) ? "declares" : "absent";
}
function dispatchCd(baseRef) {
  if (isIssueBranch(baseRef)) {
    log4(`dispatchCd: merged into ${baseRef}, which is work in progress; not deploying`);
    return false;
  }
  if (getWorkflowName("cd") === null) {
    const { jobs, problems } = resolveDeployJobs(getDeploySection());
    if (problems.length === 0 && !mergeMightDeploy(jobs, baseRef)) {
      log4(`dispatchCd: nothing in deploy.on_merge covers ${baseRef || "this branch"}, and deploy.your_workflow is unset; nothing to dispatch`);
      return false;
    }
  }
  return dispatchDeploy("dispatchCd", "merge", branchRef(baseRef));
}
function branchRef(branch) {
  return branch ? `refs/heads/${branch}` : "";
}
function dispatchDeploy(context, trigger, ref, repo) {
  const { workflow, args } = deployDispatch(trigger, ref, { repo, form: "probe" });
  return dispatchWorkflow(context, workflow, args, log4);
}
function deployDispatch(trigger, ref, options) {
  const { repo, push } = options;
  const repoArg = repo ? ["--repo", repo] : [];
  const named = ref.replace(/^refs\/(?:heads|tags)\//, "");
  const configured = getWorkflowName("cd");
  if (configured !== null) {
    return { workflow: configured, args: [...repoArg, ...named ? ["--ref", named] : []] };
  }
  const declaration = options.form === "inputs" ? "declares" : defaultBranchInputDeclaration(repo ?? "", DEFAULT_CD_WORKFLOW, "ref");
  const withInputs = declaration === "declares";
  return {
    workflow: DEFAULT_CD_WORKFLOW,
    args: withInputs ? [
      ...repoArg,
      "-f",
      `trigger=${trigger}`,
      "-f",
      `ref=${ref}`,
      ...push ? ["-f", `push_before=${push.before}`, "-f", `push_after=${push.after}`] : []
    ] : [...repoArg, ...named ? ["--ref", named] : [], "-f", `trigger=${trigger}`]
  };
}

// src/adapters/github/merge-execution.ts
function log5(message) {
  console.error(`[atomaton-merge] ${message}`);
}
function verdictOn(standing) {
  if (!standing.readable)
    return;
  const read = standing.mergeSignals;
  return read?.read === true ? read.signals : undefined;
}
function executeMerge(request) {
  const { repo, number, actor, token } = request;
  const { standing, declared, refs } = mergeInputOn(repo, number, request.throwOnFailure);
  const verdict = verdictOn(standing);
  const readiness = decideMergeReadiness(standing, declared, actor);
  if (!readiness.ready) {
    log5(`refusing #${number} (as ${actor}): ${readiness.blockers.map((b) => b.kind).join(", ")}`);
    return { standing, declared, refs, readiness, stage: "not-ready", detail: formatBlockers(readiness.blockers) };
  }
  if (actor === "machinery") {
    const permission = machineryMayMerge(verdict, refs, () => mergeIdentity(token));
    if (!permission.ok) {
      log5(`refusing #${number} for the machinery: ${permission.detail}`);
      return { standing, declared, refs, readiness, stage: "refused", detail: permission.detail };
    }
  }
  const argv = ["pr", "merge", String(number), "--repo", repo, "--merge"];
  const result = token === undefined ? gh(...argv) : ghAs(token, ...argv);
  log5(`merge #${number}: rc=${result.code}, out=${JSON.stringify(result.stdout)}, err=${JSON.stringify(result.stderr)}`);
  if (result.code) {
    return {
      standing,
      declared,
      refs,
      readiness,
      stage: "refused",
      detail: `gh pr merge failed (rc=${result.code}): ${result.stderr || result.stdout}`
    };
  }
  if (actor === "agent") {
    deleteMergedBranch(repo, refs.headRefName);
    dispatchCd(refs.baseRefName);
  }
  return { standing, declared, refs, readiness, stage: "merged", detail: "" };
}
function machineryMayMerge(signals, refs, identity) {
  if (signals === undefined) {
    return {
      ok: false,
      detail: "the machinery merges only the pull requests it opened itself, and what this one says of itself " + "could not be read \u2014 so whether it is one of them is unknown"
    };
  }
  if (signals.authoredByAgent)
    return { ok: true };
  const mine = identity();
  if (!mine) {
    return {
      ok: false,
      detail: "the machinery merges only the pull requests it opened itself, and the identity this merge is made as " + "could not be read \u2014 so whether this pull request is one of them is unknown"
    };
  }
  if (refs.authorLogin !== "" && refs.authorLogin === mine)
    return { ok: true };
  return {
    ok: false,
    detail: `the machinery merges only the pull requests it opened itself: this one was opened by ` + `"${refs.authorLogin || "(an author that could not be read)"}" and the merge is made as "${mine}"`
  };
}
function mergeIdentity(token) {
  const read = token === undefined ? ghRead("api", "user") : ghReadAs(token, "api", "user");
  if (read.code) {
    log5(`WARN could not read the identity this merge is made as: ${read.stderr || read.stdout}`);
    return "";
  }
  try {
    return JSON.parse(read.stdout).login ?? "";
  } catch {
    log5("WARN the identity this merge is made as was not JSON");
    return "";
  }
}
function deleteMergedBranch(repo, branch) {
  if (!branch)
    return;
  const { code, stderr, stdout } = gh("api", "-X", "DELETE", `repos/${repo}/git/refs/heads/${branch}`);
  if (code) {
    log5(`WARN merged, but could not delete the branch ${branch}: ${stderr || stdout}`);
    return;
  }
  log5(`deleted merged branch ${branch}`);
}

// src/domain/machinery/abandoned-files.ts
function classifyLeftovers(leftovers, history, treeContent) {
  const abandoned = [];
  const modified = [];
  for (const path of leftovers) {
    const shippedCopies = history.flatMap((release) => {
      const content = release.files?.get(path);
      return content === undefined ? [] : [content];
    });
    if (shippedCopies.length === 0)
      continue;
    const here = treeContent.get(path);
    if (here !== undefined && shippedCopies.includes(here))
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
function updateMergeVerdict(input) {
  if (input.localDifferences > 0) {
    return {
      merge: false,
      why: `${input.localDifferences} path(s) this repository had written were replaced, and the follow-up ` + `issue names them \u2014 the merge follows the commits that restore them`
    };
  }
  if (!input.checks.headDecides) {
    return { merge: false, why: input.checks.why };
  }
  return { merge: true, why: "" };
}

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync as existsSync2, mkdtempSync, readFileSync as readFileSync3, readdirSync as readdirSync2, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

// src/entrypoints/machinery/lib/zip-read.ts
import { readFileSync as readFileSync2 } from "fs";
import { inflateRawSync } from "zlib";
var EOCD_SIG = 101010256;
var CENTRAL_SIG = 33639248;
var LOCAL_SIG = 67324752;
var EOCD_MAX_SEARCH = 22 + 65535;
function readFileEntries(path) {
  let buf;
  try {
    buf = readFileSync2(path);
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
function log6(message) {
  console.error(`[release-files] ${message}`);
}
var UPSTREAM_REPOSITORY = "yuma-seno/atomaton";
var ASSET_NAME = "atomaton-delivery.zip";
function releaseFiles(tag) {
  const dir = mkdtempSync(join(tmpdir(), "atomaton-release-"));
  try {
    const downloaded = ghRead("release", "download", tag, "-R", UPSTREAM_REPOSITORY, "-p", ASSET_NAME, "-D", dir);
    if (downloaded.code !== 0) {
      return { why: `could not download ${tag}'s ${ASSET_NAME}: ${downloaded.stderr.trim() || `gh exited ${downloaded.code}`}` };
    }
    const asset = join(dir, ASSET_NAME);
    if (!existsSync2(asset)) {
      return { why: `${tag}'s download reported success but left no ${ASSET_NAME}` };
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
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  }
}
function readTreeFiles(paths) {
  const files = new Map;
  for (const path of paths) {
    const onDisk = machineryPath(path);
    if (!existsSync2(onDisk))
      continue;
    try {
      files.set(path, readFileSync3(onDisk, "utf8"));
    } catch {}
  }
  return files;
}
function treePaths() {
  const root = machineryPath(".github");
  if (!existsSync2(root))
    return [];
  const found = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync2(dir, { withFileTypes: true })) {
      const here = `${prefix}/${entry.name}`;
      if (entry.isDirectory())
        walk(join(dir, entry.name), here);
      else
        found.push(here);
    }
  };
  walk(root, ".github");
  return found.sort();
}
function readLocalManifest() {
  const path = machineryPath(RELEASE_MANIFEST);
  if (!existsSync2(path)) {
    return { why: `${path} is missing, so this tree cannot say which release it came from` };
  }
  try {
    const parsed = JSON.parse(readFileSync3(path, "utf8"));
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
    log6(`WARN could not read ${UPSTREAM_REPOSITORY}'s latest release: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  const tag = result.stdout.trim();
  return tag === "" ? null : tag;
}
function releaseTags() {
  const result = ghRead("api", `repos/${UPSTREAM_REPOSITORY}/releases`, "--paginate", "--jq", ".[].tag_name");
  if (result.code !== 0) {
    log6(`WARN could not list ${UPSTREAM_REPOSITORY}'s releases: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  return result.stdout.split(`
`).map((line) => line.trim()).filter((line) => line !== "");
}
function releaseHistory(target) {
  const tags = releaseTags() ?? [];
  return tags.filter((tag) => tag !== target).map((tag) => {
    const release = releaseFiles(tag);
    if ("why" in release)
      log6(`WARN release ${tag} is unreadable, so it cannot vouch for any path: ${release.why}`);
    return { tag, files: "why" in release ? null : release.files.files };
  });
}

// src/shared/tool-output.ts
var TOOL_OUTPUT_BUDGET = 8000;
var TOOL_OUTPUT_BACKSTOP = TOOL_OUTPUT_BUDGET * 2;
var PER_ITEM_BUDGET = Math.floor(TOOL_OUTPUT_BUDGET / 5);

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

// src/entrypoints/machinery/lib/open-pull-request.ts
var NONE = { kind: "none" };
function prOnHead(repo, branch, token) {
  const argv = [
    "pr",
    "list",
    "--repo",
    repo,
    "--head",
    branch,
    "--state",
    "all",
    "--json",
    "number,isCrossRepository,state"
  ];
  const result = ghReadAs(token, ...argv);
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
    log7(`WARN could not look for an existing notice in ${repo}: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout || "[]");
  } catch {
    log7(`WARN the issue search in ${repo} did not answer with JSON`);
    return null;
  }
  if (!Array.isArray(parsed)) {
    log7(`WARN the issue search in ${repo} did not answer with a list`);
    return null;
  }
  const found = parsed.find((entry) => {
    const issue = entry;
    return typeof issue.body === "string" && issue.body.includes(notice.marker) && (issue.state === undefined || issue.state === "OPEN");
  });
  const number = Number(found?.number ?? 0);
  return Number.isInteger(number) && number > 0 ? number : 0;
}
function log7(message) {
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
  if (alreadySaid(repo, target, declined.tag)) {
    log8(`#${target} already carries the news that ${declined.tag} was declined; nothing was posted`);
    return;
  }
  const said = commentOnDetailed(repo, target, declinedUpdateComment(declined.tag, declined.branch, declined.pr));
  if (!said.ok)
    log8(`WARN could not report the decline of ${declined.tag} in #${target}: ${said.stderr.trim()}`);
}
function alreadySaid(repo, number, tag) {
  try {
    return listComments(repo, number).some((comment) => {
      const entry = shapeComment(comment);
      return !entry.isHuman && !entry.quoted && DECLINED_UPDATE_TAG.readProse(entry.body) === tag;
    });
  } catch (error) {
    log8(`WARN could not read #${number}'s comments to check whether the decline was already reported ` + `(${error.message}); nothing was posted`);
    return true;
  }
}
function log8(message) {
  console.error(`[declined-update] ${message}`);
}

// src/entrypoints/machinery/lib/update-branch.ts
function updateBranchFor(tag) {
  return `${UPDATE_BRANCH_PREFIX}${tag}`;
}

// src/entrypoints/machinery/lib/definition-diff.ts
import { mkdirSync, mkdtempSync as mkdtempSync2, rmSync as rmSync2, writeFileSync } from "fs";
import { tmpdir as tmpdir2 } from "os";
import { dirname, join as join2 } from "path";
var MAX_DIFF_CHARS = 40000;
function writeSide(root, files) {
  for (const [path, content] of files) {
    if (!isDefinitionPath(path))
      continue;
    const target = join2(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}
function definitionDiff(from, to) {
  const work = mkdtempSync2(join2(tmpdir2(), "definition-diff-"));
  try {
    writeSide(join2(work, "old"), from);
    writeSide(join2(work, "new"), to);
    mkdirSync(join2(work, "old"), { recursive: true });
    mkdirSync(join2(work, "new"), { recursive: true });
    const run = Bun.spawnSync({
      cmd: ["git", "diff", "--no-index", "--no-color", "--no-prefix", "old", "new"],
      cwd: work,
      stdout: "pipe",
      stderr: "pipe"
    });
    if ((run.exitCode ?? 2) > 1) {
      throw new Error(`git diff failed: ${run.stderr?.toString("utf8").trim() ?? ""}`);
    }
    const text = run.stdout?.toString("utf8") ?? "";
    return text.length > MAX_DIFF_CHARS ? `${text.slice(0, MAX_DIFF_CHARS)}
\u2026 (diff truncated at ${MAX_DIFF_CHARS} characters)
` : text;
  } finally {
    rmSync2(work, { recursive: true, force: true });
  }
}

// src/entrypoints/machinery/lib/update-apply.ts
import { mkdirSync as mkdirSync2, readdirSync as readdirSync3, rmSync as rmSync3, statSync as statSync2, writeFileSync as writeFileSync2 } from "fs";
import { dirname as dirname2, join as join3, resolve, sep } from "path";
function insideTree(treeRoot, path) {
  const root = resolve(treeRoot);
  const destination = resolve(join3(root, path));
  if (destination !== root && !destination.startsWith(root + sep))
    return null;
  return destination;
}
function applyPlan(treeRoot, plan, target, abandoned = []) {
  const root = resolve(treeRoot);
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
  const at = (path) => landing.get(path) ?? resolve(join3(root, path));
  const isFileAt = (destination) => {
    try {
      return statSync2(destination).isFile();
    } catch {
      return false;
    }
  };
  const isDirectoryAt = (destination) => {
    try {
      return statSync2(destination).isDirectory();
    } catch {
      return false;
    }
  };
  const filesUnder = (absolute, prefix) => readdirSync3(absolute, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? filesUnder(join3(absolute, entry.name), `${prefix}/${entry.name}`) : [`${prefix}/${entry.name}`]);
  const localDifferences = plan.localDifferences.map((entry) => entry.path);
  for (const path of overwritten) {
    let parent = dirname2(path);
    while (parent !== "." && parent !== "/") {
      if (isFileAt(resolve(join3(root, parent))) && !dropped.has(parent)) {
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
      rmSync3(at(path), { force: true });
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
      rmSync3(destination, { recursive: true });
    writeFileSync2(destination, content);
  }
  return { result: { overwritten, removed, localDifferences } };
}

// src/entrypoints/machinery/lib/wait-for-required-check.ts
var CHECK_WAIT_ATTEMPTS_VAR = "ATOMATON_CHECK_WAIT_ATTEMPTS";
var CHECK_WAIT_INTERVAL_MS_VAR = "ATOMATON_CHECK_WAIT_INTERVAL_MS";
var DEFAULT_ATTEMPTS = 90;
var DEFAULT_INTERVAL_MS = 1e4;
function positiveInt(raw, fallback) {
  const value = Number((raw ?? "").trim());
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
function checkWaitOptions(env = process.env) {
  return {
    attempts: positiveInt(env[CHECK_WAIT_ATTEMPTS_VAR], DEFAULT_ATTEMPTS),
    intervalMs: positiveInt(env[CHECK_WAIT_INTERVAL_MS_VAR], DEFAULT_INTERVAL_MS)
  };
}
function waitForRequiredCheck(repo, pr, options = checkWaitOptions()) {
  for (let attempt = 0;attempt < options.attempts; attempt += 1) {
    const rollup = readPullRequest(repo, pr, "statusCheckRollup");
    const seen = rollup.known && (rollup.value.statusCheckRollup ?? []).some((check) => check.name === CHECK_JOB_NAME);
    if (seen)
      return { found: true, polls: attempt + 1 };
    if (attempt + 1 < options.attempts)
      Bun.sleepSync(options.intervalMs);
  }
  return { found: false, polls: options.attempts };
}

// src/entrypoints/machinery/update-atomaton.ts
var ref2 = defineScript(import.meta.url);
var COMMIT_NAME = "atomaton[bot]";
var COMMIT_EMAIL = "atomaton[bot]@users.noreply.github.com";
function updateTitle(tag) {
  return `Take Atomaton ${tag} onto this tree`;
}
var MAX_LISTED = 15;
function updateBody(report) {
  const { plan } = report;
  const differences = plan.localDifferences.length;
  const lines = [
    "<!-- atomaton:update -->",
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
      lines.push("Removed by this pull request (counted in the plan above): an earlier release shipped each with exactly this content.", "", ...listed(report.abandoned, "unedited copy of a past release's file"));
    }
    if (report.modified.length > 0) {
      lines.push("Not removed \u2014 for a person to decide (the follow-up issue lists them under \u300C\u3053\u3053\u3092\u6D88\u3057\u3066\u304F\u3060\u3055\u3044\u300D): an earlier release shipped each, but the content here differs from every release's.", "", ...listed(report.modified, "content matches no release that shipped it; possibly edited"));
    }
  }
  if (differences > 0) {
    lines.push("## Machinery paths this overwrite replaced", "", "Each of these held something this repository had written, and holds the release's copy now. The " + "restoring commits go on this branch: the machinery opens one follow-up issue once the first-stage " + "check on this pull request is green, naming every path with the old content's own source, and this " + "pull request does not merge itself while that work is outstanding.", "", ...plan.localDifferences.slice(0, MAX_LISTED).map((entry) => `- \`${entry.path}\` (upstream ${entry.upstream})`), ...differences > MAX_LISTED ? [`- \u2026and ${differences - MAX_LISTED} more`] : [], "");
  }
  lines.push(...definitionsSection(plan, report.definitionsDiff));
  lines.push(...configProblemsSection(plan, report.configProblems));
  lines.push("## What happens next", "", differences > 0 ? "The repository's checks run on this pull request. When the first-stage check passes, the machinery " + "opens the follow-up issue that names the paths above; the restoring commits land here, and the " + "merge is left to the ordinary review that follows them." : report.checks.headDecides ? "The repository's checks run on this pull request; when they pass, the update merges it and closes " + "the notice." : "The repository's checks run on this pull request, and the machinery does not merge it on their " + "result: this one is a person's to read and merge.", "", "## What the verdict rests on", "", report.checks.basis);
  return `${lines.join(`
`).trimEnd()}
`;
}
var DEFINITIONS_HEADING = "## \u5B9A\u7FA9\u306E\u5DEE\u5206";
function definitionsSection(plan, diff) {
  const intro = `\`.github/atomaton/\` is this repository's own and this pull request does not touch it. Below is what ` + `${plan.target} changes there compared with ${plan.base}, computed from the two releases alone.`;
  if (diff.trim() === "") {
    return [DEFINITIONS_HEADING, "", intro, "", `${plan.target} does not change the definitions: no difference from ${plan.base}.`, ""];
  }
  const longest = Math.max(2, ...[...diff.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return [DEFINITIONS_HEADING, "", intro, "", `${fence}diff`, diff.trimEnd(), fence, ""];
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
function configProblemsOf(targetTag, target) {
  const judged = declarationFromRelease(targetTag, target);
  if ("why" in judged) {
    log9(`WARN config.yaml not checked against ${targetTag}: ${judged.why}`);
    return [];
  }
  const text = readTreeFiles([CONFIG_FILE]).get(CONFIG_FILE);
  if (text === undefined)
    return [];
  const read = readConfigText(text, CONFIG_FILE);
  if (read.status !== "read" || read.config === undefined) {
    log9(`WARN config.yaml not checked against ${targetTag}: it could not be read as YAML`);
    return [];
  }
  return configProblems({
    config: read.config,
    agentNames: agentNamesIn(machineryPath(AGENT_DEFINITIONS_DIR)),
    workflowFiles: [],
    declaration: judged.declaration
  });
}
function doneComment(plan, prNumber, merging, checks) {
  const replaced = plan.localDifferences.length;
  return withLLMContext("exclude", [
    `Taking ${plan.target} onto ${plan.base} is applied on #${prNumber}.`,
    merging ? "The repository's checks passed there, and the merge is made; the merge's push starts the deploy." : replaced > 0 ? `It replaced ${replaced} path(s) this repository had written, so it does not merge itself yet: one ` + `follow-up issue names each of them with where its old content still is, the commits that restore ` + `them go on #${prNumber}, and the merge follows those commits.` : checks.headDecides ? "The repository's checks run on it; once they pass, it can merge." : "The repository's checks run on it, and the machinery does not merge it on what they say \u2014 a " + "person reads this one and merges it.",
    "",
    checks.basis
  ].join(`
`));
}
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
  if (alreadyReported(repo, thread, said)) {
    log9(`${branch}: this stand-down is already reported on #${thread}; nothing more was posted`);
    return;
  }
  const told = commentOnDetailed(repo, thread, said);
  if (!told.ok)
    log9(`WARN could not report the stand-down in #${thread}: ${told.stderr.trim()}`);
}
function reportOnce(repo, thread, said) {
  if (alreadyReported(repo, thread, said)) {
    log9(`#${thread} already carries this report; nothing more was posted`);
    return;
  }
  const told = commentOnDetailed(repo, thread, said);
  if (!told.ok)
    log9(`WARN could not answer in #${thread}: ${told.stderr.trim()}`);
}
function alreadyReported(repo, number, said) {
  try {
    return commentBodies(repo, number).some((body) => body === said);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    log9(`WARN could not read #${number} to check whether the stand-down was already reported: ${why}`);
    return false;
  }
}
function log9(message) {
  console.error(`[update] ${message}`);
}
function git(args) {
  const run = Bun.spawnSync({ cmd: ["git", ...args], stdout: "pipe", stderr: "pipe" });
  return {
    code: run.exitCode ?? 1,
    stdout: run.stdout?.toString("utf8") ?? "",
    stderr: run.stderr?.toString("utf8") ?? ""
  };
}
function gitOrFail(args, what) {
  const result = git(args);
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
  const origin = gitOrFail(["remote", "get-url", "origin"], "read the origin remote");
  if ("fail" in origin)
    return origin;
  const pushed = gitOrFail(pushArgs(origin.stdout.trim(), token, branch), `push ${branch}`);
  return "fail" in pushed ? pushed : { ok: true };
}
function remoteBranchTree(branch) {
  const fetched = git(["fetch", "--quiet", "--no-tags", "origin", `refs/heads/${branch}`]);
  if (fetched.code !== 0) {
    if (/find remote ref/i.test(fetched.stderr))
      return { tree: null };
    return { fail: `could not read ${branch} from origin: ${fetched.stderr.trim() || `git exited ${fetched.code}`}` };
  }
  const tree = gitOrFail(["rev-parse", "FETCH_HEAD^{tree}"], "read the fetched branch's tree");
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
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      repo: { type: "string" },
      source: { type: "string" },
      tag: { type: "string" }
    }
  });
  const repo = (values.repo ?? process.env.GITHUB_REPOSITORY ?? "").trim();
  if (!repo) {
    console.error("usage: update-atomaton.ts --repo OWNER/REPO [--source N] [--tag vX.Y.Z]");
    process.exit(2);
  }
  const source = values.source !== undefined && values.source !== "" ? Number(values.source) : 0;
  const token = updateTokenFromEnv();
  if (token === null) {
    console.error("::error::ATOMATON_UPDATE_TOKEN is not set. The update pushes a branch and asks for a merge, " + "which this workflow's own token may not do: a push from it would run none of the checks the " + "merge is meant to gate. Set the repository secret ATOMATON_UPDATE_TOKEN to a classic PAT " + "with repo and workflow scope, or a fine-grained token with Contents and Pull requests read " + "and write and Workflows write \u2014 the release ships workflows, and a push that updates one is " + "refused without it. Then run this again. Nothing has been changed.");
    process.exit(1);
  }
  const local = readLocalManifest();
  if (!("manifest" in local)) {
    console.error(`::error::${local.why}. An update cannot be applied to a tree that cannot say what it is on.`);
    process.exit(1);
  }
  const targetTag = (values.tag ?? "").trim() || latestReleaseTag();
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
    return;
  }
  const status = gitOrFail(["status", "--porcelain"], "read the working tree's status");
  if ("fail" in status) {
    console.error(`::error::${status.fail}. The update applies to a checkout, and this run is not standing in one it can trust.`);
    process.exit(1);
  }
  if (status.stdout.trim() !== "") {
    console.error("::error::the working tree is not clean. The update writes whole files and pushes a branch; " + "uncommitted work would be mixed into its commit. Run it from a clean checkout.");
    process.exit(1);
  }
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
  const tree = readTreeFiles(paths);
  const plan = restrictPlan(planUpdate(local.manifest.version, targetTag, baseRelease.files.files, targetRelease.files.files, tree), isOverwrittenByUpdate);
  const definitionsDiff = definitionDiff(baseRelease.files.files, targetRelease.files.files);
  const configProblemList = configProblemsOf(targetTag, targetRelease.files);
  if (plan.take.length + plan.add.length + plan.delete.length + plan.merge.length === 0 && plan.localDifferences.length === 0) {
    log9(`${targetTag} changes nothing here; nothing to apply`);
    if (source > 0) {
      const said = commentOnDetailed(repo, source, withLLMContext("exclude", `${targetTag} differs from ${local.manifest.version} by name only: applying it would change nothing on this tree.`));
      if (!said.ok)
        log9(`WARN could not answer in #${source}: ${said.stderr.trim()}`);
    }
    return;
  }
  const branch = updateBranchFor(targetTag);
  const standDownDeclined = (closed) => {
    log9(`pull request #${closed} on ${branch} was closed without being merged, so ${targetTag} is declined: ` + "no pull request is opened for it and no update is started");
    reportDeclinedUpdate(repo, { tag: targetTag, branch, pr: closed, source });
  };
  const onHead = prOnHead(repo, branch, token);
  if (onHead.kind === "closed") {
    standDownDeclined(onHead.number);
    return;
  }
  const leftovers = leftoversOf(targetRelease.files.manifest, treePaths());
  const { abandoned, modified } = classifyLeftovers(leftovers, leftovers.length === 0 ? [] : releaseHistory(targetTag), readTreeFiles(leftovers));
  const notice = findOpenNotice(repo);
  const applied = applyPlan(machineryPath("."), plan, new Map([...targetRelease.files.files].filter(([path]) => isOverwrittenByUpdate(path))), abandoned);
  if ("why" in applied) {
    console.error(`::error::the plan could not be applied: ${applied.why}. The tree is left as it was before this run.`);
    process.exit(1);
  }
  const { overwritten, removed, localDifferences } = applied.result;
  log9(`applied: ${overwritten.length} overwritten, ${removed.length} removed` + (localDifferences.length > 0 ? `, ${localDifferences.length} of them replacing content this repository had written` : ""));
  const branched = gitOrFail(["switch", "-C", branch], `create the branch ${branch}`);
  if ("fail" in branched) {
    console.error(`::error::${branched.fail}. The tree holds the applied plan but nothing has been committed.`);
    process.exit(1);
  }
  const staged = gitOrFail(["add", "-A"], "stage the applied plan");
  if ("fail" in staged) {
    console.error(`::error::${staged.fail}. The tree holds the applied plan but nothing has been committed.`);
    process.exit(1);
  }
  const committed = gitOrFail([
    "-c",
    `user.name=${COMMIT_NAME}`,
    "-c",
    `user.email=${COMMIT_EMAIL}`,
    "commit",
    "-m",
    updateTitle(targetTag),
    "-m",
    [
      `The delivery tree, overwritten by the update machinery from ${plan.base}: ` + `${overwritten.length} path(s) written, ${removed.length} removed. The definitions are not touched.`,
      "",
      `Atomaton-Overwrite: ${targetTag}`,
      `Atomaton-From: ${plan.base}`
    ].join(`
`)
  ], "commit the applied plan");
  if ("fail" in committed) {
    console.error(`::error::${committed.fail}. The tree holds the applied plan but nothing has been committed.`);
    process.exit(1);
  }
  const remote = remoteBranchTree(branch);
  if ("fail" in remote) {
    console.error(`::error::${remote.fail}. Nothing was pushed; the commit exists locally as ${branch}.`);
    process.exit(1);
  }
  if (remote.tree === null) {
    const pushed = pushBranch(branch, token);
    if ("fail" in pushed) {
      console.error(`::error::${pushed.fail}. The commit exists locally as ${branch}; nothing has been opened upstream.`);
      process.exit(1);
    }
  } else {
    const local = gitOrFail(["rev-parse", "HEAD^{tree}"], "read the tree this run committed");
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
      return;
    }
  }
  const base = defaultBranch(repo);
  if (base === null) {
    console.error(`::error::could not read ${repo}'s default branch, so no pull request can be opened against it.`);
    process.exit(1);
  }
  const report = { plan, overwritten, removed, abandoned, modified, checks, definitionsDiff, configProblems: configProblemList };
  const atUse = prOnHead(repo, branch, token);
  if (atUse.kind === "closed") {
    standDownDeclined(atUse.number);
    return;
  }
  const existing = atUse.kind === "open" ? atUse.number : 0;
  let prNumber;
  if (existing > 0) {
    const edited = gh("pr", "edit", String(existing), "--repo", repo, "--title", updateTitle(targetTag), "--body", updateBody(report));
    if (edited.code !== 0) {
      console.error(`::error::could not update the pull request #${existing}: ${edited.stderr.trim() || `gh exited ${edited.code}`}`);
      process.exit(1);
    }
    prNumber = existing;
    log9(`updated pull request #${existing}`);
  } else {
    const created = ghAs(token, "pr", "create", "--repo", repo, "--base", base, "--head", branch, "--title", updateTitle(targetTag), "--body", updateBody(report));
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
  startValidationIfNoEntryWould(repo, prNumber, branch);
  const decision = updateMergeVerdict({ localDifferences: localDifferences.length, checks });
  let merging = false;
  if (!decision.merge) {
    log9(`#${prNumber} stands unmerged: ${decision.why}`);
  } else {
    const wait = waitForRequiredCheck(repo, prNumber);
    if (!wait.found) {
      log9(`WARN the required check never registered on #${prNumber} in fifteen minutes \u2014 the pull request stands, ` + "and merges when a person or a run asks again.");
    } else if (gh("pr", "checks", String(prNumber), "--repo", repo, "--watch", "--fail-fast", "--interval", "10").code !== 0) {
      log9(`WARN the checks on #${prNumber} did not pass \u2014 the pull request stands with them.`);
    } else {
      let execution = null;
      try {
        execution = executeMerge({
          repo,
          number: prNumber,
          actor: "machinery",
          token,
          throwOnFailure: (message) => {
            throw new Error(message);
          }
        });
      } catch (error) {
        log9(`WARN the merge on #${prNumber} could not be judged: ${error.message}`);
      }
      merging = execution?.stage === "merged";
      if (execution !== null && !merging)
        log9(`WARN the merge on #${prNumber} was refused: ${execution.detail}`);
    }
  }
  const said = doneComment(plan, prNumber, merging, checks);
  if (merging && notice !== null && notice !== 0) {
    const closed = gh("issue", "close", String(notice), "--repo", repo, "--comment", `${NOTICE_MARKER}
${LLM_CONTEXT_TAG.write("exclude")}
${said}`);
    if (closed.code !== 0)
      log9(`WARN could not close the notice #${notice}: ${closed.stderr.trim()}`);
  }
  if (!merging && plan.localDifferences.length > 0 && notice !== null && notice !== 0) {
    reportOnce(repo, notice, said);
  }
  if (source > 0 && source !== notice) {
    const told = commentOnDetailed(repo, source, said);
    if (!told.ok)
      log9(`WARN could not answer in #${source}: ${told.stderr.trim()}`);
  }
  log9(`update to ${targetTag} is on #${prNumber}${merging ? ", merged after the repository's checks passed" : ""}`);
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
    return;
  const started = dispatchPrValidation(repo, prNumber, branch, { askedByPerson: false });
  log9(started ? `dispatched validation for #${prNumber}: the default branch carries no ${PR_ENTRY_WORKFLOW} to hand it over` : `WARN could not dispatch validation for #${prNumber}, and the default branch carries no ${PR_ENTRY_WORKFLOW} to hand it over \u2014 its required check will not register by itself`);
}
if (import.meta.main)
  main();
export {
  CONFIG_PROBLEMS_HEADING,
  DEFINITIONS_HEADING,
  branchDisagreementComment,
  doneComment,
  pushArgs,
  ref2 as ref,
  updateBody,
  updateBranchFor,
  updateTitle
};
