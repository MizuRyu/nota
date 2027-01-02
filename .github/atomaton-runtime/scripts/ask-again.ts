#!/usr/bin/env bun
// @bun

// src/domain/machinery/bun-isolation.ts
var BUN_ISOLATION_FLAGS = ["--config=/dev/null", "--no-env-file"];
var ISOLATED_BUN = ["bun", ...BUN_ISOLATION_FLAGS].join(" ");

// src/entrypoints/machinery/ask-again.ts
import { spawnSync as spawnSync2 } from "child_process";
import { copyFileSync, existsSync as existsSync2, readFileSync as readFileSync2, rmSync, writeFileSync as writeFileSync2 } from "fs";
import { join as join2 } from "path";
import { parseArgs } from "util";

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
var TOOL_USER = "atomaton-tools";

// src/domain/work/addressee.ts
var resolvedAgainstRoster = Symbol("atomaton.addressee");

// src/domain/work/agent-name.ts
var AGENT_NAME_PATTERN = "[a-z][a-z0-9-]*";
var AGENT_NAME_RE = new RegExp(`^${AGENT_NAME_PATTERN}$`);

// src/domain/work/comment-command.ts
var COMMAND_RE = new RegExp(`^\\/(${AGENT_NAME_PATTERN})(?:\\s+(.*))?$`);
var DISPATCH_RE = new RegExp(`^<!--\\s*atomaton:dispatch\\s*=\\s*(${AGENT_NAME_PATTERN})\\s*-->`);
var FENCED_NAME_RE = new RegExp("^`\\/(" + AGENT_NAME_PATTERN + ")`(.*)$");

// src/domain/work/mention.ts
var LOGIN_PATTERN = "[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}";
var MENTION = new RegExp(`(^|[^\\w@/-])@(${LOGIN_PATTERN})\\b(?!\\/)`, "g");

// src/domain/work/ending-calls.ts
var GLUED_CALL = new RegExp(`(?:(?:[^\\s./\\\\(\\[{"'\`=:]|[^\\s(\\[{=:]["'\`])\\.|[\u3002!?\uFF01\uFF1F])/(${AGENT_NAME_PATTERN})$`);
var NOT_ONE_CALL = "calls more than one thing, or has a call-shaped line no reader would start";

// src/adapters/runner/machinery.ts
function machineryRoot() {
  return process.env[MACHINERY_ROOT_VAR]?.trim() || undefined;
}

// src/domain/record/gh-calls.ts
var LIMIT_BUCKETS = ["core", "graphql", "search", "code_search"];
var GH_CALLS_FILE_ENV = "ATOMATON_GH_CALLS_FILE";
var QUOTA_COLUMNS = [
  ...LIMIT_BUCKETS.map((bucket) => ["github.token", bucket]),
  ["ATOMATON_UPDATE_TOKEN", "core"],
  ["ATOMATON_UPDATE_TOKEN", "graphql"]
];

// src/entrypoints/machinery/lib/agent-env.ts
function cacheEnvEntries(toolCache) {
  return [
    ["XDG_CACHE_HOME", toolCache],
    ["XDG_CONFIG_HOME", `${toolCache}/config`],
    ["XDG_DATA_HOME", `${toolCache}/data`],
    ["BUN_INSTALL_CACHE_DIR", `${toolCache}/bun`],
    ["npm_config_cache", `${toolCache}/npm`],
    ["PIP_CACHE_DIR", `${toolCache}/pip`],
    ["CARGO_HOME", `${toolCache}/cargo`]
  ];
}
function buildAgentEnv(source, paths) {
  const entries = [
    ["HOME", source.HOME ?? ""],
    ["PATH", source.PATH ?? ""],
    ["AGENT", source.AGENT ?? ""],
    [MACHINERY_ROOT_VAR, source[MACHINERY_ROOT_VAR] ?? ""],
    ["ATOMATON_UNTRUSTED_USER", source.ATOMATON_UNTRUSTED_USER ?? ""],
    ["ATOMATON_UNTRUSTED_BUN_CACHE", source.ATOMATON_UNTRUSTED_BUN_CACHE ?? ""],
    ["GITHUB_REPOSITORY", source.GITHUB_REPOSITORY ?? ""],
    ["GITHUB_SERVER_URL", source.GITHUB_SERVER_URL ?? ""],
    ["BRANCH", source.BRANCH ?? ""],
    ["NUMBER", source.NUMBER ?? ""],
    ["NOTIFY", source.NOTIFY ?? ""],
    ["TYPE", source.TYPE ?? ""],
    ["ATOMATON_RELOAD_COUNT", source.ATOMATON_RELOAD_COUNT ?? ""],
    ["ATOMATON_DISPATCHED_BY", source.ATOMATON_DISPATCHED_BY ?? ""],
    ["ATOMATON_ASK_ID", source.ATOMATON_ASK_ID ?? ""],
    ["GITHUB_RUN_ID", source.GITHUB_RUN_ID ?? ""],
    ["ATOMATON_OPS_LOG", source.ATOMATON_OPS_LOG ?? ""],
    [GH_CALLS_FILE_ENV, source[GH_CALLS_FILE_ENV] ?? ""],
    ["ATOMATON_RUN_DIR", paths.runDir],
    ["ATOMATON_RUN_URL", `${source.GITHUB_SERVER_URL ?? ""}/${source.GITHUB_REPOSITORY ?? ""}/actions/runs/${source.GITHUB_RUN_ID ?? ""}`],
    ["MCP_TOOL_TIMEOUT", "3720000"],
    ["CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT", "0"],
    ...cacheEnvEntries(paths.toolCache)
  ];
  for (const name of [
    "OPENAI_BASE_URL",
    "ATOMA_CLAUDE_BIN",
    "ATOMA_CLAUDE_ACP_BIN",
    "ATOMA_ANTIGRAVITY_BIN",
    "ATOMA_ANTIGRAVITY_EFFORT",
    "ATOMA_CODEX_BIN",
    "ATOMA_CODEX_ACP_BIN"
  ]) {
    const value = source[`${name}_IN`];
    if (value !== undefined && value !== "")
      entries.push([name, value]);
  }
  return entries.map(([name, value]) => `${name}=${value}`);
}

