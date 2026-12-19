#!/usr/bin/env bun
// @bun

// src/domain/delivery/wave-plan.ts
var WAVE_SLOTS = [1, 2, 3, 4, 5];
var WAVE_LIMIT = WAVE_SLOTS.length;
var DEFAULT_CHECK_TIMEOUT_MINUTES = 30;
var DEFAULT_DEPLOY_TIMEOUT_MINUTES = 60;
var WAVE_QUEUE_MINUTES = 15;
var DEFAULT_CHECK_WAIT_MINUTES = DEFAULT_CHECK_TIMEOUT_MINUTES + WAVE_QUEUE_MINUTES;
var DEFAULT_DEPLOY_WAIT_MINUTES = DEFAULT_DEPLOY_TIMEOUT_MINUTES + WAVE_QUEUE_MINUTES;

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

// src/entrypoints/machinery/check-verdict.ts
var FINE = new Set(["success", "skipped"]);
var ref = defineScript(import.meta.url);
var KINDS = ["PLAIN", "SECRET"];
function verdict(env) {
  const lines = [];
  const out = (text) => void lines.push({ stream: "out", text });
  const err = (text) => void lines.push({ stream: "err", text });
  const read = (name) => env[name] ?? "";
  const planResult = read("PLAN_RESULT");
  const toolsResult = read("TOOLS_RESULT");
  const planDegraded = read("PLAN_DEGRADED");
  const toolsDegraded = read("TOOLS_DEGRADED");
  out(`reading the list of checks:      ${planResult}`);
  out(`Atomaton's own tool check:        ${toolsResult}`);
  out(`degraded plans:       ${planDegraded === "" ? "0" : `1 (${planDegraded})`}`);
  out(`degraded tool checks: ${toolsDegraded === "" ? "0" : `1 (${toolsDegraded})`}`);
  let failed = false;
  for (const result of [planResult, toolsResult]) {
    if (FINE.has(result))
      continue;
    err(`::error::a check job reported '${result}'`);
    failed = true;
  }
  for (const slot of WAVE_SLOTS) {
    for (const kind of KINDS) {
      const planned = read(`W${slot}_${kind}_PLANNED`);
      const result = read(`W${slot}_${kind}_RESULT`);
      out(`wave ${slot} (${kind}): planned: ${planned}, reported: ${result}`);
      if (planned !== "true") {
        if (FINE.has(result))
          continue;
        err(`::error::wave ${slot} (${kind}) had nothing to run and reported '${result}'`);
        failed = true;
        continue;
      }
      if (result !== "success") {
        err(`::error::wave ${slot} (${kind}) had checks to run and reported '${result}'`);
        failed = true;
      }
    }
  }
  return { status: failed ? 1 : 0, lines };
}
if (import.meta.main) {
  const { status, lines } = verdict(process.env);
  for (const line of lines) {
    if (line.stream === "out")
      console.log(line.text);
    else
      console.error(line.text);
  }
  process.exit(status);
}
export {
  ref,
  verdict
};
