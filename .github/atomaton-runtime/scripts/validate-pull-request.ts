#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/validate-pull-request.ts
import { existsSync as existsSync3, readFileSync as readFileSync5 } from "fs";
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
function updateCommentDetailed(repo, commentId, body) {
  const result = gh("api", `repos/${repo}/issues/comments/${commentId}`, "--method", "PATCH", "-f", `body=${body}`);
  return { ...result, ok: result.code === 0 };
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
  if (state.checksScope !== "none" && standing.checks !== undefined && standing.checks.length > 0) {
    const owned = standing.checks.every((verdict) => state.checksScope === "concluded" ? verdict.standing === "passing" || verdict.standing === "failing" : verdict.standing === "passing");
    if (owned) {
      return {
        stands: false,
        why: state.checksScope === "passing" ? "the head's required checks have concluded passing, so the verdict that wrote them owns the hand-off" : "the head's required checks have their conclusion, and the verdict that wrote it owns the hand-off"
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
function handTo(request) {
  return request === undefined ? {} : { next: { agent: request.agent, claim: request.claim } };
}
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
function decideValidationOutcome(input) {
  const { conclusion, reviewerRequest, engineerAgent } = input;
  const hold = input.hold ?? { kind: "with-person" };
  const callWaiting = hold.kind === "free" || hold.kind === "parked";
  const next = callWaiting ? handTo(reviewerRequest) : {};
  const handedOn = next.next !== undefined;
  const cannotCheck = (input.cannotCheck ?? "").trim();
  if (cannotCheck) {
    return {
      verdict: "deliverable-unchecked",
      summary: `The deliverable could not be checked: ${cannotCheck}. CI was not run, and nothing was dispatched.${askFor(engineerAgent)}`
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
    const count = `${machineryProblems.length} difference${machineryProblems.length === 1 ? "" : "s"}`;
    const headline = `the machinery this pull request would deploy is not the release it overwrote from's ` + `(${count}), so CI was not run.`;
    return {
      verdict: "machinery-mismatch",
      ...next,
      summary: handedOn ? headline : `${headline}${askFor(engineerAgent)}`
    };
  }
  const childProblems = input.childProblems ?? [];
  if (childProblems.length > 0) {
    const count = `${childProblems.length} problem${childProblems.length === 1 ? "" : "s"}`;
    const headline = `this definitions pull request does not carry what the update's machinery wrote on it ` + `(${count}), so CI was not run.`;
    return {
      verdict: "child-invalid",
      ...next,
      summary: handedOn ? headline : `${headline}${askFor(engineerAgent)}`
    };
  }
  const deliverableProblems = input.deliverableProblems ?? [];
  if (deliverableProblems.length > 0) {
    const count = `${deliverableProblems.length} problem${deliverableProblems.length === 1 ? "" : "s"}`;
    const headline = `.github/atomaton/ is not internally consistent (${count}), so CI was not run.`;
    return {
      verdict: "deliverable-invalid",
      ...next,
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
    const because = {
      free: "the thread names no agent to start",
      parked: "the thread names no agent to start",
      "in-flight": "a run already holds this pull request, and its own report is the thread's next word",
      chain: "the thread's newest word handed the work to another agent, and that call is the chain's to carry",
      "with-person": "the thread's newest word handed the turn back to a person",
      unreadable: "the thread could not be read to rule out a run in flight"
    };
    return {
      verdict: "passed",
      summary: `CI concluded ${normalised}, and nothing was dispatched: ${because[hold.kind]}.${exemptClause}`
    };
  }
  if (!normalised) {
    const lead = noConclusionLead(input.ciRunStatus ?? "");
    const clause = "No agent was started. Comment `/<agent>` here to have this commit checked again.";
    return {
      verdict: "no-conclusion",
      handOver: { lead, clause },
      summary: `${lead} ${clause}`
    };
  }
  const pending = input.definitionsPending;
  if (pending !== undefined) {
    const lead = `CI concluded ${normalised}.`;
    const clause = `This is not the final verdict: #${pending} carries this update's definitions and has not merged into ` + `this branch yet, so what ran is the new machinery against the definitions this tree still has. ` + `Nothing was dispatched, and this commit is checked again once #${pending} merges.`;
    return { verdict: "failed", handOver: { lead, clause }, summary: `${lead} ${clause}` };
  }
  if (handedOn) {
    return { verdict: "failed", ...next, summary: `CI concluded ${normalised}.` };
  }
  const lead = `CI concluded ${normalised}.`;
  const clause = `Nobody was dispatched to fix it.${askFor(engineerAgent)}`;
  return {
    verdict: "failed",
    handOver: { lead, clause },
    summary: `${lead} ${clause}`
  };
}
function handsToPerson(outcome, hold) {
  const mayStart = hold.kind === "free" || hold.kind === "parked";
  return outcome.verdict === "passed" && outcome.next === undefined && mayStart;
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
function governedPathsIn(files, patterns) {
  return files.filter((file) => pathClaimedBy(file, patterns));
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

// src/domain/delivery/declared-config.ts
var NEW_RELEASE_MODES = ["issue", "pr", "pr-agent"];
function isNewReleaseMode(value) {
  return typeof value === "string" && NEW_RELEASE_MODES.includes(value);
}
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
function getNewReleaseMode(fallback = "issue") {
  const mode = loadConfig().update?.on_new_release;
  return isNewReleaseMode(mode) ? mode : fallback;
}
function getUpdateConflictAgent() {
  return (loadConfig().agents?.on_update_conflict ?? "").trim();
}
function tryGetUpdateConflictPolicy() {
  try {
    return {
      agent: getNewReleaseMode() === "pr-agent" ? getUpdateConflictAgent() : "",
      readable: true
    };
  } catch {
    return { agent: "", readable: false };
  }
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
function wasLaunchedByAgentOn(repo, number) {
  return readComments(repo, number).comments.some((comment) => readers.isDispatchMarker(comment.body) && DISPATCHED_BY_TAG.readProse(comment.body) !== undefined);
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
function latestRequestOn(repo, number, resolve) {
  const known = (name) => {
    const agent = addresseeOf(resolve(name));
    return agent === undefined ? "" : addresseeName(agent);
  };
  const read = requestRead(repo, number, {
    ...readers,
    requestedAgent: (text) => known(readers.requestedAgent(text))
  });
  const newest = read.newest;
  const agent = newest === undefined ? undefined : addresseeOf(resolve(newest.agent));
  const request = agent === undefined || newest === undefined ? undefined : { agent, claim: newest.claim };
  return { ...request === undefined ? {} : { newestRequest: request }, hold: read.hold };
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
function standingComments(standing) {
  return standing.readable ? standing.comments : [];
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
function takeDownUnclaimedHoldMarkers(opts) {
  const log = opts.log ?? ((message) => console.error(message));
  let comments;
  try {
    comments = listComments(opts.repo, opts.number);
  } catch (e) {
    log(`the thread on #${opts.number} could not be read, so no hold marker was taken down: ${e}`);
    return 0;
  }
  const claimed = new Set;
  for (const comment of comments) {
    if (actorOfUserType(comment.user?.type) === "person")
      continue;
    const took = readers.claim(comment.body ?? "");
    if (took !== undefined)
      claimed.add(took.ask);
  }
  let removed = 0;
  for (const comment of comments) {
    if (actorOfUserType(comment.user?.type) === "person")
      continue;
    if (!HOLD_TAG.hasProse(comment.body ?? ""))
      continue;
    if (claimed.has(comment.id))
      continue;
    if (gh("api", "--method", "DELETE", `repos/${opts.repo}/issues/comments/${comment.id}`).code !== 0) {
      log(`hold marker #${comment.id} on #${opts.number} could not be removed`);
      continue;
    }
    removed += 1;
  }
  if (removed > 0)
    log(`took down ${removed} hold marker(s) on #${opts.number}: no verdict is coming to take them up`);
  return removed;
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
// src/adapters/github/branch-placement.ts
var NO_BRANCH_MESSAGE = "This run is on a detached checkout with no local branch, so there is no branch to push: " + "commit_and_push and create_pr cannot publish this run's work. Report the work on the issue instead.";

// src/adapters/actions/dispatch-targets.ts
function log2(message) {
  console.error(`[atomaton-github] ${message}`);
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
    log2(`defaultBranchInputDeclaration: could not read ${workflow} at the default branch: ${viewed.stderr || viewed.stdout}`);
    return "unreadable";
  }
  return new RegExp(`^\\s+${input}:\\s*$`, "m").test(viewed.stdout) ? "declares" : "absent";
}
function dispatchUpdateFollowUpAgent(repo, prNumber, agent, issue) {
  return dispatchDirective(repo, prNumber, agent, {
    context: `the update pull request #${prNumber} overwrote paths this repository had written, so ${agent} was to restore them`,
    type: "pr",
    directive: "Atomaton: this pull request takes a newer release onto this tree by overwriting it with that " + `release's own files, and it replaced content this repository had written. #${issue} names every ` + "path with where its old content still is. Restore them here \u2014 write each path back from the " + "parent commit the issue names, over the release's copy, and delete again the paths this " + "repository had removed \u2014 and commit on THIS pull request's branch: not a branch of your own and " + "not a second pull request. The first-stage verdict on this pull request is pinned to the " + "overwrite commit rather than to the branch's head, so your commit does not turn it red. " + "One limit on where you can write: a path under `.github/workflows/` is a person's, because " + "GitHub refuses a workflow file written with your token and the push carrying it would be " + "rejected. Leave that path the release's and name it in your report so a person can finish it. " + "When the paths are restored and the push is on the branch, end your run with a line naming " + "`reviewer`: the repository's checks run on the result and the reviewer takes the pull request " + "on from there."
  }) === "dispatched";
}
function dispatchDirective(repo, number, agent, request) {
  const body = withLLMContext("include", `${DISPATCH_TAG.write(agent)}
${DISPATCHES_TAG.write({ kind: "self" })}

${request.directive}`);
  const markerCommentId = commentOnWithId(repo, number, body);
  if (markerCommentId === null) {
    log2(`${request.context}: could not post the directive on #${number}, so ${agent} was not started`);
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
    log: log2
  });
}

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

// src/adapters/github/turn-comment.ts
function turnHeader(h) {
  const context = h.audience === "model" ? "include" : "exclude";
  const agent = (h.agent ?? "").trim();
  return [
    LLM_CONTEXT_TAG.write(context),
    ...agent === "" ? [] : [AGENT_TAG.write(agent)],
    ENDED_TAG.write({ verb: h.ended, answers: h.answers ?? 0, run: h.run ?? 0 })
  ];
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
import { readFileSync as readFileSync2, readdirSync as readdirSync2, statSync as statSync2 } from "fs";
import { join, relative, sep } from "path";
var START = /^<{7}(?: |$)/m;
var END = /^>{7}(?: |$)/m;
var SKIPPED_DIRS = new Set([".git", "node_modules"]);
var MAX_BYTES = 8 * 1024 * 1024;
function carriesConflictMarkers(text) {
  return START.test(text) && END.test(text);
}
function fileCarriesMarkers(path) {
  try {
    if (statSync2(path).size > MAX_BYTES)
      return false;
    const bytes = readFileSync2(path);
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
      entries = readdirSync2(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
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

// src/domain/machinery/machinery-code.ts
var MACHINERY_CODE_ROOTS = [RUNTIME_ROOT, ".github/workflows"];
function isMachineryCodePath(path) {
  return MACHINERY_CODE_ROOTS.some((root) => path.startsWith(`${root}/`));
}
var MACHINERY_OVERWRITE_EXCEPTIONS = [RELEASE_MANIFEST];
function isOverwrittenByUpdate(path) {
  return isMachineryCodePath(path) || MACHINERY_OVERWRITE_EXCEPTIONS.includes(path);
}

// src/entrypoints/machinery/lib/git-read.ts
var OVERWRITE_TRAILER = "Atomaton-Overwrite";
var FROM_TRAILER = "Atomaton-From";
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
  const read = git(root, ["log", "-1", `--format=%(trailers:key=${key},valueonly)`, commit]);
  return read.code === 0 ? read.text.trim() : "";
}

// src/entrypoints/machinery/lib/stacked-update.ts
var MERGE_BASE_TRAILER = "Atomaton-Merge-Base";
var CONFLICTS_TRAILER = "Atomaton-Conflicts";
var NO_CONFLICTS = "none";
var MACHINERY_COMMIT_NAME = "atomaton[bot]";
var MACHINERY_COMMIT_EMAIL = "atomaton[bot]@users.noreply.github.com";

// src/entrypoints/machinery/lib/child-pull-request.ts
function trailerValues(root, commit, key) {
  const value = trailerOf(root, commit, key);
  return value === "" ? [] : value.split(`
`).map((line) => line.trim());
}
function readChildTrailers(root, commit) {
  const [mergeBase, ...furtherBases] = trailerValues(root, commit, MERGE_BASE_TRAILER);
  const conflicts = trailerValues(root, commit, CONFLICTS_TRAILER);
  if (mergeBase === undefined || mergeBase === "" || furtherBases.length > 0)
    return null;
  if (conflicts.length === 0)
    return null;
  if (conflicts.includes(NO_CONFLICTS)) {
    return conflicts.length === 1 ? { mergeBase, conflicts: [] } : null;
  }
  if (conflicts.some((path) => path === ""))
    return null;
  return { mergeBase, conflicts: [...new Set(conflicts)].sort() };
}
function short(sha) {
  return sha.slice(0, 7);
}
function childPullRequestProblems(request) {
  const { root, base, head } = request;
  if (base.trim() === "" || head.trim() === "") {
    return [
      "the pull request's own commits could not be read (its base or head SHA is missing), " + "so the record of what the merge conflicted on was not checked"
    ];
  }
  const fork = git(root, ["merge-base", base, head]);
  const forkSha = fork.code === 0 ? fork.text.trim() : "";
  if (forkSha === "") {
    return [
      `the commit this branch was cut from (${short(base)}) is not in this pull request's ` + "checkout, so the record of what the merge conflicted on could not be found"
    ];
  }
  const own = git(root, ["rev-list", "--reverse", `${forkSha}..${head}`]);
  if (own.code !== 0) {
    return [
      `the commits above ${short(forkSha)} could not be read ` + `(${(own.stderr.trim() || `git exited ${own.code}`).split(`
`)[0]}), so the record of what the merge ` + "conflicted on could not be found"
    ];
  }
  const first = own.text.split(`
`).map((line) => line.trim()).filter(Boolean)[0] ?? "";
  if (first === "") {
    return [
      "this branch carries no commit of its own above the branch it was cut from, so the " + "record of what the merge conflicted on is nowhere"
    ];
  }
  const problems = [];
  const record = readChildTrailers(root, first);
  if (record === null) {
    problems.push(`the first commit of this branch (${short(first)}) carries no readable ` + `${MERGE_BASE_TRAILER}/${CONFLICTS_TRAILER} record, so what the merge conflicted on is unknown`);
  } else {
    for (const path of record.conflicts) {
      if (request.markers.includes(path)) {
        problems.push(`\`${path}\` is listed as conflicted and still carries conflict markers`);
      }
    }
  }
  const author = git(root, ["log", "-1", "--format=%an%n%ae", first]);
  const [name = "", email = ""] = author.code === 0 ? author.text.split(`
`).map((line) => line.trim()) : [];
  if (name !== MACHINERY_COMMIT_NAME || email !== MACHINERY_COMMIT_EMAIL) {
    problems.push(`the first commit of this branch (${short(first)}) was made by ` + `${name === "" ? "nobody this checkout can name" : `\`${name} <${email}>\``}, not by the ` + `machinery (\`${MACHINERY_COMMIT_NAME}\`), so its conflict list is not the merge's own word`);
  }
  const changed = git(root, ["diff", "--name-only", "--no-renames", `${forkSha}...${head}`]);
  if (changed.code !== 0) {
    problems.push(`what this branch changes could not be read ` + `(${(changed.stderr.trim() || `git exited ${changed.code}`).split(`
`)[0]}), so it is not known ` + "whether it touches the machinery");
  } else {
    for (const path of changed.text.split(`
`).map((line) => line.trim()).filter(Boolean)) {
      if (isOverwrittenByUpdate(path)) {
        problems.push(`\`${path}\` is the machinery's, and a definitions pull request may not change the code ` + "that judges it");
      }
    }
  }
  return problems;
}

// src/entrypoints/machinery/lib/update-branch.ts
function definitionsOrdinalOn(update, branch) {
  if (!isUpdateBranch(update))
    return;
  const first = `${update}-definitions`;
  if (branch === first)
    return 1;
  const rest = branch.startsWith(`${first}-`) ? branch.slice(first.length + 1) : "";
  return /^\d+$/.test(rest) ? Number(rest) : undefined;
}
function isUpdateBranch(branch) {
  return branch.startsWith("atomaton/update-") && !/-definitions(?:-\d+)?$/.test(branch);
}

// src/entrypoints/machinery/lib/definitions-pending.ts
function definitionsPendingIn(listed, updateBranch) {
  let newest;
  for (const row of listed) {
    const number = Number(row.number ?? 0);
    if (!Number.isInteger(number) || number <= 0)
      continue;
    if (row.isCrossRepository !== false)
      continue;
    const ordinal = definitionsOrdinalOn(updateBranch, String(row.headRefName ?? ""));
    if (ordinal === undefined)
      continue;
    if (newest === undefined || ordinal > newest.ordinal)
      newest = { ordinal, number };
  }
  return newest?.number;
}
function definitionsPendingOn(repo, updateBranch) {
  if (!isUpdateBranch(updateBranch))
    return;
  const result = ghRead("pr", "list", "--repo", repo, "--base", updateBranch, "--state", "open", "--json", "number,headRefName,isCrossRepository");
  if (result.code !== 0) {
    const why = (result.stderr || result.stdout).split(`
`)[0] ?? "";
    console.error(`WARN could not list the pull requests into ${updateBranch}: ${why || `gh exited ${result.code}`}; ` + "reading it as no definitions pending");
    return;
  }
  let decoded;
  try {
    decoded = JSON.parse(result.stdout || "[]");
  } catch {
    return;
  }
  if (!Array.isArray(decoded))
    return;
  return definitionsPendingIn(decoded, updateBranch);
}

// src/adapters/runner/agent-definitions.ts
import { readdirSync as readdirSync3 } from "fs";
function agentDefinitionsDir() {
  return machineryPath(AGENT_DEFINITIONS_DIR);
}
function agentResolver(defDir = agentDefinitionsDir()) {
  return resolver(() => definedAgents(defDir));
}
function definedAgents(defDir = agentDefinitionsDir()) {
  try {
    return readdirSync3(defDir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".md")).map((entry) => entry.name.slice(0, -".md".length)).sort();
  } catch {
    return [];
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

// src/domain/delivery/standing-verdict.ts
var MIRROR_EXTERNAL_ID = "atomaton-mirror";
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
function standingVerdict(runs, name) {
  return runs.some((run) => run.name === name) ? verdictFor(runs, name) : { name, standing: "absent", stale: false };
}

// src/adapters/github/merge-signals.ts
function log3(message) {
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
    log3(`WARN could not read changed files for #${num}; treating the merge as a person's`);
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
    log3(`WARN could not list the workflow runs for ${sha}: ${stderr || stdout}`);
    return [];
  }
  let answer;
  try {
    answer = stdout ? JSON.parse(stdout) : {};
  } catch {
    log3(`WARN could not parse the workflow runs for ${sha}`);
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
    log3(`WARN could not list the runs of ${workflow} that name ${sha}: ${stderr || stdout}`);
    return { active: [], namesHead: false };
  }
  let answer;
  try {
    answer = stdout ? JSON.parse(stdout) : {};
  } catch {
    log3(`WARN could not parse the runs of ${workflow}`);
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
    log3(`WARN could not read the thread on #${number} to see whether a validation is in flight: ${e}`);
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
    log3(`WARN ${mergeState.why}`);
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
    log3(`WARN ${required.why}; blockers will be less specific`);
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

// src/adapters/github/sub-issue-report.ts
var REPORT_FOLD_OPEN = "<details><summary>Report</summary>";
var REPORT_OPENING = `${LLM_CONTEXT_TAG.write("include")}
${REPORT_FOLD_OPEN}

**Sub-issue #`;
function subIssueReportHeaderLines(child) {
  return [`${REPORT_OPENING}${child}**`];
}
function findSubIssueReport(repo, parent, child) {
  const header = subIssueReportHeaderLines(child).join(`
`);
  for (const comment of listComments(repo, parent)) {
    const body = comment.body ?? "";
    if (actorOfUserType(comment.user?.type) === "person")
      continue;
    if (!body.trimStart().startsWith(header))
      continue;
    return { id: String(comment.id), body };
  }
  return;
}

// src/adapters/github/sibling-check.ts
function mergedPullRequestOf(repo, child) {
  const links = issueLinks(repo, child);
  if (links.unavailable !== undefined)
    return false;
  return links.pullRequests.some((pr) => pr.state === "done");
}

// src/domain/machinery/data-layout.ts
var SESSIONS_TREE = "sessions/";
function sessionDir(type, number) {
  return `${SESSIONS_TREE}${type}-${number}`;
}

// src/entrypoints/machinery/lib/atomaton-data.ts
var DATA_BRANCH = "atomaton-data";
function listSessionRefs(dir) {
  const head = gitRun("ls-remote", "--exit-code", "origin", DATA_BRANCH);
  if (head.code !== 0) {
    if (head.code === 2)
      return { kind: "found", refs: [] };
    return {
      kind: "failed",
      why: `could not reach ${DATA_BRANCH}: ${head.stderr || head.stdout || `git exited ${head.code}`}`
    };
  }
  const fetched = gitRun("fetch", "origin", DATA_BRANCH, "--depth=1");
  if (fetched.code !== 0) {
    return { kind: "failed", why: `could not fetch ${DATA_BRANCH}: ${fetched.stderr || fetched.stdout || "(no output)"}` };
  }
  const prefix = dir.endsWith("/") ? dir : `${dir}/`;
  const listed = gitRun("ls-tree", "--name-only", `origin/${DATA_BRANCH}`, "--", prefix);
  if (listed.code !== 0) {
    return { kind: "failed", why: `could not list ${prefix}: ${listed.stderr || listed.stdout || "(no output)"}` };
  }
  return {
    kind: "found",
    refs: listed.stdout.split(`
`).map((line) => line.trim()).filter((line) => line.endsWith(".json"))
  };
}

// src/entrypoints/machinery/lib/handoff-validation.ts
var COMMIT_IS_FINAL = new Set(["CLEAN", "UNSTABLE", "BLOCKED"]);
function log4(message) {
  console.error(`[atomaton-handoff] ${message}`);
}
function readChecks(repo, sha) {
  const { code, stdout, stderr } = ghRead("api", `repos/${repo}/commits/${sha}/check-runs?filter=all&per_page=100`);
  if (code) {
    log4(`WARN could not read the check runs on ${sha.slice(0, 7)}: ${stderr || stdout}`);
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
    log4(`WARN the check runs on ${sha.slice(0, 7)} were not JSON`);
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

// src/entrypoints/machinery/lib/thread-standing.ts
function threadStandingOn(source) {
  const number = String(source.number);
  const sessions = source.sessions;
  return readThreadStanding({
    readers,
    thread: () => threadOrUnreadable(source.repo, number),
    stopRequested: (body) => STOP_TAG.hasProse(body),
    ...source.nodeClosed === false ? {} : { nodeClosed: () => nodeIsClosed(source.repo, number) },
    ...source.checks === true ? { checks: () => checksHaveConclusion(source.repo, number) } : {},
    ...source.runLiveness === true ? { runLiveness: (facts) => runLivenessOn(source.repo, Number(number), facts.openClaim) } : {},
    ...sessions !== undefined ? { sessions: () => sessionsOn(sessions, number) } : {},
    ...source.mergeSignals === true ? { mergeSignals: () => mergeStandingOn(source.repo, Number(number)) } : {},
    ...source.siblings === true ? { siblings: () => siblingsOn(source.repo, Number(number)) } : {}
  });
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
    children: links.children.map((child) => ({
      number: child.number,
      state: child.state,
      launched: wasLaunchedByAgentOn(repo, child.number),
      reported: findSubIssueReport(repo, parent, child.number) !== undefined,
      merged: mergedPullRequestOf(repo, child.number)
    })),
    pullRequests: links.pullRequests.map((pr) => ({ number: pr.number, state: pr.state }))
  };
}

// src/entrypoints/machinery/lib/step-output.ts
import { appendFileSync as appendFileSync2 } from "fs";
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
    appendFileSync2(path, text);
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
  const { tag, from, branch, pullRequest, parentCommit, overwriteCommit, differences } = request;
  const short = overwriteCommit.slice(0, 12);
  const rows = differences.map((difference) => {
    const had = difference.inParentTree ? `\`${parentCommit.slice(0, 12)}:${difference.path}\`` : "nothing \u2014 removed here";
    return `| \`${difference.path}\` | ${upstreamWords(difference.upstream)} | ${had} | ${restoreHint(difference, tag)} |`;
  });
  const lines = [
    followUpMarker(branch, tag),
    "",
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
    "",
    "## Where the work goes",
    "",
    `Commit straight onto \`${branch}\`, the branch #${pullRequest} is on: \`git switch ${branch}\`, ` + "restore the paths above, commit and push. Not a branch of its own and not a second pull request \u2014 " + "the update is already in review on that one, and splitting the restore away from it leaves the " + "reviewer judging a tree nobody described.",
    "",
    `The first-stage verdict on #${pullRequest} is pinned to the overwrite commit \`${short}\`, not to the ` + "branch's head, so a commit on top of it does not turn that check red: the exemption says the " + "update wrote the release's machinery, and it goes on saying it however many follow-up commits " + "land above it. Push and let the checks run on the result.",
    "",
    "## Done when",
    "",
    `#${pullRequest} carries the restored paths and passes the ordinary CI and the reviewer like any other ` + "pull request. Nothing else judges this work: the follow-up commits are the last thing between an " + "update that replaced these paths and an update that did not lose them."
  ];
  return `${lines.join(`
`).trimEnd()}
`;
}

// src/entrypoints/machinery/lib/follow-up-issue.ts
function log5(message) {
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
  const listed = ghRead("issue", "list", "--repo", request.repo, "--state", "all", "--search", request.query, "--json", "number,body,state");
  if (listed.code !== 0) {
    const why = listed.stderr.trim() || `gh exited ${listed.code}`;
    log5(`WARN could not look for an existing follow-up in ${request.repo}: ${why}`);
    return { number: 0, opened: false, why };
  }
  let parsed;
  try {
    parsed = JSON.parse(listed.stdout || "[]");
  } catch {
    log5(`WARN the follow-up search in ${request.repo} did not answer with JSON`);
    return { number: 0, opened: false, why: "the issue search did not answer with JSON" };
  }
  if (!Array.isArray(parsed)) {
    log5(`WARN the follow-up search in ${request.repo} did not answer with a list`);
    return { number: 0, opened: false, why: "the issue search did not answer with a list" };
  }
  const standing = parsed.find((entry) => isThisFollowUp(entry, request.marker));
  const standingNumber = Number(standing?.number ?? 0);
  if (Number.isInteger(standingNumber) && standingNumber > 0) {
    log5(`#${standingNumber} already carries this update's follow-up; nothing was opened`);
    return { number: standingNumber, opened: false, why: "" };
  }
  const created = gh("issue", "create", "--repo", request.repo, "--title", request.title, "--body", request.body);
  if (created.code !== 0) {
    const why = created.stderr.trim() || `gh exited ${created.code}`;
    log5(`WARN could not open the follow-up issue in ${request.repo}: ${why}`);
    return { number: 0, opened: false, why };
  }
  const number = numberOf(created.stdout);
  log5(`opened${number > 0 ? ` #${number}` : ""}: ${created.stdout.trim()}`);
  return { number, opened: true, why: "" };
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

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync as existsSync2, mkdtempSync, readFileSync as readFileSync4, readdirSync as readdirSync4, rmSync } from "fs";
import { tmpdir } from "os";
import { join as join2 } from "path";

// src/entrypoints/machinery/lib/zip-read.ts
import { readFileSync as readFileSync3 } from "fs";
import { inflateRawSync } from "zlib";
var EOCD_SIG = 101010256;
var CENTRAL_SIG = 33639248;
var LOCAL_SIG = 67324752;
var EOCD_MAX_SEARCH = 22 + 65535;
function readFileEntries(path) {
  let buf;
  try {
    buf = readFileSync3(path);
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
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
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
  return { trail: { commit, parent: parentCommit, tag, from } };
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
function treeContents(root, commit, paths) {
  const contents = new Map;
  if (paths.length === 0)
    return contents;
  const run = Bun.spawnSync({
    cmd: ["git", "-C", root, "cat-file", "--batch"],
    stdin: Buffer.from(`${paths.map((path) => `${commit}:${path}`).join(`
`)}
`, "utf8"),
    stdout: "pipe",
    stderr: "pipe"
  });
  if ((run.exitCode ?? 1) !== 0) {
    const stderr = run.stderr?.toString("utf8").trim() ?? "";
    return { why: `could not read ${commit.slice(0, 12)}'s tree: ${stderr || `git exited ${run.exitCode}`}` };
  }
  const out = run.stdout ?? Buffer.alloc(0);
  let cursor = 0;
  for (const path of paths) {
    const headerEnd = out.indexOf(10, cursor);
    if (headerEnd < 0)
      break;
    const header = out.subarray(cursor, headerEnd).toString("utf8");
    cursor = headerEnd + 1;
    const size = /^[0-9a-f]+ \w+ (\d+)$/.exec(header);
    const length = Number(size?.[1] ?? "");
    if (size === null || !Number.isFinite(length))
      continue;
    contents.set(path, out.subarray(cursor, cursor + length).toString("utf8"));
    cursor += length + 1;
  }
  return contents;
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
  const paths = [...new Set([...base.files.keys(), ...target.files.keys()])].sort();
  const ours = treeContents(input.root, trail.parent, paths);
  if ("why" in ours)
    return ours;
  const plan = planUpdate(trail.from, trail.tag, base.files, target.files, ours);
  return {
    differences: plan.localDifferences.map((entry) => ({
      path: entry.path,
      upstream: entry.upstream,
      inParentTree: ours.has(entry.path)
    }))
  };
}
function overwrittenByTheUpdate(input) {
  const read = overwriteTrail(input.root);
  if ("why" in read)
    return read;
  const differences = overwrittenPaths({ root: input.root, trail: read.trail, ...input.release ? { release: input.release } : {} });
  if ("why" in differences)
    return differences;
  return { trail: read.trail, differences: differences.differences };
}

// src/entrypoints/machinery/lib/update-follow-up.ts
function log6(message) {
  console.error(`[update-follow-up] ${message}`);
}
function fileUpdateFollowUp(filing) {
  const nothing = { number: 0, opened: false, why: "" };
  const read = overwrittenByTheUpdate({
    root: filing.headTree,
    ...filing.release ? { release: filing.release } : {}
  });
  if ("why" in read) {
    log6(`WARN the paths this update replaced could not be established in ${filing.headTree}: ${read.why} \u2014 ` + `no follow-up issue was opened for #${filing.pullRequest}`);
    return { number: 0, opened: false, why: read.why };
  }
  if (read.differences.length === 0) {
    log6(`#${filing.pullRequest} replaced nothing this repository had written; there is nothing to follow up`);
    return nothing;
  }
  const request = {
    pullRequest: filing.pullRequest,
    branch: filing.branch,
    tag: read.trail.tag,
    from: read.trail.from,
    overwriteCommit: read.trail.commit,
    parentCommit: read.trail.parent,
    differences: read.differences
  };
  const filed = ensureFollowUpIssue({
    repo: filing.repo,
    title: followUpTitle(request.tag),
    query: followUpTitleQuery(request.tag),
    marker: followUpMarker(request.branch, request.tag),
    body: followUpBody(request)
  });
  if (!filed.opened)
    return filed;
  const policy = filing.policy ?? tryGetUpdateConflictPolicy();
  if (!policy.readable) {
    log6("WARN config.yaml could not be read, so whether an agent takes the follow-up up is unknown; " + "the issue stands for a person");
    return filed;
  }
  if (policy.agent === "") {
    log6(`#${filed.number} stands for a person: \`update.on_new_release\` does not name an agent for this ` + `(\`pr-agent\` with \`agents.on_update_conflict\` set is what starts one)`);
    return filed;
  }
  const started = dispatchUpdateFollowUpAgent(filing.repo, filing.pullRequest, policy.agent, filed.number);
  log6(started ? `started \`${policy.agent}\` on #${filing.pullRequest} to restore the paths #${filed.number} names` : `WARN could not start \`${policy.agent}\` on #${filing.pullRequest}; #${filed.number} stands for a person`);
  return filed;
}

// src/adapters/github/mirror-checks.ts
function mirrorCheckRunBody(name, headSha, status, conclusion) {
  return {
    name,
    head_sha: headSha,
    status,
    conclusion,
    external_id: MIRROR_EXTERNAL_ID
  };
}

// src/entrypoints/machinery/validate-pull-request.ts
var ref = defineScript(import.meta.url);
function log7(message) {
  console.error(`[atomaton-validate-pr] ${message}`);
}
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
var VERDICT_EVENTS = new Set(["workflow_dispatch", "pull_request"]);
function reusableVerdict(run) {
  return isPassingCheckRun(run);
}
function waitable(run) {
  return run.status !== "completed" && run.event === "workflow_dispatch";
}
function findReusableCiRun(runs, workflow, headSha) {
  const onThisCommit = runs.filter((run) => VERDICT_EVENTS.has(run.event)).filter((run) => aboutHead(run, headSha)).filter((run) => run.path.endsWith(`/${workflow}`));
  const newest = (candidates) => [...candidates].sort((a, b) => a.created_at < b.created_at ? 1 : -1)[0];
  const run = newest(onThisCommit.filter(reusableVerdict)) ?? newest(onThisCommit.filter(waitable));
  return run ? { id: run.id, status: run.status, conclusion: run.conclusion } : undefined;
}
function reportCommentFor(repo, number, headSha) {
  let comments;
  try {
    comments = listComments(repo, number);
  } catch (error) {
    log7("WARN could not read this pull request's thread, so the report is posted as a new comment: " + error.message);
    return;
  }
  const standing = comments.filter((comment) => actorOfUserType(comment.user?.type) !== "person" && REPORT_HEAD_TAG.readProse(comment.body ?? "") === headSha);
  return standing[standing.length - 1]?.id;
}
function postReport(repo, number, headSha, text, what) {
  const body = withLLMContext("include", [REPORT_HEAD_TAG.write(headSha), text].join(`
`));
  const standing = reportCommentFor(repo, number, headSha);
  if (standing !== undefined) {
    const updated = updateCommentDetailed(repo, standing, body);
    if (updated.ok)
      return;
    log7(`WARN could not update this head's ${what} comment ${standing}, so a new one is posted: ` + `${updated.stderr || updated.stdout}`);
  }
  const posted = commentOnDetailed(repo, number, body);
  if (!posted.ok)
    log7(`WARN could not post the ${what} comment: ${posted.stderr}`);
}
function reportFailure(repo, number, headSha, runUrl, summary, details = [], runLabel = "Failing run") {
  const runId = process.env.GITHUB_RUN_ID;
  const validateRunUrl = runId ? `https://github.com/${repo}/actions/runs/${runId}` : "";
  postReport(repo, number, headSha, [
    `Atomaton: ${summary}`,
    ...details.length > 0 ? ["", ...details.map((detail) => `- ${detail}`)] : [],
    "",
    runUrl ? `${runLabel}: ${runUrl}` : "",
    runUrl && validateRunUrl ? `To re-check, re-run this validation, not the run above (re-running that alone does not update the pull request's \`atomaton-check\`): ${validateRunUrl}` : ""
  ].filter(Boolean).join(`
`), "failure");
}
var LISTED_MARKERS = 20;
var LATE_CONCLUSION_READS = 2;
function scannedHeadIsStillTheHead(repo, number, headSha) {
  const read = readPullRequest(repo, Number(number), ["headRefOid"]);
  if (!read.known) {
    log7(`WARN could not read #${number}'s head again, so the marker notice is posted for ${headSha}: ${read.why}`);
    return true;
  }
  const now = (read.value.headRefOid ?? "").trim();
  if (now === headSha)
    return true;
  log7(`#${number}'s head moved to ${now || "(nothing)"} while CI ran, so the conflict-marker notice for ` + `${headSha} is not posted: that commit is no longer the head, and the tree that was scanned is not the one a reader sees`);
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
    log7(`WARN could not list the check runs named "${name}" on ${headSha.slice(0, 7)}: ${stderr || stdout}`);
    return null;
  }
  try {
    const { check_runs = [] } = JSON.parse(stdout || "{}");
    return check_runs.filter((run) => run.name === name);
  } catch {
    log7(`WARN the check runs named "${name}" on ${headSha.slice(0, 7)} were not JSON`);
    return null;
  }
}
function sendCheckRun(repo, headSha, name, conclusion, verb, path, fields) {
  const send = () => gh("api", "--method", verb, path, ...Object.entries(fields).flatMap(([key, value]) => ["-f", `${key}=${value}`]));
  let written = send();
  if (written.code) {
    log7(`WARN could not write check "${name}" as ${conclusion}: ${written.stderr || written.stdout}; retrying once`);
    written = send();
  }
  if (written.code) {
    console.error(`::error::could not write the required check "${name}" on ${headSha.slice(0, 7)}: ` + `${written.stderr || written.stdout}`);
    return;
  }
  log7(verb === "PATCH" ? `updated check "${name}" as ${conclusion}` : `wrote check "${name}" as ${conclusion}`);
}
function mirrorNames(requiredContexts) {
  return [...new Set([CHECK_JOB_NAME, ...requiredContexts])];
}
function writeCheckRun(repo, headSha, name, conclusion) {
  const listed = listCheckRuns(repo, headSha, name);
  const mirrors = listed === null ? [] : mirrorCheckRuns(listed);
  const stale = mirrors.filter((run) => run.status !== "completed" || run.conclusion !== conclusion);
  if (stale.length > 0) {
    for (const run of stale) {
      sendCheckRun(repo, headSha, name, conclusion, "PATCH", `repos/${repo}/check-runs/${run.id}`, {
        conclusion
      });
    }
    return;
  }
  if (mirrors.length > 0) {
    log7(`check "${name}" is already ${conclusion} on ${headSha.slice(0, 7)}`);
    return;
  }
  sendCheckRun(repo, headSha, name, conclusion, "POST", `repos/${repo}/check-runs`, mirrorCheckRunBody(name, headSha, "completed", conclusion));
}
function notifyCiWaiting(repo, number, askedByPerson, runUrl) {
  if (!askedByPerson)
    return;
  const body = withLLMContext("exclude", `Atomaton: CI is running on this pull request (${runUrl}). Its result decides who works next.`);
  const posted = commentOnDetailed(repo, number, body);
  if (!posted.ok)
    log7(`WARN could not post the CI-waiting comment: ${posted.stderr}`);
}
function runStatusLabel(conclusion, runStatus) {
  const status = runStatus.trim().toLowerCase();
  if (conclusion !== "" || status === "")
    return "Failing run";
  if (status === "completed")
    return "Run finished without a conclusion";
  return `Run still ${status.replace(/_/g, " ")}`;
}
function runCiAndWait(repo, number, workflow, branch, headSha, timeoutSeconds, askedByPerson) {
  const runUrlFor = (id) => `https://github.com/${repo}/actions/runs/${id}`;
  const found = (run, conclusion) => ({
    conclusion: conclusion ?? "",
    runId: run.id,
    runStatus: run.status,
    runUrl: runUrlFor(run.id),
    refused: ""
  });
  const listRuns = () => {
    const listed = ghRead("api", `repos/${repo}/actions/workflows/${workflow}/runs?per_page=100`).stdout;
    const { workflow_runs = [] } = JSON.parse(listed || "{}");
    return workflow_runs;
  };
  const existing = findReusableCiRun(listRuns(), workflow, headSha);
  if (existing?.status === "completed") {
    log7(`reusing CI run ${existing.id} for ${headSha.slice(0, 7)}: ${existing.conclusion}`);
    return found(existing, existing.conclusion);
  }
  const alreadyRunning = existing !== undefined && existing.status !== "completed";
  const since = new Date().toISOString();
  let notified = alreadyRunning;
  if (alreadyRunning) {
    log7(`CI run ${existing.id} is already ${existing.status} for ${headSha.slice(0, 7)}; waiting for it`);
    notifyCiWaiting(repo, number, askedByPerson, runUrlFor(existing.id));
  } else {
    const dispatch = ciDispatchArgs(repo, workflow, headSha, branch);
    if (dispatch.form === "refused") {
      log7(`::error::${dispatch.reason}`);
      if (dispatch.kind === "machinery") {
        process.exit(2);
      }
      return { conclusion: "", runId: 0, runStatus: "", runUrl: "", refused: dispatch.reason };
    }
    if (!dispatchWorkflow(`validate-pull-request: CI for ${branch}`, workflow, dispatch.args, log7)) {
      process.exit(1);
    }
  }
  const deadline = Date.now() + timeoutSeconds * 1000;
  let lateConclusionReads = 0;
  while (Date.now() < deadline) {
    Bun.sleepSync(1e4);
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
      log7(`CI run ${run.id} is completed with no conclusion yet; reading it again (${lateConclusionReads}/${LATE_CONCLUSION_READS})`);
      continue;
    }
    log7(`CI run ${run.id} concluded ${concluded}`);
    return found(run, concluded);
  }
  const finishedLate = alreadyRunning ? listRuns().find((candidate) => candidate.id === existing.id) : pickDispatchedRun(listRuns(), headSha, since);
  if (finishedLate) {
    if (finishedLate.status === "completed") {
      log7(`CI run ${finishedLate.id} concluded ${finishedLate.conclusion}, found after the wait had ended`);
      return found(finishedLate, finishedLate.conclusion);
    }
    log7(`no conclusion within ${timeoutSeconds}s; run ${finishedLate.id} is still ${finishedLate.status}`);
    return {
      conclusion: "",
      runId: finishedLate.id,
      runStatus: finishedLate.status,
      runUrl: runUrlFor(finishedLate.id),
      refused: ""
    };
  }
  log7(`no conclusion within ${timeoutSeconds}s, and the run this dispatch started was not found`);
  return { conclusion: "", runId: 0, runStatus: "", runUrl: "", refused: "" };
}
function checksPassedRecord(claim) {
  return [
    ...turnHeader({ ended: "done", audience: "person", ...claim.state === "answered" ? { answers: claim.ask } : {} }),
    "The required checks on this commit concluded passing, and no agent was dispatched: the wait this pull request was held for is over.",
    claim.state === "open" ? "A claim on this node is still open and this record cannot name the ask it holds, so the guard still reads the turn as an agent's, and a comment written now is taken down." : "The turn is a person's: `/<agent>` asks for the next run once you have decided what it should be."
  ].join(`
`);
}
function liftChecksPark(args) {
  const { repo, number, askId } = args;
  const standing = threadStandingOn({ repo, number });
  if (!standing.readable) {
    log7("could not read the thread to write off the park this verdict ended, so it stands");
    return;
  }
  const park = standing.newestTurnEvent;
  if (park === undefined || park.event !== "waiting") {
    log7("no park is this thread's newest word, so this verdict has none to write off");
    return;
  }
  if (askId > 0 && askId !== park.id) {
    log7(`the park on #${number} is not the wait this validation was armed for (ask ${askId}, park ${park.id}): ` + "the wait that is newer owns it, and its own verdict writes it off");
    return;
  }
  const anchor = endingAnchor(standing, park.id);
  const verdict = handbackStands({ standing, checksScope: "none", anchor });
  if (!verdict.stands) {
    log7(`the park is left as it is: ${verdict.why}`);
    return;
  }
  const posted = commentOnWithIdDetailed(repo, number, checksPassedRecord(claimAftermath(standing, anchor)));
  if (!posted.ok) {
    log7(`could not write the park off: ${posted.stderr || posted.stdout}`);
    return;
  }
  log7(`wrote off the park this verdict ended (comment ${posted.id ?? "unknown"}); the turn is a person's`);
  return posted.id ?? undefined;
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
      "head-tree": { type: "string" },
      "definitions-report": { type: "string" },
      "asked-by-person": { type: "string" },
      ask: { type: "string" },
      "timeout-seconds": { type: "string" }
    }
  });
  const repo = values.repo ?? "";
  const branch = values.branch ?? "";
  const defDir = values["def-dir"] ?? "";
  if (!repo || !branch || !defDir) {
    console.error("usage: validate-pull-request.ts --repo owner/name --number N --branch B " + "--def-dir DIR --deliverable-report FILE --cannot-check FILE --head-tree DIR " + "--update-report FILE --update-exempt FILE --definitions-report FILE");
    process.exit(1);
  }
  const workflow = getWorkflowName("ci", DEFAULT_CI_WORKFLOW);
  const resolver = agentResolver(defDir);
  const updateReportPath = values["update-report"] ?? "";
  if (!updateReportPath) {
    console.error("usage: validate-pull-request.ts ... --update-report FILE");
    process.exit(1);
  }
  if (!existsSync3(updateReportPath)) {
    log7(`cannot validate: no update overwrite report at ${updateReportPath}`);
    process.exit(1);
  }
  const machineryProblems = readFileSync5(updateReportPath, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (machineryProblems.length > 0) {
    log7(`the machinery this pull request would deploy is not the release's ` + `(${machineryProblems.length} difference(s)); CI will not be dispatched`);
  }
  const updateExemptPath = values["update-exempt"] ?? "";
  if (!updateExemptPath) {
    console.error("usage: validate-pull-request.ts ... --update-exempt FILE");
    process.exit(1);
  }
  if (!existsSync3(updateExemptPath)) {
    log7(`cannot validate: no update exemption at ${updateExemptPath}`);
    process.exit(1);
  }
  const updateExempt = readFileSync5(updateExemptPath, "utf8").trim();
  if (updateExempt !== "")
    log7(`the deliverable check does not apply: ${updateExempt}`);
  const deliverableRan = machineryProblems.length === 0 && updateExempt === "";
  let deliverableProblems = [];
  let cannotCheck = "";
  if (deliverableRan) {
    const reportPath = values["deliverable-report"] ?? "";
    if (!reportPath) {
      console.error("usage: validate-pull-request.ts ... --deliverable-report FILE");
      process.exit(1);
    }
    if (!existsSync3(reportPath)) {
      log7(`cannot validate: no deliverable report at ${reportPath}`);
      process.exit(1);
    }
    deliverableProblems = readFileSync5(reportPath, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (deliverableProblems.length > 0) {
      log7(`the deliverable is inconsistent (${deliverableProblems.length} problem(s)); CI will not be dispatched`);
    }
    const cannotCheckPath = values["cannot-check"] ?? "";
    if (!cannotCheckPath) {
      console.error("usage: validate-pull-request.ts ... --cannot-check FILE");
      process.exit(1);
    }
    if (!existsSync3(cannotCheckPath)) {
      log7(`cannot validate: no deliverable check report at ${cannotCheckPath}`);
      process.exit(1);
    }
    cannotCheck = readFileSync5(cannotCheckPath, "utf8").trim();
    if (cannotCheck !== "") {
      log7(`the deliverable could not be checked (${cannotCheck}); CI will not be dispatched`);
    }
  }
  const headTree = values["head-tree"] ?? "";
  if (!headTree || !existsSync3(headTree)) {
    log7(`cannot check for conflict markers: no pull request tree at ${headTree || "(nothing given)"}`);
    process.exit(1);
  }
  const conflictMarkers = findConflictMarkers(headTree);
  if (conflictMarkers.length > 0) {
    log7(`the pull request's tree carries conflict markers in ${conflictMarkers.length} file(s): ` + "the checks are reporting on a half-merged tree, not on the work");
  }
  const definitionsPath = values["definitions-report"] ?? "";
  if (!definitionsPath) {
    console.error("usage: validate-pull-request.ts ... --definitions-report FILE");
    process.exit(1);
  }
  if (!existsSync3(definitionsPath)) {
    log7(`cannot validate: no second-stage definitions report at ${definitionsPath}`);
    process.exit(1);
  }
  const definitionsProblems = readFileSync5(definitionsPath, "utf8").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (definitionsProblems.length > 0) {
    log7(`the release's own check found the definitions inconsistent (${definitionsProblems.length} problem(s)); ` + "CI will not be dispatched");
    deliverableProblems.push(...definitionsProblems);
  }
  const prRead = readPullRequest(repo, Number(values.number), ["headRefOid", "baseRefName", "baseRefOid"]);
  if (!prRead.known)
    log7(prRead.why);
  const headSha = prRead.known ? prRead.value.headRefOid ?? "" : "";
  const baseRef = prRead.known ? prRead.value.baseRefName ?? "" : "";
  const baseSha = prRead.known ? prRead.value.baseRefOid ?? "" : "";
  if (!headSha) {
    log7("could not read the pull request's head SHA");
    process.exit(1);
  }
  const childProblems = isUpdateBranch(baseRef) ? childPullRequestProblems({ root: headTree, base: baseSha, head: headSha, markers: conflictMarkers }) : [];
  if (childProblems.length > 0) {
    log7(`this pull request does not carry what the machinery wrote on it (${childProblems.length} ` + "problem(s)); CI will not be dispatched");
  }
  const headRef = (values.branch ?? "").trim();
  const definitionsPending = isUpdateBranch(headRef) ? definitionsPendingOn(repo, headRef) : undefined;
  if (definitionsPending !== undefined) {
    log7(`${headRef} waits on #${definitionsPending} for its definitions, so a red here is not the final verdict; ` + "no agent will be dispatched on it");
  }
  const required = readBranchRules(repo, baseRef);
  if (!required.known) {
    log7(`cannot validate: ${required.why}`);
    process.exit(1);
  }
  const requiredContexts = required.contexts;
  log7(`required contexts on ${baseRef}: ${requiredContexts.join(", ") || "(none)"}`);
  if (!required.enforceable) {
    log7(`::notice::${required.why}. Atomaton enforces the CI result itself when merging.`);
  } else if (requiredContexts.length === 0) {
    log7(`::warning::${baseRef} requires no status checks, so CI results gate nothing here. ` + "Import .github/atomaton/rulesets/main.json if that was not intended.");
  }
  const ci = machineryProblems.length > 0 || deliverableProblems.length > 0 || cannotCheck !== "" || childProblems.length > 0 ? { conclusion: "", runId: 0, runStatus: "", runUrl: "", refused: "" } : runCiAndWait(repo, values.number ?? "", workflow, branch, headSha, Number(values["timeout-seconds"] ?? "") || checksWaitMinutes() * 60, isTrue(values["asked-by-person"]));
  const { conclusion, runId, runStatus, runUrl } = ci;
  const runLabel = runStatusLabel(conclusion, runStatus);
  let hold;
  let threadRequest;
  try {
    threadRequest = latestRequestOn(repo, values.number ?? "", resolver);
    hold = threadRequest.hold;
  } catch (e) {
    log7(`could not read the thread for the routing gate: ${e.message}`);
    hold = { kind: "unreadable" };
  }
  const askId = Number((values.ask ?? "").trim());
  const requestClaim = Number.isInteger(askId) && askId > 0 ? { kind: "comment", id: askId } : threadRequest?.newestRequest?.claim;
  const reviewerRequest = threadRequest?.newestRequest === undefined || requestClaim === undefined ? undefined : { agent: threadRequest.newestRequest.agent, claim: requestClaim };
  const bodyRead = readPullRequest(repo, Number(values.number), "body");
  const prBody = bodyRead.known ? bodyRead.value.body ?? "" : "";
  const engineerAgent = addresseeOf(resolver(ORIGIN_AGENT_TAG.readProse(prBody) ?? ""));
  const outcome = decideValidationOutcome({
    conclusion,
    reviewerRequest,
    engineerAgent,
    hold,
    deliverableProblems,
    machineryProblems,
    deliverableExempt: updateExempt,
    childProblems,
    definitionsPending,
    cannotCheck,
    dispatchRefused: ci.refused,
    ciRunStatus: runStatus
  });
  const conclusionForContexts = contextsPassed(outcome.verdict) ? "success" : "failure";
  for (const name of mirrorNames(requiredContexts))
    writeCheckRun(repo, headSha, name, conclusionForContexts);
  if (outcome.next === undefined) {
    takeDownUnclaimedHoldMarkers({ repo, number: values.number ?? "", log: log7 });
  }
  const parkRecord = handsToPerson(outcome, hold) && hold.kind === "parked" ? liftChecksPark({ repo, number: values.number ?? "", askId }) ?? "" : "";
  const brief = outcome.handOver === undefined ? outcome.summary : failureBrief(outcome.handOver, threadStandingOn({ repo, number: values.number ?? "", nodeClosed: false }), Number.isInteger(askId) && askId > 0 ? { newest: askId, ask: askId } : {});
  if (conflictMarkers.length > 0) {
    if (scannedHeadIsStillTheHead(repo, values.number ?? "", headSha)) {
      reportConflictMarkers(repo, values.number ?? "", headSha, conflictMarkers, outcome.verdict !== "passed" ? runUrl : "", outcome.verdict !== "passed" ? runLabel : "");
    }
  } else if (outcome.verdict !== "passed") {
    reportFailure(repo, values.number ?? "", headSha, runUrl, brief, [...machineryProblems, ...deliverableProblems, ...childProblems], runLabel);
  }
  if (outcome.next === undefined && isTrue(values["asked-by-person"]) && Number.isInteger(askId) && askId > 0) {
    closeAsk({ repo, number: values.number ?? "", askId, closing: { kind: "never-run", reason: outcome.summary }, log: log7 });
  }
  if (updateExempt !== "") {
    fileUpdateFollowUp({
      repo,
      pullRequest: Number(values.number ?? 0),
      branch,
      headTree
    });
  }
  writeStepOutput({
    next_agent: outcome.next === undefined ? "" : addresseeName(outcome.next.agent),
    next_claim_kind: outcome.next?.claim.kind ?? "",
    next_claim_id: outcome.next?.claim.kind === "comment" ? String(outcome.next.claim.id) : "",
    conclusion,
    ci_run: runId > 0 ? String(runId) : "",
    verdict_passed: contextsPassed(outcome.verdict),
    hand_to_person: handsToPerson(outcome, hold),
    park_record: parkRecord,
    summary: outcome.summary,
    cannot_check: cannotCheck !== ""
  });
}
if (import.meta.main)
  main();
export {
  checksPassedRecord,
  findReusableCiRun,
  mirrorNames,
  pickDispatchedRun,
  ref
};
