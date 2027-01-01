# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2027-01-01.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 15 | 0% | 39 | 181 | 13 | 5.0 |
| Last 30 days | 173 | 0% | 25 | 230 | 2 | 7.5 |
| Last year | 173 | 0% | 25 | 230 | 2 | 7.5 |
| All time | 173 | 0% | 25 | 230 | 2 | 7.5 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 173 |

## Last 7 days

9 sessions.

**Ran to an end without a report:** 0 of 9 sessions whose last run the core recorded as `completed` — 0%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**6,318,562 tokens** over 10 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 734,217 | 1,210,760 | 1,210,760 | 1,210,760 | 6,318,562 |
| messages per session | 53 | 65 | 65 | 65 | 449 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 5 | 55.6% |
| `reviewer` | 4 | 44.4% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 48 | 2 | 2 | 4.2% |
| `read` | 34 | 0 | 0 | 0% |
| `grep` | 32 | 0 | 0 | 0% |
| `get_issue_comments` | 10 | 0 | 0 | 0% |
| `check_merge_readiness` | 9 | 0 | 0 | 0% |
| `fetch` | 9 | 0 | 0 | 0% |
| `load_skill` | 9 | 0 | 0 | 0% |
| `get_pr` | 5 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `get_workflow_run` | 5 | 0 | 0 | 0% |
| `commit_and_push` | 4 | 0 | 0 | 0% |
| `list_workflow_runs` | 4 | 0 | 0 | 0% |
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
| `other` | 41 | 85.4% |
| `edit` | 7 | 14.6% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 9 | 100% |

## Last 30 days

87 sessions.

**Ran to an end without a report:** 5 of 87 sessions whose last run the core recorded as `completed` — 5.7%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**42,539,426 tokens** over 130 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 127 of 130 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 202,201 | 707,338 | 2,436,544 | 3,215,497 | 42,539,426 |
| messages per session | 18 | 54 | 87 | 87 | 2,162 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 34 | 39.1% |
| `engineer` | 32 | 36.8% |
| `atomaton` | 20 | 23% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 163 | 7 | 5 | 4.3% |
| `read` | 90 | 0 | 0 | 0% |
| `grep` | 78 | 0 | 0 | 0% |
| `check_merge_readiness` | 34 | 0 | 0 | 0% |
| `commit_and_push` | 25 | 1 | 0 | 4% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 20 | 0 | 0 | 0% |
| `fetch` | 17 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_issue_comments` | 12 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 10 | 0 | 0 | 0% |
| `load_skill` | 9 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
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
| `other` | 127 | 77.9% |
| `edit` | 31 | 19% |
| `open` | 3 | 1.8% |
| `search` | 2 | 1.2% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 9 | 100% |

## Last year

87 sessions.

**Ran to an end without a report:** 5 of 87 sessions whose last run the core recorded as `completed` — 5.7%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**42,539,426 tokens** over 130 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 127 of 130 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 202,201 | 707,338 | 2,436,544 | 3,215,497 | 42,539,426 |
| messages per session | 18 | 54 | 87 | 87 | 2,162 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 34 | 39.1% |
| `engineer` | 32 | 36.8% |
| `atomaton` | 20 | 23% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 163 | 7 | 5 | 4.3% |
| `read` | 90 | 0 | 0 | 0% |
| `grep` | 78 | 0 | 0 | 0% |
| `check_merge_readiness` | 34 | 0 | 0 | 0% |
| `commit_and_push` | 25 | 1 | 0 | 4% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 20 | 0 | 0 | 0% |
| `fetch` | 17 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_issue_comments` | 12 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 10 | 0 | 0 | 0% |
| `load_skill` | 9 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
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
| `other` | 127 | 77.9% |
| `edit` | 31 | 19% |
| `open` | 3 | 1.8% |
| `search` | 2 | 1.2% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 9 | 100% |

## All time

87 sessions.

