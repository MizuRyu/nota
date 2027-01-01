# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2027-01-01.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 19 | 0% | 50 | 665 | 14 | 6.0 |
| Last 30 days | 177 | 0% | 26 | 665 | 2 | 7.5 |
| Last year | 177 | 0% | 26 | 665 | 2 | 7.5 |
| All time | 177 | 0% | 26 | 665 | 2 | 7.5 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 177 |

## Last 7 days

11 sessions.

**Ran to an end without a report:** 0 of 11 sessions whose last run the core recorded as `completed` — 0%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**10,480,235 tokens** over 13 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.4% of that prompt was served from cache**, over the runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 884,150 | 1,351,232 | 1,926,291 | 1,926,291 | 10,480,235 |
| messages per session | 54 | 65 | 74 | 74 | 582 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 7 | 63.6% |
| `reviewer` | 4 | 36.4% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 71 | 2 | 2 | 2.8% |
| `read` | 35 | 0 | 0 | 0% |
| `grep` | 32 | 0 | 0 | 0% |
| `get_workflow_run` | 16 | 0 | 0 | 0% |
| `check_merge_readiness` | 12 | 0 | 0 | 0% |
| `get_issue_comments` | 12 | 0 | 0 | 0% |
| `load_skill` | 11 | 0 | 0 | 0% |
| `fetch` | 9 | 0 | 0 | 0% |
| `list_workflow_runs` | 9 | 0 | 0 | 0% |
| `commit_and_push` | 6 | 0 | 0 | 0% |
| `get_pr` | 6 | 0 | 0 | 0% |
| `get_check_runs` | 5 | 1 | 0 | 20% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 2 | 0 | 0 | 0% |
| `get_issue` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate` | 1 | 0 | 0 | 0% |
| `edit` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |
| `write` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 61 | 85.9% |
| `edit` | 10 | 14.1% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 11 | 100% |

## Last 30 days

89 sessions.

**Ran to an end without a report:** 5 of 89 sessions whose last run the core recorded as `completed` — 5.6%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**46,701,099 tokens** over 133 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.1% of that prompt was served from cache**, over the 130 of 133 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 205,497 | 789,385 | 2,436,544 | 3,215,497 | 46,701,099 |
| messages per session | 18 | 55 | 87 | 87 | 2,295 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 34 | 38.2% |
| `reviewer` | 34 | 38.2% |
| `atomaton` | 20 | 22.5% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 186 | 7 | 5 | 3.8% |
| `read` | 91 | 0 | 0 | 0% |
| `grep` | 78 | 0 | 0 | 0% |
| `check_merge_readiness` | 37 | 0 | 0 | 0% |
| `commit_and_push` | 27 | 1 | 0 | 3.7% |
| `get_check_runs` | 26 | 3 | 0 | 11.5% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 21 | 0 | 0 | 0% |
| `fetch` | 17 | 0 | 0 | 0% |
| `get_workflow_run` | 16 | 0 | 0 | 0% |
| `get_issue_comments` | 14 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `load_skill` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 10 | 0 | 0 | 0% |
| `list_workflow_runs` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `write` | 6 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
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
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 147 | 79% |
| `edit` | 34 | 18.3% |
| `open` | 3 | 1.6% |
| `search` | 2 | 1.1% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 11 | 100% |

## Last year

89 sessions.

**Ran to an end without a report:** 5 of 89 sessions whose last run the core recorded as `completed` — 5.6%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**46,701,099 tokens** over 133 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.1% of that prompt was served from cache**, over the 130 of 133 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 205,497 | 789,385 | 2,436,544 | 3,215,497 | 46,701,099 |
| messages per session | 18 | 55 | 87 | 87 | 2,295 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 34 | 38.2% |
| `reviewer` | 34 | 38.2% |
| `atomaton` | 20 | 22.5% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 186 | 7 | 5 | 3.8% |
| `read` | 91 | 0 | 0 | 0% |
| `grep` | 78 | 0 | 0 | 0% |
| `check_merge_readiness` | 37 | 0 | 0 | 0% |
| `commit_and_push` | 27 | 1 | 0 | 3.7% |
| `get_check_runs` | 26 | 3 | 0 | 11.5% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 21 | 0 | 0 | 0% |
| `fetch` | 17 | 0 | 0 | 0% |
| `get_workflow_run` | 16 | 0 | 0 | 0% |
| `get_issue_comments` | 14 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `load_skill` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 10 | 0 | 0 | 0% |
| `list_workflow_runs` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `write` | 6 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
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
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 147 | 79% |
| `edit` | 34 | 18.3% |
| `open` | 3 | 1.6% |
| `search` | 2 | 1.1% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 11 | 100% |

## All time

89 sessions.

**Ran to an end without a report:** 5 of 89 sessions whose last run the core recorded as `completed` — 5.6%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**46,701,099 tokens** over 133 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.1% of that prompt was served from cache**, over the 130 of 133 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 205,497 | 789,385 | 2,436,544 | 3,215,497 | 46,701,099 |
| messages per session | 18 | 55 | 87 | 87 | 2,295 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 34 | 38.2% |
| `reviewer` | 34 | 38.2% |
| `atomaton` | 20 | 22.5% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 186 | 7 | 5 | 3.8% |
| `read` | 91 | 0 | 0 | 0% |
| `grep` | 78 | 0 | 0 | 0% |
| `check_merge_readiness` | 37 | 0 | 0 | 0% |
| `commit_and_push` | 27 | 1 | 0 | 3.7% |
| `get_check_runs` | 26 | 3 | 0 | 11.5% |
| `edit` | 22 | 0 | 0 | 0% |
| `create_pr` | 21 | 4 | 0 | 19% |
| `get_pr` | 21 | 0 | 0 | 0% |
| `fetch` | 17 | 0 | 0 | 0% |
| `get_workflow_run` | 16 | 0 | 0 | 0% |
| `get_issue_comments` | 14 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `load_skill` | 11 | 0 | 0 | 0% |
| `get_pr_diff` | 10 | 0 | 0 | 0% |
| `list_workflow_runs` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `write` | 6 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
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
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 147 | 79% |
| `edit` | 34 | 18.3% |
| `open` | 3 | 1.6% |
| `search` | 2 | 1.1% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 11 | 100% |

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
| `atomaton-github-mcp/check_merge_readiness` | 12 | 102 | 8.5 | `api repos/:repo/pulls/:n/files` 18, `api repos/:repo/actions/runs` 12, `api repos/:repo/actions/workflows/atomaton-check.yml/runs` 12, `api repos/:repo/issues/:n/comments` 12, `api repos/:repo/rules/branches/main` 12, `pr view` 12, `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` 5, `api repos/:repo/compare/main...852196c1c0a8b773ab9c480e895b0970828b5138` 5, `api repos/:repo/commits/841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5/check-runs` 3, `api repos/:repo/compare/main...841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5` 3, `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` 2, `api repos/:repo/compare/main...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` 2, `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` 1, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/compare/main...6f05a4edd147ba309be9802ade350c79c42e0271` 1, `api repos/:repo/compare/main...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` 1 |
| `atomaton-github-mcp/get_issue_comments` | 11 | 33 | 3.0 | `api graphql` 22, `issue view` 11 |
| `atomaton-github-mcp/commit_and_push` | 4 | 26 | 6.5 | `api repos/:repo/issues/:n/comments` 7, `api repos/:repo/pulls/:n/files` 6, `pr list` 4, `run list` 4, `workflow run` 4, `api repos/:repo/actions/runs/:n/jobs` 1 |
| `atomaton-github-mcp/get_workflow_run` | 12 | 24 | 2.0 | `api repos/:repo/actions/runs/:n` 12, `api repos/:repo/actions/runs/:n/jobs` 12 |
| `atomaton-github-mcp/get_pr_diff` | 5 | 10 | 2.0 | `api repos/:repo/pulls/:n` 5, `api repos/:repo/pulls/:n/files` 5 |
| `atomaton-github-mcp/update_pr` | 2 | 10 | 5.0 | `api repos/:repo/collaborators` 2, `api repos/:repo/issues/:n` 2, `api repos/:repo/issues/:n/comments` 2, `pr edit` 2, `pr view` 2 |
| `atomaton-github-mcp/list_workflow_runs` | 8 | 8 | 1.0 | `api repos/:repo/actions/runs` 8 |
| `atomaton-search-mcp/search_issues` | 1 | 8 | 8.0 | `api repos/:repo/issues/comments` 6, `api rate_limit` 1, `api repos/:repo/issues` 1 |
| `atomaton-github-mcp/get_pr` | 6 | 6 | 1.0 | `pr view` 6 |
| `atomaton-github-mcp/get_issue` | 2 | 6 | 3.0 | `api graphql` 4, `issue view` 2 |
| `atomaton-github-mcp/get_check_runs` | 4 | 4 | 1.0 | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` 2, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/commits/atomaton/issue-91/check-runs` 1 |
| `atomaton-github-mcp/list_prs` | 3 | 4 | 1.3 | `pr list` 3, `api graphql` 1 |
| `atomaton-github-mcp/get_job_log` | 2 | 2 | 1.0 | `api repos/:repo/actions/jobs/:n/logs` 2 |
| `atomaton-shell-mcp/bash@untrusted` | 53 | 0 | 0.0 |  |
| `atomaton-files-mcp/read` | 34 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep` | 32 | 0 | 0.0 |  |
| `atomaton-files-mcp/read@untrusted` | 10 | 0 | 0.0 |  |
| `atomaton-web-mcp/fetch` | 9 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep@untrusted` | 4 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate_readonly` | 2 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate` | 1 | 0 | 0.0 |  |
| `atomaton-files-mcp/edit` | 1 | 0 | 0.0 |  |

