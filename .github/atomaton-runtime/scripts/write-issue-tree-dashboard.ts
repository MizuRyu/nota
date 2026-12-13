#!/usr/bin/env bun
// @bun

// src/entrypoints/machinery/write-issue-tree-dashboard.ts
import { parseArgs } from "util";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";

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
function graphqlArgs(query, variables) {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [key, value] of Object.entries(variables)) {
    args.push("-F", `${key}=${value}`);
  }
  return args;
}
function graphqlResult({ code, stdout, stderr }) {
  if (code !== 0) {
    throw new Error(`GraphQL query failed: ${stderr || stdout.slice(0, 200)}`);
  }
  const result = JSON.parse(stdout);
  if (result.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(result.errors)}`);
  }
  return result.data;
}
function ghGraphqlRead(query, variables = {}) {
  return graphqlResult(ghRead(...graphqlArgs(query, variables)));
}
function gitRun(...args) {
  return run(["git", ...args]);
}

// src/entrypoints/machinery/lib/script-ref.ts
import { basename } from "path";
import { fileURLToPath } from "url";

// src/domain/machinery/machinery-layout.ts
var USER_ROOT = ".github/atomaton";
var RUNTIME_ROOT = ".github/atomaton-runtime";
var CONFIG_FILE = `${USER_ROOT}/config.yaml`;
var AGENT_DEFINITIONS_DIR = `${USER_ROOT}/agent-definitions`;
var PROMPT_TEMPLATE = `${USER_ROOT}/prompt-template.md`;
var SKILLS_DIR = `${USER_ROOT}/skills`;
var TOOLS_DIR = `${RUNTIME_ROOT}/tools`;
var TOOL_DEFAULTS_FILE = `${TOOLS_DIR}/defaults.yaml`;
var DELEGATES_DIR = `${USER_ROOT}/delegates`;
var DELEGATES_FILE = `${DELEGATES_DIR}/delegates.yaml`;
var TOOL_HOOKS_DIR = `${TOOLS_DIR}/hooks`;
var TOOL_PACKAGES_FILE = `${TOOLS_DIR}/packages.json`;
var RULESETS_DIR = `${USER_ROOT}/rulesets`;
var SCRIPTS_DIR = `${RUNTIME_ROOT}/scripts`;
var CONFIG_DECLARATION = `${RUNTIME_ROOT}/config-declaration.json`;

// src/entrypoints/machinery/lib/script-ref.ts
function defineScript(importMetaUrl) {
  return { runtimePath: `${SCRIPTS_DIR}/${basename(fileURLToPath(importMetaUrl))}` };
}

// src/domain/record/issue-tree-dashboard.ts
var STATE_ORDER = ["done", "open", "running", "needs"];
var STATE_WORD = {
  needs: "needs you",
  running: "running",
  open: "open",
  done: "done"
};
function classifyState(issue) {
  if (issue.state === "CLOSED")
    return "done";
  if (issue.labels.includes("atomaton/waiting-for-person"))
    return "needs";
  if (issue.labels.includes("atomaton/in-progress"))
    return "running";
  return "open";
}
function strongestState(states) {
  let best = "done";
  for (const s of states)
    if (STATE_ORDER.indexOf(s) > STATE_ORDER.indexOf(best))
      best = s;
  return best;
}
function ageOf(updatedAt, now) {
  const minutes = Math.max(1, Math.round((now - Date.parse(updatedAt)) / 60000));
  if (minutes < 60)
    return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24)
    return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}
function escapeHtml(s) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
function buildForest(issues) {
  const nodes = new Map(issues.map((i) => [i.number, toNode(i)]));
  const roots = [];
  for (const node of nodes.values()) {
    const parent = node.issue.parentNumber !== undefined ? nodes.get(node.issue.parentNumber) : undefined;
    if (parent)
      parent.children.push(node);
    else
      roots.push(node);
  }
  for (const node of roots)
    recomputeDominant(node);
  const sort = (a, b) => STATE_ORDER.indexOf(b.dominant) - STATE_ORDER.indexOf(a.dominant) || Date.parse(b.issue.updatedAt) - Date.parse(a.issue.updatedAt);
  for (const node of nodes.values())
    node.children.sort(sort);
  roots.sort(sort);
  return roots;
}
function toNode(issue) {
  const state = classifyState(issue);
  return { issue, state, dominant: state, children: [] };
}
function recomputeDominant(node) {
  node.dominant = strongestState([node.state, ...node.children.map(recomputeDominant)]);
  return node.dominant;
}
function prChip(pr) {
  if (pr.state === "MERGED") {
    return `<span class="pr merged"><span class="mark">\u2713</span><span class="n">#${pr.number}</span>merged</span>`;
  }
  if (pr.state === "CLOSED") {
    return `<span class="pr"><span class="mark">\u2715</span><span class="n">#${pr.number}</span>closed</span>`;
  }
  if (pr.draft) {
    return `<span class="pr draft"><span class="mark">\u25CC</span><span class="n">#${pr.number}</span>draft</span>`;
  }
  if (pr.checks === "FAILURE") {
    return `<span class="pr failing"><span class="mark">\u2717</span><span class="n">#${pr.number}</span>checks failing</span>`;
  }
  if (pr.checks === "SUCCESS" || pr.checks === "PENDING") {
    return `<span class="pr"><span class="mark">\u25F7</span><span class="n">#${pr.number}</span>review</span>`;
  }
  return `<span class="pr"><span class="mark">\u25F7</span><span class="n">#${pr.number}</span>open</span>`;
}
var PRS_NONE = `<span class="none">\u2014</span>`;
function prsCell(prs) {
  if (prs.length === 0)
    return PRS_NONE;
  return `<span class="prs">${prs.map(prChip).join("")}</span>`;
}
function meter(children) {
  if (children.length === 0)
    return "";
  const perState = new Map;
  for (const child of children)
    perState.set(child.state, (perState.get(child.state) ?? 0) + 1);
  const segments = STATE_ORDER.slice().reverse().map((state) => {
    const count = perState.get(state);
    if (!count)
      return "";
    const cssVar = { needs: "need-bar", running: "run-bar", open: "open-bar", done: "done-bar" }[state];
    return `<i style="flex:${count};background:var(--${cssVar})"></i>`;
  }).join("");
  const done = perState.get("done") ?? 0;
  return `<span class="meter">${segments}</span><span class="t">${done}/${children.length}</span>`;
}
function row(node, now, isRoot) {
  const { issue, state, dominant } = node;
  const hasChildren = node.children.length > 0;
  const rootClass = isRoot ? " root" : "";
  const doneClass = state === "done" ? " done" : "";
  if (!hasChildren) {
    return [
      `      <div class="row${rootClass}${doneClass}">`,
      `        <span class="caret"></span>`,
      `        <span class="state ${state}"><span class="pip" style="background:${pipColor(state)}"></span>${STATE_WORD[state]}</span>`,
      `        <span class="issue"><span class="num">#${issue.number}</span><span class="ttl">${escapeHtml(issue.title)}</span></span>`,
      `        <span class="prog"></span>`,
      `        <span class="prs">${prsCell(issue.prs)}</span>`,
      `        <span class="age">${ageOf(issue.updatedAt, now)}</span>`,
      `      </div>`
    ].join(`
`);
  }
  const line = [
    `        <summary class="row${rootClass}${doneClass}">`,
    `          <span class="caret"></span>`,
    `          <span class="state ${dominant}"><span class="pip" style="background:${pipColor(dominant)}"></span>${STATE_WORD[dominant]}</span>`,
    `          <span class="issue"><span class="num">#${issue.number}</span><span class="ttl">${escapeHtml(issue.title)}</span></span>`,
    `          <span class="prog">${meter(node.children)}</span>`,
    `          <span class="prs">${prsCell(issue.prs)}</span>`,
    `          <span class="age">${ageOf(issue.updatedAt, now)}</span>`,
    `        </summary>`
  ].join(`
`);
  if (!hasChildren)
    return line;
  return [
    `      <details class="node" open>`,
    line,
    `        <div class="children">`,
    node.children.map((c) => childRow(c, now)).join(`
`),
    `        </div>`,
    `      </details>`
  ].join(`
`);
}
function childRow(node, now) {
  const { issue, state, dominant } = node;
  const doneClass = state === "done" ? " done" : "";
  if (node.children.length === 0) {
    return [
      `          <div class="row${doneClass}">`,
      `            <span class="caret"></span>`,
      `            <span class="state ${state}"><span class="pip" style="background:${pipColor(state)}"></span>${STATE_WORD[state]}</span>`,
      `            <span class="issue"><span class="num">#${issue.number}</span><span class="ttl">${escapeHtml(issue.title)}</span></span>`,
      `            <span class="prog"></span>`,
      `            <span class="prs">${prsCell(issue.prs)}</span>`,
      `            <span class="age">${ageOf(issue.updatedAt, now)}</span>`,
      `          </div>`
    ].join(`
`);
  }
  return [
    `<details class="node" open>`,
    `            <summary class="row${doneClass}">`,
    `              <span class="caret"></span>`,
    `              <span class="state ${dominant}"><span class="pip" style="background:${pipColor(dominant)}"></span>${STATE_WORD[dominant]}</span>`,
    `              <span class="issue"><span class="num">#${issue.number}</span><span class="ttl">${escapeHtml(issue.title)}</span></span>`,
    `              <span class="prog">${meter(node.children)}</span>`,
    `              <span class="prs">${prsCell(issue.prs)}</span>`,
    `              <span class="age">${ageOf(issue.updatedAt, now)}</span>`,
    `            </summary>`,
    `            <div class="children">`,
    node.children.map((c) => childRow(c, now)).join(`
`),
    `            </div>`,
    `          </details>`
  ].join(`
`);
}
function pipColor(state) {
  return { needs: "var(--need)", running: "var(--run)", open: "var(--open)", done: "#A2AAB6" }[state];
}
var CSS = String.raw`
  :root{
    --ground:#F6F7F9; --paper:#FFFFFF; --line:#E5E8ED; --line-soft:#EEF0F3;
    --ink:#15191F; --ink2:#5A6472; --ink3:#6B7280;
    /* live work owns the colour; done recedes. Every state keeps a word. */
    --run:#1D4ED8; --run-bg:#E9EFFD; --run-bar:#A9BEF2;
    --need:#B42318; --need-bg:#FDECEA; --need-bar:#F0A79B;
    --open:#0F7A48; --open-bg:#E7F4EC; --open-bar:#9CCFB5;
    --done:#5A6472; --done-bg:#F1F2F4; --done-bar:#D5DAE2;
    --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace;
    --sans: system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans JP", sans-serif;
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--ground);color:var(--ink);font:13px/1.5 var(--sans)}
  .wrap{max-width:1280px;margin:0 auto;padding:0 28px}

  header.bar{background:var(--paper);border-bottom:1px solid var(--line)}
  .bar-inner{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;padding:18px 28px 15px}
  .repo{font:11px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink3)}
  h1{margin:7px 0 0;font-size:21px;line-height:1.15;font-weight:600;letter-spacing:-.01em}
  .bar-meta{text-align:right;font-size:11.5px;color:var(--ink3);line-height:1.7}
  .bar-meta b{color:var(--ink2);font-weight:500;font-family:var(--mono)}

  .summary{display:flex;align-items:center;gap:8px;padding:16px 0 14px;flex-wrap:wrap}
  .count{display:inline-flex;align-items:center;gap:7px;padding:5px 11px 5px 9px;border:1px solid var(--line);
         background:var(--paper);border-radius:999px;font-size:12px;color:var(--ink2)}
  .count .n{font:600 12px/1 var(--mono);color:var(--ink)}
  .count .pip{width:7px;height:7px;border-radius:50%}
  .count.all{color:var(--ink);border-color:#C9CFD8;box-shadow:0 1px 2px rgba(16,24,40,.06)}
  .lede{margin:0 0 12px;font-size:12px;color:var(--ink3)}

  .tree{background:var(--paper);border:1px solid var(--line);border-radius:10px;margin-bottom:10px}
  .row{display:grid;grid-template-columns:14px 86px minmax(0,1fr) 80px 250px 46px;align-items:center;gap:14px;
       padding:9px 14px 9px 10px}
  .row > .caret{grid-column:1}
  .row > .state{grid-column:2}
  .row > .issue{grid-column:3}
  .row > .prog{grid-column:4}
  .row > .prs{grid-column:5}
  .row > .age{grid-column:6}
  .row{border-top:1px solid var(--line-soft)}
  .tree > details > summary.row{border-top:none}
  .row.needs{background:#FFFCFB}
  .row.root{padding-top:11px;padding-bottom:11px}
  .row.root .ttl{font-size:14px;font-weight:600;letter-spacing:-.005em}

  details.node{margin:0}
  details.node > summary{list-style:none;cursor:pointer}
  details.node > summary::-webkit-details-marker{display:none}
  details.node > summary::marker{content:""}
  .caret{position:relative;height:14px}
  details.node > summary .caret::before{content:"";position:absolute;left:2px;top:4px;width:5px;height:5px;
    border-right:1.5px solid #7A8291;border-bottom:1.5px solid #7A8291;transform:rotate(45deg);transition:transform .12s}
  details.node:not([open]) > summary .caret::before{transform:rotate(-45deg)}
  details.node > summary:hover .caret::before{border-color:var(--ink2)}

  .state{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:5px;
         font-size:11.5px;font-weight:500;white-space:nowrap;width:fit-content}
  .state .pip{width:6px;height:6px;border-radius:50%;flex:none}
  .state.needs{color:var(--need);background:var(--need-bg)}
  .state.running{color:var(--run);background:var(--run-bg)}
  .state.open{color:var(--open);background:var(--open-bg)}
  .state.done{color:var(--done);background:var(--done-bg)}

  .issue{display:flex;align-items:center;gap:9px;min-width:0}
  .num{font:12px/1 var(--mono);color:var(--ink3);flex:none}
  .row.root .num{color:var(--ink2)}
  .ttl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
  .row.done .ttl{color:var(--ink2)}

  .prog{display:flex;align-items:center;gap:7px}
  .meter{display:flex;width:46px;height:6px;border-radius:3px;overflow:hidden;background:#E6E9ED;flex:none}
  .meter i{display:block;height:100%}
  .prog .t{font:11px/1 var(--mono);color:var(--ink3)}

  .children{margin-left:22px;border-left:1px solid var(--line)}
  .children .row{padding-left:14px}
  .children .ttl{font-size:12.5px}
  .children .children{margin-left:14px}

  .prs{display:flex;gap:6px;flex-wrap:wrap}
  .pr{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:5px;font-size:11.5px;
      border:1px solid var(--line);color:var(--ink2);background:#fff;white-space:nowrap}
  .pr .n{font:600 11px/1 var(--mono);color:var(--ink)}
  .pr .mark{font-size:10px;line-height:1}
  .pr.merged{border-color:#BFDCCB;color:#0F7A48;background:#F4FAF6}
  .pr.merged .n{color:#0F7A48}
  .pr.failing{border-color:#F0C3BC;color:var(--need);background:#FEF6F5}
  .pr.failing .n{color:var(--need)}
  .pr.draft{border-style:dashed}
  .none{color:#CDD2DA;font-size:12px}

  .age{font:11.5px/1 var(--mono);color:var(--ink3);text-align:right}

  .fold{display:flex;align-items:center;gap:9px;padding:11px 14px;background:var(--paper);border:1px solid var(--line);
        border-radius:10px;color:var(--ink2);font-size:12px}
  .fold .tri{color:var(--ink3);font-size:10px}
  .fold b{font-weight:600;color:var(--ink)}

  @media (max-width: 1080px){
    .wrap{padding:0 14px}
    .bar-inner{flex-direction:column;align-items:flex-start;gap:7px;padding:14px 14px 12px}
    .bar-meta{text-align:left}
    .summary{padding:12px 0 10px}
    .lede{margin-bottom:10px}
    .row{grid-template-columns:14px auto minmax(0,1fr) auto;align-items:start;gap:3px 10px;padding:9px 12px 9px 10px}
    .row > .caret{grid-column:1;grid-row:1;padding-top:5px}
    .row > .state{grid-column:2;grid-row:1}
    .row > .issue{grid-column:3;grid-row:1;align-items:baseline}
    .row > .age{grid-column:4;grid-row:1}
    .row > .prog{grid-column:2;grid-row:2;grid-column-end:4}
    .row > .prs{grid-column:2;grid-row:3;grid-column-end:5}
    .issue .ttl{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
    .children{margin-left:16px}
    .children .row{padding-left:8px}
    .children .children{margin-left:8px}
  }

  footer{margin:22px 0 44px;color:var(--ink3);font-size:11.5px;display:flex;gap:18px;flex-wrap:wrap;align-items:center}
  .legend{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
  .legend span{display:inline-flex;align-items:center;gap:6px}
  .legend i{width:7px;height:7px;border-radius:50%;display:inline-block}
`;
function renderDashboard(issues, meta, now) {
  const forest = buildForest(issues);
  const open = forest.filter((n) => n.dominant !== "done");
  const folded = forest.filter((n) => n.dominant === "done");
  const all = issues.length;
  const prTotal = issues.reduce((n, i) => n + i.prs.length, 0);
  const byState = { needs: 0, running: 0, open: 0, done: 0 };
  for (const node of forest)
    byState[node.dominant] += 1;
  const trees = open.length === 0 ? `  <p class="lede">No open trees.</p>
` : open.map((n) => [
    `  <section class="tree">`,
    row(n, now, true),
    `  </section>`
  ].join(`
`)).join(`
`) + `
`;
  const fold = folded.length === 0 ? "" : (() => {
    const sorted = folded.slice().sort((a, b) => Date.parse(b.issue.updatedAt) - Date.parse(a.issue.updatedAt));
    const recent = sorted[0];
    if (!recent)
      return "";
    const n = folded.reduce((c, node) => c + 1 + countAll(node), 0);
    return [
      `  <div class="fold">`,
      `    <span class="tri">\u25B8</span>`,
      `    <span><b>${n} done issues</b> folded away \xB7 the most recent, <span style="font-family:var(--mono)">#${recent.issue.number}</span> ${escapeHtml(recent.issue.title)}, ${ageOf(recent.issue.updatedAt, now)} ago</span>`,
      `  </div>`
    ].join(`
`) + `
`;
  })();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(meta.repo)} \u2014 issue trees</title>
