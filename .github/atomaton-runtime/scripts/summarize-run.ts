#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/summarize-run.ts
import { existsSync, readFileSync as readFileSync2 } from "fs";
import { join } from "path";
import { parseArgs } from "util";

// src/entrypoints/machinery/lib/agent-env.ts
import { readFileSync } from "fs";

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

// src/domain/record/gh-calls.ts
var LIMIT_BUCKETS = ["core", "graphql", "search", "code_search"];
var QUOTA_COLUMNS = [
  ...LIMIT_BUCKETS.map((bucket) => ["github.token", bucket]),
  ["ATOMATON_UPDATE_TOKEN", "core"],
  ["ATOMATON_UPDATE_TOKEN", "graphql"]
];

// src/entrypoints/machinery/lib/agent-env.ts
function changedSoFar(opsLogPath) {
  if (!opsLogPath)
    return false;
  let content;
  try {
    content = readFileSync(opsLogPath, "utf8");
  } catch {
    return false;
  }
  return content.split(`
`).some((line) => /"op":"(commit_and_push|create_pr|merge_pr)"/.test(line) || /"op":"merge_base_into_branch".*"status":"merged"/.test(line));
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

// src/entrypoints/machinery/summarize-run.ts
var ref = defineScript(import.meta.url);
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      "run-dir": { type: "string" },
      "ending-invalid": { type: "string" }
    }
  });
  const runDir = values["run-dir"];
  if (!runDir) {
    console.error("summarize-run: --run-dir is required");
    process.exit(2);
  }
  if (!stepOutputPath()) {
    console.error("summarize-run: GITHUB_OUTPUT is not set; there is nowhere to write the run's outputs");
    process.exit(2);
  }
  const endingInvalid = values["ending-invalid"] === "true";
  const outputFile = join(runDir, "atomaton_output.txt");
  const result = existsSync(outputFile) ? readFileSync2(outputFile, "utf8") : "";
  writeStepOutput({ result: { multiline: result } });
  writeStepOutput({ ending_invalid: endingInvalid });
  writeStepOutput({ changed: changedSoFar(join(runDir, "atomaton_ops.log")) });
}
if (import.meta.main)
  main();
export {
  ref
};
