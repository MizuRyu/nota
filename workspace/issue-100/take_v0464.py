import pathlib, sys

root = pathlib.Path(".github/atomaton")


def sub(path, old, new, count=1):
    p = root / path
    text = p.read_text()
    found = text.count(old)
    if found != count:
        sys.exit(f"{path}: expected {count}, found {found}: {old[:80]!r}")
    p.write_text(text.replace(old, new))


# --- atomaton.md
a = "agent-definitions/atomaton.md"
sub(a, "| Children remain pending on unmet dependencies |",
    "| A child came back unfinished, needing another issue | follow `A child that came back unfinished` |\n| Children remain pending on unmet dependencies |")
sub(a, "Never relaunch a closed or previously launched child.\n",
    "Never relaunch a closed or previously launched child, except an unfinished one, the way the section below says.\n")
sub(a, "call `create_pr(title=..., body=..., reviewer=...)` to open", "call `create_pr(title=..., body=..., reviewer=..., on_red=...)` to open")
sub(a, "an existing agent's name, which is dispatched once CI passes, or", "an existing agent's name, which is dispatched once CI passes (with `on_red` naming who is dispatched when it does not), or")
p = root / a
lines = p.read_text().split("\n")
i = next(n for n, l in enumerate(lines) if l.startswith("6. Once that pull request has merged"))
section = """
### A child that came back unfinished

A child that called `return_to_parent` is closed, and its work is not done: its report
names the issue it needs, #X. `request_close_issue` and `create_pr` are refused on
your issue while it stands. Take the first that applies:

- **The child is no longer needed:** `close_sub_issue` with the reason.
- **#X is still open:** commit and push, then a root issue calls `wait_for_issue` on
  #X, and a sub-issue calls `return_to_parent` with #X as `needs`.
- **#X was completed:** `merge_base_into_branch`, then
  `launch_sub_agent` with `reopen_note` (what changed, and what to continue from). The
  child continues on its own branch. If your issue is a sub-issue and its base still
  lacks the fix, call `return_to_parent` with #X as `needs` instead.
- **#X was closed without being completed:** `launch_sub_agent` with a `reopen_note`
  that says what to do instead. If there is no other way, that is a person's decision."""
lines[i + 1:i + 1] = section.split("\n")
p.write_text("\n".join(lines))

# --- designer.md
sub("agent-definitions/designer.md",
    "spends is the one `actions/checkout` left in the checkout's own `.git/config`.",
    "spends is the run's `GH_TOKEN`, which the server declares; no checkout keeps one.")

# --- engineer.md
e = "agent-definitions/engineer.md"
sub(e, "## Leaf Guard\n", """## After pushing to an open pull request, call `hand_off_after_ci`

**End a pull request run that pushed with
`hand_off_after_ci(on_green="reviewer", on_red="engineer", report=...)`** (`on_green`
being whichever agent the review names).
A push to an existing pull request schedules
nobody: `create_pr` names the next agents only when the pull request opens, and
taking it out of draft starts no agent either. The call starts `on_green` once CI
passes on your head and `on_red` once it fails, and your closing report goes in
`report`.

A closing `/reviewer` line does not wait for CI: it starts the reviewer at once.
Use it only when there is nothing for CI to judge, such as an answer to a review
that pushed nothing.

**Ending with "the reviewer gets it once the checks pass" and neither call is
wrong.** That sentence calls nobody: no agent starts, and the pull request waits
for a person.

## Leaf Guard
""")
sub(e, """6. Call `create_pr(title=..., body=..., reviewer="reviewer")`, with the
   behaviour and the verification in the body. `reviewer` is required, and it is
   one value: an existing agent's name — that agent is dispatched once CI passes —
   or `""` to hand the pull request to a person, told so on it and given the turn
   once CI is green. Then read""", """6. Call `create_pr(title=..., body=..., reviewer="reviewer", on_red="engineer")`,
   with the behaviour and the verification in the body. `reviewer` is required,
   and it is one value: an existing agent's name — that agent is dispatched once
   CI passes — or `""` to hand the pull request to a person, told so on it and
   given the turn once CI is green. With a name, `on_red` is required too: the
   agent dispatched when CI does not pass. Then read""")