<style>${CSS}</style>
</head>
<body>

<header class="bar">
  <div class="wrap bar-inner">
    <div>
      <div class="repo">${escapeHtml(meta.repo)}</div>
      <h1>Issue trees</h1>
    </div>
    <div class="bar-meta">
      Updated ${meta.generatedAtUtc} UTC \xB7 run <b>#${escapeHtml(meta.runNumber)}</b><br>
      ${open.length} trees \xB7 ${all} issues \xB7 ${prTotal} pull requests
    </div>
  </div>
</header>

<main class="wrap">
  <div class="summary">
    <span class="count all">All <span class="n">${all}</span></span>
    <span class="count"><span class="pip" style="background:var(--need)"></span>Needs you <span class="n">${byState.needs}</span></span>
    <span class="count"><span class="pip" style="background:var(--run)"></span>Running <span class="n">${byState.running}</span></span>
    <span class="count"><span class="pip" style="background:var(--open)"></span>Open <span class="n">${byState.open}</span></span>
    <span class="count"><span class="pip" style="background:#A2AAB6"></span>Done <span class="n">${byState.done}</span></span>
  </div>
  <p class="lede">One line is one issue and the pull request that delivers it; the bar counts that issue's own sub-issues. Fold a row by clicking it.</p>

${trees}${fold}
  <footer>
    <div class="legend">
      <span><i style="background:var(--need)"></i>needs you</span>
      <span><i style="background:var(--run)"></i>running</span>
      <span><i style="background:var(--open)"></i>open</span>
      <span><i style="background:#A2AAB6"></i>done</span>
    </div>
    <span>Generated by Atomaton at the start and end of every run \xB7 issues and pull requests as of ${meta.generatedAtUtc} UTC</span>
  </footer>
