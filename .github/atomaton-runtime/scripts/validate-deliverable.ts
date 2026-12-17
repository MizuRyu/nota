#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/validate-deliverable.ts
import { existsSync as existsSync3, mkdtempSync as mkdtempSync2, readFileSync as readFileSync5, writeFileSync } from "fs";
import { tmpdir as tmpdir2 } from "os";
import { join as join5 } from "path";
import { parseArgs } from "util";

// src/adapters/runner/config.ts
import { readFileSync } from "fs";

// src/domain/delivery/path-patterns.ts
var NEGATION = "!";
function pathPatternNegates(pattern) {
  return pattern.startsWith(NEGATION);
}
function pathPatternTarget(pattern) {
  return pathPatternNegates(pattern) ? pattern.slice(NEGATION.length) : pattern;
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
var BUILT_FROM = [
  [USER_ROOT, "content"],
  [SCRIPTS_DIR, "entrypoints/machinery"],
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

// src/domain/delivery/declared-config.ts
var NEW_RELEASE_MODES = ["issue", "pr"];
var NEW_RELEASE_SCOPES = ["all", "marked"];
var MERGE_POLICIES = ["auto", "manual"];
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

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync as existsSync2, mkdtempSync, readFileSync as readFileSync3, readdirSync as readdirSync2, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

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

// src/domain/machinery/generated-file-hint.ts
var EDITABLE_SOURCE = "`tools.servers` in .github/atomaton/config.yaml";
function withEditableSource(problem) {
  if (problem.includes("tools.yaml")) {
    return `${problem} \u2014 that file is generated from ${EDITABLE_SOURCE} and is rewritten on ` + "every build, so an edit to it is lost. Change the config.";
  }
  if (problem.startsWith("Hook script not found")) {
    return `${problem} \u2014 hook paths are resolved against .github/atomaton/tools/, and are ` + `declared in ${EDITABLE_SOURCE} (per server) or \`tools.watch\` (file-wide).`;
  }
  return problem;
}

// src/domain/machinery/tools-file.ts
import { isAbsolute as isAbsolute2, join as join4, resolve as resolve2 } from "path";

// src/shared/tool-output.ts
var TOOL_OUTPUT_BUDGET = 8000;
var TOOL_OUTPUT_BACKSTOP = TOOL_OUTPUT_BUDGET * 2;
var PER_ITEM_BUDGET = Math.floor(TOOL_OUTPUT_BUDGET / 5);

// src/domain/machinery/shipped-servers.ts
import { readFileSync as readFileSync4 } from "fs";
import { dirname, join as join2 } from "path";
import { fileURLToPath } from "url";
function defaultPath() {
  return join2(dirname(fileURLToPath(import.meta.url)), "..", "..", ...sourceOf(DEFAULTS_FILE).split("/"));
}
var cached;
function toolDefaults(path = defaultPath()) {
  if (cached)
    return cached;
  const parsed = Bun.YAML.parse(readFileSync4(path, "utf8"));
  cached = { watch: parsed.tools?.watch ?? {}, servers: parsed.tools?.servers ?? {} };
  return cached;
}

// src/domain/machinery/untrusted-servers.ts
import { isAbsolute, join as join3, resolve } from "path";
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
  return join3(from, RUN_AS_UNTRUSTED).split("\\").join("/");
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
    if (isRecord6(forTheCore.hooks))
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
function isRecord6(value) {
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
  return join4(from, script).split("\\").join("/");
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

// src/entrypoints/machinery/validate-deliverable.ts
var ref = defineScript(import.meta.url);

class CannotCheck extends Error {
}
function validatorProblems(output) {
  return output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith("\u2717")).map((line) => line.replace(/^\u2717\s*/, ""));
}
function validateAgentDefinition(atoma, agentDef, toolsFile, label, extraArgs = []) {
  const proc = Bun.spawnSync({
    cmd: [atoma, "validate", "--agent-def", agentDef, "--tools-file", toolsFile, ...extraArgs],
    stdout: "pipe",
    stderr: "pipe"
  });
  const stdout = proc.stdout ? proc.stdout.toString("utf8") : "";
  const stderr = proc.stderr ? proc.stderr.toString("utf8") : "";
  if (proc.exitCode === null) {
    throw new CannotCheck(`could not run \`${atoma} validate\`: ${stderr.trim() || "no output"}`);
  }
  if (proc.exitCode === 0)
    return [];
  const found = validatorProblems(`${stdout}
${stderr}`);
  if (found.length > 0)
    return found.map((problem) => `${label}: ${withEditableSource(problem)}`);
  return [`${label}: \`atoma validate\` failed without saying why: ${stderr.trim() || stdout.trim() || "no output"}`];
}
function writeToolsFileFor(root) {
  const atomaDir = join5(root, ".github", "atomaton");
  const runtime = join5(root, ".github", "atomaton-runtime");
  const runtimeTools = join5(runtime, "tools");
  const config = readConfigFile(join5(atomaDir, "config.yaml"));
  if (config.status !== "read") {
    throw new Error(config.status === "missing" ? `${config.path} is missing` : `${config.path} is not valid YAML: ${config.reason}`);
  }
  const tools = config.config.tools;
  const collisions = reservedServerNames(tools);
  if (collisions.length > 0) {
    throw new Error(`\`tools.servers\` may not be named ${collisions.join(", ")} \u2014 reserved by the core`);
  }
  const out = join5(mkdtempSync2(join5(tmpdir2(), "atomaton-validate-")), "tools.yaml");
  writeFileSync(out, Bun.YAML.stringify(toolsFileFrom(tools, runtimeTools, join5(runtime, "defaults.yaml")), null, 2));
  return out;
}
var MANIFEST = [".github", "atomaton-release.json"];
var DEPLOYED_MANIFEST = MANIFEST.join("/");
var DECLARATION_IN_RELEASE = ".github/atomaton-runtime/config-declaration.json";
function versionOf(path, what) {
  if (!existsSync3(path))
    return { why: `${path} is missing, so ${what} which release it is` };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync5(path, "utf8"));
  } catch (error) {
    return { why: `${path} could not be parsed: ${error.message}` };
  }
  const version = typeof parsed === "object" && parsed !== null ? parsed.version : undefined;
  if (typeof version !== "string" || version.trim() === "")
    return { why: `${path} carries no release version` };
  return { version: version.trim() };
}
function treeVersion(root) {
  return versionOf(join5(root, ...MANIFEST), "the tree cannot say");
}
function deployedVersion() {
  return versionOf(DEPLOYED_MANIFEST, "this script cannot say");
}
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
function releaseDeclaration(tag) {
  const release = releaseFiles(tag);
  if ("why" in release)
    return { why: release.why };
  return declarationFromRelease(tag, release.files);
}
function declarationFor(root, deployed, fetch = releaseDeclaration) {
  const claimed = treeVersion(root);
  if ("why" in claimed)
    return claimed;
  if (claimed.version === deployed)
    return { declaration: DEPLOYED_CONFIG_DECLARATION };
  return fetch(claimed.version);
}
function collect(root, atoma) {
  if (!existsSync3(root))
    throw new CannotCheck(`--root ${root} does not exist`);
  const deployed = deployedVersion();
  if ("why" in deployed)
    throw new CannotCheck(deployed.why);
  const judged = declarationFor(root, deployed.version);
  if ("why" in judged)
    throw new CannotCheck(judged.why);
  const atomaDir = join5(root, ".github", "atomaton");
  const agentDir = join5(atomaDir, "agent-definitions");
  const configFile = join5(atomaDir, "config.yaml");
  let names;
  let workflowFiles;
  try {
    names = agentNamesIn(agentDir);
    workflowFiles = workflowFilesIn(join5(root, ".github", "workflows"));
  } catch (error) {
    throw new CannotCheck(error.message);
  }
  const problems = [];
  if (!existsSync3(configFile)) {
    problems.push(`${configFile} is missing. Every workflow reads it.`);
  } else {
    const config = readConfigFile(configFile);
    if (config.status === "broken") {
      problems.push(`${configFile} is not valid YAML: ${config.reason}`);
    }
    if (config.status === "read" && config.config !== undefined) {
      problems.push(...configProblems({
        config: config.config,
        agentNames: names,
        workflowFiles,
        declaration: judged.declaration
      }));
    }
  }
  if (names.length > 0) {
    let toolsFile;
    try {
      toolsFile = writeToolsFileFor(root);
    } catch (error) {
      problems.push(`could not write the tools file from config.yaml: ${error.message}`);
      return problems;
    }
    const skillsDir = join5(atomaDir, "skills");
    if (existsSync3(skillsDir)) {
      problems.push(...validateAgentDefinition(atoma, join5(agentDir, `${names[0]}.md`), toolsFile, "skills", [
        "--skills-dir",
        skillsDir
      ]));
    }
    for (const name of names) {
      problems.push(...validateAgentDefinition(atoma, join5(agentDir, `${name}.md`), toolsFile, `${name}.md`));
    }
  }
  return problems;
}
function writeReports(opts) {
  if (opts.report)
    writeFileSync(opts.report, opts.problems.map((problem) => `${problem}
`).join(""));
  if (opts.cannotCheck)
    writeFileSync(opts.cannotCheck, opts.reason === undefined ? "" : `${opts.reason}
`);
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      root: { type: "string" },
      atoma: { type: "string" },
      report: { type: "string" },
      "cannot-check": { type: "string" }
    }
  });
  const root = values.root?.trim() || ".";
  const atoma = values.atoma?.trim() || "atoma";
  let problems;
  try {
    problems = collect(root, atoma);
  } catch (error) {
    if (!(error instanceof CannotCheck))
      throw error;
    writeReports({ report: values.report, cannotCheck: values["cannot-check"], problems: [], reason: error.message });
    console.error(`[atomaton-validate-deliverable] cannot check: ${error.message}`);
    process.exit(2);
  }
  writeReports({ report: values.report, cannotCheck: values["cannot-check"], problems });
  if (problems.length === 0) {
    console.log(`The deliverable in ${root} is internally consistent.`);
    return;
  }
  console.error(`${problems.length} problem(s) in ${root}:`);
  for (const problem of problems)
    console.error(`  - ${problem}`);
  process.exit(1);
}
if (import.meta.main)
  main();
export {
  DECLARATION_IN_RELEASE,
  declarationFor,
  declarationFromRelease,
  deployedVersion,
  ref,
  treeVersion,
  validateAgentDefinition,
  validatorProblems
};