// src/entrypoints/machinery/lib/atoma-launch.ts
import { spawn, spawnSync } from "child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync, writeSync } from "fs";
import { join } from "path";

// src/domain/work/session.ts
function parseSession(raw) {
  if (raw === undefined)
    return;
  try {
    return JSON.parse(raw);
  } catch {
    return;
  }
}
function lastAssistantMessage(session) {
  const messages = session?.messages ?? [];
  for (let i = messages.length - 1;i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role === "assistant")
      return message;
  }
  return;
}
function lastTurnText(session, from, previous) {
  const messages = session?.messages ?? [];
  const compacted = messages.length < from;
  if (compacted)
    from = 0;
  const last = lastAssistantMessage(session);
  if (last === undefined || messages.indexOf(last) < from)
    return;
  const content = last.content;
  const calls = last.tool_calls;
  if (Array.isArray(calls) && calls.length > 0)
    return;
  if (typeof content !== "string" || content.trim() === "")
    return;
  return compacted && content === previous ? undefined : content;
}

// src/entrypoints/machinery/lib/atoma-launch.ts
var LAUNCH_HEADROOM_SECS = 180;
var TIMED_OUT = 124;
var STOP_GRACE_SECS = 180;
var STOPPED = 130;
var STOP_WATCH_LOG = "stop-watch.log";
var STOP_POLL_SECS = 1;
var KILL_GRACE_SECS = 10;
function launchCeilingSecs(budgetSecs) {
  return budgetSecs + LAUNCH_HEADROOM_SECS;
}
function agentDefinitionPath(agent, machineryRoot) {
  return process.env.ATOMA_COMPOSED_AGENT_DEF || join(machineryRoot, AGENT_DEFINITIONS_DIR, `${agent}.md`);
}
function sessionMessageCount(path) {
  try {
    return parseSession(readFileSync(path, "utf8"))?.messages?.length ?? 0;
  } catch {
    return 0;
  }
}
function sessionLastReply(path) {
  try {
    const content = lastAssistantMessage(parseSession(readFileSync(path, "utf8")))?.content;
    return typeof content === "string" ? content : undefined;
  } catch {
    return;
  }
}
async function launchAtoma(opts) {
  const boundary = sessionMessageCount(opts.session);
  const previousReply = sessionLastReply(opts.session);
  const argv = [
    "sudo",
    "-n",
    "-u",
    TOOL_USER,
    "env",
    ...opts.envEntries,
    "atoma",
    "run",
    "--agent-def",
    agentDefinitionPath(opts.agent, opts.machineryRoot),
    "--in-session",
    opts.session,
    "--out-session",
    opts.session,
    "--template",
    join(opts.machineryRoot, PROMPT_TEMPLATE),
    "--skills-dir",
    join(opts.machineryRoot, SKILLS_DIR),
    "--max-runtime-secs",
    String(opts.budgetSecs),
    "--stop-file",
    opts.stopFile,
    "--loop-retries",
    "--credentials-file",
    opts.credentialsFile,
    "--tools-file",
    opts.toolsFile
  ];
  const status = await runBounded(argv, {
    ceilingSecs: launchCeilingSecs(opts.budgetSecs),
    killGraceSecs: KILL_GRACE_SECS,
    logsFile: opts.logsFile,
    appendLogs: opts.appendLogs,
    mirror: (chunk) => {
      process.stderr.write(chunk);
    },
    stop: stopProcess,
    stopRequest: {
      file: opts.stopFile,
      watchLog: opts.stopWatchLog,
      graceSecs: STOP_GRACE_SECS,
      pollSecs: STOP_POLL_SECS
    }
  });
  let text = "";
  try {
    text = lastTurnText(parseSession(readFileSync(opts.session, "utf8")), boundary, previousReply) ?? "";
  } catch {}
  writeFileSync(opts.outFile, text);
  return status;
}
async function runBounded(argv, bounds) {
  const logsFd = openSync(bounds.logsFile, bounds.appendLogs ? "a" : "w");
  const outFd = bounds.outFile === undefined ? logsFd : openSync(bounds.outFile, "w");
  try {
    return await watchChild(argv, bounds, outFd, logsFd);
  } finally {
    if (outFd !== logsFd)
      closeSync(outFd);
    closeSync(logsFd);
  }
}
function watchChild(argv, bounds, outFd, logsFd) {
  const child = spawn(argv[0], argv.slice(1), {
    stdio: ["ignore", "pipe", "pipe"],
    detached: true
  });
  const relay = (fd) => (chunk) => {
    writeSync(fd, chunk);
    bounds.mirror(chunk);
  };
  child.stdout?.on("data", relay(outFd));
  child.stderr?.on("data", relay(logsFd));
  return new Promise((resolve) => {
    const timers = [];
    let settled = false;
    let ending;
    let stopSeen = false;
    let relayed = 0;
    let poll;
    let spawnError;
    const note = (line) => {
      const chunk = Buffer.from(`${line}
`);
      writeSync(logsFd, chunk);
      bounds.mirror(chunk);
    };
    const relayWatchLog = () => {
      const path = bounds.stopRequest?.watchLog;
      if (path === undefined || !existsSync(path))
        return;
      const fresh = readFileSync(path).subarray(relayed);
      if (fresh.length === 0)
        return;
      relayed += fresh.length;
      bounds.mirror(fresh);
    };
    const settle = (status) => {
      if (settled)
        return;
      settled = true;
      for (const timer of timers)
        clearTimeout(timer);
      clearInterval(poll);
      relayWatchLog();
      resolve(status);
    };
    child.on("error", (error) => {
      spawnError = error;
      note(`${argv[0]}: ${error.message}`);
      settle(execFailureStatus(spawnError));
    });
    child.on("close", (code, signal) => {
      if (ending !== undefined)
        return settle(ending);
      if (spawnError)
        return settle(execFailureStatus(spawnError));
      if (code === null && signal === "SIGTERM") {
        return settle(143);
      }
      settle(code ?? 1);
    });
    const end = (status, why) => {
      if (ending !== undefined || settled)
        return;
      ending = status;
      why();
      bounds.stop(child, "SIGTERM");
      timers.push(setTimeout(() => {
        bounds.stop(child, "SIGKILL");
        timers.push(setTimeout(() => {
          note("atoma-launch: still running after SIGKILL; ending the step here and leaving it");
          child.stdout?.destroy();
          child.stderr?.destroy();
          child.unref();
          settle(status);
        }, 5000));
      }, bounds.killGraceSecs * 1000));
    };
    timers.push(setTimeout(() => {
      end(stopSeen ? STOPPED : TIMED_OUT, () => note(`atoma-launch: no exit within ${bounds.ceilingSecs}s, the ceiling above its own ` + `budget; stopping it here so the step ends with what it wrote rather than with nothing`));
    }, bounds.ceilingSecs * 1000));
    const stopRequest = bounds.stopRequest;
    if (stopRequest === undefined)
      return;
    const say = (line) => bounds.mirror(Buffer.from(`${line}
`));
    poll = setInterval(() => {
      relayWatchLog();
      if (stopSeen || !existsSync(stopRequest.file))
        return;
      stopSeen = true;
      say(`atoma-launch: stop request received; waiting up to ${stopRequest.graceSecs}s for atoma to end`);
      timers.push(setTimeout(() => {
        end(STOPPED, () => say("atoma-launch: atoma did not end after the stop request; stopping it here"));
      }, stopRequest.graceSecs * 1000));
    }, stopRequest.pollSecs * 1000);
  });
}
function execFailureStatus(error) {
  if (error.code === "ENOENT")
    return 127;
  if (error.code === "EACCES")
    return 126;
  return 1;
}
function stopProcess(child, signal) {
  if (child.pid === undefined)
    return;
  try {
    process.kill(-child.pid, signal);
  } catch {}
  spawnSync("sudo", ["-n", "-u", TOOL_USER, "kill", "-s", signal, "--", `-${child.pid}`], {
    stdio: "ignore"
  });
}

