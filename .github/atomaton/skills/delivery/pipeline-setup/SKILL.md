---
name: pipeline-setup
description: "Load when `checks` is empty in config.yaml, or a pull request comes back with no required check on it, or nothing deploys on merge — verification and deployment are declared in config.yaml, not written as workflow files."
---

# Setting up verification and deployment

Read this when `checks` in `.github/atomaton/config.yaml` is empty, when a pull
request comes back with no required check on it, or when nothing deploys on merge
and the work in front of you needs one of those. Not a procedure to follow on
request — a description of how this is arranged here, because the obvious approach
does not work.

## You cannot write a workflow. You do not need to.

`GITHUB_TOKEN` is refused a write under `.github/workflows/**`. Measured where this
was written: by identity rather than by a rule someone set, on every path and
branch tried, through `git push` and through the API alike, and with no permission
in the token's own set that grants it.

**What would show this has changed is a workflow write that is ACCEPTED**, or a
refusal whose own words name a permission the token could be granted. Neither is
an answer you are hoping for, so this is not a question to put to the endpoint:
make the change the paragraph implies. Everything a pipeline actually *does* is a
command, and a command goes in `.github/atomaton/config.yaml`, which you can write
— two workflows that already ship run them. The expected refusal is confirmation
rather than news: if one does arrive, quote its own words in your report and stop.
Do not retry it as another token, another request shape or another branch, and do
not ask a person to paste a workflow file in its place — a pipeline outside the
reviewed path is what the refusal exists to prevent, and the file you can write
already does the job.

## The environment

What the project needs *installed* is separate from what verifies it:

```yaml
environment:
  system_commands: []
  setup_commands:
    - bun install --frozen-lockfile
```

Write it here once and every job runs it: the agent's own shell, the checks, and
the deployment. That is the point of the separate block. Putting `bun install` at
the front of a check's entry instead looks equivalent and is not — the agent's
shell then has the dependencies and CI installs them again, or the reverse, and the
two environments drift. A test that passes for the agent and fails in CI comes back
to an engineer as a defect that does not reproduce.

`system_commands` run first, with `sudo`, in the default branch's tree: system
packages, global installs, writes to `$HOME`, `$GITHUB_ENV` or `$GITHUB_PATH`.
`setup_commands` installs what a tree declares and, in an agent run, has none of
those.

**A pull request that adds a dependency needs nothing extra.** The setup step runs
in the pull request's own tree, from the default branch's `setup_commands`, before
that pull request's checks — so a new dependency in the manifest is installed there
and the same pull request proves it. Do not add an install command to a check to
make this work.

System packages belong in `system_commands`, and only there. An agent cannot install one during
a run.

## Verification

`checks` is one list, or `checks.your_workflow` instead — never both. Fill in the
list and the shipped workflow runs your commands:

```yaml
checks:
  jobs:
    - name: verify
      commands:
        - bun run typecheck
        - bun test
```

Each entry becomes one job in `atomaton-check.yml`, running after the environment
setup above; its commands run in order and the first failure ends that job.
Whatever a contributor would type to check the project locally is what belongs
here — read the README, the package manifest's scripts, and any CONTRIBUTING
file before writing this, rather than guessing a stack.

**The list is read from the default branch, and the pull request is its working
tree.** So a check cannot arrive in the pull request that is being judged by it:
the branch doing the judging does not carry the entry yet. Adding a check is
therefore a change that takes effect from the next pull request after it merges —
write it so that it is right on arrival, and say so in the pull request rather than
expecting it to prove itself.

**If `checks.your_workflow` already names a workflow, that one is correct.** A
repository with its own CI has it for reasons that are not in front of you. Leave
both alone, and in particular do not add a list beside it: a section carrying both
is reported as a configuration error rather than resolved by a precedence rule, so
the change comes back rejected instead of half-applied.

## Deployment

The same rule — Atomaton's lists, or `deploy.your_workflow`, never both. Here there
are three lists, one per event that ships:

