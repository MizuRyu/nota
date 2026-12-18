#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/verify-update-overwrite.ts
import { existsSync as existsSync2, readFileSync as readFileSync3, writeFileSync } from "fs";
import { join as join2 } from "path";
import { parseArgs } from "util";

// src/domain/delivery/api-usage.ts
var VALUE_FLAGS = new Set([
  "-X",
  "--method",
  "-f",
  "--raw-field",
  "-F",
  "--field",
  "-H",
  "--header",
  "-q",
  "--jq",
  "-t",
  "--template",
  "--input",
  "-R",
  "--repo",
  "--cache",
  "--hostname"
]);
function endpointKey(args) {
  const positional = [];
  for (let i = 0;i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("-")) {
      if (VALUE_FLAGS.has(arg))
        i++;
      continue;
    }
    positional.push(arg);
  }
  if (positional[0] !== "api")
    return positional.slice(0, 2).join(" ") || "(none)";
  const path = (positional[1] ?? "(none)").split(/[?#]/)[0].replace(/^\//, "");
  return `api ${path.replace(/^repos\/[^/]+\/[^/]+/, "repos/:repo").replace(/\/\d+(?=\/|$)/g, "/:n")}`;
}

class CallCounter {
  counts = new Map;
  record(args) {
    const key = endpointKey(args);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }
  get total() {
    let sum = 0;
    for (const n of this.counts.values())
      sum += n;
    return sum;
  }
  summary() {
    if (this.total === 0)
      return "";
    const rows = [...this.counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return `[gh-calls] total=${this.total} ${rows.map(([key, n]) => `${key}=${n}`).join(" ")}`;
  }
}

// src/adapters/github/gh.ts
var calls = new CallCounter;
var exitHookRegistered = false;
function countCall(args) {
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.on("exit", () => {
      const line = calls.summary();
      if (line !== "")
        console.error(line);
    });
  }
  calls.record(args);
}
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
  countCall(args);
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

// src/adapters/github/pull-request.ts
function viewArgs(repo, number, fields) {
  const json = typeof fields === "string" ? fields : fields.join(",");
  return ["pr", "view", String(number), "--repo", repo, "--json", json];
}
function whyNot(what, result) {
  return `${what}: ${result.stderr || result.stdout || `gh exited ${result.code}`}`;
}
function readPullRequest(repo, number, fields) {
  const what = `gh pr view ${number} --repo ${repo}`;
  const result = ghRead(...viewArgs(repo, number, fields));
  if (result.code !== 0)
    return { known: false, why: whyNot(what, result) };
  if (!result.stdout.trim())
    return { known: false, why: `${what}: gh printed nothing` };
  try {
    return { known: true, value: JSON.parse(result.stdout) };
  } catch {
    return { known: false, why: `${what}: the answer was not JSON` };
  }
}
var NO_PATCH = "[diff not shown: GitHub sent no patch for this file, which it does for a binary " + "and for a diff too large to render]";
var UNREADABLE_ENTRY = "[diff not shown: an entry of the file list could not be read, so at least one " + "file is missing from this diff]";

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
var RELEASE_MANIFEST = ".github/atomaton-release.json";
var RELEASE_VERIFY_ENTRY = `${SCRIPTS_DIR}/validate-deliverable.ts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;
var MACHINERY_ROOT_VAR = "ATOMATON_MACHINERY_ROOT";

// src/domain/machinery/machinery-code.ts
var MACHINERY_CODE_ROOTS = [RUNTIME_ROOT, ".github/workflows"];
function isMachineryCodePath(path) {
  return MACHINERY_CODE_ROOTS.some((root) => path.startsWith(`${root}/`));
}

// src/entrypoints/machinery/lib/git-read.ts
function git(root, args) {
  const run = Bun.spawnSync({ cmd: ["git", "-C", root, ...args], stdout: "pipe", stderr: "pipe" });
  return {
    code: run.exitCode ?? 1,
    bytes: run.stdout ?? Buffer.alloc(0),
    text: run.stdout?.toString("utf8") ?? "",
    stderr: run.stderr?.toString("utf8") ?? ""
  };
}
function gitOrFail(root, args, what) {
  const result = git(root, args);
  if (result.code !== 0) {
    return { why: `could not ${what}: ${result.stderr.trim() || `git exited ${result.code}`}` };
  }
  return { stdout: result.text };
}

// src/entrypoints/machinery/lib/release-files.ts
import { existsSync, mkdtempSync, readFileSync as readFileSync2, readdirSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

// src/adapters/runner/machinery.ts
function machineryRoot() {
  return process.env[MACHINERY_ROOT_VAR]?.trim() || undefined;
}
function machineryPath(relative) {
  const root = machineryRoot();
  return root ? `${root}/${relative}` : relative;
}

// src/entrypoints/machinery/lib/zip-read.ts
import { readFileSync } from "fs";
import { inflateRawSync } from "zlib";
var EOCD_SIG = 101010256;
var CENTRAL_SIG = 33639248;
var LOCAL_SIG = 67324752;
var EOCD_MAX_SEARCH = 22 + 65535;
function readFileEntries(path) {
  let buf;
  try {
    buf = readFileSync(path);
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
    if (!existsSync(asset)) {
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
function readLocalManifest() {
  const path = machineryPath(RELEASE_MANIFEST);
  if (!existsSync(path)) {
    return { why: `${path} is missing, so this tree cannot say which release it came from` };
  }
  try {
    const parsed = JSON.parse(readFileSync2(path, "utf8"));
    if (typeof parsed.version !== "string" || !parsed.version || !Array.isArray(parsed.files)) {
      return { why: `${path} does not hold a version and a file list` };
    }
    return { manifest: { version: parsed.version, files: parsed.files.map(String) } };
  } catch (error) {
    return { why: `${path} could not be parsed: ${error.message}` };
  }
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/entrypoints/machinery/verify-update-overwrite.ts
var ref = defineScript(import.meta.url);
function log(message) {
  console.error(`[verify-update-overwrite] ${message}`);
}
function downloadRelease(tag) {
  const read = releaseFiles(tag);
  return "why" in read ? read : read.files;
}
function refused(problems) {
  return { kind: "refused", problems };
}
function versionIn(text, from) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { why: `${from} could not be parsed: ${error.message}` };
  }
  const version = typeof parsed === "object" && parsed !== null ? parsed.version : undefined;
  if (typeof version !== "string" || version.trim() === "") {
    return { why: `${from} carries no release version, so whether this pull request is an update cannot be decided` };
  }
  return { version: version.trim() };
}
function versionOf(root) {
  const path = join2(root, RELEASE_MANIFEST);
  if (!existsSync2(path)) {
    return { why: `${path} is missing, so whether this pull request is an update cannot be decided` };
  }
  return versionIn(readFileSync3(path, "utf8"), path);
}
function mergeBaseOf(repo, base, head) {
  const what = `gh api repos/${repo}/compare/${base}...${head} (their merge base)`;
  const read = ghRead("api", `repos/${repo}/compare/${base}...${head}`, "--jq", ".merge_base_commit.sha");
  if (read.code !== 0)
    return { why: `${what}: ${read.stderr || read.stdout || `gh exited ${read.code}`}` };
  const sha = read.stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(sha))
    return { why: `${what}: gh printed no commit` };
  return { sha };
}
function cutFromRelease(root, repo, number) {
  const id = Number(number);
  if (!Number.isInteger(id) || id <= 0)
    return { why: `"${number}" is not a pull request number` };
  const pr = readPullRequest(repo, id, ["baseRefOid"]);
  if (!pr.known)
    return { why: pr.why };
  const base = (pr.value.baseRefOid ?? "").trim();
  if (base === "")
    return { why: `#${id}'s base commit could not be read, so its branch's release is unknown` };
  const head = gitOrFail(root, ["rev-parse", "HEAD"], "read the pull request's head");
  if ("why" in head)
    return head;
  const mergeBase = mergeBaseOf(repo, base, head.stdout.trim());
  if ("why" in mergeBase)
    return mergeBase;
  const at = `${RELEASE_MANIFEST} at the merge base ${mergeBase.sha.slice(0, 12)}`;
  const shown = git(root, ["show", `${mergeBase.sha}:${RELEASE_MANIFEST}`]);
  if (shown.code !== 0) {
    return { why: `${at} could not be read: ${shown.stderr.trim() || `git exited ${shown.code}`}` };
  }
  return versionIn(shown.text, at);
}
function isNewerRelease(candidate, than) {
  const parse = (tag) => /^v?(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(tag.trim());
  const a = parse(candidate);
  const b = parse(than);
  if (!a || !b)
    return { why: `"${candidate}" and "${than}" are not both release tags of the form vX.Y.Z, so which is newer cannot be told` };
  for (let i = 1;i <= 3; i++) {
    const diff = Number(a[i]) - Number(b[i]);
    if (diff !== 0)
      return diff > 0;
  }
  return a[4] === undefined && b[4] !== undefined;
}
var AMBIENT_CONFIG = /^(\.?bunfig\.toml|package\.json|(ts|js)config(\..+)?\.json|\.npmrc|\.env(\..+)?|bun\.lockb?|node_modules)$/;
var AMBIENT_DIRS = ["", ".github"];
function ambientConfig(root, rev) {
  const entries = new Map;
  for (const dir of AMBIENT_DIRS) {
    const listed = gitOrFail(root, ["ls-tree", "-z", rev, ...dir === "" ? [] : [`${dir}/`]], `list ${dir || "the repository root"} in ${rev.slice(0, 12)}`);
    if ("why" in listed)
      return listed;
    for (const entry of listed.stdout.split("\x00")) {
      const tab = entry.indexOf("\t");
      if (tab < 0)
        continue;
      const path = entry.slice(tab + 1);
      if (AMBIENT_CONFIG.test(path.split("/").pop() ?? ""))
        entries.set(path, entry.slice(0, tab));
    }
  }
  return { entries };
}
function isMachineryOwned(path) {
  return path.startsWith(`${RUNTIME_ROOT}/`) || path.startsWith(".github/workflows/atomaton-");
}
function machineryBlobs(root, commit) {
  const listed = gitOrFail(root, ["ls-tree", "-r", "-z", commit, "--", ...MACHINERY_CODE_ROOTS], `list the machinery in ${commit.slice(0, 12)}'s tree`);
  if ("why" in listed)
    return listed;
  const blobs = new Map;
  for (const entry of listed.stdout.split("\x00")) {
    if (entry === "")
      continue;
    const tab = entry.indexOf("\t");
    if (tab < 0)
      continue;
    const objectId = entry.slice(0, tab).split(" ")[2];
    if (objectId === undefined)
      continue;
    blobs.set(entry.slice(tab + 1), objectId);
  }
  return { blobs };
}
function verifyOverwrite(input) {
  const release = input.release ?? downloadRelease;
  const claimed = versionOf(input.root);
  if ("why" in claimed)
    return refused([claimed.why]);
  if (claimed.version === input.baseVersion)
    return { kind: "ordinary", version: claimed.version };
  const cutFrom = input.cutFrom ? input.cutFrom() : { why: "no pull request was named, so its base branch was not read" };
  if ("version" in cutFrom) {
    if (cutFrom.version === claimed.version)
      return { kind: "ordinary", version: claimed.version };
    log(`the branch was cut from ${cutFrom.version}, and the tree names ${claimed.version}`);
  } else {
    log(`the release the branch was cut from was not read, so only the default branch's is compared: ${cutFrom.why}`);
  }
  const tag = claimed.version;
  const newer = isNewerRelease(tag, input.baseVersion);
  if (typeof newer === "object")
    return refused([newer.why]);
  if (!newer) {
    return refused([`${tag} is not newer than the base's ${input.baseVersion}, so this pull request would downgrade the machinery`]);
  }
  const assets = release(tag);
  if ("why" in assets)
    return refused([assets.why]);
  if (assets.manifest.version !== tag) {
    return refused([`${tag}'s release asset says it is ${assets.manifest.version}, so its files are not ${tag}'s`]);
  }
  const listed = [...assets.manifest.files].filter(isMachineryCodePath).sort();
  if (listed.length === 0) {
    return refused([
      `${tag}'s release asset carries no machinery code under ${MACHINERY_CODE_ROOTS.join(" or ")}, ` + "so there is nothing to hold the tree against"
    ]);
  }
  const shipped = [];
  const unreadable = listed.filter((path) => {
    const content = assets.files.get(path);
    if (content === undefined)
      return true;
    shipped.push({ path, content });
    return false;
  });
  if (unreadable.length > 0) {
    return refused(unreadable.map((path) => `${path} is in ${tag}'s release manifest and not in its asset, so there is nothing to compare it with`));
  }
  const head = gitOrFail(input.root, ["rev-parse", "HEAD"], "read the pull request's head");
  if ("why" in head)
    return refused([head.why]);
  const commit = head.stdout.trim();
  const tree = machineryBlobs(input.root, commit);
  if ("why" in tree)
    return refused([tree.why]);
  const differing = [];
  for (const { path, content } of shipped) {
    const objectId = tree.blobs.get(path);
    if (objectId === undefined) {
      differing.push(`${path} is not in the pull request's tree, and ${tag}'s release ships it`);
      continue;
    }
    const blob = git(input.root, ["cat-file", "blob", objectId]);
    if (blob.code !== 0) {
      return refused([`could not read ${path} out of the pull request's tree: ${blob.stderr.trim() || `git exited ${blob.code}`}`]);
    }
    if (!blob.bytes.equals(Buffer.from(content, "utf8"))) {
      differing.push(`${path} differs from ${tag}'s release`);
    }
  }
  const shippedPaths = new Set(listed);
  for (const path of [...tree.blobs.keys()].sort()) {
    if (isMachineryOwned(path) && !shippedPaths.has(path)) {
      differing.push(`${path} is in the pull request's tree, and ${tag}'s release does not ship it`);
    }
  }
  const proposed = ambientConfig(input.root, commit);
  if ("why" in proposed)
    return refused([proposed.why]);
  const baseHead = gitOrFail(input.baseRoot, ["rev-parse", "HEAD"], "read the base branch's head");
  if ("why" in baseHead)
    return refused([baseHead.why]);
  const current = ambientConfig(input.baseRoot, baseHead.stdout.trim());
  if ("why" in current)
    return refused([current.why]);
  for (const path of [...new Set([...proposed.entries.keys(), ...current.entries.keys()])].sort()) {
    if (proposed.entries.get(path) !== current.entries.get(path)) {
      differing.push(`${path} differs from the base's: a runtime reads it from around the machinery, so it is part of what runs`);
    }
  }
  if (differing.length > 0)
    return refused(differing);
  return { kind: "exempted", tag, commit, paths: listed.length };
}
function writeReport(path, lines) {
  if (path)
    writeFileSync(path, lines.map((line) => `${line}
`).join(""));
}
function exemptionSentence(verdict) {
  return `the machinery this pull request carries is ${verdict.tag}'s, byte for byte ` + `(${verdict.paths} path(s), at ${verdict.commit.slice(0, 12)})`;
}
function reportsFor(verdict) {
  if (verdict.kind === "refused")
    return { problems: [...verdict.problems], exempt: [] };
  if (verdict.kind === "ordinary")
    return { problems: [], exempt: [] };
  return { problems: [], exempt: [exemptionSentence(verdict)] };
}
function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      root: { type: "string" },
      base: { type: "string" },
      repo: { type: "string" },
      number: { type: "string" },
      report: { type: "string" },
      exempt: { type: "string" }
    }
  });
  const root = values.root?.trim() || ".";
  const baseRoot = values.base?.trim() || ".";
  const repo = values.repo?.trim() ?? "";
  const number = values.number?.trim() ?? "";
  const base = readLocalManifest();
  const verdict = "why" in base ? refused([`the base's own ${RELEASE_MANIFEST} could not be read: ${base.why}`]) : verifyOverwrite({
    root,
    baseRoot,
    baseVersion: base.manifest.version,
    ...repo && number ? { cutFrom: () => cutFromRelease(root, repo, number) } : {}
  });
  const { problems, exempt } = reportsFor(verdict);
  writeReport(values.report, problems);
  writeReport(values.exempt, exempt);
  if (verdict.kind === "refused") {
    log(`refused (${verdict.problems.length} problem(s))`);
    for (const problem of verdict.problems)
      log(`  ${problem}`);
    process.exit(1);
  }
  if (verdict.kind === "ordinary") {
    log(`ordinary pull request at ${verdict.version}: the deliverable check applies`);
    return;
  }
  log(`exempted: ${exempt[0] ?? ""}`);
}
if (import.meta.main)
  main();
export {
  exemptionSentence,
  isNewerRelease,
  ref,
  reportsFor,
  verifyOverwrite
};
