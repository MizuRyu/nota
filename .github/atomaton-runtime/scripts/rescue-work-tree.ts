#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/rescue-work-tree.ts
import { appendFileSync } from "fs";
import { parseArgs } from "util";

// src/domain/work/rescue.ts
var RESCUE_PREFIX = "atomaton/rescue/";
function rescueBranch(number, agent) {
  return `${RESCUE_PREFIX}${number}/${agent}`;
}
function endedNormally(endedBecause) {
  return endedBecause === "completed";
}
var META_PREFIX = "atomaton-rescue: ";
function snapshotMessage(meta) {
  return `Work of a run that has not finished

${META_PREFIX}${JSON.stringify(meta)}
`;
}
function parseSnapshotMessage(message) {
  const line = message.split(`
`).find((l) => l.startsWith(META_PREFIX));
  if (line === undefined)
    return;
  try {
    const raw = JSON.parse(line.slice(META_PREFIX.length));
    const sha = (value) => typeof value === "string" && /^[0-9a-f]{40,64}$/.test(value);
    const strings = (value) => Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
    if (!sha(raw.head))
      return;
    return {
      head: raw.head,
      mergeHeads: strings(raw.mergeHeads).filter(sha),
      unmerged: strings(raw.unmerged),
      skipped: strings(raw.skipped),
      runId: typeof raw.runId === "string" ? raw.runId.replace(/\D/g, "") : ""
    };
  } catch {
    return;
  }
}
function quotedPath(path) {
  return `\`${path.replace(/[`<>\r\n]/g, "?")}\``;
}
function pathList(paths, limit = 10) {
  const shown = paths.slice(0, limit).map(quotedPath).join(", ");
  return paths.length > limit ? `${shown} and ${paths.length - limit} more` : shown;
}

// src/entrypoints/machinery/lib/rescue.ts
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  lstatSync,
  rmdirSync,
  rmSync,
  writeFileSync
} from "fs";
import { dirname, join, resolve } from "path";
var MAX_BLOB_BYTES = 90 * 1024 * 1024;
var GIT_TIMEOUT_MS = 180000;
var ZERO = "0".repeat(40);
var GITLINK = "160000";
var WORKFLOWS_DIR = ".github/workflows/";
var statePath = (dir) => join(dir, "state.json");
var savedPath = (dir) => join(dir, "saved.json");
var notePath = (dir) => join(dir, "note.md");
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return;
  }
}
function rescueState(dir) {
  return readJson(statePath(dir));
}
function git(args, options) {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith("GIT_"))
      env[name] = value;
  }
  const proc = Bun.spawnSync(["git", ...args], {
    cwd: options.cwd,
    env: { ...env, GIT_TERMINAL_PROMPT: "0", ...options.env },
    stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin),
    timeout: GIT_TIMEOUT_MS
  });
  return { code: proc.exitCode ?? 1, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}