**Ran to an end without a report:** 5 of 87 sessions whose last run the core recorded as `completed` — 5.7%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**42,539,426 tokens** over 130 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 127 of 130 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 202,201 | 707,338 | 2,436,544 | 3,215,497 | 42,539,426 |
| messages per session | 18 | 54 | 87 | 87 | 2,162 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 34 | 39.1% |
| `engineer` | 32 | 36.8% |
| `atomaton` | 20 | 23% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 163 | 7 | 5 | 4.3% |
| `read` | 90 | 0 | 0 | 0% |
| `grep` | 78 | 0 | 0 | 0% |
| `check_merge_readiness` | 34 | 0 | 0 | 0% |
| `commit_and_push` | 25 | 1 | 0 | 4% |
| `get_check_runs` | 23 | 3 | 0 | 13% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 20 | 0 | 0 | 0% |
| `fetch` | 17 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_issue_comments` | 12 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 10 | 0 | 0 | 0% |
| `load_skill` | 9 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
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
| `other` | 127 | 77.9% |
| `edit` | 31 | 19% |
| `open` | 3 | 1.8% |
| `search` | 2 | 1.2% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 9 | 100% |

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
| `atomaton-github-mcp/check_merge_readiness` | 7 | 57 | 8.1 | `api repos/:repo/pulls/:n/files` 8, `api repos/:repo/actions/runs` 7, `api repos/:repo/actions/workflows/atomaton-check.yml/runs` 7, `api repos/:repo/issues/:n/comments` 7, `api repos/:repo/rules/branches/main` 7, `pr view` 7, `api repos/:repo/commits/841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5/check-runs` 3, `api repos/:repo/compare/main...841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5` 3, `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` 2, `api repos/:repo/compare/main...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` 2, `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` 1, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/compare/main...6f05a4edd147ba309be9802ade350c79c42e0271` 1, `api repos/:repo/compare/main...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` 1 |
| `atomaton-github-mcp/get_issue_comments` | 9 | 27 | 3.0 | `api graphql` 18, `issue view` 9 |
| `atomaton-github-mcp/commit_and_push` | 3 | 19 | 6.3 | `api repos/:repo/issues/:n/comments` 5, `api repos/:repo/pulls/:n/files` 4, `pr list` 3, `run list` 3, `workflow run` 3, `api repos/:repo/actions/runs/:n/jobs` 1 |
| `atomaton-github-mcp/get_workflow_run` | 5 | 10 | 2.0 | `api repos/:repo/actions/runs/:n` 5, `api repos/:repo/actions/runs/:n/jobs` 5 |
| `atomaton-github-mcp/update_pr` | 2 | 10 | 5.0 | `api repos/:repo/collaborators` 2, `api repos/:repo/issues/:n` 2, `api repos/:repo/issues/:n/comments` 2, `pr edit` 2, `pr view` 2 |
| `atomaton-search-mcp/search_issues` | 1 | 8 | 8.0 | `api repos/:repo/issues/comments` 6, `api rate_limit` 1, `api repos/:repo/issues` 1 |
| `atomaton-github-mcp/get_pr_diff` | 4 | 7 | 1.8 | `api repos/:repo/pulls/:n` 4, `api repos/:repo/pulls/:n/files` 3 |
| `atomaton-github-mcp/get_issue` | 2 | 6 | 3.0 | `api graphql` 4, `issue view` 2 |
| `atomaton-github-mcp/get_pr` | 4 | 4 | 1.0 | `pr view` 4 |
| `atomaton-github-mcp/list_workflow_runs` | 4 | 4 | 1.0 | `api repos/:repo/actions/runs` 4 |
| `atomaton-github-mcp/list_prs` | 3 | 4 | 1.3 | `pr list` 3, `api graphql` 1 |
| `atomaton-github-mcp/get_check_runs` | 2 | 2 | 1.0 | `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/commits/atomaton/issue-91/check-runs` 1 |
| `atomaton-github-mcp/get_job_log` | 1 | 1 | 1.0 | `api repos/:repo/actions/jobs/:n/logs` 1 |
| `atomaton-shell-mcp/bash@untrusted` | 32 | 0 | 0.0 |  |
| `atomaton-files-mcp/read` | 24 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep` | 23 | 0 | 0.0 |  |
| `atomaton-files-mcp/read@untrusted` | 10 | 0 | 0.0 |  |
| `atomaton-web-mcp/fetch` | 7 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep@untrusted` | 4 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate_readonly` | 2 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate` | 1 | 0 | 0.0 |  |
| `atomaton-files-mcp/edit` | 1 | 0 | 0.0 |  |

### Last hour, all runs

