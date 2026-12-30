# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2026-12-30.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 5 | 0% | 39 | 81 | 8 | 4.9 |
| Last 30 days | 163 | 0% | 25 | 230 | 1 | 8.0 |
| Last year | 163 | 0% | 25 | 230 | 1 | 8.0 |
| All time | 163 | 0% | 25 | 230 | 1 | 8.0 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 163 |

## Last 7 days

3 sessions.

**Ran to an end without a report:** 0 of 3 sessions whose last run the core recorded as `completed` — 0%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**520,657 tokens** over 1 run that reported them, **99.4% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**83% of that prompt was served from cache**, over the runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 520,657 | 520,657 | 520,657 | 520,657 | 520,657 |
| messages per session | 42 | 53 | 53 | 53 | 134 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 2 | 66.7% |
| `reviewer` | 1 | 33.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 11 | 0 | 0 | 0% |
| `grep` | 10 | 0 | 0 | 0% |
| `read` | 8 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 4 | 0 | 0 | 0% |
| `check_merge_readiness` | 3 | 0 | 0 | 0% |
| `load_skill` | 3 | 0 | 0 | 0% |
| `get_check_runs` | 2 | 1 | 0 | 50% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `get_pr` | 2 | 0 | 0 | 0% |
| `list_prs` | 2 | 0 | 0 | 0% |
| `commit_and_push` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_diff` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 10 | 90.9% |
| `edit` | 1 | 9.1% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 3 | 100% |

## Last 30 days

81 sessions.

**Ran to an end without a report:** 5 of 81 sessions whose last run the core recorded as `completed` — 6.2%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**36,741,521 tokens** over 121 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the 118 of 121 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 36,741,521 |
| messages per session | 17 | 46 | 87 | 87 | 1,847 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 31 | 38.3% |
| `engineer` | 29 | 35.8% |
| `atomaton` | 20 | 24.7% |
| `architect` | 1 | 1.2% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 126 | 5 | 3 | 4% |
| `read` | 64 | 0 | 0 | 0% |
| `grep` | 56 | 0 | 0 | 0% |
| `check_merge_readiness` | 28 | 0 | 0 | 0% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `commit_and_push` | 22 | 1 | 0 | 4.5% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_pr` | 17 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue` | 11 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 6 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `get_issue_comments` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `load_skill` | 3 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `list_prs` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 96 | 76.2% |
| `edit` | 25 | 19.8% |
| `open` | 3 | 2.4% |
| `search` | 2 | 1.6% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 3 | 100% |

## Last year

81 sessions.

**Ran to an end without a report:** 5 of 81 sessions whose last run the core recorded as `completed` — 6.2%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**36,741,521 tokens** over 121 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the 118 of 121 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 36,741,521 |
| messages per session | 17 | 46 | 87 | 87 | 1,847 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 31 | 38.3% |
| `engineer` | 29 | 35.8% |
| `atomaton` | 20 | 24.7% |
| `architect` | 1 | 1.2% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 126 | 5 | 3 | 4% |
| `read` | 64 | 0 | 0 | 0% |
| `grep` | 56 | 0 | 0 | 0% |
| `check_merge_readiness` | 28 | 0 | 0 | 0% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `commit_and_push` | 22 | 1 | 0 | 4.5% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_pr` | 17 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue` | 11 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 6 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `get_issue_comments` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `load_skill` | 3 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `list_prs` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 96 | 76.2% |
| `edit` | 25 | 19.8% |
| `open` | 3 | 2.4% |
| `search` | 2 | 1.6% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 3 | 100% |

## All time

81 sessions.

**Ran to an end without a report:** 5 of 81 sessions whose last run the core recorded as `completed` — 6.2%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**36,741,521 tokens** over 121 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the 118 of 121 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 36,741,521 |
| messages per session | 17 | 46 | 87 | 87 | 1,847 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 31 | 38.3% |
| `engineer` | 29 | 35.8% |
| `atomaton` | 20 | 24.7% |
| `architect` | 1 | 1.2% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 126 | 5 | 3 | 4% |
| `read` | 64 | 0 | 0 | 0% |
| `grep` | 56 | 0 | 0 | 0% |
| `check_merge_readiness` | 28 | 0 | 0 | 0% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `commit_and_push` | 22 | 1 | 0 | 4.5% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_pr` | 17 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue` | 11 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 6 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `get_issue_comments` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `load_skill` | 3 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `list_prs` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 96 | 76.2% |
| `edit` | 25 | 19.8% |
| `open` | 3 | 2.4% |
| `search` | 2 | 1.6% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 3 | 100% |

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

A `@untrusted` row is counted from a file the run's shell commands can write.

| tool | times called | API calls | per call | by endpoint |
| --- | --- | --- | --- | --- |
| `atomaton-github-mcp/get_workflow_run` | 5 | 10 | 2.0 | `api repos/:repo/actions/runs/:n` 5, `api repos/:repo/actions/runs/:n/jobs` 5 |
| `atomaton-github-mcp/check_merge_readiness` | 1 | 8 | 8.0 | `api repos/:repo/actions/runs` 1, `api repos/:repo/actions/workflows/atomaton-check.yml/runs` 1, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/compare/main...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` 1, `api repos/:repo/issues/:n/comments` 1, `api repos/:repo/pulls/:n/files` 1, `api repos/:repo/rules/branches/main` 1, `pr view` 1 |
| `atomaton-github-mcp/list_workflow_runs` | 4 | 4 | 1.0 | `api repos/:repo/actions/runs` 4 |
| `atomaton-github-mcp/list_prs` | 1 | 2 | 2.0 | `api graphql` 1, `pr list` 1 |
| `atomaton-github-mcp/get_check_runs` | 1 | 1 | 1.0 | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1 |
| `atomaton-github-mcp/get_job_log` | 1 | 1 | 1.0 | `api repos/:repo/actions/jobs/:n/logs` 1 |
| `atomaton-github-mcp/get_pr` | 1 | 1 | 1.0 | `pr view` 1 |
| `atomaton-shell-mcp/bash@untrusted` | 1 | 0 | 0.0 |  |