sub(e, "| The deliverable is not code —", "| The pull request is already open and you pushed to it | `commit_and_push`, then `hand_off_after_ci` |\n| The deliverable is not code —")

# --- reviewer.md
r = "agent-definitions/reviewer.md"
p = root / r
lines = p.read_text().split("\n")
new = {
    "| `checks-missing` |": "| `checks-missing` | a required check has not run on the head commit | do not retry the merge: call `hand_off_after_ci` with `on_green=\"reviewer\"`, `on_red` naming the agent the body's `Opened by` line names (`reviewer` when it names none), and a `report` saying which check is missing. It waits for CI on the head, then starts that agent. Do not write a `/reviewer` line instead: it can start you before any check exists |",
    "| `checks-pending` |": "| `checks-pending` | a required check has not finished | the same: `hand_off_after_ci` as in the row above, with a `report` saying which check is pending |",
    "| `checks-stale` |": "| `checks-stale` | the mirror the ruleset reads holds an older verdict than CI's own run of the same name — CI has moved on and the check run the merge is judged by has not | alone, the same as the two rows above: `hand_off_after_ci`, with a `report` naming the check — the re-validation rewrites the mirror, and that call is what delivers the rewrite to you. Beside `checks-failing`, that row's return still wins |",
}
for prefix, row in new.items():
    hits = [n for n, l in enumerate(lines) if l.startswith(prefix)]
    assert len(hits) == 1, prefix
    lines[hits[0]] = row
p.write_text("\n".join(lines))

# --- prompt-template.md
t = "prompt-template.md"
sub(t, """  settle for a weaker check in its place. File an environment issue with
  `create_root_issue`, pass `waiting_issue` (this run's issue) when it cannot go on
  without it, report, and stop.
""", """  settle for a weaker check in its place. File an environment issue with
  `create_root_issue` with `defect: {source: "environment", kind: "missing"}`, and put
  what a reader needs in it. When this run's issue cannot go on without it, follow the
  next rule. Otherwise report, and stop.

**A fix that has to land on this repository's default branch is waited for by a root
issue only.** It never reaches a sub-issue's branch by waiting. When your issue cannot
go on without one, commit and push what is worth keeping, then make the call below; it
ends the run.

- A root issue waits: `waiting_issue` (this run's issue) on `create_root_issue` for a
  fix you are filing, `wait_for_issue` for one already filed.
- A sub-issue gives itself back to its parent: file the fix without `waiting_issue` if
  nobody has, then call `return_to_parent` with its number as `needs`. If that is
  refused because no agent launched your issue, call a person. Do not ask a person to
  create a sibling or to start the parent.
- A fix in another repository, or a person's decision, is waited for as before, by any
  issue, a sub-issue included: `waiting_issue` or `wait_for_issue` when an issue here
  stands for it, otherwise call the person.
- Never wait for an ancestor of your own issue, or for an issue that is waiting for
  yours. Neither resolves by itself.
""")

# --- environment skill
s = "skills/engineering/environment/SKILL.md"
p = root / s
text = p.read_text()
head, rest = text.split("**File an environment issue.**", 1)
_, tail = rest.split("Why an issue rather than a fix", 1)
p.write_text(head + """**File an environment issue.** Call `create_root_issue` for the gap with `defect: {source: "environment", kind: "missing"}`. Say what
is missing, what it is needed for, and where it belongs. When your issue cannot go on without
it, `commit_and_push` anything worth keeping first; what comes next **ends your run**.

- **Your issue is a root issue:** pass `waiting_issue` (the number of the issue you are working
  on, and no other) on that call, or call `wait_for_issue` if the gap is already filed. Your
  issue waits as it would for a child. When the environment issue is closed, the machinery
  comments on the waiting issue and starts an agent on it again. If it was not completed, the
  comment says so: decide whether to go on without the fix or change the plan.
- **Your issue is a sub-issue:** do not wait, because the fix never reaches your branch that
  way. File without `waiting_issue`, then call `return_to_parent` with the environment issue as
  `needs`.

When your issue can go on without it, report and stop.

Why an issue rather than a fix""" + tail)
sub(s, "and `environment.setup_commands` is read from the default branch.", "and `environment` is read from the default branch.")
sub(s, """  setup_commands:
    - sudo apt-get install -y libpq-dev
    - bun install""", """  system_commands:
    - sudo apt-get install -y libpq-dev
  setup_commands:
    - bun install""")