| workflow | endpoint | calls |
| --- | --- | --- |
| **Atomaton Validate PR** | (all) | 82 |
| Atomaton Validate PR | `release download` | 15 |
| Atomaton Validate PR | `pr view` | 11 |
| Atomaton Validate PR | `api repos/:repo/issues/:n/comments` | 9 |
| Atomaton Validate PR | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 6 |
| Atomaton Validate PR | `api repos/:repo/rules/branches/main` | 5 |
| Atomaton Validate PR | `issue list` | 5 |
| Atomaton Validate PR | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/commits/e9821cad1742279e800c5b0a7295a9d6d2fa2d54/check-runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n/jobs` | 3 |
| Atomaton Validate PR | `api repos/:repo/check-runs/:n` | 3 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 3 |
| Atomaton Validate PR | `api repos/:repo/issues/:n` | 3 |
| Atomaton Validate PR | `workflow run` | 3 |
| Atomaton Validate PR | `api repos/:repo/check-runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...e9821cad1742279e800c5b0a7295a9d6d2fa2d54` | 2 |
| Atomaton Validate PR | `workflow view` | 2 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n` | 1 |
| Atomaton Validate PR | `api repos/:repo/commits/e9821cad1742279e800c5b0a7295a9d6d2fa2d54/statuses` | 1 |

Total: 82 calls.

### By hour

| hour (UTC) | runs | calls | 304 | by workflow |
| --- | --- | --- | --- | --- |
| 2027-01-01 09:00 | 1 | 8 | 0 | Atomaton Patrol: 8 |
| 2027-01-01 10:00 | 1 | 7 | 0 | Atomaton Patrol: 7 |
| 2027-01-01 12:00 | 5 | 82 | 11 | Atomaton Validate PR: 82 |

### Quotas by hour

Lowest `remaining` / `limit` GitHub returned in the hour. Jobs read it now and then, not after every call, so the real low can be lower. `unknown`: not read in that hour. A quota is shared by everything that uses its token, so figures of two repositories are not to be added.

| hour (UTC) | github.token core | github.token graphql | github.token search | github.token code_search | ATOMATON_UPDATE_TOKEN core | ATOMATON_UPDATE_TOKEN graphql |
| --- | --- | --- | --- | --- | --- | --- |
| 2027-01-01 09:00 | 4995 / 5000 | 5000 / 5000 | 30 / 30 | 10 / 10 | unknown | unknown |
| 2027-01-01 10:00 | 4995 / 5000 | 4993 / 5000 | 30 / 30 | 10 / 10 | unknown | unknown |
| 2027-01-01 12:00 | unknown | unknown | unknown | unknown | unknown | unknown |

### By run (latest 20)

