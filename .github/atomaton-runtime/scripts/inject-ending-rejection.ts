#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/inject-ending-rejection.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "fs";
import { parseArgs } from "util";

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
function rejectionMessage(problem) {
  return `Your closing message was not posted, and nothing it named was started or notified.

Your closing message ${problem}. A closing message calls at most one thing. Every call in the text counts, wherever it stands: a \`@login\` inside a sentence, a line inside a quotation or a code block, and a bullet such as "- \`/name\` ..." are all read, so write a name you do not mean to call without the \`@\` or the leading slash.

- one agent, as a line holding nothing but \`/name\`, taken from the colleagues named in your instructions, with the request on the lines after it;
- or one person, as a single \`@login\` mention of somebody who is a collaborator or has taken part in this thread;
- or nobody, in which case the machinery tells the person this work belongs to.

Write the closing message again, whole: it is the comment that will be posted. End it by calling one thing, or none. If it still does not make one clear call, the comment is posted with its calls left as text, none of them made, and the machinery notifies the person itself.`;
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
var LOCAL_SCRIPTS_DIR = `${RUNTIME_ROOT}/local-scripts`;
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/script-ref.ts
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/lib/session-append.ts
import { existsSync, readFileSync, writeFileSync } from "fs";
function appendSessionMessage(script, path, decide) {
  if (!existsSync(path)) {
    console.error(`${script}: ${path} does not exist; nothing to do`);
    return;
  }
  const session = JSON.parse(readFileSync(path, "utf8"));
  const append = decide(session);
  if (append === undefined)
    return;
  session.messages = [...session.messages ?? [], { role: "user", content: append.content }];
  const serialized = JSON.stringify(session, null, 2);
  writeFileSync(path, serialized);
  const readBack = readFileSync(path, "utf8");
  if (readBack !== serialized) {
    throw new Error(`${script}: ${path} does not hold the message just appended (wrote ${serialized.length} bytes, read back ${readBack.length})`);
  }
  console.error(`${script}: ${append.done}`);
}

// src/entrypoints/machinery/inject-ending-rejection.ts
var ref = defineScript(import.meta.url);
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { session: { type: "string" }, "problem-file": { type: "string" } }
  });
  const path = values.session;
  const problemFile = values["problem-file"];
  if (!path || !problemFile) {
    console.error("usage: inject-ending-rejection.ts --session PATH --problem-file FILE");
    process.exit(2);
  }
  const problem = existsSync2(problemFile) ? readFileSync2(problemFile, "utf8").trim() : "";
  if (!problem) {
    console.error("inject-ending-rejection: no problem to report; nothing to do");
    return;
  }
  appendSessionMessage("inject-ending-rejection", path, () => ({
    content: rejectionMessage(problem),
    done: `appended the rejection to ${path}`
  }));
}
if (import.meta.main)
  main();
export {
  ref
};
