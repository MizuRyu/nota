# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2026-12-31.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 12 | 0% | 39 | 181 | 13 | 5.0 |
| Last 30 days | 170 | 0% | 25 | 230 | 2 | 7.8 |
| Last year | 170 | 0% | 25 | 230 | 2 | 7.8 |
| All time | 170 | 0% | 25 | 230 | 2 | 7.8 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 170 |

## Last 7 days

7 sessions.

**Ran to an end without a report:** 0 of 7 sessions whose last run the core recorded as `completed` — 0%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**4,694,587 tokens** over 7 runs that reported them, **99.3% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.2% of that prompt was served from cache**, over the runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 734,217 | 1,210,760 | 1,210,760 | 1,210,760 | 4,694,587 |
| messages per session | 44 | 65 | 65 | 65 | 338 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 4 | 57.1% |
| `reviewer` | 3 | 42.9% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 29 | 0 | 1 | 0% |
| `read` | 24 | 0 | 0 | 0% |
| `grep` | 23 | 0 | 0 | 0% |
| `get_issue_comments` | 9 | 0 | 0 | 0% |
| `check_merge_readiness` | 7 | 0 | 0 | 0% |
| `fetch` | 7 | 0 | 0 | 0% |
| `load_skill` | 7 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `get_pr` | 4 | 0 | 0 | 0% |
| `get_pr_diff` | 4 | 0 | 0 | 0% |
| `list_workflow_runs` | 4 | 0 | 0 | 0% |
| `commit_and_push` | 3 | 0 | 0 | 0% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 2 | 0 | 0 | 0% |
| `get_check_runs` | 2 | 1 | 0 | 50% |
| `get_issue` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate` | 1 | 0 | 0 | 0% |
| `edit` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 24 | 82.8% |
| `edit` | 5 | 17.2% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 7 | 100% |

## Last 30 days

85 sessions.

**Ran to an end without a report:** 5 of 85 sessions whose last run the core recorded as `completed` — 5.9%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**40,915,451 tokens** over 127 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 124 of 127 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 199,138 | 696,668 | 2,436,544 | 3,215,497 | 40,915,451 |
| messages per session | 17 | 51 | 87 | 87 | 2,051 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 33 | 38.8% |
| `engineer` | 31 | 36.5% |
| `atomaton` | 20 | 23.5% |
| `architect` | 1 | 1.2% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 144 | 5 | 4 | 3.5% |
| `read` | 80 | 0 | 0 | 0% |
| `grep` | 69 | 0 | 0 | 0% |
| `check_merge_readiness` | 32 | 0 | 0 | 0% |
| `commit_and_push` | 24 | 1 | 0 | 4.2% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 19 | 0 | 0 | 0% |
| `fetch` | 15 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue_comments` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 9 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `load_skill` | 7 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `delegate` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 110 | 76.4% |
| `edit` | 29 | 20.1% |
| `open` | 3 | 2.1% |
| `search` | 2 | 1.4% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 7 | 100% |

## Last year

85 sessions.

