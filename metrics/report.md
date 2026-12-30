# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2026-12-30.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 1 | 0% | 39 | 39 | 8 | 4.9 |
| Last 30 days | 159 | 0% | 25 | 230 | 1 | 8.0 |
| Last year | 159 | 0% | 25 | 230 | 1 | 8.0 |
| All time | 159 | 0% | 25 | 230 | 1 | 8.0 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 159 |

## Last 7 days

1 session.

**Ran to an end without a report:** 0 of 1 session whose last run the core recorded as `completed` — 0%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| messages per session | 39 | 39 | 39 | 39 | 39 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 1 | 100% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 4 | 0 | 0 | 0% |
| `bash` | 1 | 0 | 0 | 0% |
| `check_merge_readiness` | 1 | 0 | 0 | 0% |
| `get_check_runs` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr` | 1 | 0 | 0 | 0% |
| `list_prs` | 1 | 0 | 0 | 0% |
| `load_skill` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 1 | 100% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 1 | 100% |

## Last 30 days

79 sessions.

**Ran to an end without a report:** 5 of 79 sessions whose last run the core recorded as `completed` — 6.3%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**36,220,864 tokens** over 120 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 117 of 120 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 36,220,864 |
| messages per session | 17 | 46 | 87 | 87 | 1,752 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 30 | 38% |
| `engineer` | 28 | 35.4% |
| `atomaton` | 20 | 25.3% |
| `architect` | 1 | 1.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 116 | 5 | 3 | 4.3% |
| `read` | 56 | 0 | 0 | 0% |
| `grep` | 46 | 0 | 0 | 0% |
| `check_merge_readiness` | 26 | 0 | 0 | 0% |
| `get_check_runs` | 22 | 2 | 0 | 9.1% |
| `commit_and_push` | 21 | 1 | 0 | 4.8% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_pr` | 16 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue` | 11 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `list_prs` | 1 | 0 | 0 | 0% |
| `load_skill` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 87 | 75% |
| `edit` | 24 | 20.7% |
| `open` | 3 | 2.6% |
| `search` | 2 | 1.7% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 1 | 100% |

## Last year

79 sessions.

**Ran to an end without a report:** 5 of 79 sessions whose last run the core recorded as `completed` — 6.3%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**36,220,864 tokens** over 120 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 117 of 120 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 36,220,864 |
| messages per session | 17 | 46 | 87 | 87 | 1,752 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 30 | 38% |
| `engineer` | 28 | 35.4% |
| `atomaton` | 20 | 25.3% |
| `architect` | 1 | 1.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 116 | 5 | 3 | 4.3% |
| `read` | 56 | 0 | 0 | 0% |
| `grep` | 46 | 0 | 0 | 0% |
| `check_merge_readiness` | 26 | 0 | 0 | 0% |
| `get_check_runs` | 22 | 2 | 0 | 9.1% |
| `commit_and_push` | 21 | 1 | 0 | 4.8% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_pr` | 16 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue` | 11 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `list_prs` | 1 | 0 | 0 | 0% |
| `load_skill` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 87 | 75% |
| `edit` | 24 | 20.7% |
| `open` | 3 | 2.6% |
| `search` | 2 | 1.7% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 1 | 100% |

## All time

79 sessions.

**Ran to an end without a report:** 5 of 79 sessions whose last run the core recorded as `completed` — 6.3%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**36,220,864 tokens** over 120 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 117 of 120 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 36,220,864 |
| messages per session | 17 | 46 | 87 | 87 | 1,752 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 30 | 38% |
| `engineer` | 28 | 35.4% |
| `atomaton` | 20 | 25.3% |
| `architect` | 1 | 1.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 116 | 5 | 3 | 4.3% |
| `read` | 56 | 0 | 0 | 0% |
| `grep` | 46 | 0 | 0 | 0% |
| `check_merge_readiness` | 26 | 0 | 0 | 0% |
| `get_check_runs` | 22 | 2 | 0 | 9.1% |
| `commit_and_push` | 21 | 1 | 0 | 4.8% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_pr` | 16 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue` | 11 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `list_prs` | 1 | 0 | 0 | 0% |
| `load_skill` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 87 | 75% |
| `edit` | 24 | 20.7% |
| `open` | 3 | 2.6% |
| `search` | 2 | 1.7% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 1 | 100% |

## Degraded answers

A tool can answer and report that it answered badly — a search that came back unranked, a log that went nowhere. The call succeeded, so it is neither a failure nor a refusal, and it is easy for one of these to run for months with nobody reading it. **Read `last seen` before `reports`**: an old count is a fixed fault. That date is when the session file was last written, which is the run that touched it last and not necessarily the run that reported the problem — so it errs recent.

Nothing reported a problem alongside an answer.

## Never used

Over all time, because something used once a year is still used. Each of these sits in the prompt of every run and returns nothing.

Every declared server has been called at least once.

Skills never loaded:

- `agent-prompt-surface`
- `customer-doc`
- `diagram`
- `environment`
- `explainer-video`
- `gh-actions-surface`
- `invariant-shape`
- `object-design`
- `on-demand-audit`
- `pipeline-setup`
- `project-bootstrap`
- `reference-repos`
- `screenshot`
- `secrets-in-a-check`
- `testing`
- `vector-design`
- `visual-design`
- `web-search`

## GitHub API calls

### By MCP tool, all records

No tool call was recorded.

### Last hour, all runs

| workflow | endpoint | calls |
| --- | --- | --- |
| **Atomaton Validate PR** | (all) | 57 |
| Atomaton Validate PR | `api repos/:repo/issues/:n/comments` | 9 |
| Atomaton Validate PR | `release download` | 9 |
| Atomaton Validate PR | `pr view` | 7 |
| Atomaton Validate PR | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 6 |
| Atomaton Validate PR | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 3 |
| Atomaton Validate PR | `api repos/:repo/issues/:n` | 3 |
| Atomaton Validate PR | `api repos/:repo/rules/branches/main` | 3 |
| Atomaton Validate PR | `issue list` | 3 |
| Atomaton Validate PR | `workflow run` | 3 |
| Atomaton Validate PR | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/check-runs/:n` | 2 |
| Atomaton Validate PR | `workflow view` | 2 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n` | 1 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n/jobs` | 1 |
| Atomaton Validate PR | `api repos/:repo/check-runs` | 1 |
| Atomaton Validate PR | `issue comment` | 1 |
| Atomaton Validate PR | `run view` | 1 |