sub(s, "`setup_commands` run on every job. Something heavy", """The two are separate stages. `system_commands` run first, with `sudo`, in the
default branch's tree. `setup_commands` run after them in the work tree; in an
agent run they have no `sudo` and cannot write `$HOME`, `$GITHUB_ENV` or
`$GITHUB_PATH`. So a system package, a global install, or anything writing those
goes in `system_commands`. A `setup_commands` line that does one of those is
moved, not rewritten to get around it.

Both run on every job. Something heavy""")
sub(s, """**`reload_environment`.** It re-runs `environment.setup_commands` as a
privileged step against your current work tree, then starts a new run.""", """**`reload_environment`.** It runs both stages again, `setup_commands` against
your current work tree, then starts a new run.""")
sub(s, "`environment.setup_commands` and nothing else, so", "the `environment` commands and nothing else, so")

# --- pipeline-setup skill
s = "skills/delivery/pipeline-setup/SKILL.md"
sub(s, "environment:\n  setup_commands:\n    - bun install", "environment:\n  system_commands: []\n  setup_commands:\n    - bun install")
sub(s, "**A pull request that adds a dependency needs nothing extra.**", """`system_commands` run first, with `sudo`, in the default branch's tree: system
packages, global installs, writes to `$HOME`, `$GITHUB_ENV` or `$GITHUB_PATH`.
`setup_commands` installs what a tree declares and, in an agent run, has none of
those.

**A pull request that adds a dependency needs nothing extra.**""")
sub(s, "System packages belong here too, and only here.", "System packages belong in `system_commands`, and only there.")
p = root / s
text = p.read_text()
start = text.index("working tree, so `bun test` reads the change in place")
end = text.index("\n\n", start)
para = text[start:end]
assert "That is where a check that runs the project's own code belongs" in para, para
p.write_text(text[:start] + """working tree, so `bun test` reads the change in place with no credential in reach:
no `GH_TOKEN`. That is where a check that runs the project's own code belongs, which
is why most entries say nothing about secrets at all.

**That working tree is a checkout of one commit** (`fetch-depth: 1`): no tags, no
other branches. The secret scan fetches the history it reads by itself. A command
of yours that reads history (`git log`, `git blame`, `git describe`, a merge base)
has to fetch it, and can only on a public repository:
`git fetch --tags --unshallow origin`. On a private repository nothing can be
fetched; the job holds the history of HEAD and of the base branch (put there for the
scan), with no tags, no other branches, and file contents only for HEAD and this
branch's commits. A check that needs more belongs in `your_workflow`.""" + text[end:])

# --- explainer-video comment
sub("skills/design/explainer-video/scripts/deps.mjs", "(`environment.setup_commands` for a run, `pip --target`", "(`environment.system_commands` for a run, `pip --target`")

# --- delegates
for name in ["delegate", "delegate_large", "delegate_readonly", "delegate_readonly_large"]:
    f = f"delegates/{name}/tools.yaml"
    p = root / f
    text = p.read_text()
    n = text.count("      - run\n")
    assert n >= 1 and "--no-env-file" not in text, f
    text = text.replace("      - run\n", "      - --config=/dev/null\n      - --no-env-file\n      - run\n")
    assert text.count("${ATOMATON_MACHINERY_ROOT:-.}/") == n, f
    p.write_text(text.replace("${ATOMATON_MACHINERY_ROOT:-.}/", "${ATOMATON_MACHINERY_ROOT}/"))
print("ok")
