#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/write-tools-file.ts
import { mkdirSync, writeFileSync } from "fs";
import { dirname as dirname2 } from "path";
import { parseArgs } from "util";

// src/adapters/runner/config.ts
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
var MACHINERY_ROOT_VAR = "ATOMATON_MACHINERY_ROOT";
var BUILT_FROM = [
  [USER_ROOT, "content"],
  [SCRIPTS_DIR, "entrypoints/machinery"],
  [LOCAL_SCRIPTS_DIR, "entrypoints/local"],
  [TOOLS_DIR, "entrypoints/tools"],
  [DEFAULTS_FILE, "entrypoints/defaults.yaml"]
];
function sourceOf(deployed) {
  const found = BUILT_FROM.find(([target]) => target === deployed);
  if (!found)
    throw new Error(`machinery-layout: nothing builds ${deployed}`);
  return found[1];
}

// src/domain/delivery/declared-secrets.ts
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
  "CODEX_AUTH_JSON",
  "GH_TOKEN"
];
var AGENT_ENV_NAMES = [
  "HOME",
  "PATH",
  "AGENT",
  "ATOMATON_UNTRUSTED_USER",
  "ATOMATON_UNTRUSTED_BUN_CACHE",
  MACHINERY_ROOT_VAR,
  "GITHUB_REPOSITORY",
  "GITHUB_SERVER_URL",
  "BRANCH",
  "NUMBER",
  "NOTIFY",
  "TYPE",
  "ATOMATON_RELOAD_COUNT",
  "ATOMATON_OPS_LOG",
  "ATOMATON_GH_CALLS_FILE",
  "ATOMATON_RUN_DIR",
  "ATOMATON_RUN_URL",
  "ATOMATON_DISPATCHED_BY",
  "ATOMATON_ASK_ID",
  "GITHUB_RUN_ID",
  "MCP_TOOL_TIMEOUT",
  "CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "BUN_INSTALL_CACHE_DIR",
  "npm_config_cache",
  "PIP_CACHE_DIR",
  "CARGO_HOME",
  "OPENAI_BASE_URL",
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
  "ATOMA_PROVIDER",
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

// src/domain/delivery/wave-plan.ts
var WAVE_SLOTS = [1, 2, 3, 4, 5];
var WAVE_LIMIT = WAVE_SLOTS.length;
var DEFAULT_CHECK_TIMEOUT_MINUTES = 30;
var DEFAULT_DEPLOY_TIMEOUT_MINUTES = 60;
var WAVE_QUEUE_MINUTES = 15;
var DEFAULT_CHECK_WAIT_MINUTES = DEFAULT_CHECK_TIMEOUT_MINUTES + WAVE_QUEUE_MINUTES;

// src/domain/delivery/declared-jobs.ts
var DECLARED_JOB_KEYS = [
  "name",
  "runs_on",
  "commands",
  "secrets",
  "wave",
  "timeout_minutes"
];

// src/domain/delivery/environment-extras.ts
function readStrings(raw) {
  if (raw === undefined || raw === null)
    return [];
  if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string" || item.trim() === ""))
    return null;
  return raw.map((item) => item.trim());
}
function resolveExtrasNames(raw, where, problems) {
  if (raw === undefined || raw === null)
    return [];
  const names = readStrings(raw);
  if (names === null) {
    problems.push(`${where}: \`extras\` must be an array of extras names.`);
    return null;
  }
  return [...new Set(names)];
}

// src/domain/delivery/check-jobs.ts
var CHECKS = {
  where: "checks.jobs",
  secrets: CHECK_JOB_RESERVED,
  defaultTimeoutMinutes: DEFAULT_CHECK_TIMEOUT_MINUTES,
  waitedFor: true,
  extra: {
    keys: ["extras"],
    read: (entry, where, problems) => {
      const extras = resolveExtrasNames(entry.extras, where, problems);
      return extras === null ? null : { extras };
    }
  }
};
var NO_CHECKS = "This check verified nothing: `checks.jobs` in .github/atomaton/config.yaml is empty, " + "so a pull request satisfying it has not been tested. Add the commands that check this project, " + "or point `checks.your_workflow` at a workflow of your own.";

// src/domain/work/label-names.ts
var DEFAULT_LABELS = {
  in_progress: "atomaton/in-progress",
  waiting_for_person: "atomaton/waiting-for-person",
  waiting_for_retry: "atomaton/waiting-for-retry",
  sub_issue: "atomaton/sub-issue",
  launched: "atomaton/launched"
};

// src/domain/work/agent-name.ts
var AGENT_NAME_PATTERN = "[a-z][a-z0-9-]*";
var AGENT_NAME_RE = new RegExp(`^${AGENT_NAME_PATTERN}$`);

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
function readPatterns(raw, key, required, where, problems) {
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
      const tags = keys.tags ? readPatterns(entry.tags, "tags", true, where, problems) : [];
      const branches = keys.branches ? readPatterns(entry.branches, "branches", false, where, problems) : [];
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

// src/domain/delivery/declared-config.ts
var NEW_RELEASE_MODES = ["issue", "pr"];
var NEW_RELEASE_SCOPES = ["all", "marked"];
var MERGE_POLICIES = ["auto", "manual"];
var PATROL_MODES = ["on", "off"];
var CHAIN_LABELS = Object.keys(DEFAULT_LABELS);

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
var ISSUE_CLOSED_WORKFLOW = dispatchableWorkflow("atomaton-sub-issue-closed.yml");
var MERGE_QUEUE_WORKFLOW = dispatchableWorkflow("atomaton-merge-queue.yml");
var UPDATE_WORKFLOW = dispatchableWorkflow("atomaton-update.yml");

// src/domain/delivery/deliverable-integrity.ts
var REQUIRED_AGENT_KEYS = [
  { key: "on_config_finding" },
  { key: "on_agent_issue", also: AGENT_ISSUE_OFF }
];
var CONFIG_SCHEMA = {
  children: {
    base_branch: null,
    environment: { children: { system_commands: null, setup_commands: null, extras: null, max_reloads: null } },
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
        labels: { children: Object.fromEntries(CHAIN_LABELS.map((name) => [name, null])), anyName: null }
      }
    },
    patrol: { children: { mode: null } },
    api_quota: { children: { defer_below: null } },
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
var RETIRED_CONFIG_KEYS = ["chain.after_runs_without_change"];
function publishedSchema() {
  const schema = structuredClone(CONFIG_SCHEMA);
  for (const path of RETIRED_CONFIG_KEYS) {
    const names = path.split(".");
    const leaf = names.pop();
    let section = schema;
    for (const name of names)
      section = section.children[name];
    section.children[leaf] = null;
  }
  return schema;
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
    schema: publishedSchema(),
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

// src/adapters/runner/config.ts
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

// src/domain/machinery/tools-file.ts
import { isAbsolute as isAbsolute2, join as join3, resolve as resolve2 } from "path";

// src/shared/tool-output.ts
var TOOL_OUTPUT_BUDGET = 8000;
var TOOL_OUTPUT_BACKSTOP = TOOL_OUTPUT_BUDGET * 2;
var PER_ITEM_BUDGET = Math.floor(TOOL_OUTPUT_BUDGET / 5);

// src/domain/machinery/shipped-servers.ts
import { readFileSync as readFileSync2 } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
function defaultPath() {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", ...sourceOf(DEFAULTS_FILE).split("/"));
}
var cached;
function toolDefaults(path = defaultPath()) {
  if (cached)
    return cached;
  const parsed = Bun.YAML.parse(readFileSync2(path, "utf8"));
  cached = { watch: parsed.tools?.watch ?? {}, servers: parsed.tools?.servers ?? {} };
  return cached;
}

// src/domain/machinery/untrusted-servers.ts
import { isAbsolute, join as join2, resolve } from "path";
var RUN_AS_UNTRUSTED = "run_as_untrusted.sh";
var SHIPPED_UNTRUSTED = new Set(["shell"]);
function isUntrustedServer(name, shippedNames) {
  return SHIPPED_UNTRUSTED.has(name) || !shippedNames.has(name);
}
function asUntrustedServer(server, toolsDir) {
  if (typeof server.command !== "string")
    return server;
  const args = Array.isArray(server.args) ? server.args : [];
  return {
    ...server,
    command: "bash",
    args: [wrapperPath(toolsDir), server.command, ...args]
  };
}
function wrapperPath(toolsDir) {
  const from = isAbsolute(toolsDir) ? toolsDir : resolve(toolsDir);
  return join2(from, RUN_AS_UNTRUSTED).split("\\").join("/");
}

// src/domain/machinery/tools-file.ts
function toolsFileFrom(tools, hookBase, defaultsPath) {
  const out = {};
  const defaults = toolDefaults(defaultsPath);
  const watch = mergedWatch(tools?.watch, defaults);
  if (Object.keys(watch).length > 0)
    out.hooks = absoluteHooks(watch, hookBase);
  const shippedNames = new Set(Object.keys(defaults.servers));
  for (const [name, server] of Object.entries(mergedServers(tools?.servers, defaults))) {
    const { settings: _delivery, ...forTheCore } = server;
    if (isRecord2(forTheCore.hooks))
      forTheCore.hooks = absoluteHooks(forTheCore.hooks, hookBase);
    if (Object.hasOwn(defaults.servers, name) && forTheCore.max_output_chars === undefined) {
      forTheCore.max_output_chars = TOOL_OUTPUT_BACKSTOP;
    }
    out[name] = isUntrustedServer(name, shippedNames) ? asUntrustedServer(forTheCore, hookBase) : forTheCore;
  }
  return out;
}
function mergedServers(configured, defaults) {
  const out = {};
  for (const [name, server] of Object.entries(defaults.servers)) {
    const { description: _ours, ...rest } = server;
    out[name] = { ...rest };
  }
  for (const [name, server] of Object.entries(configured ?? {})) {
    out[name] = { ...out[name] ?? {}, ...server };
  }
  return out;
}
function mergedWatch(configured, defaults) {
  const out = {};
  for (const [key, scripts] of Object.entries(defaults.watch))
    out[key] = [...scripts];
  for (const [key, added] of Object.entries(configured ?? {})) {
    const theirs = Array.isArray(added) ? added : [added];
    out[key] = [...out[key] ?? [], ...theirs];
  }
  return out;
}
var HOOK_SCRIPT_KEYS = ["before_tool", "after_tool", "before_compaction"];
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function absoluteHooks(hooks, base) {
  const out = { ...hooks };
  for (const key of HOOK_SCRIPT_KEYS) {
    const declared = out[key];
    if (Array.isArray(declared)) {
      out[key] = declared.map((script) => absolutePath(script, base));
    } else if (typeof declared === "string") {
      out[key] = absolutePath(declared, base);
    }
  }
  return out;
}
function absolutePath(script, base) {
  if (typeof script !== "string" || script.length === 0)
    return script;
  if (isAbsolute2(script))
    return script;
  const from = isAbsolute2(base) ? base : resolve2(base);
  return join3(from, script).split("\\").join("/");
}
function reservedServerNames(tools) {
  return Object.keys(tools?.servers ?? {}).filter((name) => name === "hooks");
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath as fileURLToPath2 } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath2(importMetaUrl))}` };
}

// src/entrypoints/machinery/write-tools-file.ts
var ref = defineScript(import.meta.url);
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      config: { type: "string" },
      out: { type: "string" },
      "hook-base": { type: "string" },
      defaults: { type: "string" }
    }
  });
  if (!values.config || !values.out || !values["hook-base"] || !values.defaults) {
    console.error("usage: write-tools-file.ts --config config.yaml --defaults defaults.yaml --out tools.yaml --hook-base DIR");
    process.exit(2);
  }
  const config = readConfigFile(values.config);
  if (config.status === "missing") {
    console.error(`::error::${values.config} is missing: every agent's tool servers come from \`tools.servers\` in it, so the run would start with no tools.`);
    process.exit(1);
  }
  if (config.status === "broken") {
    console.error(`::error::${values.config} is not valid YAML, so the tool servers could not be read: ${config.reason}`);
    process.exit(1);
  }
  const tools = config.config?.tools;
  const collisions = reservedServerNames(tools);
  if (collisions.length > 0) {
    console.error(`::error::${values.config}: \`tools.servers\` may not be named ${collisions.join(", ")} \u2014 ` + "`hooks` is the core's reserved key for the hooks that apply to every server, so a server " + "by that name would silently become one.");
    process.exit(1);
  }
  const file = toolsFileFrom(tools, values["hook-base"], values.defaults);
  mkdirSync(dirname2(values.out), { recursive: true });
  writeFileSync(values.out, `# Generated from ${values.config} for this run. Not a file to edit or keep.
` + Bun.YAML.stringify(file, null, 2).replace(/[ \t]+$/gm, ""));
  console.error(`write-tools-file: ${Object.keys(file).length} entries -> ${values.out}`);
}
if (import.meta.main)
  main();
export {
  ref
};