</main>
</body>
</html>
`;
}
function countAll(node) {
  return node.children.reduce((c, child) => c + 1 + countAll(child), 0);
}

// src/domain/machinery/dashboard.ts
var DASHBOARD_BRANCH = "atomaton-dashboard";
var DASHBOARD_PATH = "index.html";

// src/entrypoints/machinery/write-issue-tree-dashboard.ts
var ref = defineScript(import.meta.url);
var BRANCH = DASHBOARD_BRANCH;
var CLOSED_CEILING = 400;
var MAX_PAGES = 60;
function repoCoordinates(repo) {
  const [owner, name] = repo.split("/", 2);
  if (!owner || !name)
    throw new Error(`--repo must be OWNER/REPO, got ${repo}`);
  return { owner, name };
}
var ISSUES_QUERY = `
  query($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      issues(first: 80, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, CLOSED]) {
        pageInfo { hasNextPage endCursor }
        nodes { number title state updatedAt labels(first: 40) { nodes { name } } parent { number } }
      }
    }
  }`;
var PRS_QUERY = `
  query($owner: String!, $name: String!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequests(first: 80, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}, states: [OPEN, MERGED, CLOSED]) {
        pageInfo { hasNextPage endCursor }
        nodes {
          number state isDraft updatedAt body headRefName
          commits(last: 1) { nodes { commit { status { state } checkSuites(first: 10) { nodes { conclusion } } } } }
        }
      }
    }
  }`;
function walk(kind, coords) {
  const issues = [];
  const prs = [];
  let cursor = null;
  for (let page = 0;page < MAX_PAGES; page++) {
    const data = ghGraphqlRead(kind === "issues" ? ISSUES_QUERY : PRS_QUERY, {
      owner: coords.owner,
      name: coords.name,
      cursor: cursor ?? ""
    });
    const conn = data.repository?.[kind];
    if (!conn)
      break;
    if (kind === "issues")
      issues.push(...conn.nodes);
    else
      prs.push(...conn.nodes);
    if (!conn.pageInfo.hasNextPage || conn.pageInfo.endCursor === null)
      break;
    cursor = conn.pageInfo.endCursor;
    if (kind === "issues") {
      const closed = issues.filter((i) => i.state === "CLOSED").length;
      if (closed >= CLOSED_CEILING)
        break;
    }
  }
  return { issues, prs };
}
function checksOf(pr) {
  const commit = pr.commits.nodes[0]?.commit;
  const status = commit?.status?.state ?? "PENDING";
  const conclusions = commit?.checkSuites?.nodes.map((s) => s.conclusion) ?? [];
  if (status === "FAILURE" || status === "ERROR" || conclusions.some((c) => c === "FAILURE" || c === "TIMED_OUT" || c === "CANCELLED" || c === "ACTION_REQUIRED")) {
    return "FAILURE";
  }
  if (status === "SUCCESS" && (conclusions.length === 0 || conclusions.every((c) => c === "SUCCESS" || c === "SKIPPED" || c === "NEUTRAL"))) {
    return "SUCCESS";
  }
  if (status === "PENDING" || status === "EXPECTED" || conclusions.length === 0)
    return "PENDING";
  return "PENDING";
}
function issuesForPr(pr) {
  const found = new Set;
  const branch = /(?:^|\/)issue-(\d+)(?:$|-)/.exec(pr.headRefName);
  if (branch)
    found.add(Number(branch[1]));
  for (const m of pr.body.matchAll(/(?:close[sd]?|fix(?:e[sd]?)?|resolve[sd]?)\s+#(\d+)/gi)) {
    found.add(Number(m[1]));
  }
  return [...found];
}
function collectIssues(coords) {
  const { issues: rawIssues } = walk("issues", coords);
  const prWalk = walk("pullRequests", coords);
  const prData = prWalk.prs.map((pr) => ({
    number: pr.number,
    state: pr.state,
    draft: pr.isDraft,
    checks: checksOf(pr),
    links: issuesForPr(pr)
  }));
  const issueNumbers = new Set(rawIssues.map((i) => i.number));
  const byIssue = new Map;
  for (const pr of prData) {
    for (const n of pr.links) {
      if (!issueNumbers.has(n))
        continue;
      const list = byIssue.get(n) ?? [];
      list.push({ number: pr.number, state: pr.state, draft: pr.draft, checks: pr.checks });
      byIssue.set(n, list);
    }
  }
  const issues = rawIssues.map((i) => ({
    number: i.number,
    title: i.title,
    labels: i.labels.nodes.map((l) => l.name),
    updatedAt: i.updatedAt,
    state: i.state,
    parentNumber: i.parent?.number ?? undefined,
    prs: byIssue.get(i.number) ?? []
  }));
  const prCount = prData.length;
  return { issues, prCount };
}
function utcClock(now) {
  return new Date(now).toISOString().slice(11, 16);
}
function log(message) {
  console.error(`[dashboard] ${message}`);
}
function pushPage(html, message) {
  const worktreeDir = mkdtempSync(`${tmpdir()}/atomaton-dashboard-wt-`);
  const inTree = (...args) => gitRun("-C", worktreeDir, ...args);
  const writeAndCommit = () => {
    writeFileSync(`${worktreeDir}/${DASHBOARD_PATH}`, html);
    inTree("add", DASHBOARD_PATH);
    if (inTree("diff", "--cached", "--quiet").code === 0)
      return;
    if (inTree("commit", "-m", message).code !== 0)
      return "could not commit the page";
    return;
  };
  try {
    if (gitRun("ls-remote", "--exit-code", "origin", BRANCH).code !== 0) {
      gitRun("config", "user.email", "action@github.com");
      gitRun("config", "user.name", "GitHub Actions");
      const treeCommit = gitRun("commit-tree", "4b825dc642cb6eb9a060e54bf8d69288fbee4904", "-m", `init: ${BRANCH} dashboard`);
      if (treeCommit.code !== 0 || !treeCommit.stdout) {
        return `could not start ${BRANCH}: commit-tree failed ${treeCommit.stderr || treeCommit.stdout || "(no output)"}`;
      }
      const created = gitRun("push", "origin", `${treeCommit.stdout}:refs/heads/${BRANCH}`);
      if (created.code !== 0)
        return `could not create ${BRANCH}: ${created.stderr || created.stdout}`;
    }
    const fetched = gitRun("fetch", "origin", BRANCH);
    if (fetched.code !== 0)
      return `could not fetch ${BRANCH}: ${fetched.stderr || fetched.stdout}`;
    if (gitRun("worktree", "add", "--detach", worktreeDir, `origin/${BRANCH}`).code !== 0) {
      return `could not check out ${BRANCH}`;
    }
    inTree("config", "user.email", "action@github.com");
    inTree("config", "user.name", "GitHub Actions");
    const committed = writeAndCommit();
    if (committed)
      return committed;
    const pushed = inTree("push", "origin", `HEAD:${BRANCH}`);
    if (pushed.code !== 0) {
      inTree("fetch", "origin", BRANCH);
      inTree("reset", "--hard", `origin/${BRANCH}`);
      const again = writeAndCommit();
      if (again)
        return again;
      const retried = inTree("push", "origin", `HEAD:${BRANCH}`);
      if (retried.code !== 0)
        return `could not push to ${BRANCH}: ${retried.stderr || retried.stdout}`;
    }
    return;
  } finally {
    rmSync(worktreeDir, { recursive: true, force: true });
  }
}
async function main() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      repo: { type: "string" },
      "run-number": { type: "string" },
      stdout: { type: "boolean", default: false }
    }
  });
  const repo = values.repo ?? process.env.GITHUB_REPOSITORY ?? "";
  if (!repo)
    throw new Error("no --repo and no GITHUB_REPOSITORY: nowhere to read the issues from");
  const runNumber = values["run-number"] ?? process.env.GITHUB_RUN_NUMBER ?? "unknown";
  const now = Date.now();
  const coords = repoCoordinates(repo);
  const { issues } = collectIssues(coords);
  const meta = {
    repo,
    generatedAtUtc: utcClock(now),
    runNumber: String(runNumber)
  };
  const html = renderDashboard(issues, meta, now);
  if (values.stdout) {
    console.log(html);
    return;
  }
  const why = pushPage(html, `dashboard: after run ${runNumber} (${issues.length} issues)`);
  if (why) {
    console.log(`::warning::Issue tree dashboard not written: ${why}`);
    log(`not written: ${why}`);
  } else {
    log(`wrote ${DASHBOARD_PATH} to ${BRANCH} (${issues.length} issues)`);
  }
}
if (import.meta.main) {
  main().catch((error) => {
    console.log(`::warning::Issue tree dashboard not written: ${error instanceof Error ? error.message : String(error)}`);
  });
}
export {
  checksOf,
  collectIssues,
  issuesForPr,
  ref,
  repoCoordinates
};