```yaml
deploy:
  on_merge:
    - name: staging
      branches: [develop]
      commands: ["./scripts/deploy.sh staging"]
  on_tag:
    - name: production
      tags: ["v*"]
      branches: [main]
      commands: ["./scripts/deploy.sh prod"]
  on_demand:
    - name: rollback
      commands: ["./scripts/rollback.sh"]
```

`tags` exists in `on_tag` and is required there. `branches` exists in both `on_merge`
and `on_tag`, meaning the same thing in each — which branch's reviewed content this
deployment ships — and omitting it means the default branch. A pattern is a literal
or a prefix followed by `*`.

A tag names a COMMIT, not a branch, so `on_tag`'s `branches` is what keeps a tag on
an unreviewed commit from deploying. `on_demand` entries answer to no event and run
only when named: `gh workflow run atomaton-deploy.yml -f target=rollback`.

Entries run in waves: everything in one wave runs at the same time, and the next wave
starts when that one has finished. A list that never mentions `wave` is one wave, so
everything runs at once. Put an entry in a later wave when it has to see what an
earlier one produced — a release that prepares, builds on three platforms in parallel,
then publishes:

```yaml
  on_tag:
    - name: release-prepare
      tags: ["v*"]
      commands: ["./scripts/release.sh prepare"]
    - name: release-linux
      wave: 2
      tags: ["v*"]
      commands: ["./scripts/release.sh linux"]
    - name: release-macos
      wave: 2
      tags: ["v*"]
      commands: ["./scripts/release.sh macos"]
    - name: release-publish
      wave: 3
      tags: ["v*"]
      commands: ["./scripts/release.sh publish"]
```

Waves number from 1 with no gaps and go no higher than 5. A failure inside a wave does
not cancel the entries beside it; it stops everything after the wave.

`timeout_minutes` is the entry's own job ceiling — 30 for a check, 60 for a deployment
when it is not written, and never more than 360. Raise it for an entry that is slow
rather than one that hangs: the validation and the tag dispatch wait for the whole
plan, and a plan that would outlast a waiting job is refused where it is written.

`$ATOMATON_DEPLOY_TARGET` holds the entry's name inside its commands.

**A branch named in `branches` must require a pull request**, in either list,
through a ruleset covering it. The run is refused otherwise: a branch anyone can
push to is a deployment anyone can run, with its credentials, on a commit nobody
read.

The shipped ruleset covers the default branch and nothing else, so writing
`branches: [develop]` means adding a ruleset for `develop` as well. That is a
repository setting rather than a file, so say so rather than trying to write it.

## Credentials

Never write a credential into `config.yaml` or into a command. Both are committed
in plain text.

A secret is added to the repository by a person, and then *named* in the list for
the place that needs it:

```yaml
checks:
  jobs:
    - name: cloud-names
      secrets: ["AWS_ROLE_ARN"]
      commands: ["./scripts/check-env-names.sh \"$ATOMATON_PR_TREE\""]
deploy:
  on_tag:
    - name: production
      tags: ["v*"]
      secrets: ["AWS_ROLE_ARN"]
      commands: ["./scripts/deploy.sh prod"]
```

It arrives as an environment variable under that name, in that job and no other.
`tools.secrets` is separate on purpose and must not be merged with these: it is the
only list that enters the agent's own environment.

**A check may name `secrets`, and the reason is where the list comes from.** The
commands and the secret names are both read from the default branch, so a pull
request cannot add one, rename one, or widen one — it cannot edit the list that is
reading it. An entry that names none runs in a job with no secret slots in it at
all, not empty ones.

**An entry that names a secret runs in your default branch's tree.** A relative
path in its commands is the file you released, not the one the pull request wrote —
so `./scripts/check-env-names.sh` is safe to write there, and a change cannot reach
the credential by editing that file. The pull request arrives beside it as a path
at `$ATOMATON_PR_TREE`: read it, and do not execute it.

An entry that names **no** secret is the other way round — the pull request is its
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