**Ran to an end without a report:** 5 of 85 sessions whose last run the core recorded as `completed` — 5.9%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**40,915,451 tokens** over 127 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 124 of 127 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 199,138 | 696,668 | 2,436,544 | 3,215,497 | 40,915,451 |
| messages per session | 17 | 51 | 87 | 87 | 2,051 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 33 | 38.8% |
| `engineer` | 31 | 36.5% |
| `atomaton` | 20 | 23.5% |
| `architect` | 1 | 1.2% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 144 | 5 | 4 | 3.5% |
| `read` | 80 | 0 | 0 | 0% |
| `grep` | 69 | 0 | 0 | 0% |
| `check_merge_readiness` | 32 | 0 | 0 | 0% |
| `commit_and_push` | 24 | 1 | 0 | 4.2% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 19 | 0 | 0 | 0% |
| `fetch` | 15 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue_comments` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 9 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `load_skill` | 7 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `delegate` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 110 | 76.4% |
| `edit` | 29 | 20.1% |
| `open` | 3 | 2.1% |
| `search` | 2 | 1.4% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 7 | 100% |

## All time

85 sessions.

**Ran to an end without a report:** 5 of 85 sessions whose last run the core recorded as `completed` — 5.9%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**40,915,451 tokens** over 127 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 124 of 127 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 199,138 | 696,668 | 2,436,544 | 3,215,497 | 40,915,451 |
| messages per session | 17 | 51 | 87 | 87 | 2,051 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 33 | 38.8% |
| `engineer` | 31 | 36.5% |
| `atomaton` | 20 | 23.5% |
| `architect` | 1 | 1.2% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 144 | 5 | 4 | 3.5% |
| `read` | 80 | 0 | 0 | 0% |
| `grep` | 69 | 0 | 0 | 0% |
| `check_merge_readiness` | 32 | 0 | 0 | 0% |
| `commit_and_push` | 24 | 1 | 0 | 4.2% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 19 | 0 | 0 | 0% |
| `fetch` | 15 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_issue_comments` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 9 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `load_skill` | 7 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `list_workflow_runs` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `delegate` | 1 | 0 | 0 | 0% |
| `get_job_log` | 1 | 1 | 0 | 100% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 110 | 76.4% |
| `edit` | 29 | 20.1% |
| `open` | 3 | 2.1% |
| `search` | 2 | 1.4% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 7 | 100% |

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
| `atomaton-github-mcp/check_merge_readiness` | 6 | 48 | 8.0 | `api repos/:repo/actions/runs` 6, `api repos/:repo/actions/workflows/atomaton-check.yml/runs` 6, `api repos/:repo/issues/:n/comments` 6, `api repos/:repo/pulls/:n/files` 6, `api repos/:repo/rules/branches/main` 6, `pr view` 6, `api repos/:repo/commits/841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5/check-runs` 3, `api repos/:repo/compare/main...841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5` 3, `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` 2, `api repos/:repo/compare/main...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` 2, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/compare/main...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` 1 |
| `atomaton-github-mcp/get_issue_comments` | 8 | 24 | 3.0 | `api graphql` 16, `issue view` 8 |
| `atomaton-github-mcp/commit_and_push` | 2 | 12 | 6.0 | `api repos/:repo/issues/:n/comments` 3, `api repos/:repo/pulls/:n/files` 2, `pr list` 2, `run list` 2, `workflow run` 2, `api repos/:repo/actions/runs/:n/jobs` 1 |
| `atomaton-github-mcp/get_workflow_run` | 5 | 10 | 2.0 | `api repos/:repo/actions/runs/:n` 5, `api repos/:repo/actions/runs/:n/jobs` 5 |
| `atomaton-github-mcp/get_issue` | 2 | 6 | 3.0 | `api graphql` 4, `issue view` 2 |
| `atomaton-github-mcp/update_pr` | 1 | 5 | 5.0 | `api repos/:repo/collaborators` 1, `api repos/:repo/issues/:n` 1, `api repos/:repo/issues/:n/comments` 1, `pr edit` 1, `pr view` 1 |
| `atomaton-github-mcp/list_workflow_runs` | 4 | 4 | 1.0 | `api repos/:repo/actions/runs` 4 |
| `atomaton-github-mcp/get_pr_diff` | 3 | 4 | 1.3 | `api repos/:repo/pulls/:n` 3, `api repos/:repo/pulls/:n/files` 1 |
| `atomaton-github-mcp/list_prs` | 3 | 4 | 1.3 | `pr list` 3, `api graphql` 1 |
| `atomaton-github-mcp/get_pr` | 3 | 3 | 1.0 | `pr view` 3 |
| `atomaton-github-mcp/get_check_runs` | 2 | 2 | 1.0 | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/commits/atomaton/issue-91/check-runs` 1 |
| `atomaton-github-mcp/get_job_log` | 1 | 1 | 1.0 | `api repos/:repo/actions/jobs/:n/logs` 1 |
| `atomaton-shell-mcp/bash@untrusted` | 19 | 0 | 0.0 |  |
| `atomaton-files-mcp/read` | 18 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep` | 14 | 0 | 0.0 |  |
| `atomaton-files-mcp/read@untrusted` | 10 | 0 | 0.0 |  |
| `atomaton-web-mcp/fetch` | 7 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep@untrusted` | 4 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate_readonly` | 2 | 0 | 0.0 |  |

### Last hour, all runs

| workflow | endpoint | calls |
| --- | --- | --- |
| **Atomaton Validate PR** | (all) | 142 |
| Atomaton Validate PR | `api repos/:repo/issues/:n/comments` | 26 |
| Atomaton Validate PR | `release download` | 18 |
| Atomaton Validate PR | `pr view` | 15 |
| Atomaton Validate PR | `run list` | 12 |
| Atomaton Validate PR | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 9 |
| Atomaton Validate PR | `api repos/:repo/issues/:n` | 8 |
| Atomaton Validate PR | `api graphql` | 6 |
| Atomaton Validate PR | `api repos/:repo/rules/branches/main` | 6 |
| Atomaton Validate PR | `issue list` | 6 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n` | 5 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n/jobs` | 4 |
| Atomaton Validate PR | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/check-runs/:n` | 4 |
| Atomaton Validate PR | `api repos/:repo/commits/24ca6bfae1efe1b00286979741331910abc820b0/check-runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 4 |
| Atomaton Validate PR | `workflow run` | 4 |
| Atomaton Validate PR | `api repos/:repo/check-runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...24ca6bfae1efe1b00286979741331910abc820b0` | 2 |
| Atomaton Validate PR | `workflow view` | 2 |
| Atomaton Validate PR | `api repos/:repo/commits/24ca6bfae1efe1b00286979741331910abc820b0/statuses` | 1 |

Total: 142 calls.

### By hour

| hour (UTC) | runs | calls | 304 | by workflow |
| --- | --- | --- | --- | --- |
| 2026-12-31 17:00 | 14 | 79 | 8 | Atomaton Validate PR: 44, Atomaton PR Closed: 14, Atomaton Deploy Entry: 0, Atomaton Check: 12, Atomaton PR Entry: 9 |
| 2026-12-31 21:00 | 1 | 39 | 0 | Atomaton Patrol: 39 |
| 2026-12-31 22:00 | 6 | 142 | 29 | Atomaton Validate PR: 142 |

### Quotas by hour

Lowest `remaining` / `limit` GitHub returned in the hour. Jobs read it now and then, not after every call, so the real low can be lower. `unknown`: not read in that hour. A quota is shared by everything that uses its token, so figures of two repositories are not to be added.

| hour (UTC) | github.token core | github.token graphql | github.token search | github.token code_search | ATOMATON_UPDATE_TOKEN core | ATOMATON_UPDATE_TOKEN graphql |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-31 17:00 | unknown | unknown | unknown | unknown | unknown | unknown |
| 2026-12-31 21:00 | 4971 / 5000 | 4991 / 5000 | 30 / 30 | 10 / 10 | unknown | unknown |
| 2026-12-31 22:00 | unknown | unknown | unknown | unknown | unknown | unknown |

### By run (latest 20)

| run | workflow / job | endpoint | calls | 304 | core.used Δ | graphql.used Δ |
| --- | --- | --- | --- | --- | --- | --- |
| **53007760789#1** |  |  | 4 | 0 |  |  |
| 53007760789 | Atomaton PR Entry / hand-off | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 53007760789 | Atomaton PR Entry / hand-off | `pr view` | 1 |  |  |  |
| 53007760789 | Atomaton PR Entry / hand-off | `run list` | 1 |  |  |  |
| 53007760789 | Atomaton PR Entry / hand-off | `workflow run` | 1 |  |  |  |
| **53007796971#1** |  |  | 9 | 1 |  |  |
| 53007796971 | Atomaton Validate PR / validate | `api repos/:repo/commits/0a02c5923c0efaf170bd131e5c5dc5647a3af2c8/check-runs` | 2 |  |  |  |
| 53007796971 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53007796971 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53007796971 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53007796971 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 53007796971 | Atomaton Validate PR / validate | `pr view` | 1 |  |  |  |
| 53007796971 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53007796971 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53007919160#1** |  |  | 6 | 0 |  |  |
| 53007919160 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53007919160 | Atomaton Check / signal-validation | `api repos/:repo/commits/0a02c5923c0efaf170bd131e5c5dc5647a3af2c8/check-runs` | 1 |  |  |  |
| 53007919160 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 53007919160 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53007919160 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53007919160 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53008300999#1** |  |  | 0 | 0 |  |  |
| **53008304089#1** |  |  | 5 | 0 |  |  |
| 53008304089 | Atomaton PR Entry / hand-off | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53008304089 | Atomaton PR Entry / hand-off | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 53008304089 | Atomaton PR Entry / hand-off | `pr view` | 1 |  |  |  |
| 53008304089 | Atomaton PR Entry / hand-off | `run list` | 1 |  |  |  |
| 53008304089 | Atomaton PR Entry / hand-off | `workflow run` | 1 |  |  |  |
| **53008329607#1** |  |  | 9 | 1 |  |  |
| 53008329607 | Atomaton Validate PR / validate | `api repos/:repo/commits/417eee80e6eb87b7dcfdbeff7ea30c2472fe25f8/check-runs` | 2 |  |  |  |
| 53008329607 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53008329607 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53008329607 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53008329607 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 53008329607 | Atomaton Validate PR / validate | `pr view` | 1 |  |  |  |
| 53008329607 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53008329607 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53008418756#1** |  |  | 6 | 0 |  |  |
| 53008418756 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53008418756 | Atomaton Check / signal-validation | `api repos/:repo/commits/417eee80e6eb87b7dcfdbeff7ea30c2472fe25f8/check-runs` | 1 |  |  |  |
| 53008418756 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 53008418756 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53008418756 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53008418756 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53008590422#1** |  |  | 13 | 3 |  |  |
| 53008590422 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 3 |  |  |  |
| 53008590422 | Atomaton Validate PR / validate | `api repos/:repo/commits/0a02c5923c0efaf170bd131e5c5dc5647a3af2c8/check-runs` | 2 |  |  |  |
| 53008590422 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 53008590422 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53008590422 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53008590422 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53008590422 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53008590422 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| **53009004844#1** |  |  | 7 | 0 |  |  |
| 53009004844 | Atomaton PR Closed / reinvoke-origin-agent | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53009004844 | Atomaton PR Closed / reinvoke-origin-agent | `pr view` | 1 |  |  |  |
| 53009004844 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/commits/0a02c5923c0efaf170bd131e5c5dc5647a3af2c8/check-runs` | 1 |  |  |  |
| 53009004844 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n` | 1 |  |  |  |
| 53009004844 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53009004844 | Atomaton PR Closed / strip-turn-labels | `pr view` | 1 |  |  |  |
| 53009004844 | Atomaton PR Closed / stop-run | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| **53009003908#1** |  |  | 0 | 0 |  |  |
| **53009130646#1** |  |  | 13 | 3 |  |  |
| 53009130646 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 3 |  |  |  |
| 53009130646 | Atomaton Validate PR / validate | `api repos/:repo/commits/417eee80e6eb87b7dcfdbeff7ea30c2472fe25f8/check-runs` | 2 |  |  |  |
| 53009130646 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 53009130646 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53009130646 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53009130646 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53009130646 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53009130646 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| **53009640039#1** |  |  | 0 | 0 |  |  |
| **53009639969#1** |  |  | 7 | 0 |  |  |
| 53009639969 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/commits/417eee80e6eb87b7dcfdbeff7ea30c2472fe25f8/check-runs` | 1 |  |  |  |
| 53009639969 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n` | 1 |  |  |  |
| 53009639969 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53009639969 | Atomaton PR Closed / strip-turn-labels | `pr view` | 1 |  |  |  |
| 53009639969 | Atomaton PR Closed / reinvoke-origin-agent | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53009639969 | Atomaton PR Closed / reinvoke-origin-agent | `pr view` | 1 |  |  |  |
| 53009639969 | Atomaton PR Closed / stop-run | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| **53042878373#1** |  |  | 39 | 0 | 29 | 3 |
| 53042878373 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 26 |  |  |  |
| 53042878373 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 53042878373 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 53042878373 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 53042878373 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 53042878373 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 53042878373 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **53049072753#1** |  |  | 14 | 1 |  |  |
| 53049072753 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `api repos/:repo/commits/24ca6bfae1efe1b00286979741331910abc820b0/check-runs` | 2 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...24ca6bfae1efe1b00286979741331910abc820b0` | 1 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53049072753 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53049660481#1** |  |  | 28 | 7 |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 9 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/commits/24ca6bfae1efe1b00286979741331910abc820b0/check-runs` | 2 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/commits/24ca6bfae1efe1b00286979741331910abc820b0/statuses` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...24ca6bfae1efe1b00286979741331910abc820b0` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53050250247#1** |  |  | 14 | 1 |  |  |
| 53050250247 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 2 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53050250247 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53050374000#1** |  |  | 13 | 1 |  |  |
| 53050374000 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 2 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53050739227#1** |  |  | 44 | 12 |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 10 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `run list` | 8 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api graphql` | 4 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 3 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 2 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 2 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53050739227 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53050870269#1** |  |  | 29 | 7 |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 7 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `run list` | 4 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api graphql` | 2 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 2 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 2 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53050870269 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