### Last hour, all runs

| workflow | endpoint | calls |
| --- | --- | --- |
| **Atomaton Validate PR** | (all) | 73 |
| Atomaton Validate PR | `release download` | 12 |
| Atomaton Validate PR | `api repos/:repo/issues/:n/comments` | 10 |
| Atomaton Validate PR | `pr view` | 9 |
| Atomaton Validate PR | `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` | 6 |
| Atomaton Validate PR | `api repos/:repo/rules/branches/main` | 4 |
| Atomaton Validate PR | `issue list` | 4 |
| Atomaton Validate PR | `workflow run` | 4 |
| Atomaton Validate PR | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 3 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...5ee4f15a0369312de7ac991ba36af28dc5c705a1` | 3 |
| Atomaton Validate PR | `api repos/:repo/issues/:n` | 3 |
| Atomaton Validate PR | `workflow view` | 3 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n/jobs` | 2 |
| Atomaton Validate PR | `api repos/:repo/check-runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/check-runs/:n` | 2 |
| Atomaton Validate PR | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n` | 1 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |
| Atomaton Validate PR | `issue comment` | 1 |
| Atomaton Validate PR | `run view` | 1 |

Total: 73 calls.

### By hour

| hour (UTC) | runs | calls | 304 | by workflow |
| --- | --- | --- | --- | --- |
| 2027-01-01 18:00 | 1 | 60 | 0 | Atomaton Patrol: 60 |
| 2027-01-01 20:00 | 1 | 14 | 1 | Atomaton Validate PR: 14 |
| 2027-01-01 21:00 | 3 | 59 | 9 | Atomaton Validate PR: 59 |

### Quotas by hour

Lowest `remaining` / `limit` GitHub returned in the hour. Jobs read it now and then, not after every call, so the real low can be lower. `unknown`: not read in that hour. A quota is shared by everything that uses its token, so figures of two repositories are not to be added.

| hour (UTC) | github.token core | github.token graphql | github.token search | github.token code_search | ATOMATON_UPDATE_TOKEN core | ATOMATON_UPDATE_TOKEN graphql |
| --- | --- | --- | --- | --- | --- | --- |
| 2027-01-01 18:00 | 4951 / 5000 | 4993 / 5000 | 30 / 30 | 10 / 10 | unknown | unknown |
| 2027-01-01 20:00 | unknown | unknown | unknown | unknown | unknown | unknown |
| 2027-01-01 21:00 | unknown | unknown | unknown | unknown | unknown | unknown |

### By run (latest 20)

| run | workflow / job | endpoint | calls | 304 | core.used Δ | graphql.used Δ |
| --- | --- | --- | --- | --- | --- | --- |
| **53137998836#1** |  |  | 8 | 0 |  |  |
| 53137998836 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53137998836 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 2 |  |  |  |
| 53137998836 | Atomaton Check / signal-validation | `api repos/:repo/commits/e9821cad1742279e800c5b0a7295a9d6d2fa2d54/check-runs` | 1 |  |  |  |
| 53137998836 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53137998836 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53137998836 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53137998836 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53138512303#1** |  |  | 32 | 7 |  |  |
| 53138512303 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53138512303 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...e9821cad1742279e800c5b0a7295a9d6d2fa2d54` | 1 |  |  |  |
| 53138512303 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53138970592#1** |  |  | 18 | 1 |  |  |
| 53138970592 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53138970592 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53138970592 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53139080222#1** |  |  | 8 | 0 |  |  |
| 53139080222 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53139080222 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 2 |  |  |  |
| 53139080222 | Atomaton Check / signal-validation | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 1 |  |  |  |
| 53139080222 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53139080222 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53139080222 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53139080222 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53139100045#1** |  |  | 17 | 1 |  |  |
| 53139100045 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53139100045 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53139100045 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53138601664#1** |  |  | 115 | 28 | 47 | 11 |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 30 |  |  |  |
| 53138601664 | Atomaton Runner / run | `run list` | 17 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 15 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 10 |  |  |  |
| 53138601664 | Atomaton Runner / run | `pr view` | 7 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api graphql` | 5 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 4 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 3 |  |  |  |
| 53138601664 | Atomaton Runner / run | `workflow run` | 3 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 2 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/compare/main...852196c1c0a8b773ab9c480e895b0970828b5138` | 2 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/commits/e9821cad1742279e800c5b0a7295a9d6d2fa2d54/check-runs` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `issue view` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 53138601664 | Atomaton Runner / run | `pr list` | 1 |  |  |  |
| **53139211997#1** |  |  | 17 | 1 |  |  |
| 53139211997 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53139211997 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53139211997 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53139506896#1** |  |  | 7 | 0 |  |  |
| 53139506896 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53139506896 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139506896 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53139506896 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139506896 | Atomaton Validate PR / validate | `pr view` | 1 |  |  |  |
| 53139506896 | Atomaton Validate PR / validate | `release download` | 1 |  |  |  |
| **53139542114#1** |  |  | 17 | 1 |  |  |
| 53139542114 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53139542114 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139542114 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53139542114 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53139136022#1** |  |  | 124 | 31 | 51 | 8 |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 23 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 18 |  |  |  |
| 53139136022 | Atomaton Runner / run | `run list` | 17 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 11 |  |  |  |
| 53139136022 | Atomaton Runner / run | `pr view` | 10 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 6 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 6 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 4 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 4 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/compare/main...852196c1c0a8b773ab9c480e895b0970828b5138` | 4 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api graphql` | 3 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 3 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 3 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 3 |  |  |  |
| 53139136022 | Atomaton Runner / run | `workflow run` | 3 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53139136022 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| **53140836955#1** |  |  | 48 | 9 |  |  |
| 53140836955 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53140836955 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 11 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `run list` | 8 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 3 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api graphql` | 2 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 2 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `run view` | 1 |  |  |  |
| 53140836955 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53141099072#1** |  |  | 18 | 1 |  |  |
| 53141099072 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53141099072 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53141099072 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53141213465#1** |  |  | 8 | 0 |  |  |
| 53141213465 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53141213465 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 2 |  |  |  |
| 53141213465 | Atomaton Check / signal-validation | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 1 |  |  |  |
| 53141213465 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53141213465 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53141213465 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53141213465 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53141693584#1** |  |  | 32 | 6 |  |  |
| 53141693584 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53141693584 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53141693584 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 6 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `run list` | 4 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 2 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 2 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/statuses` | 1 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...852196c1c0a8b773ab9c480e895b0970828b5138` | 1 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53141693584 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53141039922#1** |  |  | 163 | 26 | 47 | 10 |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 41 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 14 |  |  |  |
| 53141039922 | Atomaton Runner / run | `run list` | 14 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 13 |  |  |  |
| 53141039922 | Atomaton Runner / run | `pr view` | 11 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 9 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` | 9 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 8 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n/jobs` | 7 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 7 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api graphql` | 5 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 5 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/compare/main...852196c1c0a8b773ab9c480e895b0970828b5138` | 5 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/actions/jobs/:n/logs` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels/atomaton%2Fin-progress` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `issue view` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 53141039922 | Atomaton Runner / run | `workflow run` | 1 |  |  |  |
| **53177305443#1** |  |  | 60 | 0 | 59 | 7 |
| 53177305443 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 53177305443 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 47 |  |  |  |
| 53177305443 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 53177305443 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 53177305443 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 53177305443 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 53177305443 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **53197038480#1** |  |  | 14 | 1 |  |  |
| 53197038480 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` | 2 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...5ee4f15a0369312de7ac991ba36af28dc5c705a1` | 1 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53197038480 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53199005841#1** |  |  | 31 | 7 |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 10 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 2 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` | 2 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...5ee4f15a0369312de7ac991ba36af28dc5c705a1` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `run view` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53199226028#1** |  |  | 14 | 1 |  |  |
| 53199226028 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` | 2 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...5ee4f15a0369312de7ac991ba36af28dc5c705a1` | 1 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53199226028 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53199509598#1** |  |  | 14 | 1 |  |  |
| 53199509598 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 2 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53199509598 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
