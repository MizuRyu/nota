#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/read-run-ending.ts
import { existsSync, readFileSync } from "fs";
import { parseArgs } from "util";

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

// src/domain/record/closing-report.ts
function textOf(content) {
  if (typeof content === "string")
    return content;
  if (!Array.isArray(content))
    return "";
  return content.map((block) => block.type === "text" ? block.text : "").join("");
}
function leftClosingReport(session) {
  const last = lastAssistantMessage(session);
  return last === undefined ? false : textOf(last.content).trim() !== "";
}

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

// src/domain/work/run-record.ts
function endedBecauseFromSession(session) {
  const runs = session?.atoma_runs;
  if (!Array.isArray(runs) || runs.length === 0)
    return;
  const last = runs[runs.length - 1];
  return typeof last?.ended_because === "string" && last.ended_because !== "" ? last.ended_because : undefined;
}
var FAILURE_KINDS = ["transient", "quota", "auth", "request", "provider"];
function asFailureKind(word) {
  return FAILURE_KINDS.find((kind) => kind === word);
}
function failureKindFromSession(session, runsBefore) {
  const runs = session?.atoma_runs;
  if (!Array.isArray(runs) || runs.length <= runsBefore)
    return;
  const last = runs[runs.length - 1];
  return last?.ended_because === "failed" ? asFailureKind(last.inference_failure?.kind) : undefined;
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
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/atoma-launch.ts
var STOPPED = 130;

// src/entrypoints/machinery/lib/post-result/ending.ts
function reachedLimit(endedBecause) {
  return endedBecause === "runtime" || endedBecause === "iterations" || endedBecause === "loop" || endedBecause === "context_limit";
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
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

// src/entrypoints/machinery/read-run-ending.ts
var ref = defineScript(import.meta.url);
var SOFT_STOP = "2";
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      session: { type: "string" },
      "exit-code": { type: "string" },
      "stop-file": { type: "string" },
      "runs-before": { type: "string" }
    }
  });
  const exitCode = values["exit-code"] ?? "";
  if (exitCode === String(STOPPED)) {
    writeStepOutput({ ended_because: "stopped", reported: false, limit_reached: false });
    console.error(`read-run-ending: ended_because=stopped (exit ${exitCode})`);
    return;
  }
  const sessionPath = values.session ?? "";
  const session = parseSession(existsSync(sessionPath) ? readFileSync(sessionPath, "utf8") : undefined);
  const recorded = endedBecauseFromSession(session);
  const reported = leftClosingReport(session);
  if (exitCode !== "0" && exitCode !== SOFT_STOP) {
    const runsBefore = values["runs-before"] ?? "";
    const kind = /^\d+$/.test(runsBefore) ? failureKindFromSession(session, Number(runsBefore)) : undefined;
    if (kind !== undefined)
      writeStepOutput({ failure_kind: kind });
    console.error(`read-run-ending: exit ${exitCode || "(none)"}, failure_kind=${kind ?? "(not recorded)"}`);
    return;
  }
  let ending;
  if (recorded !== undefined) {
    ending = recorded;
  } else if (exitCode === SOFT_STOP) {
    const stopFile = values["stop-file"] ?? "";
    ending = stopFile !== "" && existsSync(stopFile) ? "stopped" : "runtime";
    console.error(`read-run-ending: no record in the session; guessing "${ending}" from the stop file`);
  } else {
    ending = exitCode === "0" ? "completed" : "failed";
    console.error(`read-run-ending: no record in the session; taking "${ending}" from exit ${exitCode || "(none)"}`);
  }
  const limit = reachedLimit(ending);
  writeStepOutput({ ended_because: ending, reported, limit_reached: limit });
  console.error(`read-run-ending: ended_because=${ending} reported=${reported} limit_reached=${limit}`);
}
if (import.meta.main)
  main();
export {
  ref
};
