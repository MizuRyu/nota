import re, pathlib
root = pathlib.Path('/home/runner/work/nota/nota/.github/atomaton')
def sub(f, old, new):
    p = root/f; t = p.read_text()
    assert t.count(old) == 1, (f, old[:60], t.count(old))
    p.write_text(t.replace(old, new))
def between(f, start, end, new):
    p = root/f; t = p.read_text()
    assert t.count(start) == 1, (f, start)
    a = t.index(start); b = t.index(end, a)
    p.write_text(t[:a] + new + t[b:])

A='agent-definitions/atomaton.md'
sub(A, "Repository setup gaps such as", """Never accept "this environment does not have it" as a premise of a decomposition — a tool, device, emulator, skill, agent or prompt the work needs to be verified. File an environment issue first with `create_root_issue` (`defect: {source: "environment", kind: "missing"}`), and do not launch a child that needs it. A root issue passes `waiting_issue` (this run's own issue): that call ends your run, and you are resumed when the environment issue closes. If it closed as completed, launch the children then; otherwise the resume says so, and you change the plan or ask a person. A sub-issue files it without `waiting_issue` and calls `return_to_parent` with it as `needs`. The environment issue's deliverable is a change under `.github/atomaton/**`, which a person merges; hand it to `engineer` knowing that.

Repository setup gaps such as""")
sub(A, "| Children remain pending on unmet", "| A child came back unfinished, needing another issue | follow `A child that came back unfinished` |\n| Children remain pending on unmet")
sub(A, "Never relaunch a closed or previously launched child.", "Never relaunch a closed or previously launched child, except an unfinished one, the way the section below says.")
sub(A, "`create_pr(title=..., body=..., reviewer=...)` to open", "`create_pr(title=..., body=..., reviewer=..., on_red=...)` to open")
sub(A, "an existing agent's name, which is dispatched once CI passes, or `\"\"`", "an existing agent's name, which is dispatched once CI passes (with `on_red` naming who is dispatched when it does not), or `\"\"`")
sub(A, "`request_close_issue` carries the consolidated result", """### A child that came back unfinished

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

`request_close_issue` carries the consolidated result""")
sub(A, "- Operational metadata or repository setup failures", """- `launch_sub_agent` runs CI on your pushed head before any child starts, and the call ends your run: `commit_and_push` first, because unpushed work is not tested. Green starts every child. Red starts you again with the failed jobs and log tails; fix them on your branch and call `launch_sub_agent` again. A branch that does not exist yet launches at once.
- When the design changes, fix or close each child that has not been launched yet — `edit_sub_issue_body` or `close_sub_issue` — before calling `launch_sub_agent`; both refuse a launched child, whose plan is changed on its own thread. The exception is an unfinished child, which `close_sub_issue` withdraws.
- Operational metadata or repository setup failures""")

sub('agent-definitions/designer.md', "spends is the one `actions/checkout` left in the checkout's own `.git/config`.", "spends is the run's `GH_TOKEN`, which the server declares; no checkout keeps one.")

E='agent-definitions/engineer.md'
sub(E, "## Leaf Guard", """## After pushing to an open pull request, call `hand_off_after_ci`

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

## Leaf Guard""")
between(E, "6. Call `create_pr(", "## Outcome", """6. Call `create_pr(title=..., body=..., reviewer="reviewer", on_red="engineer")`,
   with the behaviour and the verification in the body. `reviewer` is required,
   and it is one value: an existing agent's name — that agent is dispatched once
   CI passes — or `""` to hand the pull request to a person, told so on it and
   given the turn once CI is green. With a name, `on_red` is required too: the
   agent dispatched when CI does not pass. Then read `validation_dispatched` in the result — when it is
   true the session ends there and you are re-invoked later; when it is false
   nothing was scheduled and no validation covers the head, so the session stays
   open: report that, and end by calling the person this work belongs to.
   `check_merge_readiness` only reads and will say `validation-not-started`; it
   starts nothing.

""")
sub(E, "| The deliverable is not code", "| The pull request is already open and you pushed to it | `commit_and_push`, then `hand_off_after_ci` |\n| The deliverable is not code")