Total: 57 calls.

### By hour

| hour (UTC) | runs | calls | 304 | by workflow |
| --- | --- | --- | --- | --- |
| 2026-12-30 11:00 | 2 | 43 | 7 | Atomaton Validate PR: 43 |
| 2026-12-30 12:00 | 1 | 14 | 1 | Atomaton Validate PR: 14 |

### Quotas by hour

Lowest `remaining` / `limit` GitHub returned in the hour. Jobs read it now and then, not after every call, so the real low can be lower. `unknown`: not read in that hour. A quota is shared by everything that uses its token, so figures of two repositories are not to be added.

| hour (UTC) | github.token core | github.token graphql | github.token search | github.token code_search | ATOMATON_UPDATE_TOKEN core | ATOMATON_UPDATE_TOKEN graphql |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-30 11:00 | unknown | unknown | unknown | unknown | unknown | unknown |
| 2026-12-30 12:00 | unknown | unknown | unknown | unknown | unknown | unknown |

### By run (latest 20)

| run | workflow / job | endpoint | calls | 304 | core.used Δ | graphql.used Δ |
| --- | --- | --- | --- | --- | --- | --- |
| **52631834365#1** |  |  | 5 | 0 |  |  |
| 52631834365 | Atomaton PR Entry / hand-off | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52631834365 | Atomaton PR Entry / hand-off | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52631834365 | Atomaton PR Entry / hand-off | `pr view` | 1 |  |  |  |
| 52631834365 | Atomaton PR Entry / hand-off | `run list` | 1 |  |  |  |
| 52631834365 | Atomaton PR Entry / hand-off | `workflow run` | 1 |  |  |  |
| **52631899823#1** |  |  | 7 | 0 |  |  |
| 52631899823 | Atomaton PR Closed / reinvoke-origin-agent | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52631899823 | Atomaton PR Closed / reinvoke-origin-agent | `pr view` | 1 |  |  |  |
| 52631899823 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/commits/7c8971bebd70752bdf723f8e121e2f835a8ef985/check-runs` | 1 |  |  |  |
| 52631899823 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n` | 1 |  |  |  |
| 52631899823 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52631899823 | Atomaton PR Closed / strip-turn-labels | `pr view` | 1 |  |  |  |
| 52631899823 | Atomaton PR Closed / stop-run | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| **52631868464#1** |  |  | 9 | 1 |  |  |
| 52631868464 | Atomaton Validate PR / validate | `api repos/:repo/commits/3e686c0f9849e949a24dc496c2fc8f8bfc434956/check-runs` | 2 |  |  |  |
| 52631868464 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52631868464 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 52631868464 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52631868464 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 52631868464 | Atomaton Validate PR / validate | `pr view` | 1 |  |  |  |
| 52631868464 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 52631868464 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **52631899010#1** |  |  | 0 | 0 |  |  |
| **52631990351#1** |  |  | 6 | 0 |  |  |
| 52631990351 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 52631990351 | Atomaton Check / signal-validation | `api repos/:repo/commits/3e686c0f9849e949a24dc496c2fc8f8bfc434956/check-runs` | 1 |  |  |  |
| 52631990351 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52631990351 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 52631990351 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 52631990351 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **52634269529#1** |  |  | 13 | 3 |  |  |
| 52634269529 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 3 |  |  |  |
| 52634269529 | Atomaton Validate PR / validate | `api repos/:repo/commits/3e686c0f9849e949a24dc496c2fc8f8bfc434956/check-runs` | 2 |  |  |  |
| 52634269529 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 52634269529 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52634269529 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 52634269529 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52634269529 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52634269529 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| **52634708385#1** |  |  | 7 | 0 |  |  |
| 52634708385 | Atomaton PR Closed / reinvoke-origin-agent | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52634708385 | Atomaton PR Closed / reinvoke-origin-agent | `pr view` | 1 |  |  |  |
| 52634708385 | Atomaton PR Closed / stop-run | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52634708385 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/commits/3e686c0f9849e949a24dc496c2fc8f8bfc434956/check-runs` | 1 |  |  |  |
| 52634708385 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n` | 1 |  |  |  |
| 52634708385 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52634708385 | Atomaton PR Closed / strip-turn-labels | `pr view` | 1 |  |  |  |
| **52634707870#1** |  |  | 0 | 0 |  |  |
| **52640204197#1** |  |  | 93 | 17 | 44 | 8 |
| 52640204197 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 52640204197 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 19 |  |  |  |
| 52640204197 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 52640204197 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 52640204197 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/issues/:n/comments` | 22 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api graphql` | 9 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/issues` | 4 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/issues/:n` | 4 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `pr view` | 4 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `run list` | 4 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api rate_limit` | 3 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/actions/runs` | 2 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/commits/b4068bf8945018756f935150c7e7d07bf974e2c1/check-runs` | 2 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/pulls/:n/files` | 2 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `issue list` | 2 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/compare/main...b4068bf8945018756f935150c7e7d07bf974e2c1` | 1 |  |  |  |
| 52640204197 | Atomaton Patrol / patrol | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52640204197 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 52640204197 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **52655283709#1** |  |  | 4 | 0 |  |  |
| 52655283709 | Atomaton PR Entry / hand-off | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52655283709 | Atomaton PR Entry / hand-off | `pr view` | 1 |  |  |  |
| 52655283709 | Atomaton PR Entry / hand-off | `run list` | 1 |  |  |  |
| 52655283709 | Atomaton PR Entry / hand-off | `workflow run` | 1 |  |  |  |
| **52655315480#1** |  |  | 9 | 1 |  |  |
| 52655315480 | Atomaton Validate PR / validate | `api repos/:repo/commits/21b1dd2e3012cc4d661c34d67fcf48f0b77e04f3/check-runs` | 2 |  |  |  |
| 52655315480 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52655315480 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 52655315480 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52655315480 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 52655315480 | Atomaton Validate PR / validate | `pr view` | 1 |  |  |  |
| 52655315480 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 52655315480 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **52655279528#1** |  |  | 0 | 0 |  |  |
| **52655421448#1** |  |  | 6 | 0 |  |  |
| 52655421448 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 52655421448 | Atomaton Check / signal-validation | `api repos/:repo/commits/21b1dd2e3012cc4d661c34d67fcf48f0b77e04f3/check-runs` | 1 |  |  |  |
| 52655421448 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52655421448 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 52655421448 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 52655421448 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **52656099012#1** |  |  | 13 | 3 |  |  |
| 52656099012 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 3 |  |  |  |
| 52656099012 | Atomaton Validate PR / validate | `api repos/:repo/commits/21b1dd2e3012cc4d661c34d67fcf48f0b77e04f3/check-runs` | 2 |  |  |  |
| 52656099012 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 52656099012 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52656099012 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 52656099012 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52656099012 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52656099012 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| **52670080587#1** |  |  | 4 | 0 |  |  |
| 52670080587 | Atomaton New Release / notify | `api rate_limit` | 1 |  |  |  |
| 52670080587 | Atomaton New Release / notify | `api repos/:repo/releases` | 1 |  |  |  |
| 52670080587 | Atomaton New Release / notify | `api repos/:repo/releases/latest` | 1 |  |  |  |
| 52670080587 | Atomaton New Release / notify | `pr list` | 1 |  |  |  |
| **52680479696#1** |  |  | 26 | 0 | 15 | 3 |
| 52680479696 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 52680479696 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 13 |  |  |  |
| 52680479696 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 52680479696 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 52680479696 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 52680479696 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 52680479696 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **52686701662#1** |  |  | 7 | 0 |  |  |
| 52686701662 | Atomaton PR Closed / reinvoke-origin-agent | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52686701662 | Atomaton PR Closed / reinvoke-origin-agent | `pr view` | 1 |  |  |  |
| 52686701662 | Atomaton PR Closed / stop-run | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52686701662 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/commits/21b1dd2e3012cc4d661c34d67fcf48f0b77e04f3/check-runs` | 1 |  |  |  |
| 52686701662 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n` | 1 |  |  |  |
| 52686701662 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52686701662 | Atomaton PR Closed / strip-turn-labels | `pr view` | 1 |  |  |  |
| **52742312316#1** |  |  | 14 | 1 |  |  |
| 52742312316 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 2 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 52742312316 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **52744994461#1** |  |  | 29 | 6 |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 9 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 2 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `run view` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **52745274557#1** |  |  | 14 | 1 |  |  |
| 52745274557 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 2 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 52745274557 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