**`tools.secrets` needs a second step, and the others do not.** Naming a secret
there authorises the run to hold it; it does not deliver it to any tool. The tool
that needs it must also name it in its own `env`, which is written under
`tools.servers` in the same file:

```yaml
tools:
  secrets: ["SLACK_TOKEN"]
  servers:
    slack:
      command: mcp-server-slack
      env:
        SLACK_TOKEN: "${SLACK_TOKEN}"
```

`tools.servers` is empty in a fresh config and is **additive**: it holds servers a
project adds, and overrides of the ones Atomaton ships. `slack` above is an addition,
so it declares the server in full, starting with the `command` that starts it.

**To route a credential to a server Atomaton ships** — `shell`, `github`, `web`,
`search`, `atomaton`, `atomaton_env`, `files`, `files_readonly` — write its
name with an `env` and nothing else. A shipped name is merged field by field, so
the command, the hooks and the timeout stay as they ship:

```yaml
tools:
  servers:
    <the shipped server's name>:
      env:
        API_TOKEN: "${API_TOKEN}"
```

Do not reconstruct the rest of a shipped entry to do this. You cannot read it in
`config.yaml` — it is not there — and a copied `command` or `args` freezes that
server at today's values, so the next upgrade moves nothing you pasted.

A reference, never a value. Every tool that does not name it — including `shell` —
cannot see it, and that is deliberate rather than a gap to fix. If a tool reports
a missing credential, the question is whether that server's `env` names it: for a
shipped server, an empty `tools.servers` means it was never routed, and that is
the answer rather than a sign something is missing from the file.

`config.yaml` is the only place this goes. There is no tools file in the
repository: the one `atoma` is handed is written at the start of each run, from
the shipped servers and whatever `tools.servers` adds, and deleted with the
runner. Routing a credential anywhere else produces a tool that never receives it,
with nothing reporting why.

`checks` and `deploy` need no routing step: their commands run in a workflow of
their own rather than beside an agent. A check's own `secrets` is the whole of it —
it arrives as an environment variable under that name, in that job and no other.

**Do not invent a secret name and hope.** If a deployment needs a credential you
cannot see, say so in your report and name exactly which one — a person adds it
and tells you what they called it. A guessed name produces a run that warns, then
fails somewhere unrelated.

**A name you add does not take effect until it is merged.** These lists are read
from the default branch, not from the branch a run is working on, so a credential
you declare will not be present in the run reviewing your own pull request. That
is intended. Do not conclude the mechanism is broken and work around it, and do
not try to test it by reading the value — say in your report which secret the
work now needs.

Prefer no credential at all where the platform allows it. `atomaton-deploy.yml`
declares `id-token: write`, so a cloud provider's OIDC login is available and is
better than any long-lived key.

## What commands cannot express

Reach for a person, not a workaround, when you need:

- a job's `permissions` beyond what the shipped workflows declare. Checks get
  `contents: read` and a `GITHUB_TOKEN` in `GH_TOKEN`, so `gh` works. Deployments
  get `contents: write` and `id-token: write`, so cutting a release and an OIDC
  login both work
- a deployment approval gate (`environment:`) — `environment:` takes no
  expression, so configuration cannot reach it
- a trigger outside merge, tag and manual dispatch — schedules in particular
  cannot come from configuration
- GitHub's own artifact store or cache

Most limits people assume are here are not. Service containers work through
`docker run`. A matrix works as a loop, losing only parallelism. Those are
commands; write them.

## The required check

If a ruleset requires a status check, its `context` must equal the job name that
produces it. `.github/atomaton/rulesets/main.json` ships already matched to
`atomaton-check.yml`. **Do not edit either side to make them agree** — a mismatch
does not fail a pull request, it leaves it waiting forever on a check that will
never report, and no amount of re-running fixes it. If they appear mismatched,
report it.

## Finishing

Changing `.github/atomaton/config.yaml` is a governed change: you may write it and
open the pull request, and a person merges it. That is expected, not an
obstruction. Say plainly in the pull request what will now run, on which events,
and which secrets a person still has to add.