R='agent-definitions/reviewer.md'
sub(R, """insertions and deletions, and `truncated` with the count of characters not in the
file — not the diff. Read the part you want from that path with `read` and a line
range, and `grep -n '^diff --git' <path>` to see where each file's section starts.
""", """insertions and deletions, and `truncated` with `dropped` (characters cut at the file
size limit) plus, when the per-file fallback lacked patches or had unparseable entries,
`omitted_patches` and `unreadable_entries` — not the diff. Read the part you want from
that path with `read` and a line range, and `grep -n '^diff --git' <path>` to see where
each file's section starts.
""")
sub(R, "An unverified \"this is unused\"", """One case leaves part of a diff unread: `get_pr_diff` answers `truncated`, either because
the saved file hit its size limit (`dropped > 0`) or because the `pulls/<n>/files`
fallback omitted patches (`omitted_patches > 0`) or had entries that could not be parsed
(`unreadable_entries > 0`). Then name the files you could not read, the one the cut falls
in included. Where names are past the cut, name the last file you reached and how many of
`files_changed` are missing. Where patches were omitted, locate the `[diff not shown:`
placeholders right after each `diff --git` header in the saved file (a diff itself can
contain that literal string inside a hunk), list the affected files, and report
`unreadable_entries` when present because those entries' names are unknown. Do not
conclude that the pull request has no merge-blocking defects, do not call `merge_pr`, and
end by calling the person this work belongs to. That holds when you found defects as well:
list them in the same comment and write no directive line.

An unverified "this is unused\"""")
sub(R, "| No defects, and `check_merge_readiness", "| `get_pr_diff` answered `truncated` (size limit, omitted patches, or unreadable entries) | no `merge_pr` and no directive line: report the defects found, the files not read, and any `omitted_patches` / `unreadable_entries` counts, and end by calling the person this work belongs to |\n| No defects, and `check_merge_readiness")
sub(R, "| The review found merge-blocking", "| The review found merge-blocking") 
between(R, "| `checks-missing` |", "| `checks-failing` |", """| `checks-missing` | a required check has not run on the head commit | do not retry the merge: call `hand_off_after_ci` with `on_green="reviewer"`, `on_red` naming the agent the body's `Opened by` line names (`reviewer` when it names none), and a `report` saying which check is missing. It waits for CI on the head, then starts that agent. Do not write a `/reviewer` line instead: it can start you before any check exists |
| `checks-pending` | a required check has not finished | not a reason to wait or to come back: call `merge_pr`, which queues it and merges once CI passes |
""")
between(R, "| `checks-stale` |", "| `conflicting`, `behind` |", """| `checks-stale` | the mirror the ruleset reads holds an older verdict than CI's own run of the same name — CI has moved on and the check run the merge is judged by has not | alone, call `hand_off_after_ci` as in the `checks-missing` row: the re-validation rewrites the mirror, and that call brings you back once it has. Do not write a `/reviewer` line, which does not wait for CI. Beside `checks-failing`, that row's return still wins |
""")

