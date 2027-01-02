#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/grant-tool-traversal.ts
import { existsSync, readFileSync, realpathSync, statSync } from "fs";
import { parseArgs } from "util";

// src/domain/machinery/tool-traversal.ts
import { dirname, isAbsolute } from "path";
function ancestorsOf(origin) {
  if (!isAbsolute(origin.path))
    return [];
  const chain = [];
  let dir = origin.kind === "dir" ? origin.path : dirname(origin.path);
  while (dir !== "/" && dir !== dirname(dir)) {
    chain.unshift(dir);
    dir = dirname(dir);
  }
  return chain;
}
function traversalAclArgs(user, dir) {
  return ["setfacl", "-m", `u:${user}:x`, dir];
}
function grantTraversal(origins, users, effects) {
  const granted = [];
  const seen = new Set;
  for (const origin of origins) {
    for (const dir of ancestorsOf(origin)) {
      for (const user of users) {
        const key = `${user}\x00${dir}`;
        if (seen.has(key))
          continue;
        seen.add(key);
        if (effects.canTraverse(user, dir))
          continue;
        effects.grant(user, dir);
        granted.push({ user, dir });
      }
    }
  }
  return granted;
}
function serverCommands(tools, wrapperName) {
  const out = [];
  for (const [server, entry] of Object.entries(tools)) {
    if (server === "hooks" || typeof entry !== "object" || entry === null)
      continue;
    const { command, args } = entry;
    if (typeof command !== "string")
      continue;
    const first = Array.isArray(args) ? args[0] : undefined;
    const wrapped = command === "bash" && typeof first === "string" && first.split("/").pop() === wrapperName;
    if (wrapped && typeof args[1] === "string") {
      out.push({ server, command: args[1], untrusted: true });
    } else if (!wrapped) {
      out.push({ server, command, untrusted: false });
    }
  }
  return out;
}

// src/entrypoints/machinery/lib/traversal-effects.ts
function sudo(...argv) {
  return Bun.spawnSync(["sudo", "-n", ...argv], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
}
var sudoTraversalEffects = {
  canTraverse: (user, dir) => sudo("-u", user, "test", "-x", dir),
  grant: (user, dir) => {
    if (!sudo(...traversalAclArgs(user, dir))) {
      console.error(`::error::could not grant ${user} traversal of ${dir}`);
      process.exit(1);
    }
  }
};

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

// src/entrypoints/machinery/grant-tool-traversal.ts
var ref = defineScript(import.meta.url);
var WRAPPER = "run_as_untrusted.sh";
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      workspace: { type: "string" },
      "runner-temp": { type: "string" },
      "tools-file": { type: "string" },
      path: { type: "string" },
      "tool-user": { type: "string" },
      "untrusted-user": { type: "string" }
    }
  });
  const toolUser = values["tool-user"];
  const untrustedUser = values["untrusted-user"];
  if (!values.workspace || !values["runner-temp"] || !values["tools-file"] || !toolUser || !untrustedUser) {
    console.error("usage: grant-tool-traversal.ts --workspace DIR --runner-temp DIR --tools-file F --path PATH --tool-user U --untrusted-user V");
    process.exit(2);
  }
  const searchPath = values.path ?? "";
  const pathDirs = searchPath.split(":").filter((d) => d.startsWith("/") && existsSync(d) && statSync(d).isDirectory());
  const commands = serverCommands(Bun.YAML.parse(readFileSync(values["tools-file"], "utf8")), WRAPPER).map((c) => ({ ...c, resolved: Bun.which(c.command, { PATH: searchPath }) }));
  const origins = [
    { path: values.workspace, kind: "dir" },
    { path: values["runner-temp"], kind: "dir" },
    ...pathDirs.map((path) => ({ path, kind: "dir" }))
  ];
  for (const c of commands) {
    if (!c.resolved)
      continue;
    origins.push({ path: c.resolved, kind: "file" }, { path: realpathSync(c.resolved), kind: "file" });
  }
  const granted = grantTraversal(origins, [toolUser, untrustedUser], sudoTraversalEffects);
  for (const g of granted)
    console.error(`[tool-traversal] u:${g.user}:x ${g.dir}`);
  let failed = false;
  for (const c of commands) {
    const user = c.untrusted ? untrustedUser : toolUser;
    if (!c.resolved) {
      console.error(`::error::tool server ${c.server}: \`${c.command}\` is not on the PATH the agent receives`);
      failed = true;
    } else if (!sudo("-u", user, "test", "-x", c.resolved)) {
      console.error(`::error::tool server ${c.server}: ${user} cannot execute ${c.resolved}; traversal is granted, so the install itself is unreadable to that user`);
      failed = true;
    }
  }
  if (failed)
    process.exit(1);
}
if (import.meta.main)
  main();
export {
  ref
};