function must(result, what) {
  if (result.code !== 0)
    throw new Error(`${what}: ${(result.stderr || result.stdout).trim()}`);
  return result.stdout;
}
var fields = (output) => output.split("\x00").filter((part) => part !== "");
function entriesOf(output) {
  return new Map(fields(output).map((line) => {
    const tab = line.indexOf("\t");
    const [mode, second, third] = line.slice(0, tab).split(" ");
    return [line.slice(tab + 1), { mode, sha: second === "blob" || second === "commit" ? third : second }];
  }));
}
function indexInfo(paths, entries) {
  return [...paths].map((path) => {
    const entry = entries.get(path);
    return entry === undefined ? `0 ${ZERO}	${path}\x00` : `${entry.mode} ${entry.sha} 0	${path}\x00`;
  }).join("");
}
var pathOfStage = (line) => line.slice(line.indexOf("\t") + 1);
function readRepoFile(worktree, relative) {
  const expected = join(realpathSync(worktree), ".git", relative);
  try {
    if (realpathSync(expected) !== expected)
      return;
    const fd = openSync(expected, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile())
        return;
      const bytes = new Uint8Array(stat.size);
      let offset = 0;
      while (offset < stat.size) {
        const read = readSync(fd, bytes, offset, stat.size - offset, offset);
        if (read <= 0)
          break;
        offset += read;
      }
      return bytes.subarray(0, offset);
    } finally {
      closeSync(fd);
    }
  } catch {
    return;
  }
}
var readRepoText = (worktree, relative) => {
  const bytes = readRepoFile(worktree, relative);
  return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
};
var shaLines = (text) => (text ?? "").split(`
`).map((line) => line.trim()).filter((line) => /^[0-9a-f]{40}$/.test(line));
function readHead(worktree) {
  const head = (readRepoText(worktree, "HEAD") ?? "").trim();
  if (/^[0-9a-f]{40}$/.test(head))
    return head;
  const ref = /^ref: (refs\/[^\s]+)$/.exec(head)?.[1];
  if (ref !== undefined && !ref.split("/").includes("..")) {
    const loose = shaLines(readRepoText(worktree, ref))[0];
    if (loose !== undefined)
      return loose;
    const packed = (readRepoText(worktree, "packed-refs") ?? "").split(`
`).find((line) => line.endsWith(` ${ref}`));
    const sha = shaLines(packed?.split(" ")[0])[0];
    if (sha !== undefined)
      return sha;
  }
  throw new Error("could not read HEAD of the work tree");
}
function privateGit(dir, state) {
  const gitDir = join(dir, "repo", ".git");
  const env = {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_DIR: gitDir,
    GIT_WORK_TREE: state.worktree,
    GIT_AUTHOR_NAME: "atomaton",
    GIT_AUTHOR_EMAIL: "atomaton@users.noreply.github.com",
    GIT_COMMITTER_NAME: "atomaton",
    GIT_COMMITTER_EMAIL: "atomaton@users.noreply.github.com"
  };
  const token = process.env.GH_TOKEN ?? "";
  if (token !== "" && state.remote.startsWith("https://")) {
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = `http.${new URL(state.remote).origin}/.extraheader`;
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  }
  return (args, options = {}) => git(["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: dir,
    env: { ...env, GIT_INDEX_FILE: options.index ?? join(dir, "index") },
    stdin: options.stdin
  });
}
function preparePrivateRepo(dir, state) {
  const gitDir = join(dir, "repo", ".git");
  if (!existsSync(gitDir)) {
    must(git(["init", "--quiet", "--template=", join(dir, "repo")], { cwd: dir }), "git init");
  }
  mkdirSync(join(gitDir, "objects", "info"), { recursive: true });
  mkdirSync(join(gitDir, "info"), { recursive: true });
  writeFileSync(join(gitDir, "objects", "info", "alternates"), `${join(state.worktree, ".git", "objects")}
`);
  const shallow = shaLines(readRepoText(state.worktree, "shallow"));
  if (shallow.length > 0)
    writeFileSync(join(gitDir, "shallow"), `${shallow.join(`
`)}
`);
  writeFileSync(join(gitDir, "info", "exclude"), readRepoText(state.worktree, "info/exclude") ?? "");
  return privateGit(dir, state);
}
function unmergedEntries(dir, worktree, run) {
  const bytes = readRepoFile(worktree, "index");
  if (bytes === undefined)
    return [];
  const copy = join(dir, "worktree-index");
  writeFileSync(copy, bytes);
  return fields(must(run(["ls-files", "-u", "-z"], { index: copy }), "reading unmerged entries"));
}
function changesIn(run, head, index) {
  const parts = fields(must(run(["diff-index", "--cached", "--raw", "-z", "--no-renames", "--no-abbrev", head], { index }), "git diff-index"));
  const changes = [];
  for (let i = 0;i + 1 < parts.length; i += 2) {
    const [oldMode, newMode, oldSha, newSha] = parts[i].slice(1).split(" ");
    changes.push({ oldMode, newMode, oldSha, newSha, path: parts[i + 1] });
  }
  return changes;
}
function revertInIndex(run, index, changes) {
  if (changes.length === 0)
    return;
  const info = changes.map((c) => c.oldMode === "000000" ? `0 ${ZERO}	${c.path}\x00` : `${c.oldMode} ${c.oldSha} 0	${c.path}\x00`).join("");
  must(run(["update-index", "-z", "--index-info"], { index, stdin: info }), "git update-index");
}
function unpushable(run, changes) {
  const nested = changes.filter((c) => c.oldMode === "000000" && c.newMode === GITLINK);
  const files = changes.filter((c) => c.newMode !== "000000" && c.newMode !== GITLINK);
  if (files.length === 0)
    return nested;
  const sizes = must(run(["cat-file", "--batch-check=%(objectsize)"], { stdin: `${files.map((c) => c.newSha).join(`
`)}
` }), "git cat-file").split(`
`);
  return [...nested, ...files.filter((_, i) => Number(sizes[i]) > MAX_BLOB_BYTES)];
}
function remoteTips(run, remote, ...refs) {
  const out = must(run(["ls-remote", remote, ...refs]), "git ls-remote");
  return new Map(out.split(`
`).filter(Boolean).map((line) => {
    const [sha, ref] = line.split("\t");
    return [ref, sha];
  }));
}
function deleteBranch(run, state) {
  const ref = `refs/heads/${state.branch}`;
  if (!remoteTips(run, state.remote, ref).has(ref))
    return;
  must(run(["push", "--quiet", state.remote, `:${ref}`]), `deleting ${state.branch}`);
}
function syncRescue(dir) {
  const state = readJson(statePath(dir));
  if (state === undefined || state.disabled)
    return { outcome: "off" };
  try {
    return sync(dir, state);
  } catch (error) {
    return { outcome: "failed", why: error instanceof Error ? error.message : String(error) };
  }
}
function sync(dir, state) {
  const run = preparePrivateRepo(dir, state);
  const head = readHead(state.worktree);
  const mergeHeads = shaLines(readRepoText(state.worktree, "MERGE_HEAD"));
  for (const lock of ["index.lock", "snapshot-index.lock"])
    rmSync(join(dir, lock), { force: true });
  const headMarker = join(dir, "index-head");
  if (!existsSync(headMarker) || readFileSync(headMarker, "utf8") !== head) {
    must(run(["read-tree", head]), "git read-tree");
    writeFileSync(headMarker, head);
  }
  const gitlinks = [...entriesOf(must(run(["ls-files", "-s", "-z"]), "git ls-files"))].filter(([, entry]) => entry.mode === GITLINK).map(([path]) => `:(exclude,literal)${path}`);
  const added = run(["add", "-A", "--ignore-errors", "--pathspec-from-file=-", "--pathspec-file-nul"], {
    stdin: [".", ...gitlinks].map((spec) => `${spec}\x00`).join("")
  });
  const unreadable = [...added.stderr.matchAll(/unable to index file '?(.+?)'?$/gm)].map((m) => m[1]);
  if (added.code !== 0 && unreadable.length === 0)
    must(added, "git add");
  const index = join(dir, "snapshot-index");
  writeFileSync(index, readFileSync(join(dir, "index")));
  const excluded = unpushable(run, changesIn(run, head, index));
  revertInIndex(run, index, excluded);
  revertInIndex(run, join(dir, "index"), excluded.filter((c) => c.newMode === GITLINK));
  const skipped = [...unreadable, ...excluded.map((c) => c.path)];
  const tree = must(run(["write-tree"], { index }), "git write-tree").trim();
  const unmerged = mergeHeads.length > 0 ? unmergedEntries(dir, state.worktree, run) : [];
  const key = JSON.stringify([head, tree, mergeHeads, unmerged, skipped]);
  const last = readJson(savedPath(dir));
  if (last?.key === key) {
    return last.outcome === "saved" ? { outcome: "saved", skipped: last.skipped } : { outcome: "cleared" };
  }
  const headTree = must(run(["rev-parse", `${head}^{tree}`]), "git rev-parse").trim();
  const dirty = tree !== headTree || mergeHeads.length > 0 || skipped.length > 0 || head !== state.startHead && ![...remoteTips(run, state.remote).values()].includes(head);
  if (!dirty) {
    deleteBranch(run, state);
    writeFileSync(savedPath(dir), JSON.stringify({ key, outcome: "cleared", skipped }));
    return { outcome: "cleared" };
  }
  const push = (snapshotTree, notSaved) => {
    const meta = { head, mergeHeads, unmerged, skipped: notSaved, runId: state.runId };
    const parents = [head, ...mergeHeads].flatMap((p) => ["-p", p]);
    const commit = must(run(["commit-tree", snapshotTree, ...parents, "-F", "-"], { stdin: snapshotMessage(meta) }), "git commit-tree").trim();
    return run(["push", "--quiet", "--force", state.remote, `${commit}:refs/heads/${state.branch}`]);
  };
  let notSaved = skipped;
  let pushed = push(tree, notSaved);
  if (pushed.code !== 0 && /workflow/i.test(pushed.stderr)) {
    const workflows = changesIn(run, head, index).filter((c) => c.path.startsWith(WORKFLOWS_DIR));
    if (workflows.length > 0) {
      revertInIndex(run, index, workflows);
      notSaved = [...skipped, ...workflows.map((c) => c.path)];
      pushed = push(must(run(["write-tree"], { index }), "git write-tree").trim(), notSaved);
    }
  }
  must(pushed, `pushing ${state.branch}`);
  writeFileSync(savedPath(dir), JSON.stringify({ key, outcome: "saved", skipped: notSaved }));
  return { outcome: "saved", skipped: notSaved };
}
function discardRescue(dir) {
  const state = readJson(statePath(dir));
  if (state === undefined || state.disabled)
    return { outcome: "off" };
  try {
    deleteBranch(preparePrivateRepo(dir, state), state);
    return { outcome: "cleared" };
  } catch (error) {
    return { outcome: "failed", why: error instanceof Error ? error.message : String(error) };
  }
}
function restoreRescue(args) {
  const { dir, branch, runId } = args;
  const worktree = resolve(args.worktree);
  mkdirSync(dir, { recursive: true, mode: 448 });
  const at = (...a) => git(a, { cwd: worktree });
  const remote = must(at("remote", "get-url", "origin"), "git remote get-url origin").trim();
  const state = {
    worktree,
    remote,
    branch,
    runId,
    startHead: must(at("rev-parse", "HEAD"), "git rev-parse HEAD").trim(),
    disabled: false
  };
  let result;
  try {
    result = apply(dir, worktree, branch, state.startHead);
  } catch (error) {
    result = { outcome: "failed", why: error instanceof Error ? error.message : String(error) };
    state.disabled = true;
  }
  writeFileSync(statePath(dir), JSON.stringify(state));
  return result;
}
function fillFromMerge(dir, worktree, snapshot, meta) {
  const at = (...a) => git(a, { cwd: worktree });
  const [incoming, ...more] = meta.mergeHeads;
  if (incoming === undefined)
    return { tree: `${snapshot}^{tree}`, unmerged: meta.unmerged, conflicts: [] };
  if (more.length > 0)
    throw new Error("the run ended merging more than one commit");
  const auto = at("merge-tree", "--write-tree", "--no-messages", "-z", meta.head, incoming);
  if (auto.code !== 0 && auto.code !== 1)
    must(auto, "git merge-tree");
  const [autoTree, ...stages] = fields(auto.stdout);
  const listed = (tree) => entriesOf(must(at("ls-tree", "-r", "-z", tree), "git ls-tree"));
  const merged = listed(autoTree);
  const paths = new Set(meta.skipped);
  for (const [path, entry] of [...listed(meta.head), ...merged])
    if (entry.mode === GITLINK)
      paths.add(path);
  const env = { GIT_INDEX_FILE: join(dir, "restore-index") };
  const onIndex = (args, stdin) => must(git(args, { cwd: worktree, env, stdin }), `git ${args[0]}`);
  onIndex(["read-tree", snapshot]);
  if (paths.size > 0)
    onIndex(["update-index", "-z", "--index-info"], indexInfo(paths, merged));
  const conflicted = stages.filter((line) => paths.has(pathOfStage(line)));
  return {
    tree: onIndex(["write-tree"]).trim(),
    unmerged: [...meta.unmerged.filter((line) => !paths.has(pathOfStage(line))), ...conflicted],
    conflicts: [...new Set(conflicted.map(pathOfStage))]
  };
}
function apply(dir, worktree, branch, head) {
  const at = (...a) => git(a, { cwd: worktree });
  const ref = `refs/heads/${branch}`;
  const listed = at("ls-remote", "--exit-code", "origin", ref);
  if (listed.code === 2)
    return { outcome: "nothing" };
  must(listed, "git ls-remote");
  const local = "refs/atomaton/rescue";
  must(at("fetch", "--quiet", "origin", `+${ref}:${local}`), `fetching ${branch}`);
  const meta = parseSnapshotMessage(must(at("log", "-1", "--format=%B", local), "git log"));
  if (meta === undefined)
    throw new Error(`the tip of ${branch} is not a snapshot`);
  const unrelated = [head, ...meta.mergeHeads].some((other) => at("merge-base", other, meta.head).code !== 0);
  if (unrelated && at("rev-parse", "--is-shallow-repository").stdout.trim() === "true") {
    must(at("fetch", "--quiet", "--unshallow", "origin", head, `+${ref}:${local}`), "deepening the checkout");
  }
  const filled = fillFromMerge(dir, worktree, local, meta);
  const side = must(git(["commit-tree", filled.tree, "-p", meta.head, "-m", "rescue"], {
    cwd: worktree,
    env: {
      GIT_AUTHOR_NAME: "atomaton",
      GIT_AUTHOR_EMAIL: "atomaton@users.noreply.github.com",
      GIT_COMMITTER_NAME: "atomaton",
      GIT_COMMITTER_EMAIL: "atomaton@users.noreply.github.com"
    }
  }), "git commit-tree").trim();
  const merged = at("merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", head, side);
  if (merged.code !== 0 && merged.code !== 1)
    must(merged, "git merge-tree");
  const [tree, ...conflicts] = fields(merged.stdout);
  const parts = fields(must(at("diff-tree", "-r", "-z", "--no-renames", "--name-status", head, tree), "git diff-tree"));
  const removed = [];
  const written = [];
  for (let i = 0;i + 1 < parts.length; i += 2)
    (parts[i] === "D" ? removed : written).push(parts[i + 1]);
  for (const path of removed)
    removePath(join(worktree, path));
  if (written.length > 0) {
    must(git(["--literal-pathspecs", "checkout", tree, "--pathspec-from-file=-", "--pathspec-file-nul"], {
      cwd: worktree,
      stdin: written.map((path) => `${path}\x00`).join("")
    }), "git checkout");
  }
  must(at("reset", "--quiet"), "git reset");
  const merging = restoreMerge(worktree, head, { ...meta, unmerged: filled.unmerged }, tree, [...removed, ...written]);
  return {
    outcome: "restored",
    runId: meta.runId,
    files: removed.length + written.length,
    conflicts: [...new Set([...conflicts, ...filled.conflicts])],
    merging,
    skipped: meta.skipped
  };
}
function removePath(path) {
  try {
    if (lstatSync(path).isDirectory())
      rmdirSync(path);
    else
      rmSync(path);
  } catch {}
}
function restoreMerge(worktree, head, meta, tree, changed) {
  const at = (...a) => git(a, { cwd: worktree });
  const open = meta.mergeHeads.filter((sha) => at("merge-base", "--is-ancestor", sha, head).code !== 0);
  if (open.length === 0)
    return false;
  for (const sha of open)
    must(at("cat-file", "-e", `${sha}^{commit}`), `the merged commit ${sha}`);
  const gitDir = join(worktree, ".git");
  mkdirSync(dirname(join(gitDir, "MERGE_HEAD")), { recursive: true });
  writeFileSync(join(gitDir, "MERGE_HEAD"), `${open.join(`
`)}
`);
  writeFileSync(join(gitDir, "MERGE_MSG"), `Merge the base branch
`);
  writeFileSync(join(gitDir, "MERGE_MODE"), "");
  const after = entriesOf(must(at("ls-tree", "-r", "-z", tree), "git ls-tree"));
  const before = entriesOf(must(at("ls-tree", "-r", "-z", head), "git ls-tree"));
  const gitlinks = changed.filter((path) => (after.get(path) ?? before.get(path))?.mode === GITLINK);
  if (gitlinks.length > 0) {
    must(git(["update-index", "-z", "--index-info"], { cwd: worktree, stdin: indexInfo(gitlinks, after) }), "git update-index");
  }
  const added = changed.filter((path) => !before.has(path) && after.has(path) && !gitlinks.includes(path));
  if (added.length > 0) {
    must(git(["--literal-pathspecs", "add", "--intent-to-add", "--force", "--pathspec-from-file=-", "--pathspec-file-nul"], {
      cwd: worktree,
      stdin: added.map((path) => `${path}\x00`).join("")
    }), "git add");
  }
  const entries = new Map;
  for (const entry of meta.unmerged) {
    const match = /^(\d{6}) ([0-9a-f]{40}) ([123])\t([\s\S]+)$/.exec(entry);
    if (match === null || at("cat-file", "-e", match[2]).code !== 0)
      continue;
    entries.set(match[4], [...entries.get(match[4]) ?? [], entry]);
  }
  if (entries.size > 0) {
    const info = [...entries].flatMap(([path, stages]) => [`0 ${ZERO}	${path}`, ...stages]).map((line) => `${line}\x00`);
    must(git(["update-index", "-z", "--index-info"], { cwd: worktree, stdin: info.join("") }), "git update-index");
  }
  return true;
}
var runName = (runId) => runId === "" ? "an earlier run" : `run ${runId}`;
function restoreNote(result, branch) {
  if (result.outcome === "nothing")
    return "";
  if (result.outcome === "failed") {
    return `\u26A0\uFE0F _The work saved on \`${branch}\` could not be put back into the work tree. The branch is left as it is, and this run's uncommitted work is not being saved._`;
  }
  const conflicts = result.conflicts.length > 0 ? ` Conflicts: ${pathList(result.conflicts)}.` : "";
  return `\u267B\uFE0F _This run started with the uncommitted work of ${runName(result.runId)}, restored from \`${branch}\` (${result.files} files).${conflicts}_`;
}
function restoreNotice(result, branch) {
  if (result.outcome === "nothing")
    return;
  if (result.outcome === "failed") {
    return `An earlier run left uncommitted work on \`${branch}\`, and it could not be put into the work tree ` + `(${result.why.slice(0, 500)}). Your own uncommitted work is not being saved this run, so commit early. ` + "Say in your report that the branch is still there.";
  }
  const lines = [
    `The work tree already holds the uncommitted work of ${runName(result.runId)}, which ended before it finished ` + `(${result.files} files, restored as uncommitted changes). Read \`git status\` and \`git diff\` before writing anything.`
  ];
  if (result.conflicts.length > 0) {
    lines.push(`The branch had moved on, and these conflict: ${pathList(result.conflicts, 50)}. Resolve the markers ` + "(a binary file holds this branch's version, without markers).");
  }
  if (result.merging)
    lines.push("A merge was under way and still is: `commit_and_push` closes it.");
  if (result.skipped.length > 0) {
    const held = result.merging ? " They hold what the merge itself gives, without the earlier run's edits." : "";
    lines.push(`Not saved, so not restored: ${pathList(result.skipped, 50)}.${held}`);
  }
  return lines.join(`
`);
}
function saveNote(result, branch) {
  if (result.outcome === "saved") {
    const skipped = result.skipped.length > 0 ? ` Not saved: ${pathList(result.skipped)}.` : "";
    return `\uD83D\uDCBE _This run did not finish. Its uncommitted work is saved on \`${branch}\`, and the next run of this agent here starts with it.${skipped}_`;
  }
  if (result.outcome === "failed") {
    return `\u26A0\uFE0F _This run's uncommitted work could not be saved at the end. \`${branch}\` holds the last snapshot taken while it ran, if there was one._`;
  }
  return "";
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
import { existsSync as existsSync2, readFileSync as readFileSync2, writeFileSync as writeFileSync2 } from "fs";
function appendSessionMessage(script, path, decide) {
  if (!existsSync2(path)) {
    console.error(`${script}: ${path} does not exist; nothing to do`);
    return;
  }
  const session = JSON.parse(readFileSync2(path, "utf8"));
  const append = decide(session);
  if (append === undefined)
    return;
  session.messages = [...session.messages ?? [], { role: "user", content: append.content }];
  const serialized = JSON.stringify(session, null, 2);
  writeFileSync2(path, serialized);
  const readBack = readFileSync2(path, "utf8");
  if (readBack !== serialized) {
    throw new Error(`${script}: ${path} does not hold the message just appended (wrote ${serialized.length} bytes, read back ${readBack.length})`);
  }
  console.error(`${script}: ${append.done}`);
}

// src/entrypoints/machinery/rescue-work-tree.ts
var ref = defineScript(import.meta.url);
var DEFAULT_INTERVAL_SECONDS = 60;
function note(dir, line) {
  if (line !== "")
    appendFileSync(notePath(dir), `${line}
`);
}
async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      mode: { type: "string" },
      dir: { type: "string" },
      worktree: { type: "string" },
      number: { type: "string" },
      agent: { type: "string" },
      "run-id": { type: "string" },
      session: { type: "string" },
      "interval-seconds": { type: "string" },
      "ended-because": { type: "string" }
    }
  });
  const dir = values.dir ?? "";
  const mode = values.mode;
  if (mode === "restore" && dir && values.worktree && values.number && values.agent && values.session) {
    const branch = rescueBranch(values.number, values.agent);
    const result = restoreRescue({ dir, worktree: values.worktree, branch, runId: values["run-id"] ?? "" });
    note(dir, restoreNote(result, branch));
    const notice = restoreNotice(result, branch);
    if (notice !== undefined) {
      appendSessionMessage("rescue-work-tree", values.session, () => ({ content: notice, done: `told the agent about ${branch}` }));
    }
    if (result.outcome === "failed")
      console.log(`::warning::could not restore ${branch}: ${result.why}`);
    else
      console.error(`rescue-work-tree: ${result.outcome} (${branch})`);
    return;
  }
  if (mode === "watch" && dir) {
    const interval = Number(values["interval-seconds"] ?? DEFAULT_INTERVAL_SECONDS) * 1000;
    for (;; ) {
      await Bun.sleep(interval);
      const result = syncRescue(dir);
      if (result.outcome === "off")
        return;
      if (result.outcome === "failed")
        console.error(`rescue-work-tree: ${result.why}`);
    }
  }
  if (mode === "finish" && dir) {
    const state = rescueState(dir);
    if (state === undefined)
      return;
    const normal = endedNormally(values["ended-because"]);
    const result = normal ? discardRescue(dir) : syncRescue(dir);
    if (result.outcome === "failed")
      console.log(`::warning::rescue of the work tree: ${result.why}`);
    if (!normal)
      note(dir, saveNote(result, state.branch));
    return;
  }
  console.error("usage: rescue-work-tree.ts --mode restore|watch|finish --dir DIR [...]");
  process.exit(2);
}
if (import.meta.main)
  await main();
export {
  ref
};