P='prompt-template.md'
sub(P, """settle for a weaker check in its place. File an environment issue with
  `create_root_issue`, pass `waiting_issue` (this run's issue) when it cannot go on
  without it, report, and stop.
""".replace("settle for","  settle for",1) if False else """  settle for a weaker check in its place. File an environment issue with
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
sub(P, "**After a pull request you opened has merged**", """**A push to an open pull request schedules nobody.** `create_pr(reviewer=...)` names
its agent only when the pull request opens. A `/<agent>` line starts that agent at once,
without waiting for CI. When who goes next depends on CI's answer on your push, call
`hand_off_after_ci` instead: it names one agent for green and one for red, takes your
report, and ends the run.

**After a pull request you opened has merged**""")

S='skills/engineering/environment/SKILL.md'
between(S, "**File an environment issue.**", "Why an issue rather than", """**File an environment issue.** `create_root_issue` is for the tools and the environment only; a defect in the code of the tree you work in goes in your report on your own issue or pull request, with the turn left to a person, not into a parentless issue. Call `create_root_issue` for the gap with `defect: {source: "environment", kind: "missing"}`. Say what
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
sub(S, "`environment.setup_commands` is read from the default branch", "`environment` is read from the default branch")
between(S, "```yaml\nenvironment:", "image) goes under", """```yaml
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

Both run on every job. Something heavy (an Android SDK, an emulator
""")
sub(S, """**`reload_environment`.** It re-runs `environment.setup_commands` as a
privileged step against your current work tree, then starts a new run.""", """**`reload_environment`.** It runs both stages again, `setup_commands` against
your current work tree, then starts a new run.""")
sub(S, "`environment.setup_commands` and nothing else, so", "the `environment` commands and nothing else, so")

S='skills/delivery/pipeline-setup/SKILL.md'
sub(S, "environment:\n  setup_commands:\n", "environment:\n  system_commands: []\n  setup_commands:\n")
sub(S, "**A pull request that adds a dependency needs nothing extra.**", """`system_commands` run first, with `sudo`, in the default branch's tree: system
packages, global installs, writes to `$HOME`, `$GITHUB_ENV` or `$GITHUB_PATH`.
`setup_commands` installs what a tree declares and, in an agent run, has none of
those.

**A pull request that adds a dependency needs nothing extra.**""")
sub(S, "System packages belong here too, and only here.", "System packages belong in `system_commands`, and only there.")
between(S, "An entry that names **no** secret", "\n**A CI script" if "\n**A CI script" in (root/S).read_text() else "\n\n**`tools.secrets`", """An entry that names **no** secret is the other way round — the pull request is its
working tree, so `bun test` reads the change in place with no credential in reach:
no `GH_TOKEN`. That is where a check that runs the project's own code belongs, which
is why most entries say nothing about secrets at all.

**That working tree is a checkout of one commit** (`fetch-depth: 1`): no tags, no
other branches. The secret scan fetches the history it reads by itself. A command
of yours that reads history (`git log`, `git blame`, `git describe`, a merge base)
has to fetch it, and can only on a public repository:
`git fetch --tags --unshallow origin`. On a private repository nothing can be
fetched; the checkout stays one commit, and the secret scan keeps the history it
fetches in a temporary git directory outside the work tree. A check that reads
history belongs in `your_workflow`.
""")

S='skills/design/explainer-video/scripts/deps.mjs'
sub(S, "(`environment.setup_commands` for a run, `pip --target`", "(`environment.system_commands` for a run, `pip --target`")

S='skills/design/explainer-video/SKILL.md'
between(S, "2. **The beat sheet.**", "4. **Every fact.**", """2. **The beat sheet.** Open by stating what this video is for — what the viewer
   will understand or decide — in the first few seconds, then move into the Hook.
   Scale the seconds to the length you were asked for.

   | Beat | 30s | 60s | What it does |
   | --- | --- | --- | --- |
   | Goal | 0–3 | 0–5 | what this video is for — what to decide or what becomes clear |
   | Hook | 3–7 | 5–12 | a counter-intuitive fact or question — buys attention |
   | Tension | 7–12 | 12–20 | why the obvious answer fails |
   | Mechanism | 12–21 | 20–39 | how it actually works: the "why", not the "what" |
   | Boundary | 21–25 | 39–48 | where the rule breaks — stops over-generalising |
   | Payoff | 25–30 | 48–60 | what to do with it: a rule of thumb, not a slogan |

   When the video asks the viewer to make a decision, spend the body explaining
   every option and how they differ — not only the recommended one — so the viewer
   can choose from watching alone without reading accompanying prose.

3. **One claim per screen, simple motion.** Write the sentence first, then design
   a picture that *proves* it. A segment needing two sentences or two ideas on
   screen is two segments. Keep motion strictly explanatory — reveal items in the
   order they are discussed and move a highlight or pointer to what changes — and
   leave out decorative animation. Nothing checks this; it is the difference
   between a lesson and a slideshow.
4. **Show the real artifact, then point at it.** Do not settle for abstract boxes
   and generic labels. Reproduce the actual comment body, UI screen, command
   output, or configuration lines in canvas layout, then draw a red box,
   highlight, or arrow on the exact part that reacts or changes so the viewer sees
   what you mean immediately.
""")
sub(S, "4. **Every fact.**", "5. **Every fact.**")
between(S, "5. **The narration**", "## Narration: voice", """6. **The narration**, written before the drawing. One idea per line, spoken
   register, concrete numbers instead of adjectives, numbers spelled the way they
   should be read.
7. **The picture** — copy `template.html`, edit only the CONTENT section first.
8. `check.mjs` until every line is ✓.
9. **Look** at the previews.
10. `make-video.mjs`, then publish.

""")
sub(S, "`--voice` picks an `edge-tts` voice.", """Spoken narration is the default; use `--no-audio` only as a temporary motion
check. Include the three anchors in the spoken script, not only on screen: the
opening goal (what this video is for), what the red box or highlight is pointing
to on the real artifact, and — when asking for a decision — how each option
differs.

`--voice` picks an `edge-tts` voice.""")

for f in ['delegate','delegate_large','delegate_readonly','delegate_readonly_large']:
    p = root/f'delegates/{f}/tools.yaml'; t = p.read_text()
    t = t.replace("      - run\n", "      - --config=/dev/null\n      - --no-env-file\n      - run\n")
    t = t.replace("${ATOMATON_MACHINERY_ROOT:-.}", "${ATOMATON_MACHINERY_ROOT}")
    p.write_text(t)
