#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/clone-declared-repositories.ts
import { existsSync, mkdirSync, readFileSync } from "fs";
import { join } from "path";
import { parseArgs } from "util";

// src/domain/machinery/declared-repositories.ts
var SLUG = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
var SEGMENT = /^[A-Za-z0-9._-]+$/;
function declaredRepositories(defaultsPath, read) {
  let parsed;
  try {
    parsed = Bun.YAML.parse(read(defaultsPath));
  } catch (error) {
    return { repositories: [], problems: [`${defaultsPath}: ${error.message}`] };
  }
  if (parsed === null || parsed === undefined)
    return { repositories: [], problems: [] };
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    return { repositories: [], problems: [`${defaultsPath} must be a map of sections.`] };
  }
  const section = parsed.repositories;
  if (section === undefined || section === null)
    return { repositories: [], problems: [] };
  if (!Array.isArray(section)) {
    return {
      repositories: [],
      problems: [`${defaultsPath}: \`repositories\` must be a list of \`{ repo, path }\` entries.`]
    };
  }
  const repositories = [];
  const problems = [];
  const taken = new Map;
  section.forEach((entry, index) => {
    const at = `${defaultsPath}: \`repositories[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`${at}\` must be a \`{ repo, path }\` map.`);
      return;
    }
    const { repo, path } = entry;
    if (typeof repo !== "string" || !SLUG.test(repo)) {
      problems.push(`${at}.repo\` must be \`owner/name\` as GitHub spells it, not ${JSON.stringify(repo)}.`);
      return;
    }
    if (typeof path !== "string" || !SEGMENT.test(path) || path === "." || path === "..") {
      problems.push(`${at}.path\` must be one directory name, not ${JSON.stringify(path)}.`);
      return;
    }
    const seen = taken.get(path);
    if (seen !== undefined) {
      problems.push(`${at}.path\` is \`${path}\`, which \`repositories[${seen}]\` already uses: two clones cannot share one directory.`);
      return;
    }
    taken.set(path, index);
    repositories.push({ repo, path });
  });
  return { repositories, problems };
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

// src/entrypoints/machinery/clone-declared-repositories.ts
var ref = defineScript(import.meta.url);
function cloneUrl(repo) {
  return `https://github.com/${repo}.git`;
}
function warn(message) {
  console.error(`::warning::${message.replace(/\s*\n\s*/g, " ")}`);
}
function main() {
  let values;
  try {
    const parsed = parseArgs({
      args: Bun.argv.slice(2),
      options: { defaults: { type: "string" }, dest: { type: "string" } }
    });
    if (!parsed.values.defaults || !parsed.values.dest) {
      warn("clone-declared-repositories: --defaults and --dest are both required; nothing was cloned.");
      return;
    }
    values = { defaults: parsed.values.defaults, dest: parsed.values.dest };
  } catch (error) {
    warn(`clone-declared-repositories: ${error.message}; nothing was cloned.`);
    return;
  }
  if (!existsSync(values.defaults)) {
    warn(`clone-declared-repositories: ${values.defaults} does not exist; nothing was cloned.`);
    return;
  }
  const { repositories, problems } = declaredRepositories(values.defaults, (path) => readFileSync(path, "utf8"));
  for (const problem of problems)
    warn(problem);
  if (repositories.length === 0) {
    console.log("No repositories declared; nothing to clone.");
    return;
  }
  mkdirSync(values.dest, { recursive: true });
  for (const entry of repositories) {
    const target = join(values.dest, entry.path);
    if (existsSync(target)) {
      console.log(`Already present, not cloning again: ${target}`);
      continue;
    }
    console.log(`Cloning ${entry.repo} -> ${target}`);
    const clone = Bun.spawnSync({
      cmd: ["git", "clone", "--depth", "1", cloneUrl(entry.repo), target],
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }
    });
    if (clone.exitCode === 0)
      continue;
    const said = (clone.stderr.toString() || clone.stdout.toString()).trim().split(`
`)[0] ?? "";
    warn(`clone of ${entry.repo} failed (git exited ${clone.exitCode}), so the run continues without it: ${said}`);
  }
}
if (import.meta.main) {
  try {
    main();
  } catch (error) {
    warn(`clone-declared-repositories: ${error.message}; the run continues without the declared clones.`);
  }
}
export {
  ref
};
