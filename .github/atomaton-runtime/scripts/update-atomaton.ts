#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/update-atomaton.ts
import { parseArgs } from "util";
import { mkdirSync as mkdirSync2, rmSync as rmSync3, writeFileSync as writeFileSync2 } from "fs";
import { dirname as dirname2 } from "path";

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
function gitRun(...args) {
  return run(["git", ...args]);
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
function requestOutstanding(events) {
  return events[events.length - 1] === "asked";
}
function isRequest(body, readers) {
  return readers.requestedAgent(body) !== "" || readers.isDispatchMarker(body);
}
function askSuperseded(comments, readers, askId, agent, verdictPassed) {
  let answeredHere;
  let answeredBy = "";
  const answeredAsks = new Set;
  const claimedAsks = new Set;
  const asks = [];
  for (const entry of comments) {
    if (entry.quoted)
      continue;
    if (isRequest(entry.body, readers)) {
      asks.push({ id: entry.id, marker: readers.isDispatchMarker(entry.body) });
    }
    const claim = readers.claim(entry.body);
    if (claim !== undefined)
      claimedAsks.add(claim.ask);
    const answer = readers.answeredAsk(entry.body);
    if (answer !== undefined && answer > 0) {
      answeredAsks.add(answer);
      if (answer === askId) {
        answeredHere = readers.ending(entry.body) || undefined;
        answeredBy = readers.endingAgent(entry.body);
      }
    }
  }
  const quoted = asks.find((ask) => ask.id === askId);
  if (quoted?.marker === true && !claimedAsks.has(askId))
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
function latestRequest(body, comments, readers) {
  const { comments: kept } = shapedThread(comments, readers);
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
    if (entry.quoted)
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
function threadHold(events, openClaim) {
  const newest = events[events.length - 1];
  if (openClaim !== undefined) {
    return newest === "waiting" ? { kind: "parked" } : { kind: "in-flight" };
  }
  if (newest === undefined || newest === "asked")
    return { kind: "free" };
  if (newest === "waiting")
    return { kind: "parked" };
  if (newest === "handed-off")
    return { kind: "chain" };
  return { kind: "with-person" };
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
function isResultComment(body) {
  if (isQuotation(body))
    return false;
  if (!AGENT_TAG.hasProse(body))
    return false;
  const verb = ENDED_TAG.readProse(body)?.verb;
  return verb !== "waiting" || CHANGED_TAG.hasProse(body);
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
var VALIDATION_WORKFLOW = "atomaton-validate-pr.yml";
var TURN_WORKFLOWS = ["atomaton-runner.yml", "atomaton-entry.yml", "atomaton-manual-comment.yml", VALIDATION_WORKFLOW];
function askingRunId() {
  const parsed = Number((process.env.GITHUB_RUN_ID ?? "").trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
function liveRunForNode(repo, number, ownRunId) {
  const listed = liveRunsFor(TURN_WORKFLOWS, repo, number, ownRunId);
  if (!listed.read)
    return { read: false, why: listed.why };
  return { read: true, live: listed.runs.length > 0 };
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
    const runner = resolveRunsOn(entry.runs_on);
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
function resolveChecks(section, keys) {
  const container = typeof section === "object" && section !== null ? section : {};
  return resolveDeclaredJobs(container.jobs, { ...CHECKS, keys });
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
function resolveDeployJobs(deploy, keys) {
  const section = isRecord3(deploy) ? deploy : {};
  const problems = [];
  const jobs = [];
  const seen = new Set;
  for (const trigger of TRIGGERS) {
    const arm = DEPLOY_ARMS[trigger];
    const resolved = resolveDeclaredJobs(section[arm.key], { ...arm.rules, keys: keys?.[arm.key] });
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
var NEW_RELEASE_MODES = ["issue", "pr", "pr-agent"];
var NEW_RELEASE_SCOPES = ["all", "marked"];
var MERGE_POLICIES = ["auto", "manual"];
function isMergePolicy(value) {
  return typeof value === "string" && MERGE_POLICIES.includes(value);
}
var PATROL_MODES = ["on", "off"];
var CHAIN_LABELS = ["in_progress", "waiting_for_person", "sub_issue", "launched"];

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
    agents: { children: { on_config_finding: null, on_update_conflict: null, on_agent_issue: null } },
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
function isRecord4(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function valueList(values) {
  const quoted = values.map((name) => `\`${name}\``);
  return quoted.length === 2 ? quoted.join(" or ") : quoted.join(", ");
}
function valueAt(config, path) {
  let node = config;
  for (const name of path.split(".")) {
    if (!isRecord4(node))
      return;
    node = node[name];
  }
  return node;
}
function unknownKeys(value, section, prefix) {
  if (!isRecord4(value))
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
  if (!isRecord4(config)) {
    return ["`config.yaml` must be a YAML mapping."];
  }
  for (const key of unknownKeys(config, declaration.schema, "").sort()) {
    problems.push(`\`${key}\` in config.yaml is not a setting Atomaton reads. Check the spelling.`);
  }
  for (const { section, lists } of declaration.alternatives) {
    const value = config[section];
    if (!isRecord4(value) || value.your_workflow === undefined)
      continue;
    const declared = lists.filter((list) => value[list] !== undefined);
    if (declared.length === 0)
      continue;
    const named = declared.map((list) => `\`${list}\``).join(" and ");
    problems.push(`\`${section}\` sets ${named} and \`your_workflow\`. They are alternatives: \`your_workflow\` ` + `dispatches a workflow of your own and nothing reads ${named}. Remove whichever you did not mean.`);
  }
  const merge = isRecord4(config.merge) ? config.merge : {};
  problems.push(...resolveMergeGates(merge.gates, declaration.entryKeys.gates).problems);
  problems.push(...resolveDeployJobs(config.deploy, declaration.entryKeys.deploy).problems);
  problems.push(...resolveChecks(config.checks, declaration.entryKeys.checks).problems);
  const tools = isRecord4(config.tools) ? config.tools : {};
  problems.push(...resolveDeclaredSecrets(tools.secrets, TOOL_SECRETS).problems);
  if (agentNames.length === 0) {
    problems.push("No agent definitions were found. `.github/atomaton/agent-definitions/*.md` is empty or missing.");
  }
  const agents = isRecord4(config.agents) ? config.agents : {};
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
  const mode = valueAt(config, "update.on_new_release");
  const conflictAgent = typeof agents.on_update_conflict === "string" ? agents.on_update_conflict.trim() : "";
  if (mode === "pr-agent" && conflictAgent === "") {
    problems.push("`update.on_new_release` is `pr-agent`, so `agents.on_update_conflict` must name the agent " + "started on the update pull request to write back the paths the overwrite replaced.");
  }
  if (conflictAgent !== "" && agentNames.length > 0 && !agentNames.includes(conflictAgent)) {
    problems.push(`\`agents.on_update_conflict\` names '${conflictAgent}', which has no agent-definitions/${conflictAgent}.md.`);
  }
  if (workflowFiles.length > 0) {
    const present = new Set(workflowFiles);
    for (const [section, fallback] of [
      ["checks", DEFAULT_CI_WORKFLOW],
      ["deploy", DEFAULT_CD_WORKFLOW]
    ]) {
      const named = isRecord4(config[section]) ? config[section].your_workflow : undefined;
      const configured = typeof named === "string" ? named.trim() : "";
      const effective = configured || fallback;
      if (!present.has(effective)) {
        problems.push(`\`${section}.your_workflow\` resolves to '${effective}', which is not a file in .github/workflows/. ` + (configured ? "Check the name." : "The shipped default is missing from this repository."));
      }
    }
  }
  const chain = isRecord4(config.chain) ? config.chain : {};
  if (isRecord4(chain.labels)) {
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
  const config = isRecord4(read.config) ? read.config : {};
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
function getUpdateConflictAgent() {
  return (loadConfig().agents?.on_update_conflict ?? "").trim();
}
function getGovernedPaths() {
  return loadConfig().merge?.governed_paths ?? DEFAULT_GOVERNED_PATHS;
}
function getMergeGates() {
  return resolveMergeGates(loadConfig().merge?.gates);
}
function getChecks() {
  return resolveChecks(loadConfig().checks);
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

// src/domain/work/stale-lock.ts
var CLAIM_WITHOUT_RUN_MINUTES = 360;
var PARK_COLLECTION_MINUTES = 30;
var AWAITING_CHECKS_GRACE_MINUTES = 60;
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
    const grace = args.awaitingChecks === true ? args.awaitingChecksGraceMinutes ?? AWAITING_CHECKS_GRACE_MINUTES : PARK_COLLECTION_MINUTES;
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
function readComments(repo, number, excludeCommentId) {
  const excluded = String(excludeCommentId ?? "").trim();
  const comments = listComments(repo, number).filter((comment) => String(comment.id) !== excluded).map((comment) => ({ id: comment.id, ...shapeComment(comment) }));
  return shapedThread(comments, readers);
}
function readThread(repo, number, excludeCommentId) {
  const issue = ghRead("api", `repos/${repo}/issues/${number}`, "--jq", ".body");
  mustSucceed(issue, `read #${number}`);
  return { body: issue.stdout ?? "", shaped: readComments(repo, number, excludeCommentId) };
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
function checkDispatchMarker(repo, number, markerId, peersWith) {
  const comments = listComments(repo, number);
  const marker = String(markerId);
  const markerVisible = comments.some((comment) => String(comment.id) === marker);
  const entries = comments.filter((comment) => String(comment.id) !== marker).map((comment) => ({ id: comment.id, createdAt: comment.created_at ?? "", ...shapeComment(comment) }));
  const peerIds = peersWith === undefined ? [] : standingPeers(entries, peersWith);
  return {
    markerVisible,
    outstanding: requestOutstanding(shapedThread(entries, readers).events),
    ...peerIds.length === 0 ? {} : { peer: peerOf(peerIds, marker) }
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
function requestRead(repo, number, forAgent) {
  const { body, shaped } = readThread(repo, number);
  return { newest: latestRequest(body, shaped.comments, forAgent), hold: holdHealed(repo, number, shaped) };
}
function holdHealed(repo, number, shaped) {
  const hold = threadHold(shaped.events, shaped.openClaim);
  if (hold.kind !== "in-flight" && hold.kind !== "parked")
    return hold;
  const lock = lockOf(shaped.comments, shaped);
  const verdict = lockVerdict({
    claim: lock.claim,
    parked: lock.park !== undefined,
    parkedSince: lock.park?.at ?? "",
    awaitingChecks: lock.park?.awaitingChecks === true,
    awaitingChecksGraceMinutes: awaitingChecksGraceMinutes(),
    openUnder: lock.park !== undefined ? openUnderOf(repo, number) : 0,
    liveness: runLivenessOn(repo, Number(number), lock.claim),
    nowMs: Date.now()
  });
  return verdict === "release" ? { kind: "free" } : hold;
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
function commentOn(repo, number, body) {
  return gh("issue", "comment", String(number), "--repo", repo, "--body", body).code === 0;
}
function commentOnDetailed(repo, number, body) {
  const result = gh("issue", "comment", String(number), "--repo", repo, "--body", body);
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

// src/adapters/runner/ops-log.ts
import { appendFileSync } from "fs";
var OPS_LOG_PATH = process.env.ATOMATON_OPS_LOG ?? "/tmp/atomaton_ops.log";
function logOp(op, payload = {}) {
  const entry = { ts: new Date().toISOString(), op, ...payload };
  try {
    appendFileSync(OPS_LOG_PATH, JSON.stringify(entry) + `
`);
  } catch (e) {
    console.error(`[ops-log] WARN: failed to write op log: ${e}`);
  }
}
function logDispatch(target, agent, extra = {}) {
  const { elsewhere, ...rest } = extra;
  logOp(elsewhere === true ? "dispatch-elsewhere" : "dispatch", { target, agent, ...rest });
}

// src/adapters/runner/run-node.ts
function nodeNumber() {
  const parsed = Number((process.env.NUMBER ?? "").trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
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
// src/adapters/github/node-lock.ts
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

// src/domain/work/closed-target.ts
function mayStartWorkOn(target) {
  return target.known && target.state === "open";
}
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
  const { agent, number, context, state, notify } = refused;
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
  const { agent, number, context, notify } = unconfirmed;
  return [
    `${mentionList(notify ? [notify] : [])}Atomaton: \`${agent}\` was not started on #${number}, because the dispatch could not be confirmed.`,
    "",
    `What was about to happen: ${context}.`,
    "",
    "The comment that records a dispatch could not be posted or was not visible in the thread, so the machinery could not tell whether another run had already been asked for. Starting one anyway would leave a run nothing on this issue accounts for.",
    "",
    "This is usually transient. Retry shortly by commenting `/`" + agent + "` on this issue."
  ].join(`
`);
}

// src/adapters/github/handover-record.ts
function handoverRecordBody(record, body) {
  return [LLM_CONTEXT_TAG.write("exclude"), HANDOVER_TAG.write(record), body].join(`
`);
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
    standing = askStanding(readAskState(repo || "{owner}/{repo}", opts.number).comments, readers, opts.askId);
  } catch (e) {
    log(`the thread on #${opts.number} could not be read, so comment #${opts.askId} was kept: ${e}`);
    return "kept";
  }
  if (standing === "claimed" || standing === "answered" || standing === "superseded") {
    log(`comment #${opts.askId} on #${opts.number} has been ${standing}; nothing closed`);
    return "kept";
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
  const removed = opts.closing.kind === "never-run" && gh("api", "--method", "DELETE", `${apiPath}/issues/comments/${opts.askId}`).code === 0;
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
  if (repo !== "") {
    if (!commentOn(repo, opts.number, notice))
      log(`could not post the take-down notice on #${opts.number}`);
  } else if (gh("issue", "comment", String(opts.number), "--body", notice).code !== 0) {
    log(`could not post the take-down notice on #${opts.number}`);
  }
  const what = disposition === "removed" ? "was removed" : disposition === "left" ? "was left on the thread" : "could not be removed";
  log(`comment #${opts.askId} on #${opts.number} (${commands[0]}) ${what}; ` + `its author was told why no run will start from it`);
  return disposition;
}

// src/adapters/actions/dispatch.ts
function runnerWorkflow() {
  return dispatchableWorkflow(process.env.ATOMATON_DISPATCH_WORKFLOW || RUNNER_WORKFLOW);
}
function refusalEndingLines(d) {
  if (d.refusalEnding === undefined)
    return [];
  return [
    LLM_CONTEXT_TAG.write("exclude"),
    ENDED_TAG.write({ verb: "refused", answers: d.refusalEnding.answers, run: d.refusalEnding.run })
  ];
}
function refuseClosedTarget(d, state) {
  const log = d.log ?? ((message) => console.error(message));
  const body = [
    ...refusalEndingLines(d),
    dispatchRefusedNotice({
      agent: d.agent,
      number: Number(d.number),
      context: d.context,
      state,
      notify: d.notify ?? ""
    })
  ].join(`
`);
  const { code, stdout, stderr } = gh("issue", "comment", String(d.number), ...d.repo ? ["--repo", d.repo] : [], "--body", body);
  if (code !== 0) {
    log(`${d.context}: refused to dispatch onto #${d.number} (not open), and could not post the notice: ${stderr || stdout}`);
  } else {
    log(`${d.context}: refused to dispatch onto #${d.number} (not open); notice posted`);
  }
  closeAskOf(d, {
    kind: "never-run",
    reason: "Nothing is started on a closed issue or pull request, so this command was never going to run."
  });
  return "refused-closed";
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
function postDispatchMarker(d) {
  const log = d.log ?? ((message) => console.error(message));
  const startedBy = (d.dispatchedBy ?? "").trim();
  const body = withLLMContext("exclude", [
    DISPATCH_TAG.write(d.agent),
    ...startedBy === "" ? [] : [DISPATCHED_BY_TAG.write(startedBy)],
    ...d.fulfils === undefined ? [] : [DISPATCHES_TAG.write({ kind: "comment", id: d.fulfils })],
    `Atomaton: \`${d.agent}\` starting on this ${d.type === "pr" ? "pull request" : "issue"}.`
  ].join(`
`));
  const { code, stdout, stderr } = gh("api", `repos/${d.repo ?? "{owner}/{repo}"}/issues/${d.number}/comments`, "--method", "POST", "-f", `body=${body}`, "--jq", ".id");
  if (code !== 0) {
    log(`${d.context}: could not post the dispatch marker on #${d.number}: ${stderr || stdout}`);
    return;
  }
  return stdout.trim();
}
function settleDeadAsk(d, ask) {
  const log = d.log ?? ((message) => console.error(message));
  const closed = closeAsk({
    ...d.repo === undefined ? {} : { repo: d.repo },
    number: d.number,
    askId: ask.ask,
    closing: {
      kind: "never-run",
      reason: "No run exists for this request: it was never taken up, so nothing is coming to execute it."
    },
    log
  });
  if (closed !== "kept")
    return;
  let comments;
  try {
    comments = listComments(d.repo ?? "{owner}/{repo}", d.number);
  } catch (e) {
    log(`${d.context}: could not read the thread on #${d.number}, so the dead request #${ask.ask} was left as it is: ${e}`);
    return;
  }
  const decision = wrapUpHandover({
    bodies: comments.map((comment) => shapeComment(comment).body),
    readers: endingWalkReaders,
    ask: ask.ask,
    run: 0,
    taker: { read: true, finished: true }
  });
  if (!decision.write) {
    log(`${d.context}: the dead request #${ask.ask} on #${d.number} was not settled (${decision.why})`);
    return;
  }
  const posted = gh("issue", "comment", String(d.number), ...d.repo ? ["--repo", d.repo] : [], "--body", handoverRecordBody(decision.record, [
    `${mentionPrefix(d.notify ?? "")}Atomaton: the request that was holding this node was never taken up, and no run is coming for it.`,
    "",
    `#${d.number} is free again. Nothing that request asked for ran, and nothing of it was decided.`
  ].join(`
`)));
  if (posted.code !== 0) {
    log(`${d.context}: could not settle the dead request #${ask.ask} on #${d.number}: ${posted.stderr || posted.stdout}`);
  }
}
function refuseOutstandingRequest(d, markerId, ownMarker) {
  const log = d.log ?? ((message) => console.error(message));
  const repoPath = d.repo ?? "{owner}/{repo}";
  const removeMarker = () => {
    if (markerId === undefined)
      return;
    gh("api", "--method", "DELETE", `repos/${repoPath}/issues/comments/${markerId}`);
  };
  if (markerId === undefined) {
    const ownAsk = d.ask === undefined ? "" : String(d.ask).trim();
    if (ownAsk === "") {
      return refuseUnconfirmed(d, `the dispatch marker on #${d.number} could not be posted, so nothing on the thread would record this dispatch`);
    }
    return;
  }
  const delays = [1000, 2000, 4000];
  let check;
  for (let attempt = 0;attempt <= delays.length; attempt++) {
    try {
      check = checkDispatchMarker(repoPath, d.number, markerId, d.peerMark);
    } catch (e) {
      removeMarker();
      log(`${d.context}: could not read the thread on #${d.number}, so ${d.agent} was not started: ${e}`);
      return "refused-outstanding";
    }
    if (check.markerVisible)
      break;
    const delay = delays[attempt];
    if (delay === undefined)
      break;
    log(`${d.context}: the dispatch marker on #${d.number} is not visible yet; waiting ${delay}ms and reading again`);
    Bun.sleepSync(delay);
  }
  if (check === undefined || !check.markerVisible) {
    if (ownMarker) {
      const reposted = postDispatchMarker(d);
      if (reposted !== undefined) {
        try {
          if (checkDispatchMarker(repoPath, d.number, reposted).markerVisible) {
            removeMarker();
            return;
          }
        } catch (e) {
          log(`${d.context}: could not read the thread on #${d.number} after reposting the marker: ${e}`);
        }
        gh("api", "--method", "DELETE", `repos/${repoPath}/issues/comments/${reposted}`);
      }
    }
    removeMarker();
    return refuseUnconfirmed(d, `the dispatch marker on #${d.number} never became visible, so the ordering check could not be trusted`);
  }
  if (!check.outstanding)
    return;
  if (check.peer !== undefined) {
    if (check.peer.senior) {
      log(`${d.context}: the peer marker #${check.peer.other} standing on #${d.number} was written after this ` + `dispatch's own, so it is the same completion being aggregated twice and this one \u2014 the older \u2014 goes ahead`);
      return;
    }
    removeMarker();
    log(`${d.context}: the peer marker #${check.peer.other} standing on #${d.number} was written first, so it is ` + `the one carrying this completion; ${d.agent} was not started and this dispatch's marker was removed`);
    return "refused-peer";
  }
  const judgedIn = d.repo ?? resolveRepoSlug() ?? repoPath;
  let read;
  try {
    read = standingAskVerdict(judgedIn, d.number, runLivenessOn(judgedIn, Number(d.number)), markerId);
  } catch (e) {
    removeMarker();
    log(`${d.context}: could not read the request standing on #${d.number}, so ${d.agent} was not started: ${e}`);
    return "refused-outstanding";
  }
  if (read.verdict === "release" && read.standing !== undefined) {
    if (read.standing.human && read.standing.agent === d.agent) {
      log(`${d.context}: the request #${read.standing.ask} standing on #${d.number} asks for ${d.agent}, ` + `which is the run this dispatch is starting, so it is left on the thread and ${d.agent} was started`);
      return;
    }
    settleDeadAsk(d, read.standing);
    log(`${d.context}: the request #${read.standing.ask} standing on #${d.number} has no run coming for it, ` + `so it was settled and ${d.agent} was started`);
    return;
  }
  removeMarker();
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
      notify: d.notify ?? ""
    })
  ].join(`
`);
  const { code, stdout, stderr } = gh("issue", "comment", String(d.number), ...d.repo ? ["--repo", d.repo] : [], "--body", body);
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
  const repoPath = d.repo ?? "{owner}/{repo}";
  const delays = [1000, 2000, 4000];
  let read;
  for (let attempt = 0;attempt <= delays.length; attempt++) {
    try {
      read = isAskSuperseded(repoPath, d.number, {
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
    Bun.sleepSync(delay);
  }
  if (read === undefined || d.freshnessProbeId !== undefined && !read.probeVisible) {
    log(`${d.context}: whether #${d.number} still waits for ${d.agent} could not be established ` + "(the thread would not confirm it had caught up), so nothing was started");
    return "superseded";
  }
  const why = read.superseded;
  if (why === undefined)
    return;
  log(`${d.context}: the ask this dispatch answers on #${d.number} is no longer waiting ` + `(${why}), so ${d.agent} was not started`);
  if (why === "newer-open-ask")
    closeAskOf(d, { kind: "replaced" });
  return "superseded";
}
function verifyBodyClaim(d, claim) {
  const log = d.log ?? ((message) => console.error(message));
  const repo = d.repo ?? resolveRepoSlug() ?? "{owner}/{repo}";
  let read;
  try {
    read = readThreadRequest(repo, d.number);
  } catch (e) {
    return refuseUnidentified(d, `the thread on #${d.number} could not be read, so whether its body still asks for \`${claim.agent}\` could not be established (${e.message})`);
  }
  const newest = read.newest;
  if (newest !== undefined && newest.claim.kind === "comment") {
    log(`${d.context}: a newer request stands on #${d.number} (comment #${newest.claim.id} names \`${newest.agent}\`), ` + `so ${d.agent} was not started`);
    return "superseded";
  }
  if (newest === undefined || newest.agent !== claim.agent) {
    return refuseUnidentified(d, newest === undefined ? `#${d.number} stands behind no request for any agent, so the \`/${claim.agent}\` line this dispatch was answering is spent \u2014 served by a dispatch before this one \u2014 or gone from the body` : `#${d.number}'s body asks for \`${newest.agent}\` now, not the \`${claim.agent}\` this dispatch was answering`);
  }
  if (read.hold.kind === "free" || read.hold.kind === "parked")
    return;
  if (read.hold.kind === "unreadable") {
    return refuseUnidentified(d, `where the turn on #${d.number} sits could not be read, so ${d.agent} was not started`);
  }
  log(`${d.context}: the turn on #${d.number} is no longer waiting (${read.hold.kind}), ` + `so ${d.agent} was not started`);
  return "superseded";
}
function refuseUnidentified(d, why) {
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
  const { code, stderr, stdout } = gh("issue", "comment", String(d.number), ...d.repo ? ["--repo", d.repo] : [], "--body", body);
  if (code !== 0) {
    log(`${d.context}: could not post the unidentified-request notice on #${d.number}: ${stderr || stdout}`);
  }
  return "unidentified";
}
var DISPATCH_RETRY_DELAY_MS = [1000, 2000];
function startRun(d, args) {
  const log = d.log ?? ((message) => console.error(message));
  const attempts = DISPATCH_RETRY_DELAY_MS.length + 1;
  for (let attempt = 1;; attempt++) {
    const call = dispatchWorkflowAttempt(d.context, runnerWorkflow(), args, d.log);
    if (call.ok)
      return { started: true };
    const rejection = classifyDispatchRejection(call.error);
    logOp("dispatch-attempt", {
      target: d.type,
      agent: d.agent,
      number: Number(d.number),
      attempt,
      rejection
    });
    const delay = DISPATCH_RETRY_DELAY_MS[attempt - 1];
    if (rejection === "permanent" || delay === undefined) {
      log(`${d.context}: GitHub rejected the dispatch of ${d.agent} on #${d.number} ` + `(${rejection === "permanent" ? "permanently" : `still, after ${attempts} attempts`}), so nothing was started`);
      return { started: false, cause: call.error, attempts: attempt };
    }
    log(`${d.context}: the dispatch of ${d.agent} on #${d.number} was refused transiently ` + `(attempt ${attempt} of ${attempts}), waiting ${delay}ms and trying again`);
    Bun.sleepSync(delay);
  }
}
function settleHandover(d, ending) {
  const log = d.log ?? ((message) => console.error(message));
  try {
    return wrapUpHandover({
      bodies: listComments(d.repo ?? "{owner}/{repo}", d.number).map((comment) => shapeComment(comment).body),
      readers: endingWalkReaders,
      ask: ending.answers,
      run: ending.run,
      taker: { read: true, finished: true }
    });
  } catch (e) {
    log(`${d.context}: could not read the thread on #${d.number}, so the handover of #${ending.answers} was not recorded: ${e}`);
    return;
  }
}
function dispatchStandingAt(d, log) {
  try {
    const standing = readThreadStanding({
      readers,
      thread: () => readRunWatchThread(d.repo ?? "{owner}/{repo}", d.number).entries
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
  if (ending === undefined) {
    d.onRejected?.(failed);
    return "failed";
  }
  if (markerId !== undefined) {
    gh("api", "--method", "DELETE", `repos/${d.repo ?? "{owner}/{repo}"}/issues/comments/${markerId}`);
  }
  const settlement = settleHandover(d, ending);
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
  const body = settlement?.write === true ? handoverRecordBody(settlement.record, notice) : withLLMContext("exclude", notice);
  gh("issue", "comment", String(d.number), ...d.repo ? ["--repo", d.repo] : [], "--body", body);
  return "failed";
}
function dispatchRunner(d) {
  if (!d.agent.trim()) {
    const log = d.log ?? ((message) => console.error(message));
    log(`${d.context}: no agent was named, so nothing was dispatched (an empty agent is not a run).`);
    return "failed";
  }
  const state = readTargetState(d.number, d.repo);
  if (!mayStartWorkOn(state))
    return refuseClosedTarget(d, state);
  let ask;
  let markerId;
  if (d.claim !== undefined) {
    const refusal = verifyClaim(d, d.claim);
    if (refusal !== undefined)
      return refusal;
    ask = d.claim.kind === "comment" ? d.claim.id : undefined;
  } else {
    const provided = d.markerCommentId === undefined ? "" : String(d.markerCommentId).trim();
    markerId = provided === "" ? postDispatchMarker(d) : provided;
    const refusal = refuseOutstandingRequest(d, markerId, provided === "");
    if (refusal !== undefined)
      return refusal;
    ask = markerId;
  }
  const args = [
    ...d.repo ? ["--repo", d.repo] : [],
    "--field",
    `agent=${d.agent}`,
    "--field",
    `number=${d.number}`,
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
  const start = startRun(d, args);
  if (!start.started)
    return refuseRejectedDispatch(d, markerId, start);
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
function dispatchUpdateConflictAgent(repo, prNumber, agent, directive) {
  return dispatchDirective(repo, prNumber, agent, {
    context: `the stacked update pull request #${prNumber} carries definitions that did not merge, so ${agent} was to resolve them`,
    type: "pr",
    directive
  }) === "dispatched";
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
function dispatchDirective(repo, number, agent, request) {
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
    ...request.continuesChain === true ? { continuesChain: true } : {},
    log: log4
  });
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

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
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
function findOpenNotice(repo) {
  const result = ghRead("issue", "list", "--repo", repo, "--state", "open", "--search", `"Atomaton release" in:title`, "--json", "number,body,state");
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
    return typeof issue.body === "string" && issue.body.includes(NOTICE_MARKER) && (issue.state === undefined || issue.state === "OPEN");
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
  if (alreadySaid(repo, target, declined.tag)) {
    log7(`#${target} already carries the news that ${declined.tag} was declined; nothing was posted`);
    return;
  }
  const said = commentOnDetailed(repo, target, declinedUpdateComment(declined.tag, declined.branch, declined.pr));
  if (!said.ok)
    log7(`WARN could not report the decline of ${declined.tag} in #${target}: ${said.stderr.trim()}`);
}
function alreadySaid(repo, number, tag) {
  try {
    return listComments(repo, number).some((comment) => {
      const entry = shapeComment(comment);
      return !entry.isHuman && !entry.quoted && DECLINED_UPDATE_TAG.readProse(entry.body) === tag;
    });
  } catch (error) {
    log7(`WARN could not read #${number}'s comments to check whether the decline was already reported ` + `(${error.message}); nothing was posted`);
    return true;
  }
}
function log7(message) {
  console.error(`[declined-update] ${message}`);
}

// src/entrypoints/machinery/lib/update-branch.ts
function updateBranchFor(tag) {
  return `atomaton/update-${tag}`;
}
function definitionsBranchFor(tag, ordinal = 1) {
  const first = `atomaton/update-${tag}-definitions`;
  return ordinal <= 1 ? first : `${first}-${ordinal}`;
}

// src/entrypoints/machinery/lib/definition-merge.ts
var CONFLICT_START = `<<<<<<< ours
`;
var CONFLICT_MIDDLE = `=======
`;
var CONFLICT_END = `>>>>>>> theirs
`;
var MAX_ALIGNMENT_CELLS = 4000000;
function splitLines(text) {
  const lines = [];
  let at = 0;
  while (at < text.length) {
    const newline = text.indexOf(`
`, at);
    if (newline === -1) {
      lines.push(text.slice(at));
      break;
    }
    lines.push(text.slice(at, newline + 1));
    at = newline + 1;
  }
  return lines;
}
function lcsPairs(base, variant) {
  const width = variant.length + 1;
  const table = new Int32Array((base.length + 1) * width);
  const cell = (i, j) => table[i * width + j] ?? 0;
  for (let i = base.length - 1;i >= 0; i -= 1) {
    for (let j = variant.length - 1;j >= 0; j -= 1) {
      table[i * width + j] = base[i] === variant[j] ? cell(i + 1, j + 1) + 1 : Math.max(cell(i + 1, j), cell(i, j + 1));
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < base.length && j < variant.length) {
    if (base[i] === variant[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (cell(i + 1, j) >= cell(i, j + 1)) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}
function diffLines(base, variant) {
  let prefix = 0;
  while (prefix < base.length && prefix < variant.length && base[prefix] === variant[prefix])
    prefix += 1;
  let suffix = 0;
  while (suffix < base.length - prefix && suffix < variant.length - prefix && base[base.length - 1 - suffix] === variant[variant.length - 1 - suffix]) {
    suffix += 1;
  }
  const before = base.slice(prefix, base.length - suffix);
  const after = variant.slice(prefix, variant.length - suffix);
  if (before.length === 0 && after.length === 0)
    return [];
  if (before.length * after.length > MAX_ALIGNMENT_CELLS) {
    return [{ start: prefix, end: base.length - suffix, lines: after }];
  }
  const hunks = [];
  let baseAt = 0;
  let variantAt = 0;
  for (const [b, v] of [...lcsPairs(before, after), [before.length, after.length]]) {
    if (b > baseAt || v > variantAt) {
      hunks.push({ start: prefix + baseAt, end: prefix + b, lines: after.slice(variantAt, v) });
    }
    baseAt = b + 1;
    variantAt = v + 1;
  }
  return hunks;
}
function joins(start, end, hunk) {
  return hunk.start < end || hunk.start === start && hunk.end === end;
}
function sideRegion(start, end, hunks, base) {
  const lines = [];
  let cursor = start;
  for (const hunk of hunks) {
    lines.push(...base.slice(cursor, hunk.start), ...hunk.lines);
    cursor = hunk.end;
  }
  lines.push(...base.slice(cursor, end));
  return lines;
}
function pushTerminated(into, lines) {
  into.push(...lines);
  const last = lines.at(-1);
  if (last !== undefined && !last.endsWith(`
`))
    into.push(`
`);
}
function pushConflict(into, ours, theirs) {
  into.push(CONFLICT_START);
  pushTerminated(into, ours);
  into.push(CONFLICT_MIDDLE);
  pushTerminated(into, theirs);
  into.push(CONFLICT_END);
}
function conflictText(ours, theirs) {
  const lines = [];
  pushConflict(lines, ours === undefined ? [] : splitLines(ours), theirs === undefined ? [] : splitLines(theirs));
  return lines.join("");
}
function mergeText(base, ours, theirs) {
  const edits = [
    ...diffLines(base, ours).map((hunk) => ({ side: "ours", hunk })),
    ...diffLines(base, theirs).map((hunk) => ({ side: "theirs", hunk }))
  ];
  edits.sort((a, b) => a.hunk.start - b.hunk.start || a.hunk.end - b.hunk.end || (a.side === "ours" ? -1 : 1));
  const out = [];
  let cursor = 0;
  let conflicted = false;
  let at = 0;
  while (at < edits.length) {
    const first = edits[at];
    if (first === undefined)
      break;
    const fromOurs = [];
    const fromTheirs = [];
    let start = first.hunk.start;
    let end = first.hunk.end;
    const take = (edit) => {
      (edit.side === "ours" ? fromOurs : fromTheirs).push(edit.hunk);
      start = Math.min(start, edit.hunk.start);
      end = Math.max(end, edit.hunk.end);
      at += 1;
    };
    take(first);
    while (at < edits.length) {
      const next = edits[at];
      if (next === undefined || !joins(start, end, next.hunk))
        break;
      take(next);
    }
    out.push(...base.slice(cursor, start));
    const oursSide = fromOurs.length === 0 ? [] : sideRegion(start, end, fromOurs, base);
    const theirsSide = fromTheirs.length === 0 ? [] : sideRegion(start, end, fromTheirs, base);
    if (fromTheirs.length === 0) {
      out.push(...oursSide);
    } else if (fromOurs.length === 0) {
      out.push(...theirsSide);
    } else if (oursSide.join("") === theirsSide.join("")) {
      out.push(...oursSide);
    } else {
      conflicted = true;
      pushConflict(out, oursSide, theirsSide);
    }
    cursor = end;
  }
  out.push(...base.slice(cursor));
  return { text: out.join(""), conflicted };
}
function mergeDefinitions(base, ours, theirs) {
  const files = new Map;
  const removed = [];
  const conflicts = [];
  const paths = [...new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])].sort();
  for (const path of paths) {
    const baseText = base.get(path);
    const oursText = ours.get(path);
    const theirsText = theirs.get(path);
    const conflict = (oursSide, theirsSide) => {
      conflicts.push(path);
      files.set(path, conflictText(oursSide, theirsSide));
    };
    if (baseText === undefined) {
      if (theirsText === undefined)
        continue;
      if (oursText === undefined) {
        files.set(path, theirsText);
      } else if (oursText !== theirsText) {
        conflict(oursText, theirsText);
      }
      continue;
    }
    if (oursText === undefined) {
      if (theirsText === undefined || theirsText === baseText)
        continue;
      conflict(undefined, theirsText);
      continue;
    }
    if (theirsText === undefined) {
      if (oursText === baseText)
        removed.push(path);
      else
        conflict(oursText, undefined);
      continue;
    }
    if (oursText === theirsText || theirsText === baseText)
      continue;
    if (oursText === baseText) {
      files.set(path, theirsText);
      continue;
    }
    const merged = mergeText(splitLines(baseText), splitLines(oursText), splitLines(theirsText));
    if (merged.conflicted)
      conflicts.push(path);
    if (merged.conflicted || merged.text !== oursText)
      files.set(path, merged.text);
  }
  return { files, removed, conflicts };
}

// src/entrypoints/machinery/lib/stacked-update.ts
var MERGE_BASE_TRAILER = "Atomaton-Merge-Base";
var CONFLICTS_TRAILER = "Atomaton-Conflicts";
var NO_CONFLICTS = "none";
var MACHINERY_COMMIT_NAME = "atomaton[bot]";
var MACHINERY_COMMIT_EMAIL = "atomaton[bot]@users.noreply.github.com";
function definitionsOf(files) {
  const definitions = new Map;
  for (const path of [...files.keys()].sort()) {
    if (!isDefinitionPath(path))
      continue;
    const content = files.get(path);
    if (content !== undefined)
      definitions.set(path, content);
  }
  return definitions;
}
function mergeForUpdate(base, ours, theirs) {
  return mergeDefinitions(definitionsOf(base), definitionsOf(ours), definitionsOf(theirs));
}
function mergeChangesNothing(merged) {
  return merged.files.size === 0 && merged.removed.length === 0;
}
function stackedTitle(target) {
  return `Merge ${target}'s definitions into this tree`;
}
function stackedCommitMessage(request) {
  const { merged } = request;
  const counted = `${merged.files.size} path(s) written, ${merged.removed.length} removed` + (merged.conflicts.length > 0 ? `, ${merged.conflicts.length} left conflicting` : ", none conflicting");
  return [
    stackedTitle(request.target),
    "",
    `The definitions this project edits, merged three ways against ${request.mergeBase} \u2014 the ` + `release this tree was on \u2014 with this tree's own copy: ${counted}.`,
    "",
    ...conflictTrailerLines(merged.conflicts),
    `${MERGE_BASE_TRAILER}: ${request.mergeBase}`
  ].join(`
`);
}
function conflictTrailerLines(conflicts) {
  const sorted = [...conflicts].sort();
  if (sorted.length === 0)
    return [`${CONFLICTS_TRAILER}: ${NO_CONFLICTS}`];
  return sorted.map((path) => `${CONFLICTS_TRAILER}: ${path}`);
}
function planStackedBranch(existing, parentHead) {
  const newest = [...existing].sort((left, right) => right.ordinal - left.ordinal)[0];
  if (newest === undefined)
    return { kind: "build", ordinal: 1 };
  if (newest.stackedOn === parentHead) {
    return { kind: "current", ordinal: newest.ordinal, pullRequestOpen: newest.pullRequestOpen };
  }
  if (newest.pullRequestOpen)
    return { kind: "stand-down", ordinal: newest.ordinal };
  return { kind: "build", ordinal: newest.ordinal + 1 };
}
function conflictDirective(request) {
  const paths = [...request.conflicts].sort();
  return [
    `Atomaton: this branch carries ${request.target}'s definition files, merged three ways against ` + `${request.mergeBase} \u2014 the release this tree was on \u2014 and ${paths.length} of them conflicted. ` + "The markers are committed as they stand: everything between `<<<<<<< ours` and `=======` is this " + "tree's own words, and everything between `=======` and `>>>>>>> theirs` is the release's.",
    "",
    "The conflicted files:",
    "",
    ...paths.map((path) => `- \`${path}\``),
    "",
    "Resolve each of them on THIS branch, and commit here \u2014 not on a branch of your own and not on the " + "update branch below this one. A resolution keeps both intents: this tree's wording stays where it " + "was deliberate, and the release's change is taken in beside it. Deleting the markers without " + "deciding which of the two survives is not a resolution, and neither is keeping one side and " + "dropping the other.",
    "",
    "Nothing outside `.github/atomaton/` is yours to touch. `.github/atomaton-runtime/` and " + "`.github/workflows/` on this branch are the release's own files, checked byte for byte, and " + "`.github/atomaton-release.json` is the version ledger: a commit that moves any of them turns the " + "check on this pull request red.",
    "",
    "When the markers are gone and the push is on this branch, end your run with a line naming " + "`reviewer`."
  ].join(`
`);
}

// src/entrypoints/machinery/lib/update-apply.ts
import { mkdirSync, readdirSync as readdirSync2, rmSync, statSync as statSync2, writeFileSync } from "fs";
import { dirname, join, resolve, sep } from "path";
function insideTree(treeRoot, path) {
  const root = resolve(treeRoot);
  const destination = resolve(join(root, path));
  if (destination !== root && !destination.startsWith(root + sep))
    return null;
  return destination;
}
function applyPlan(treeRoot, plan, target) {
  const root = resolve(treeRoot);
  const inside = (path) => insideTree(treeRoot, path);
  const overwritten = [...target.keys()].sort();
  const removed = plan.entries.filter((entry) => entry.upstream === "deleted").map((entry) => entry.path);
  const dropped = new Set(removed);
  const landing = new Map;
  for (const path of [...overwritten, ...removed]) {
    const destination = inside(path);
    if (destination === null)
      return { why: `\`${path}\` resolves outside the tree` };
    landing.set(path, destination);
  }
  const at = (path) => landing.get(path) ?? resolve(join(root, path));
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
  const filesUnder = (absolute, prefix) => readdirSync2(absolute, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? filesUnder(join(absolute, entry.name), `${prefix}/${entry.name}`) : [`${prefix}/${entry.name}`]);
  const localDifferences = plan.localDifferences.map((entry) => entry.path);
  for (const path of overwritten) {
    let parent = dirname(path);
    while (parent !== "." && parent !== "/") {
      if (isFileAt(resolve(join(root, parent))) && !dropped.has(parent)) {
        return {
          why: `\`${path}\` needs \`${parent}\` to be a directory, but the tree holds a file there that no release owns`
        };
      }
      parent = dirname(parent);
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
      rmSync(at(path), { force: true });
    } catch (error) {
      return { why: `could not remove \`${path}\`: ${error.message}` };
    }
  }
  for (const path of overwritten) {
    const content = target.get(path);
    if (content === undefined)
      return { why: `the target release does not carry \`${path}\`` };
    const destination = at(path);
    mkdirSync(dirname(destination), { recursive: true });
    if (isDirectoryAt(destination))
      rmSync(destination, { recursive: true });
    writeFileSync(destination, content);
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

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync as existsSync2, mkdtempSync, readFileSync as readFileSync3, readdirSync as readdirSync3, rmSync as rmSync2 } from "fs";
import { tmpdir } from "os";
import { join as join2 } from "path";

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
function log8(message) {
  console.error(`[release-files] ${message}`);
}
var UPSTREAM_REPOSITORY = "yuma-seno/atomaton";
var ASSET_NAME = "atomaton-delivery.zip";
function releaseFiles(tag) {
  const dir = mkdtempSync(join2(tmpdir(), "atomaton-release-"));
  try {
    const downloaded = ghRead("release", "download", tag, "-R", UPSTREAM_REPOSITORY, "-p", ASSET_NAME, "-D", dir);
    if (downloaded.code !== 0) {
      return { why: `could not download ${tag}'s ${ASSET_NAME}: ${downloaded.stderr.trim() || `gh exited ${downloaded.code}`}` };
    }
    const asset = join2(dir, ASSET_NAME);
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
      rmSync2(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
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
    for (const entry of readdirSync3(dir, { withFileTypes: true })) {
      const here = `${prefix}/${entry.name}`;
      if (entry.isDirectory())
        walk(join2(dir, entry.name), here);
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
    log8(`WARN could not read ${UPSTREAM_REPOSITORY}'s latest release: ${result.stderr.trim() || `gh exited ${result.code}`}`);
    return null;
  }
  const tag = result.stdout.trim();
  return tag === "" ? null : tag;
}

// src/entrypoints/machinery/update-atomaton.ts
var ref = defineScript(import.meta.url);
var COMMIT_NAME = MACHINERY_COMMIT_NAME;
var COMMIT_EMAIL = MACHINERY_COMMIT_EMAIL;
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
  if (report.leftovers.length > 0) {
    lines.push("## Files upstream no longer ships", "", "Reported only \u2014 the manifest cannot tell these from files the adopter wrote,", "so nothing here deletes them on a guess:", "", ...report.leftovers.slice(0, MAX_LISTED).map((path) => `- \`${path}\``), ...report.leftovers.length > MAX_LISTED ? [`- \u2026and ${report.leftovers.length - MAX_LISTED} more`] : [], "");
  }
  if (differences > 0) {
    lines.push("## Machinery paths this overwrite replaced", "", "Each of these held something this repository had written, and holds the release's copy now. The " + "restoring commits go on this branch: the machinery opens one follow-up issue once the first-stage " + "check on this pull request is green, naming every path with the old content's own source, and this " + "pull request does not merge itself while that work is outstanding.", "", ...plan.localDifferences.slice(0, MAX_LISTED).map((entry) => `- \`${entry.path}\` (upstream ${entry.upstream})`), ...differences > MAX_LISTED ? [`- \u2026and ${differences - MAX_LISTED} more`] : [], "");
  }
  lines.push(...definitionsSection(plan.target, report.definitions));
  lines.push("## What happens next", "", differences > 0 ? "The repository's checks run on this pull request. When the first-stage check passes, the machinery " + "opens the follow-up issue that names the paths above; the restoring commits land here, and the " + "merge is left to the ordinary review that follows them." : report.definitions.kind === "failed" ? "The repository's checks run on this pull request, and it does not merge itself: the definitions " + "this release brings could not be merged here, so merging would drop them." : stackedStanding(report.definitions) ? "The repository's checks run on this pull request, and the definitions are on the pull request " + "stacked above it: this one merges after that one has, so the default branch never holds the new " + "machinery with definitions nobody has merged yet." : report.checks.headDecides ? "The repository's checks run on this pull request; when they pass, the update merges it and closes " + "the notice." : "The repository's checks run on this pull request, and the machinery does not merge it on their " + "result: this one is a person's to read and merge.", "", "## What the verdict rests on", "", report.checks.basis);
  return `${lines.join(`
`).trimEnd()}
`;
}
function stackedStanding(outcome) {
  return outcome.kind === "current" || outcome.kind === "stand-down";
}
function definitionsSection(target, outcome) {
  const heading = "## The definitions";
  switch (outcome.kind) {
    case "none":
      return [
        heading,
        "",
        `This tree's definitions are already the ones ${target} ships \u2014 the config, the agent definitions, ` + "the delegated agents, the skills and the prompt template are kept here, and no second pull request " + "was needed.",
        ""
      ];
    case "current":
      return [
        heading,
        "",
        `This release's definitions are already merged on \`${outcome.branch}\`, on top of this branch's ` + "head, so this run wrote nothing there, pushed nothing and opened nothing.",
        "",
        outcome.pullRequestOpen ? "The pull request on that branch stands, and it is where the definitions finish." : `No pull request stands on \`${outcome.branch}\`: open one against this branch to finish them.`,
        ""
      ];
    case "stand-down":
      return [
        heading,
        "",
        `The definitions were merged on \`${outcome.branch}\` by an earlier run, and that branch sits on ` + "an older head of this one with a pull request standing on it. The machinery does not force a " + "branch a check or a resolver has read, so it was left exactly as it is \u2014 that pull request is " + "the definitions' to finish.",
        ""
      ];
    case "built":
      return [
        heading,
        "",
        `The definitions \u2014 the config, the agent definitions, the delegated agents, the skills and the prompt ` + `template \u2014 are merged three ways on \`${outcome.branch}\`, opened as #${outcome.pr} against this ` + `branch: ${outcome.written} path(s) written, ${outcome.removed} removed, ` + (outcome.conflicts.length > 0 ? `${outcome.conflicts.length} left for a resolver.` : "none conflicting."),
        "",
        ...outcome.conflicts.length > 0 ? [
          "These were written with git's markers rather than with one side winning silently, " + (outcome.resolver === "" ? "and no agent is named to resolve them (`agents.on_update_conflict` is unset), so they " + "stand for a person:" : `and \`${outcome.resolver}\` was started on that pull request to resolve them:`),
          "",
          ...outcome.conflicts.slice(0, MAX_LISTED).map((path) => `- \`${path}\``),
          ...outcome.conflicts.length > MAX_LISTED ? [`- \u2026and ${outcome.conflicts.length - MAX_LISTED} more`] : [],
          ""
        ] : []
      ];
    case "failed":
      return [
        heading,
        "",
        `The definitions could not be merged here: ${outcome.why}`,
        "",
        ...failedLeft(outcome.left)
      ];
  }
}
function failedLeft(left) {
  switch (left.kind) {
    case "nothing":
      return [
        "Nothing was written, pushed or opened for them, so this branch carries the release's machinery and " + "this tree's definitions \u2014 a state for a person to finish, not one to merge."
      ];
    case "local":
      return [
        `The merge is in this checkout on \`${left.branch}\` and was not pushed: nothing upstream changed, and ` + "running the update again rebuilds the branch. This branch carries the release's machinery and this " + "tree's definitions until it is."
      ];
    case "pushed":
      return [
        `The merge is pushed to \`${left.branch}\`, and no pull request was opened on it. Opening one against ` + "this branch is what finishes the definitions \u2014 there is nothing to redo. Until it merges, this " + "branch carries the release's machinery and this tree's definitions."
      ];
  }
}
function doneComment(plan, prNumber, merging, checks, definitions = { kind: "none" }) {
  const replaced = plan.localDifferences.length;
  return withLLMContext("exclude", [
    `Taking ${plan.target} onto ${plan.base} is applied on #${prNumber}.`,
    merging ? "The repository's checks passed there, and the merge is made; the merge's push starts the deploy." : replaced > 0 ? `It replaced ${replaced} path(s) this repository had written, so it does not merge itself yet: one ` + `follow-up issue names each of them with where its old content still is, the commits that restore ` + `them go on #${prNumber}, and the merge follows those commits.` : definitions.kind === "failed" ? definitions.left.kind === "pushed" ? `The definitions are already merged on \`${definitions.left.branch}\`, which has no pull ` + "request on it yet: this one does not merge itself until that one exists and has landed." : "The definitions this release brings could not be merged here, so it does not merge itself: " + "merging would put the new machinery on the base branch and drop them." : stackedStanding(definitions) ? `Its definitions are on the pull request stacked above it, so this one merges once that one has \u2014 ` + `#${prNumber} carries the release's machinery and this tree's definitions until then.` : checks.headDecides ? "The repository's checks run on it; once they pass, it can merge." : "The repository's checks run on it, and the machinery does not merge it on what they say \u2014 a " + "person reads this one and merges it.",
    "",
    checks.basis
  ].join(`
`));
}
function nextStepOnBranch(target, branch, openPr) {
  if (openPr > 0) {
    return `This one is a person's to finish on the branch: review what is on it, resolve what a resolver left, and ` + `merge #${openPr} once it reads right \u2014 the update stands down here for as long as the tree differs from ` + `its plan, so it will not do that for you. Deleting \`${branch}\` is not a reset: it closes #${openPr}, and ` + `a close without a merge is how the next run reads "${target} was declined" \u2014 the branch is not created ` + `again and ${target} is not applied here.`;
  }
  return `This one is a person's to finish: review what is on the branch, and merge it from a pull request of its own ` + `if none stands. Deleting \`${branch}\` and running the update again is a fresh start while nothing has been ` + `opened on the branch \u2014 once a pull request has been, that delete closes it, and the next run reads the close ` + `as ${target} being declined.`;
}
function branchDisagreementComment(target, branch, openPr) {
  return withLLMContext("exclude", [
    `Taking ${target} stopped before anything was pushed: \`${branch}\` already holds a tree this run did not produce.`,
    "",
    "That is a resolver's commit on the branch, or an application from a different base. Either way the branch " + "is not this run's to rewrite, so nothing was pushed, no pull request was touched and nothing upstream changed.",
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
function headCommit() {
  const head = git(["rev-parse", "HEAD"]);
  return head.code === 0 ? head.stdout.trim() : "";
}
function gitOrFail(args, what) {
  const result = git(args);
  if (result.code !== 0) {
    return { fail: `could not ${what}: ${result.stderr.trim() || `git exited ${result.code}`}` };
  }
  return { stdout: result.stdout };
}
function pushArgs(url, token, branch, force = true) {
  const github = /^https:\/\/github\.com\/(.+?)(?:\.git)?$/.exec(url);
  if (!github)
    return ["push", ...force ? ["--force"] : [], url, `HEAD:refs/heads/${branch}`];
  return [
    "-c",
    "http.extraheader=",
    "-c",
    "http.https://github.com/.extraheader=",
    "push",
    ...force ? ["--force"] : [],
    `https://x-access-token:${token}@github.com/${github[1]}`,
    `HEAD:refs/heads/${branch}`
  ];
}
function pushBranch(branch, token, force = true) {
  const origin = gitOrFail(["remote", "get-url", "origin"], "read the origin remote");
  if ("fail" in origin)
    return origin;
  const pushed = gitOrFail(pushArgs(origin.stdout.trim(), token, branch, force), `push ${branch}`);
  return "fail" in pushed ? pushed : { ok: true };
}
function remoteBranchTree(branch) {
  const fetched = git(["fetch", "--quiet", "--no-tags", "origin", `refs/heads/${branch}`]);
  if (fetched.code !== 0) {
    if (/find remote ref/i.test(fetched.stderr))
      return { tree: null, head: null };
    return { fail: `could not read ${branch} from origin: ${fetched.stderr.trim() || `git exited ${fetched.code}`}` };
  }
  const tree = gitOrFail(["rev-parse", "FETCH_HEAD^{tree}"], "read the fetched branch's tree");
  if ("fail" in tree)
    return tree;
  const head = gitOrFail(["rev-parse", "FETCH_HEAD^{commit}"], "read the fetched branch's head");
  return "fail" in head ? head : { tree: tree.stdout.trim(), head: head.stdout.trim() };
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
  const definitions = mergeForUpdate(baseRelease.files.files, tree, targetRelease.files.files);
  if (plan.take.length + plan.add.length + plan.delete.length + plan.merge.length === 0 && plan.localDifferences.length === 0 && mergeChangesNothing(definitions)) {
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
  const notice = findOpenNotice(repo);
  const applied = applyPlan(machineryPath("."), plan, new Map([...targetRelease.files.files].filter(([path]) => isOverwrittenByUpdate(path))));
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
      `The delivery tree, overwritten by the update machinery from ${plan.base}: ` + `${overwritten.length} path(s) written, ${removed.length} removed. The definitions this release ` + `brings are not overwritten here: they are merged on the pull request stacked on this one.`,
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
  let updateHead = "";
  if (remote.tree === null) {
    const pushed = pushBranch(branch, token);
    if ("fail" in pushed) {
      console.error(`::error::${pushed.fail}. The commit exists locally as ${branch}; nothing has been opened upstream.`);
      process.exit(1);
    }
    updateHead = headCommit();
    if (updateHead === "") {
      console.error(`::error::could not read the commit just pushed to ${branch}; nothing has been opened upstream.`);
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
      updateHead = remote.head ?? "";
    } else {
      const standing = prOnHead(repo, branch, token);
      const openPr = standing.kind === "open" ? standing.number : 0;
      log9(`WARN ${branch} holds a tree this run did not produce, so nothing was pushed and no pull request was ` + `touched; nothing upstream changed. ${nextStepOnBranch(targetTag, branch, openPr)}`);
      reportBranchDisagreement(repo, targetTag, branch, openPr, source);
      return;
    }
  }
  const stacked = updateHead === "" ? { kind: "failed", why: `could not say which commit \`${branch}\` holds`, left: { kind: "nothing" } } : stackDefinitions({
    repo,
    token,
    tag: targetTag,
    parentBranch: branch,
    parentHead: updateHead,
    mergeBase: plan.base,
    merged: definitions,
    source
  });
  const base = defaultBranch(repo);
  if (base === null) {
    console.error(`::error::could not read ${repo}'s default branch, so no pull request can be opened against it.`);
    process.exit(1);
  }
  const report = { plan, overwritten, removed, leftovers, checks, definitions: stacked };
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
  const definitionsMerge = landDefinitions({ repo, token, parentBranch: branch, stacked });
  if (definitionsMerge.merged)
    startValidationIfNoEntryWould(repo, prNumber, branch);
  let merging = false;
  if (!definitionsMerge.landed) {
    log9(`#${prNumber} stands unmerged: ${definitionsMerge.why}`);
  } else if (!decision.merge) {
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
  const said = doneComment(plan, prNumber, merging, checks, stacked);
  if (merging && notice !== null && notice !== 0) {
    const closed = gh("issue", "close", String(notice), "--repo", repo, "--comment", `${NOTICE_MARKER}
${LLM_CONTEXT_TAG.write("exclude")}
${said}`);
    if (closed.code !== 0)
      log9(`WARN could not close the notice #${notice}: ${closed.stderr.trim()}`);
  }
  if (!merging && (plan.localDifferences.length > 0 || !definitionsMerge.landed) && notice !== null && notice !== 0) {
    reportOnce(repo, notice, said);
  }
  if (source > 0 && source !== notice) {
    const told = commentOnDetailed(repo, source, said);
    if (!told.ok)
      log9(`WARN could not answer in #${source}: ${told.stderr.trim()}`);
  }
  log9(`update to ${targetTag} is on #${prNumber}${merging ? ", merged after the repository's checks passed" : ""}`);
}
function landDefinitions(request) {
  const { repo, token, parentBranch, stacked } = request;
  if (stacked.kind === "none")
    return { landed: true, merged: false, why: "" };
  if (stacked.kind === "failed") {
    return { landed: false, merged: false, why: `the definitions could not be merged (${stacked.why})` };
  }
  if (stacked.kind === "stand-down") {
    return {
      landed: false,
      merged: false,
      why: `the definitions' pull request on \`${stacked.branch}\` sits on an older head of ${parentBranch}, and a ` + "branch a check or a resolver has read is not forced, so it is still to merge"
    };
  }
  let number = 0;
  if (stacked.kind === "built") {
    number = stacked.pr;
  } else {
    const standing = prOnHead(repo, stacked.branch, token);
    if (standing.kind === "open")
      number = standing.number;
  }
  if (number === 0) {
    return {
      landed: false,
      merged: false,
      why: `no pull request stands on \`${stacked.branch}\`, so the definitions are on it and on nothing that ` + `reaches ${parentBranch}`
    };
  }
  const wait = waitForRequiredCheck(repo, number);
  if (!wait.found) {
    return {
      landed: false,
      merged: false,
      why: `the definitions' pull request #${number} carried no ${CHECK_JOB_NAME} check after ${wait.polls} ` + "reads, so nothing has judged it yet \u2014 it merges when a run reads it again"
    };
  }
  try {
    const execution = executeMerge({
      repo,
      number,
      actor: "machinery",
      token,
      throwOnFailure: (message) => {
        throw new Error(message);
      }
    });
    if (execution.stage === "merged") {
      log9(`merged the definitions' pull request #${number} into ${parentBranch}`);
      return { landed: true, merged: true, why: "" };
    }
    return {
      landed: false,
      merged: false,
      why: `the definitions' pull request #${number} did not merge \u2014 ${execution.detail}`
    };
  } catch (error) {
    return {
      landed: false,
      merged: false,
      why: `the definitions' pull request #${number} could not be judged \u2014 ${error.message}`
    };
  }
}
function stackDefinitions(request) {
  const { merged, tag, parentBranch, parentHead } = request;
  if (mergeChangesNothing(merged)) {
    log9(`the definitions ${tag} ships are the ones this tree holds: nothing to merge and nothing to stack`);
    return { kind: "none" };
  }
  const landing = new Map;
  for (const path of [...merged.files.keys(), ...merged.removed]) {
    const destination = insideTree(machineryPath("."), path);
    if (destination === null) {
      return { kind: "failed", why: `\`${path}\` resolves outside the tree`, left: { kind: "nothing" } };
    }
    landing.set(path, destination);
  }
  const existing = existingChildren(request, parentHead);
  if ("fail" in existing)
    return { kind: "failed", why: existing.fail, left: { kind: "nothing" } };
  const plan = planStackedBranch(existing.children, parentHead);
  const branch = definitionsBranchFor(tag, plan.ordinal);
  if (plan.kind === "current") {
    log9(`${branch} already carries these definitions on top of ${parentHead.slice(0, 7)}; nothing was written`);
    return { kind: "current", branch, pullRequestOpen: plan.pullRequestOpen };
  }
  if (plan.kind === "stand-down") {
    log9(`WARN ${branch} was built on an older head of ${parentBranch} and a pull request stands on it: ` + "left as it is rather than rewritten");
    return { kind: "stand-down", branch };
  }
  const switched = gitOrFail(["switch", "-C", branch, parentHead], `create the branch ${branch}`);
  if ("fail" in switched)
    return { kind: "failed", why: switched.fail, left: { kind: "nothing" } };
  const written = writeDefinitions(merged, landing);
  if ("fail" in written) {
    return { kind: "failed", why: written.fail, left: { kind: "local", branch } };
  }
  const staged = gitOrFail(["add", "-A"], "stage the merged definitions");
  if ("fail" in staged)
    return { kind: "failed", why: staged.fail, left: { kind: "local", branch } };
  const empty = git(["status", "--porcelain"]).stdout.trim() === "";
  const committed = gitOrFail([
    "-c",
    `user.name=${COMMIT_NAME}`,
    "-c",
    `user.email=${COMMIT_EMAIL}`,
    "commit",
    ...empty ? ["--allow-empty"] : [],
    "-m",
    stackedCommitMessage({ target: tag, mergeBase: request.mergeBase, merged })
  ], "commit the merged definitions");
  if ("fail" in committed)
    return { kind: "failed", why: committed.fail, left: { kind: "local", branch } };
  const pushed = pushBranch(branch, request.token, false);
  if ("fail" in pushed)
    return { kind: "failed", why: pushed.fail, left: { kind: "local", branch } };
  const opened = openStackedPullRequest(request, branch);
  if ("fail" in opened)
    return { kind: "failed", why: opened.fail, left: { kind: "pushed", branch } };
  const resolver = merged.conflicts.length > 0 ? startResolver(request, opened.pr, merged.conflicts) : "";
  return {
    kind: "built",
    branch,
    pr: opened.pr,
    conflicts: merged.conflicts,
    resolver,
    written: merged.files.size,
    removed: merged.removed.length
  };
}
function writeDefinitions(merged, landing) {
  const at = (path) => {
    const destination = landing.get(path);
    if (destination === undefined)
      throw new Error(`\`${path}\` was not among the paths checked before writing`);
    return destination;
  };
  try {
    for (const path of [...merged.files.keys()].sort()) {
      const destination = at(path);
      mkdirSync2(dirname2(destination), { recursive: true });
      writeFileSync2(destination, merged.files.get(path) ?? "");
    }
    for (const path of merged.removed)
      rmSync3(at(path), { force: true });
  } catch (error) {
    return { fail: `could not write the merged definitions: ${error.message}` };
  }
  return { ok: true };
}
function openStackedPullRequest(request, branch) {
  const created = ghAs(request.token, "pr", "create", "--repo", request.repo, "--base", request.parentBranch, "--head", branch, "--title", stackedTitle(request.tag), "--body", stackedBody(request, branch));
  if (created.code !== 0) {
    return { fail: `could not open the stacked pull request: ${created.stderr.trim() || `gh exited ${created.code}`}` };
  }
  const number = /\/pull\/(\d+)/.exec(created.stdout.trim())?.[1];
  if (number === undefined) {
    return { fail: `the stacked pull request was opened (${created.stdout.trim()}) but its number could not be read` };
  }
  return { pr: Number(number) };
}
function stackedBody(request, branch) {
  const { merged } = request;
  const lines = [
    "<!-- atomaton:update-definitions -->",
    `The definitions ${request.tag} ships, merged three ways against ${request.mergeBase} \u2014 the release this ` + `tree was on \u2014 with this tree's own copy of each. \`${request.parentBranch}\` carries the release's ` + "machinery and nothing else, so nothing here was replaced: the config, the agent definitions, the " + "delegated agents, the skills, the prompt template and the README are this project's words.",
    "",
    "| | |",
    "| --- | --- |",
    `| Definition files written | ${merged.files.size} |`,
    `| Definition files removed (the release no longer ships them) | ${merged.removed.length} |`,
    `| Left conflicting | ${merged.conflicts.length} |`,
    "",
    `The first commit of \`${branch}\` \u2014 the one whose parent is the head of \`${request.parentBranch}\` \u2014 ` + "carries `Atomaton-Merge-Base` and one `Atomaton-Conflicts` line per conflicted file, or " + "`Atomaton-Conflicts: none`. The check on this pull request reads that commit rather than this body: " + "a body can be edited away, and a commit below the head cannot.",
    ""
  ];
  if (merged.conflicts.length > 0) {
    lines.push("## What has to be resolved", "", "These were written with git's markers \u2014 the tree's own words above `=======`, the release's below \u2014 " + "rather than with one side winning silently. This pull request does not merge with them in it:", "", ...merged.conflicts.slice(0, MAX_LISTED).map((path) => `- \`${path}\``), ...merged.conflicts.length > MAX_LISTED ? [`- \u2026and ${merged.conflicts.length - MAX_LISTED} more`] : [], "");
  }
  lines.push("## What happens next", "", `The machinery merges this pull request into \`${request.parentBranch}\` once \`atomaton-check\` ` + "passes on its head. That check is the whole of what this merge is judged on: a ruleset covers the " + "default branch only, so nothing requires it of this base, and the machinery reads it from the head " + `rather than hearing it from a rule. \`${request.parentBranch}\` then merges into the default branch as ` + "one change \u2014 the pair is judged together, so the default branch never holds the new machinery with " + "definitions nobody has merged yet.");
  return `${lines.join(`
`).trimEnd()}
`;
}
function existingChildren(request, parentHead) {
  const first = definitionsBranchFor(request.tag, 1);
  const listed = git(["ls-remote", "--heads", "origin", `refs/heads/${first}*`]);
  if (listed.code !== 0) {
    return { fail: `could not read the stacked branches on origin: ${listed.stderr.trim() || `git exited ${listed.code}`}` };
  }
  const children = [];
  for (const line of listed.stdout.split(`
`)) {
    const ref = line.trim().split(/\s+/)[1];
    if (ref === undefined)
      continue;
    const name = ref.replace(/^refs\/heads\//, "");
    const ordinal = stackedOrdinal(name, request.tag);
    if (ordinal === null)
      continue;
    const stackedOn = stackedOnOf(name, parentHead);
    if ("fail" in stackedOn)
      return stackedOn;
    const standing = prOnHead(request.repo, name, request.token);
    children.push({ ordinal, stackedOn: stackedOn.sha, pullRequestOpen: standing.kind === "open" });
  }
  return { children };
}
function stackedOrdinal(name, tag) {
  const first = definitionsBranchFor(tag, 1);
  if (name === first)
    return 1;
  if (!name.startsWith(`${first}-`))
    return null;
  const ordinal = Number(name.slice(first.length + 1));
  return Number.isInteger(ordinal) && ordinal > 1 ? ordinal : null;
}
function stackedOnOf(branch, parentHead) {
  const fetched = git(["fetch", "--quiet", "--no-tags", "origin", `refs/heads/${branch}`]);
  if (fetched.code !== 0) {
    return { fail: `could not read ${branch} from origin: ${fetched.stderr.trim() || `git exited ${fetched.code}`}` };
  }
  const listed = git(["rev-list", "--reverse", `${parentHead}..FETCH_HEAD`]);
  if (listed.code !== 0) {
    return { fail: `could not read ${branch}'s own commits: ${listed.stderr.trim() || `git exited ${listed.code}`}` };
  }
  const first = (listed.stdout.split(`
`)[0] ?? "").trim();
  if (first === "")
    return { sha: null };
  const parent = git(["rev-parse", `${first}^`]);
  return { sha: parent.code === 0 ? parent.stdout.trim() : null };
}
function startResolver(request, pr, conflicts) {
  let agent = "";
  try {
    agent = getUpdateConflictAgent();
  } catch (error) {
    log9(`WARN could not read config.yaml to find the update-conflict agent: ${error.message}`);
  }
  if (agent === "") {
    log9(`WARN ${conflicts.length} definition file(s) did not merge and no agent is named for it ` + `(\`agents.on_update_conflict\` is unset): #${pr} carries the markers for a person`);
    return "";
  }
  const started = dispatchUpdateConflictAgent(request.repo, pr, agent, conflictDirective({ target: request.tag, mergeBase: request.mergeBase, conflicts }));
  log9(started ? `started \`${agent}\` on #${pr} to resolve ${conflicts.length} definition file(s)` : `WARN could not start \`${agent}\` on #${pr} \u2014 the markers stand for a person`);
  return started ? agent : "";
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
  branchDisagreementComment,
  doneComment,
  pushArgs,
  ref,
  updateBody,
  updateBranchFor,
  updateTitle
};
