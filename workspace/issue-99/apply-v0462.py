from pathlib import Path

root = Path("/home/runner/work/nota/nota/.github/atomaton")


def sub(path, old, new):
    p = root / path
    t = p.read_text()
    assert t.count(old) == 1, (path, old[:60], t.count(old))
    p.write_text(t.replace(old, new))


def between(path, start, end, new):
    """Replace from `start` up to (not including) `end`."""
    p = root / path
    t = p.read_text()
    assert t.count(start) == 1, (path, start[:60])
    a = t.index(start)
    b = t.index(end, a)
    p.write_text(t[:a] + new + t[b:])


A = "agent-definitions/atomaton.md"
between(A, "Never accept \"this environment does not have it\"", "\n\n", """Never accept "this environment does not have it" as a premise of a decomposition — a tool, device, emulator, skill, agent or prompt the work needs to be verified. File an environment issue first with `create_root_issue` (`defect: {source: "environment", kind: "missing"}`), and do not launch a child that needs it. A root issue passes `waiting_issue` (this run's own issue): that call ends your run, and you are resumed when the environment issue closes. If it closed as completed, launch the children then; otherwise the resume says so, and you change the plan or ask a person. A sub-issue files it without `waiting_issue` and calls `return_to_parent` with it as `needs`. The environment issue's deliverable is a change under `.github/atomaton/**`, which a person merges; hand it to `engineer` knowing that.""") if "Never accept \"this environment does not have it\"" in (root / A).read_text() else print("SKIP atomaton env paragraph: absent")
sub(A, "| Children remain pending on unmet dependencies |", "| A child came back unfinished, needing another issue | follow `A child that came back unfinished` |\n| Children remain pending on unmet dependencies |")
sub(A, "Never relaunch a closed or previously launched child.", "Never relaunch a closed or previously launched child, except an unfinished one, the way the section below says.")
sub(A, "call `create_pr(title=..., body=..., reviewer=...)` to open", "call `create_pr(title=..., body=..., reviewer=..., on_red=...)` to open")
sub(A, "an existing agent's name, which is dispatched once CI passes, or `\"\"`", "an existing agent's name, which is dispatched once CI passes (with `on_red` naming who is dispatched when it does not), or `\"\"`")
sub(A, "`request_close_issue` carries the consolidated result in `summary`.", """### A child that came back unfinished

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
  that says what to do instead. If there is no other way, that is a person's decision.

`request_close_issue` carries the consolidated result in `summary`.""")

# The two launch rules: the release edits the second; this tree may not have it.
text = (root / A).read_text()
if "both refuse a launched child, whose plan is changed on its own thread." in text:
    sub(A, "whose plan is changed on its own thread.", "whose plan is changed on its own thread. The exception is an unfinished child, which `close_sub_issue` withdraws.")
else:
    print("SKIP atomaton launch rules: absent")

sub("agent-definitions/designer.md", "spends is the one `actions/checkout` left in the checkout's own `.git/config`.", "spends is the run's `GH_TOKEN`, which the server declares; no checkout keeps one.")

