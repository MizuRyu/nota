def sub(path, old, new):
    t = open(path).read()
    assert t.count(old) == 1, (path, old[:60], t.count(old))
    open(path, 'w').write(t.replace(old, new))

p = 'agent-definitions/designer.md'
sub(p, "spends is the one `actions/checkout` left in the checkout's own `.git/config`.", "spends is the run's `GH_TOKEN`, which the server declares; no checkout keeps one.")

p = 'agent-definitions/engineer.md'
sub(p, "## Leaf Guard\n", """## After pushing to an open pull request, call `hand_off_after_ci`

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
sub(p, """6. Call `create_pr(title=..., body=..., reviewer="reviewer")`, with the
   behaviour and the verification in the body. `reviewer` is required, and it is
   one value: an existing agent's name — that agent is dispatched once CI passes —
   or `""` to hand the pull request to a person, told so on it and given the turn
   once CI is green. Then read""", """6. Call `create_pr(title=..., body=..., reviewer="reviewer", on_red="engineer")`,
   with the behaviour and the verification in the body. `reviewer` is required,
   and it is one value: an existing agent's name — that agent is dispatched once
   CI passes — or `""` to hand the pull request to a person, told so on it and
   given the turn once CI is green. With a name, `on_red` is required too: the
   agent dispatched when CI does not pass. Then read""")
sub(p, "| The work is implemented and validated | `commit_and_push`, then `create_pr` |\n", "| The work is implemented and validated | `commit_and_push`, then `create_pr` |\n| The pull request is already open and you pushed to it | `commit_and_push`, then `hand_off_after_ci` |\n")

p = 'agent-definitions/reviewer.md'
t = open(p).read()
rows = {}
for line in t.split('\n'):
    for k in ('checks-missing', 'checks-pending', 'checks-stale'):
        if line.startswith('| `%s` |' % k): rows[k] = line
sub(p, rows['checks-missing'], "| `checks-missing` | a required check has not run on the head commit | do not retry the merge: call `hand_off_after_ci` with `on_green=\"reviewer\"`, `on_red` naming the agent the body's `Opened by` line names (`reviewer` when it names none), and a `report` saying which check is missing. It waits for CI on the head, then starts that agent. Do not write a `/reviewer` line instead: it can start you before any check exists |")
sub(p, rows['checks-pending'], "| `checks-pending` | a required check has not finished | the same as the row above, with the `report` saying which check is pending |")
sub(p, rows['checks-stale'], "| `checks-stale` | the mirror the ruleset reads holds an older verdict than CI's own run of the same name — CI has moved on and the check run the merge is judged by has not | alone, the same as the two rows above: call `hand_off_after_ci` that way and say so in the `report` — the re-validation rewrites the mirror. Beside `checks-failing`, that row's return still wins |")

p = 'prompt-template.md'
sub(p, """  `create_root_issue`, pass `waiting_issue` (this run's issue) when it cannot go on
  without it, report, and stop.
""", """  `create_root_issue` with `defect: {source: "environment", kind: "missing"}`, and put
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
sub(p, "than a tool, so called as one it loads nothing and little about the reply says so.\n", """than a tool, so called as one it loads nothing and little about the reply says so.

That line starts the agent at once, without waiting for CI. When who goes next depends
on CI's answer on your push to an open pull request, call `hand_off_after_ci` instead,
if you have it: it names one agent for green and one for red, takes your report, and
ends the run.
""")

p = 'skills/engineering/environment/SKILL.md'
t = open(p).read()
a = t.index('**File an environment issue.**'); b = t.index('Both run on every job.') if 'Both run on every job.' in t else t.index('`setup_commands` run on every job.')
new = '''**File an environment issue.** `create_root_issue` is for the tools and the environment only; a defect in the code of the tree you work in goes in your report on your own issue or pull request, with the turn left to a person, not into a parentless issue. Call `create_root_issue` for the gap with `defect: {source: "environment", kind: "missing"}`. Say what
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

Why an issue rather than a fix on your own branch: a sub-issue's branch merges into
its parent's, so a change there reaches the default branch only when the whole tree
delivers — and `environment` is read from the default branch. A fix
made on your branch is not in the environment you, your siblings or CI will get.
The environment issue's deliverable is a change under `.github/atomaton/**`, a
governed path: a person merges it.

```yaml
environment:
  system_commands:
    - sudo apt-get install -y libpq-dev
  setup_commands:
    - bun install --frozen-lockfile
```

The two are separate stages. `system_commands` run first, with `sudo`, in the
default branch's tree. `setup_commands` run after them in the work tree; in an
agent run they have no `sudo` and cannot write `$HOME`, `$GITHUB_ENV` or
`$GITHUB_PATH`. So a system package, a global install, or anything writing those
goes in `system_commands`. A `setup_commands` line that does one of those is
moved, not rewritten to get around it.

'''
t = t[:a] + new + t[b:].replace('`setup_commands` run on every job.', 'Both run on every job.', 1)
open(p,'w').write(t)

p = 'skills/delivery/pipeline-setup/SKILL.md'
t = open(p).read()
a = t.index('An entry that names **no** secret'); b = t.index('**`tools.secrets` needs a second step')
new = '''An entry that names **no** secret is the other way round — the pull request is its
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

'''
open(p,'w').write(t[:a] + new + t[b:])