### Last hour, all runs

| workflow | endpoint | calls |
| --- | --- | --- |
| **Atomaton Validate PR** | (all) | 125 |
| Atomaton Validate PR | `api repos/:repo/issues/:n/comments` | 19 |
| Atomaton Validate PR | `release download` | 18 |
| Atomaton Validate PR | `pr view` | 14 |
| Atomaton Validate PR | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` | 8 |
| Atomaton Validate PR | `run list` | 8 |
| Atomaton Validate PR | `api repos/:repo/issues/:n` | 6 |
| Atomaton Validate PR | `api repos/:repo/rules/branches/main` | 6 |
| Atomaton Validate PR | `issue list` | 6 |
| Atomaton Validate PR | `api graphql` | 4 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n` | 4 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n/jobs` | 4 |
| Atomaton Validate PR | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/check-runs/:n` | 4 |
| Atomaton Validate PR | `api repos/:repo/commits/badc008d8f896cd303a7de2f704701cf9cb87509/check-runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` | 4 |
| Atomaton Validate PR | `workflow run` | 4 |
| Atomaton Validate PR | `api repos/:repo/check-runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...badc008d8f896cd303a7de2f704701cf9cb87509` | 2 |
| Atomaton Validate PR | `workflow view` | 2 |
| Atomaton Validate PR | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/statuses` | 1 |
| Atomaton Validate PR | `api repos/:repo/commits/badc008d8f896cd303a7de2f704701cf9cb87509/statuses` | 1 |

Total: 125 calls.

### By hour

| hour (UTC) | runs | calls | 304 | by workflow |
| --- | --- | --- | --- | --- |
| 2026-12-30 19:00 | 6 | 125 | 23 | Atomaton Validate PR: 125 |

### Quotas by hour

Lowest `remaining` / `limit` GitHub returned in the hour. Jobs read it now and then, not after every call, so the real low can be lower. `unknown`: not read in that hour. A quota is shared by everything that uses its token, so figures of two repositories are not to be added.

| hour (UTC) | github.token core | github.token graphql | github.token search | github.token code_search | ATOMATON_UPDATE_TOKEN core | ATOMATON_UPDATE_TOKEN graphql |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-30 19:00 | unknown | unknown | unknown | unknown | unknown | unknown |

### By run (latest 20)

| run | workflow / job | endpoint | calls | 304 | core.used Δ | graphql.used Δ |
| --- | --- | --- | --- | --- | --- | --- |
| **52742247716#1** |  |  | 18 | 0 |  |  |
| 52742247716 | Atomaton Update / update | `api repos/:repo/issues/:n/comments` | 2 |  |  |  |
| 52742247716 | Atomaton Update / update | `pr list` | 2 |  |  |  |
| 52742247716 | Atomaton Update / update | `release download` | 2 |  |  |  |
| 52742247716 | Atomaton Update / update | `api rate_limit` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `api repos/:repo` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `api repos/:repo/contents/.github/workflows/atomaton-pr-entry.yml` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `api repos/:repo/releases/latest` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `api repos/:repo/statuses/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `issue comment` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `issue list` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `pr create` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `pr view` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `run list` | 1 |  |  |  |
| 52742247716 | Atomaton Update / update | `workflow run` | 1 |  |  |  |
| **52742299515#1** |  |  | 0 | 0 |  |  |
| **52742312316#1** |  |  | 18 | 1 |  |  |
| 52742312316 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 52742312316 | Atomaton Validate PR / machinery | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52742312316 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **52742530840#1** |  |  | 7 | 0 |  |  |
| 52742530840 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 52742530840 | Atomaton Check / signal-validation | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 1 |  |  |  |
| 52742530840 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52742530840 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52742530840 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 52742530840 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 52742530840 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **52744994461#1** |  |  | 33 | 6 |  |  |
| 52744994461 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 52744994461 | Atomaton Validate PR / machinery | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52744994461 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **52745274557#1** |  |  | 18 | 1 |  |  |
| 52745274557 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 52745274557 | Atomaton Validate PR / machinery | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52745274557 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **52745529819#1** |  |  | 7 | 0 |  |  |
| 52745529819 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 52745529819 | Atomaton Check / signal-validation | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 1 |  |  |  |
| 52745529819 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52745529819 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52745529819 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 52745529819 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 52745529819 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **52745626007#1** |  |  | 17 | 1 |  |  |
| 52745626007 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 52745626007 | Atomaton Validate PR / machinery | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52745626007 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 2 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52745626007 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **52745177599#1** |  |  | 123 | 29 | 43 | 9 |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 22 |  |  |  |
| 52745177599 | Atomaton Runner / run | `run list` | 15 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 13 |  |  |  |
| 52745177599 | Atomaton Runner / run | `pr view` | 9 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 8 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 7 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n/jobs` | 6 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 6 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 6 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 5 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api graphql` | 4 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 3 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/compare/main...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 3 |  |  |  |
| 52745177599 | Atomaton Runner / run | `workflow run` | 3 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/actions/jobs/:n/logs` | 1 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 52745177599 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 52745177599 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 52745177599 | Atomaton Runner / run | `pr list` | 1 |  |  |  |
| **52745679402#1** |  |  | 17 | 1 |  |  |
| 52745679402 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 52745679402 | Atomaton Validate PR / machinery | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52745679402 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 2 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52745679402 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **52747074785#1** |  |  | 49 | 6 |  |  |
| 52747074785 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 52747074785 | Atomaton Validate PR / machinery | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 7 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `run list` | 4 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api graphql` | 2 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 2 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 2 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/statuses` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/compare/46bf0da8b3f5ea3f089398433874d2fd017d4fe1...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/issues/:n/comments` | 2 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `pr view` | 2 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api rate_limit` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/actions/runs` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/statuses` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/compare/main...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/pulls` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52747074785 | Atomaton Validate PR / auto-merge | `pr merge` | 1 |  |  |  |
| **52747384206#1** |  |  | 9 | 0 |  |  |
| 52747384206 | Atomaton PR Closed / stop-run | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52747384206 | Atomaton PR Closed / reinvoke-origin-agent | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 52747384206 | Atomaton PR Closed / reinvoke-origin-agent | `pr view` | 1 |  |  |  |
| 52747384206 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 52747384206 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` | 1 |  |  |  |
| 52747384206 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n/labels/atomaton%2Fin-progress` | 1 |  |  |  |
| 52747384206 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52747384206 | Atomaton PR Closed / strip-turn-labels | `pr view` | 1 |  |  |  |
| **52747384651#1** |  |  | 0 | 0 |  |  |
| **52750231064#1** |  |  | 45 | 0 | 34 | 3 |
| 52750231064 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 52750231064 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 32 |  |  |  |
| 52750231064 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 52750231064 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 52750231064 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 52750231064 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 52750231064 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **52821292867#1** |  |  | 14 | 1 |  |  |
| 52821292867 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `api repos/:repo/commits/badc008d8f896cd303a7de2f704701cf9cb87509/check-runs` | 2 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...badc008d8f896cd303a7de2f704701cf9cb87509` | 1 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 52821292867 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **52822269006#1** |  |  | 28 | 7 |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 9 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/commits/badc008d8f896cd303a7de2f704701cf9cb87509/check-runs` | 2 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/commits/badc008d8f896cd303a7de2f704701cf9cb87509/statuses` | 1 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...badc008d8f896cd303a7de2f704701cf9cb87509` | 1 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52822269006 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **52822892449#1** |  |  | 14 | 1 |  |  |
| 52822892449 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` | 2 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` | 1 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 52822892449 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **52823202421#1** |  |  | 13 | 1 |  |  |
| 52823202421 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` | 2 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` | 1 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52823202421 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **52823647327#1** |  |  | 13 | 1 |  |  |
| 52823647327 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` | 2 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` | 1 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52823647327 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **52824720735#1** |  |  | 43 | 12 |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 10 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `run list` | 8 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api graphql` | 4 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 3 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` | 2 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/statuses` | 1 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/compare/8b70f1a33a55c880ecb4539a2e8486d18bcccbff...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` | 1 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 52824720735 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