| run | workflow / job | endpoint | calls | 304 | core.used Δ | graphql.used Δ |
| --- | --- | --- | --- | --- | --- | --- |
| **53049072753#1** |  |  | 18 | 1 |  |  |
| 53049072753 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53049072753 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...24ca6bfae1efe1b00286979741331910abc820b0` | 1 |  |  |  |
| 53049072753 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53049189650#1** |  |  | 8 | 0 |  |  |
| 53049189650 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53049189650 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 2 |  |  |  |
| 53049189650 | Atomaton Check / signal-validation | `api repos/:repo/commits/24ca6bfae1efe1b00286979741331910abc820b0/check-runs` | 1 |  |  |  |
| 53049189650 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53049189650 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53049189650 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53049189650 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53049660481#1** |  |  | 32 | 7 |  |  |
| 53049660481 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53049660481 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...24ca6bfae1efe1b00286979741331910abc820b0` | 1 |  |  |  |
| 53049660481 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53050250247#1** |  |  | 18 | 1 |  |  |
| 53050250247 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53050250247 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050250247 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53050358462#1** |  |  | 8 | 0 |  |  |
| 53050358462 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53050358462 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 2 |  |  |  |
| 53050358462 | Atomaton Check / signal-validation | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 1 |  |  |  |
| 53050358462 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53050358462 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53050358462 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53050358462 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53050374000#1** |  |  | 17 | 1 |  |  |
| 53050374000 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53050374000 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 2 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53050374000 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53049806323#1** |  |  | 130 | 28 | -39 | -10 |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 32 |  |  |  |
| 53049806323 | Atomaton Runner / run | `run list` | 17 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 16 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 10 |  |  |  |
| 53049806323 | Atomaton Runner / run | `pr view` | 9 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/issues/comments` | 6 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api graphql` | 5 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 4 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api rate_limit` | 3 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 3 |  |  |  |
| 53049806323 | Atomaton Runner / run | `workflow run` | 3 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 2 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/collaborators` | 2 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/compare/main...6f05a4edd147ba309be9802ade350c79c42e0271` | 2 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/commits/24ca6bfae1efe1b00286979741331910abc820b0/check-runs` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/issues` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `issue view` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `pr edit` | 1 |  |  |  |
| 53049806323 | Atomaton Runner / run | `pr list` | 1 |  |  |  |
| **53050413340#1** |  |  | 112 | 30 | 26 | 6 |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 21 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 16 |  |  |  |
| 53050413340 | Atomaton Runner / run | `run list` | 16 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 11 |  |  |  |
| 53050413340 | Atomaton Runner / run | `pr view` | 8 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 5 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 5 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api graphql` | 3 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 3 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 3 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 3 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/compare/main...6f05a4edd147ba309be9802ade350c79c42e0271` | 3 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 3 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 3 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n/jobs` | 2 |  |  |  |
| 53050413340 | Atomaton Runner / run | `workflow run` | 2 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53050413340 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| **53050704837#1** |  |  | 4 | 0 |  |  |
| 53050704837 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53050704837 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050704837 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| **53050739227#1** |  |  | 48 | 12 |  |  |
| 53050739227 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53050739227 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050739227 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53050870269#1** |  |  | 33 | 7 |  |  |
| 53050870269 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53050870269 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...6f05a4edd147ba309be9802ade350c79c42e0271` | 1 |  |  |  |
| 53050870269 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53050935256#1** |  |  | 81 | 25 | 24 | 3 |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 16 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 12 |  |  |  |
| 53050935256 | Atomaton Runner / run | `run list` | 12 |  |  |  |
| 53050935256 | Atomaton Runner / run | `pr view` | 7 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 6 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 4 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 4 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api graphql` | 3 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 3 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 2 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/compare/main...6f05a4edd147ba309be9802ade350c79c42e0271` | 2 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53050935256 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| **53075244936#1** |  |  | 123 | 24 | 61 | 11 |
| 53075244936 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/issues/:n/comments` | 30 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api graphql` | 11 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/issues/:n` | 8 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/issues` | 4 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `pr view` | 4 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `run list` | 4 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api rate_limit` | 3 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` | 2 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `issue list` | 2 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/actions/runs` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/commits/841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5/check-runs` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/issues/:n/labels/atomaton%2Fin-progress` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / patrol | `label create` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 35 |  |  |  |
| 53075244936 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 53075244936 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 53075244936 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 53075244936 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 53075244936 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **53083321524#1** |  |  | 4 | 0 |  |  |
| 53083321524 | Atomaton New Release / notify | `api rate_limit` | 1 |  |  |  |
| 53083321524 | Atomaton New Release / notify | `api repos/:repo/releases` | 1 |  |  |  |
| 53083321524 | Atomaton New Release / notify | `api repos/:repo/releases/latest` | 1 |  |  |  |
| 53083321524 | Atomaton New Release / notify | `pr list` | 1 |  |  |  |
| **53122578732#1** |  |  | 15 | 0 | 5 | 2 |
| 53122578732 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 53122578732 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 53122578732 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 53122578732 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 2 |  |  |  |
| 53122578732 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 53122578732 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 53122578732 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **53137911337#1** |  |  | 14 | 1 |  |  |
| 53137911337 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `api repos/:repo/commits/e9821cad1742279e800c5b0a7295a9d6d2fa2d54/check-runs` | 2 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...e9821cad1742279e800c5b0a7295a9d6d2fa2d54` | 1 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53137911337 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53138512303#1** |  |  | 28 | 7 |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 9 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/commits/e9821cad1742279e800c5b0a7295a9d6d2fa2d54/check-runs` | 2 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/commits/e9821cad1742279e800c5b0a7295a9d6d2fa2d54/statuses` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...e9821cad1742279e800c5b0a7295a9d6d2fa2d54` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53138970592#1** |  |  | 14 | 1 |  |  |
| 53138970592 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53138970592 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53139100045#1** |  |  | 13 | 1 |  |  |
| 53139100045 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53139211997#1** |  |  | 13 | 1 |  |  |
| 53139211997 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