E = "agent-definitions/engineer.md"
sub(E, "## Leaf Guard\n", """## After pushing to an open pull request, call `hand_off_after_ci`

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
between(E, "6. Call `create_pr(", "Then read `validation_dispatched`", """6. Call `create_pr(title=..., body=..., reviewer="reviewer", on_red="engineer")`,
   with the behaviour and the verification in the body. `reviewer` is required,
   and it is one value: an existing agent's name — that agent is dispatched once
   CI passes — or `""` to hand the pull request to a person, told so on it and
   given the turn once CI is green. With a name, `on_red` is required too: the
   agent dispatched when CI does not pass. """)
sub(E, "| The deliverable is not code —", "| The pull request is already open and you pushed to it | `commit_and_push`, then `hand_off_after_ci` |\n| The deliverable is not code —")

R = "agent-definitions/reviewer.md"
between(R, "| `checks-missing` |", "| `checks-failing` |", """| `checks-missing` | a required check has not run on the head commit | do not retry the merge: call `hand_off_after_ci` with `on_green="reviewer"`, `on_red` naming the agent the body's `Opened by` line names (`reviewer` when it names none), and a `report` saying which check is missing. It waits for CI on the head, then starts that agent. Do not write a `/reviewer` line instead: it can start you before any check exists |
| `checks-pending` | a required check has not finished | the same call as the row above, with a `report` saying which check is pending |
""")

P = "prompt-template.md"
between(P, "- Something the work needs in order to be verified", "**The reason outlives", """- Something the work needs in order to be verified or reproduced is not in this
  environment — a tool, a device, an emulator, a skill, an agent, a prompt. Do not
  settle for a weaker check in its place. File an environment issue with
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
sub(P, "To hand the work to a colleague, write\n", """A line naming an agent starts it at once, without waiting for CI. When who goes next
depends on CI's answer on your push, call `hand_off_after_ci` instead: it names one
agent for green and one for red, takes your report, and ends the run.

To hand the work to a colleague, write
""")

for d in ["delegate", "delegate_large", "delegate_readonly", "delegate_readonly_large"]:
    p = root / "delegates" / d / "tools.yaml"
    t = p.read_text()
    n = t.count("      - run\n")
    assert n >= 1
    t = t.replace("      - run\n", "      - --config=/dev/null\n      - --no-env-file\n      - run\n")
    assert t.count("${ATOMATON_MACHINERY_ROOT:-.}") == n
    p.write_text(t.replace("${ATOMATON_MACHINERY_ROOT:-.}", "${ATOMATON_MACHINERY_ROOT}"))

S = "skills/delivery/pipeline-setup/SKILL.md"
sub(S, "environment:\n  setup_commands:\n    - bun install", "environment:\n  system_commands: []\n  setup_commands:\n    - bun install")
sub(S, "**A pull request that adds a dependency needs nothing extra.**", """`system_commands` run first, with `sudo`, in the default branch's tree: system
packages, global installs, writes to `$HOME`, `$GITHUB_ENV` or `$GITHUB_PATH`.
`setup_commands` installs what a tree declares and, in an agent run, has none of
those.

**A pull request that adds a dependency needs nothing extra.**""")
sub(S, "System packages belong here too, and only here.", "System packages belong in `system_commands`, and only there.")
between(S, "An entry that names **no** secret is the other way round", "**`tools.secrets` needs", """An entry that names **no** secret is the other way round — the pull request is its
working tree, so `bun test` reads the change in place with no credential in reach:
no `GH_TOKEN`. That is where a check that runs the project's own code belongs, which
is why most entries say nothing about secrets at all.

**That working tree is a checkout of one commit** (`fetch-depth: 1`): no tags, no
other branches. The secret scan fetches the history it reads by itself. A command
of yours that reads history (`git log`, `git blame`, `git describe`, a merge base)
has to fetch it, and can only on a public repository:
`git fetch --tags --unshallow origin`. On a private repository nothing can be
fetched; the job holds the history of HEAD and of the base branch (put there for the
scan), with no tags, no other branches, and file contents only for HEAD and this
branch's commits. A check that needs more belongs in `your_workflow`.

""")

sub("skills/design/explainer-video/scripts/deps.mjs", "`environment.setup_commands` for a run", "`environment.system_commands` for a run")

V = "skills/engineering/environment/SKILL.md"
between(V, "**File an environment issue.**", "Why an issue rather than", """**File an environment issue.** `create_root_issue` is for the tools and the environment only; a defect in the code of the tree you work in goes in your report on your own issue or pull request, with the turn left to a person, not into a parentless issue. Call `create_root_issue` for the gap with `defect: {source: "environment", kind: "missing"}`. Say what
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

""")
sub(V, "`environment.setup_commands` is read from the default branch. A fix", "`environment` is read from the default branch. A fix")
sub(V, "  setup_commands:\n    - sudo apt-get install -y libpq-dev\n", "  system_commands:\n    - sudo apt-get install -y libpq-dev\n  setup_commands:\n")
sub(V, "`setup_commands` run on every job. Something", """The two are separate stages. `system_commands` run first, with `sudo`, in the
default branch's tree. `setup_commands` run after them in the work tree; in an
agent run they have no `sudo` and cannot write `$HOME`, `$GITHUB_ENV` or
`$GITHUB_PATH`. So a system package, a global install, or anything writing those
goes in `system_commands`. A `setup_commands` line that does one of those is
moved, not rewritten to get around it.

Both run on every job. Something""")
sub(V, "**`reload_environment`.** It re-runs `environment.setup_commands` as a\nprivileged step against your current work tree, then starts a new run.", "**`reload_environment`.** It runs both stages again, `setup_commands` against\nyour current work tree, then starts a new run.")
sub(V, "`environment.setup_commands` and nothing else, so", "the `environment` commands and nothing else, so")
