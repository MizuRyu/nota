---
name: environment
description: Load when something you need is not installed, an install fails, or the work tree is broken — where a missing dependency or tool belongs, and how to get it without spending the run.
---

# When something you need is not there

Three questions, in this order. Getting the first one right is most of it.

## 1. Is it a library your project declares?

A package your code imports, named in `package.json`, `Cargo.toml`,
`requirements.txt`, `go.mod`, `pyproject.toml`.

**Edit the manifest and install it.** You can write the work tree, and the install
goes there too. This is ordinary work, part of the change, and it gets committed
and reviewed with the rest.

```
bun add zod          # or cargo add / pip install -r / go get
```

If the install command itself fails for lack of permission, it is not a library
question — go to 2.

## 2. Is it a system package, or a globally installed tool?

`apt-get install`, `npm install -g`, anything that writes outside the repository.

**You cannot install it.** You have no `sudo`, `/usr/local` is not writable, and
that is deliberate: an install done during a run does not exist on the next one, so
it would work once and then look like a flake.

It belongs in the environment's declaration, and the same goes for anything else
the environment lacks: a tool, a device or emulator, a skill, an agent, a prompt.
The thing to fix is not only CI — prompts, agent definitions and skills under
`.github/atomaton/` are environment too. Never stand in for the missing piece with
a weaker check; fix the environment.

**File an environment issue.** `create_root_issue` is for the tools and the environment only; a defect in the code of the tree you work in goes in your report on your own issue or pull request, with the turn left to a person, not into a parentless issue. Call `create_root_issue` for the gap with `defect: {source: "environment", kind: "missing"}`. Say what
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

Both run on every job. Something heavy (an Android SDK, an emulator
image) goes under `environment.extras` instead: a named set of `commands` and
`cache`, installed only by the checks that list the name in `extras` and the
agents whose definition lists it in `extras`.

Do not reload hoping it will appear: the setup commands come from the default
branch, so a line you added to your branch is not in them yet. You would get the
same environment back and spend a run finding out.

## 3. Is the environment broken, or does it need what you just declared?

You added a dependency to a manifest and want it installed by the project's own
command. Or you deleted `node_modules` and want it back. Or an install left
something half-done.

**`reload_environment`.** It runs both stages again, `setup_commands` against
your current work tree, then starts a new run.

The split is what makes it safe and what makes it useful: **the commands come from
the default branch, the data from your work tree.** So your edited manifest gets
installed by a command you did not write and cannot change.

Two things to know before you call it:

- **Your session ends immediately.** Commit what is worth keeping first. Leave
  notes in `/tmp/atomaton-workspace`, which survives into the next run.
- **There is a limit**, because each reload starts a new run and resets the
  run's time budget. The tool tells you where you stand. When it refuses, report
  what you found — that is the useful thing left.

## What not to do

**Do not install things ad hoc and carry on.** It works for the rest of your run
and for nobody afterwards, including CI. The check job runs
the `environment` commands and nothing else, so a passing test in your shell and
a failing one in CI is exactly what that produces — and the failure comes back to
an agent that cannot reproduce it.

**Do not edit the setup commands to work around a failing install.** If
`bun install --frozen-lockfile` fails because the lockfile is stale, the answer is
the lockfile, not `--no-frozen-lockfile`.

**Do not guess whether something is installed.** Ask:

```
command -v pg_config
bun pm ls | grep zod
```

`$HOME` cannot be listed, so look things up by name rather than by browsing.
