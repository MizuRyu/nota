#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/inject-dispatcher-notice.ts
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

// src/entrypoints/machinery/inject-dispatcher-notice.ts
var ref = defineScript(import.meta.url);
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { session: { type: "string" }, agent: { type: "string" }, "dispatched-by": { type: "string" } }
  });
  const path = values.session;
  if (!path) {
    console.error("usage: inject-dispatcher-notice.ts --session <path> --dispatched-by <agent>");
    process.exit(2);
  }
  const dispatchedBy = (values["dispatched-by"] ?? "").trim();
  if (!dispatchedBy) {
    console.error("inject-dispatcher-notice: no dispatcher; nothing to do");
    return;
  }
  if (dispatchedBy === (values.agent ?? "").trim()) {
    console.error("inject-dispatcher-notice: dispatcher is this agent itself; nothing to do");
    return;
  }
  appendSessionMessage("inject-dispatcher-notice", path, () => ({
    content: `This run was started by the \`${dispatchedBy}\` agent, which is waiting on your result. ` + `When you finish, report back to it: end your response with a line holding nothing but ` + `\`/${dispatchedBy}\`, followed by what you concluded and what it should do next. ` + `Do not end with a plain comment and no such line -- the agent that started you would ` + `never be told the work is done.`,
    done: `appended notice to ${path} (dispatched by ${dispatchedBy})`
  }));
}
if (import.meta.main)
  main();
export {
  ref
};