// src/entrypoints/machinery/lib/flags.ts
function requireFlags(script, names, values, options = {}) {
  for (const name of names) {
    const value = values[name];
    if (options.emptyCountsAsMissing ? value : value !== undefined)
      continue;
    console.error(`${script}: --${name} is required`);
    process.exit(2);
  }
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/ask-again.ts
var ref = defineScript(import.meta.url);
function beside(firstFile, again) {
  const first = (existsSync2(firstFile) ? readFileSync2(firstFile, "utf8") : "").replace(/\s+$/, "");
  return first.length > 0 ? `${first}

${again}` : again;
}
function sibling(script, args) {
  const run = spawnSync2("bun", [...BUN_ISOLATION_FLAGS, "run", join2(import.meta.dir, script), ...args], { stdio: "inherit" });
  if (run.status !== 0) {
    throw new Error(`ask-again: ${script} exited ${run.status}`);
  }
}
async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      "run-dir": { type: "string" },
      "tool-cache": { type: "string" },
      "tools-file": { type: "string" },
      "credentials-file": { type: "string" },
      "stop-file": { type: "string" },
      reask: { type: "string" },
      "budget-secs": { type: "string" },
      "exit-code": { type: "string" }
    }
  });
  requireFlags("ask-again", ["run-dir", "tool-cache", "tools-file", "credentials-file", "stop-file", "reask", "budget-secs", "exit-code"], values);
  const runDir = values["run-dir"];
  const session = join2(runDir, "session.json");
  const sessionBefore = join2(runDir, "session_before_reask.json");
  const output = join2(runDir, "atomaton_output.txt");
  const outputAgain = join2(runDir, "atomaton_output_again.txt");
  const problemFile = join2(runDir, "ending-problem.txt");
  const routeFile = join2(runDir, "ending-route.txt");
  const peopleFile = join2(runDir, "callees.json");
  const stopFile = values["stop-file"];
  const root = machineryRoot() ?? ".";
  const reask = values.reask;
  const checkArgs = ["--output-file", output, "--def-dir", join2(root, AGENT_DEFINITIONS_DIR), "--problem-file", problemFile, "--people-file", peopleFile];
  const agent = process.env.AGENT ?? "";
  if (agent === "") {
    console.error("ask-again: AGENT is empty; the second turn would have no agent definition to run");
    process.exit(2);
  }
  let exitCode = values["exit-code"];
  let endingInvalid = false;
  const secondExit = await launchAtoma({
    agent,
    machineryRoot: root,
    toolsFile: values["tools-file"],
    credentialsFile: values["credentials-file"],
    stopFile,
    stopWatchLog: join2(runDir, STOP_WATCH_LOG),
    session,
    logsFile: join2(runDir, "atomaton_logs.txt"),
    appendLogs: true,
    envEntries: buildAgentEnv(process.env, {
      toolCache: values["tool-cache"],
      runDir
    }),
    outFile: outputAgain,
    budgetSecs: Number(values["budget-secs"])
  });
  if (secondExit === 0 && existsSync2(outputAgain) && readFileSync2(outputAgain, "utf8").length > 0) {
    const again = readFileSync2(outputAgain, "utf8");
    writeFileSync2(output, again);
    rmSync(outputAgain, { force: true });
    exitCode = "0";
    sibling("check-ending.ts", checkArgs);
    if (readFileSync2(problemFile, "utf8").length > 0) {
      console.error(`::warning::the closing message still ${NOT_ONE_CALL}; nothing it calls will be started`);
      endingInvalid = true;
      writeFileSync2(routeFile, "asked-again-still-invalid");
    }
  } else if (existsSync2(stopFile)) {
    exitCode = secondExit === STOPPED ? String(STOPPED) : "2";
    const stopped = existsSync2(outputAgain) ? readFileSync2(outputAgain, "utf8") : "";
    if (stopped.length > 0)
      writeFileSync2(output, beside(output, stopped));
    rmSync(outputAgain, { force: true });
  } else {
    copyFileSync(sessionBefore, session);
    if (reask === "ending") {
      endingInvalid = true;
      writeFileSync2(routeFile, "asked-again-failed");
    }
    rmSync(outputAgain, { force: true });
  }
  console.error(`ask-again: exit_code=${exitCode} ending_invalid=${endingInvalid}`);
  process.stdout.write(`exit_code=${exitCode}
ending_invalid=${endingInvalid}
`);
}
if (import.meta.main)
  await main();
export {
  ref
};
