# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2027-01-02.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 25 | 0% | 61 | 665 | 13 | 6.5 |
| Last 30 days | 183 | 0% | 26 | 665 | 2 | 7.5 |
| Last year | 183 | 0% | 26 | 665 | 2 | 7.5 |
| All time | 183 | 0% | 26 | 665 | 2 | 7.5 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 183 |

## Last 7 days

16 sessions.

**Ran to an end without a report:** 1 of 16 sessions whose last run the core recorded as `completed` — 6.3%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**12,269,388 tokens** over 15 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 884,150 | 1,351,232 | 1,926,291 | 1,926,291 | 12,269,388 |
| messages per session | 53 | 73 | 74 | 74 | 790 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 8 | 50% |
| `reviewer` | 7 | 43.8% |
| `atomaton` | 1 | 6.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 86 | 2 | 2 | 2.3% |
| `read` | 61 | 0 | 0 | 0% |
| `grep` | 49 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `load_skill` | 15 | 0 | 0 | 0% |
| `check_merge_readiness` | 14 | 0 | 0 | 0% |
| `get_issue_comments` | 14 | 0 | 0 | 0% |
| `fetch` | 10 | 0 | 0 | 0% |
| `get_pr` | 9 | 0 | 0 | 0% |
| `list_workflow_runs` | 9 | 0 | 0 | 0% |
| `commit_and_push` | 8 | 0 | 0 | 0% |
| `get_check_runs` | 7 | 1 | 0 | 14.3% |
| `get_pr_diff` | 7 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `create_pr` | 2 | 1 | 0 | 50% |
| `get_issue` | 2 | 0 | 0 | 0% |
| `glob` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `write` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `edit` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 75 | 87.2% |
| `edit` | 10 | 11.6% |
| `verify` | 1 | 1.2% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 15 | 100% |

## Last 30 days

94 sessions.

**Ran to an end without a report:** 6 of 94 sessions whose last run the core recorded as `completed` — 6.4%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**48,490,252 tokens** over 135 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 132 of 135 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 207,325 | 830,110 | 2,436,544 | 3,215,497 | 48,490,252 |
| messages per session | 19 | 55 | 87 | 87 | 2,503 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 37 | 39.4% |
| `engineer` | 35 | 37.2% |
| `atomaton` | 21 | 22.3% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 201 | 7 | 5 | 3.5% |
| `read` | 117 | 0 | 0 | 0% |
| `grep` | 95 | 0 | 0 | 0% |
| `check_merge_readiness` | 39 | 0 | 0 | 0% |
| `commit_and_push` | 29 | 1 | 0 | 3.4% |
| `get_check_runs` | 28 | 3 | 0 | 10.7% |
| `get_pr` | 24 | 0 | 0 | 0% |
| `create_pr` | 23 | 5 | 0 | 21.7% |
| `edit` | 22 | 0 | 0 | 0% |
| `fetch` | 18 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `get_issue_comments` | 16 | 0 | 0 | 0% |
| `load_skill` | 15 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_pr_diff` | 12 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `list_workflow_runs` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `write` | 7 | 0 | 0 | 0% |
| `glob` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `create_root_issue` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 161 | 80.1% |
| `edit` | 34 | 16.9% |
| `open` | 3 | 1.5% |
| `search` | 2 | 1% |
| `verify` | 1 | 0.5% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 15 | 100% |

## Last year

94 sessions.

**Ran to an end without a report:** 6 of 94 sessions whose last run the core recorded as `completed` — 6.4%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**48,490,252 tokens** over 135 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 132 of 135 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 207,325 | 830,110 | 2,436,544 | 3,215,497 | 48,490,252 |
| messages per session | 19 | 55 | 87 | 87 | 2,503 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 37 | 39.4% |
| `engineer` | 35 | 37.2% |
| `atomaton` | 21 | 22.3% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 201 | 7 | 5 | 3.5% |
| `read` | 117 | 0 | 0 | 0% |
| `grep` | 95 | 0 | 0 | 0% |
| `check_merge_readiness` | 39 | 0 | 0 | 0% |
| `commit_and_push` | 29 | 1 | 0 | 3.4% |
| `get_check_runs` | 28 | 3 | 0 | 10.7% |
| `get_pr` | 24 | 0 | 0 | 0% |
| `create_pr` | 23 | 5 | 0 | 21.7% |
| `edit` | 22 | 0 | 0 | 0% |
| `fetch` | 18 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `get_issue_comments` | 16 | 0 | 0 | 0% |
| `load_skill` | 15 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_pr_diff` | 12 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `list_workflow_runs` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `write` | 7 | 0 | 0 | 0% |
| `glob` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `create_root_issue` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 161 | 80.1% |
| `edit` | 34 | 16.9% |
| `open` | 3 | 1.5% |
| `search` | 2 | 1% |
| `verify` | 1 | 0.5% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 15 | 100% |

## All time

94 sessions.

**Ran to an end without a report:** 6 of 94 sessions whose last run the core recorded as `completed` — 6.4%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**48,490,252 tokens** over 135 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89% of that prompt was served from cache**, over the 132 of 135 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 207,325 | 830,110 | 2,436,544 | 3,215,497 | 48,490,252 |
| messages per session | 19 | 55 | 87 | 87 | 2,503 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 37 | 39.4% |
| `engineer` | 35 | 37.2% |
| `atomaton` | 21 | 22.3% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 201 | 7 | 5 | 3.5% |
| `read` | 117 | 0 | 0 | 0% |
| `grep` | 95 | 0 | 0 | 0% |
| `check_merge_readiness` | 39 | 0 | 0 | 0% |
| `commit_and_push` | 29 | 1 | 0 | 3.4% |
| `get_check_runs` | 28 | 3 | 0 | 10.7% |
| `get_pr` | 24 | 0 | 0 | 0% |
| `create_pr` | 23 | 5 | 0 | 21.7% |
| `edit` | 22 | 0 | 0 | 0% |
| `fetch` | 18 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `get_issue_comments` | 16 | 0 | 0 | 0% |
| `load_skill` | 15 | 0 | 0 | 0% |
| `get_issue` | 13 | 0 | 0 | 0% |
| `get_pr_diff` | 12 | 0 | 0 | 0% |
| `get_branch` | 11 | 0 | 0 | 0% |
| `list_workflow_runs` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `write` | 7 | 0 | 0 | 0% |
| `glob` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `list_prs` | 3 | 0 | 0 | 0% |
| `create_root_issue` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `search_issues` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 161 | 80.1% |
| `edit` | 34 | 16.9% |
| `open` | 3 | 1.5% |
| `search` | 2 | 1% |
| `verify` | 1 | 0.5% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 15 | 100% |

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
| `atomaton-github-mcp/get_issue_comments` | 13 | 39 | 3.0 | `api graphql` 26, `issue view` 13 |
| `atomaton-github-mcp/commit_and_push` | 5 | 33 | 6.6 | `api repos/:repo/issues/:n/comments` 9, `api repos/:repo/pulls/:n/files` 8, `pr list` 5, `run list` 5, `workflow run` 5, `api repos/:repo/actions/runs/:n/jobs` 1 |
| `atomaton-github-mcp/get_workflow_run` | 16 | 32 | 2.0 | `api repos/:repo/actions/runs/:n` 16, `api repos/:repo/actions/runs/:n/jobs` 16 |
| `atomaton-github-mcp/get_pr_diff` | 6 | 13 | 2.2 | `api repos/:repo/pulls/:n/files` 7, `api repos/:repo/pulls/:n` 6 |
| `atomaton-github-mcp/update_pr` | 2 | 10 | 5.0 | `api repos/:repo/collaborators` 2, `api repos/:repo/issues/:n` 2, `api repos/:repo/issues/:n/comments` 2, `pr edit` 2, `pr view` 2 |
| `atomaton-github-mcp/list_workflow_runs` | 9 | 9 | 1.0 | `api repos/:repo/actions/runs` 9 |
| `atomaton-search-mcp/search_issues` | 1 | 8 | 8.0 | `api repos/:repo/issues/comments` 6, `api rate_limit` 1, `api repos/:repo/issues` 1 |
| `atomaton-github-mcp/get_pr` | 7 | 7 | 1.0 | `pr view` 7 |
| `atomaton-github-mcp/get_check_runs` | 6 | 6 | 1.0 | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` 2, `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` 1, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/commits/atomaton/issue-91/check-runs` 1, `api repos/:repo/commits/atomaton/update-v0.46.2/check-runs` 1 |
| `atomaton-github-mcp/get_issue` | 2 | 6 | 3.0 | `api graphql` 4, `issue view` 2 |
| `atomaton-github-mcp/list_prs` | 3 | 4 | 1.3 | `pr list` 3, `api graphql` 1 |
| `atomaton-github-mcp/get_job_log` | 3 | 3 | 1.0 | `api repos/:repo/actions/jobs/:n/logs` 3 |
| `atomaton-shell-mcp/bash@untrusted` | 65 | 0 | 0.0 |  |
| `atomaton-files-mcp/read@untrusted` | 58 | 0 | 0.0 |  |
| `atomaton-files-mcp/read` | 40 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep` | 35 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep@untrusted` | 35 | 0 | 0.0 |  |
| `atomaton-web-mcp/fetch` | 10 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate_readonly` | 2 | 0 | 0.0 |  |
| `atomaton-files-mcp/glob@untrusted` | 2 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate` | 1 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate_readonly_large` | 1 | 0 | 0.0 |  |
| `atomaton-files-mcp/edit` | 1 | 0 | 0.0 |  |
| `atomaton-files-mcp/glob` | 1 | 0 | 0.0 |  |
| `atomaton-files-mcp/write` | 1 | 0 | 0.0 |  |

### Last hour, all runs

| workflow | endpoint | calls |
| --- | --- | --- |
| **Atomaton Validate PR** | (all) | 197 |
| Atomaton Validate PR | `api repos/:repo/issues/:n/comments` | 34 |
| Atomaton Validate PR | `release download` | 21 |
| Atomaton Validate PR | `pr view` | 20 |
| Atomaton Validate PR | `run list` | 20 |
| Atomaton Validate PR | `api graphql` | 13 |
| Atomaton Validate PR | `api repos/:repo/issues/:n` | 11 |
| Atomaton Validate PR | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 10 |
| Atomaton Validate PR | `api repos/:repo/rules/branches/main` | 9 |
| Atomaton Validate PR | `issue list` | 7 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n` | 6 |
| Atomaton Validate PR | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 6 |
| Atomaton Validate PR | `workflow run` | 6 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n/jobs` | 5 |
| Atomaton Validate PR | `api repos/:repo/check-runs/:n` | 5 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 5 |
| Atomaton Validate PR | `api repos/:repo/commits/90c4ff7edbe5a96236f66e125d65831a7a3d7ab9/check-runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/commits/b3abd3300e52c1a9a00a575425d5d18fc88b5263/check-runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/check-runs` | 3 |
| Atomaton Validate PR | `workflow view` | 3 |
| Atomaton Validate PR | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/statuses` | 2 |
| Atomaton Validate PR | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...90c4ff7edbe5a96236f66e125d65831a7a3d7ab9` | 2 |
| Atomaton Validate PR | `api repos/:repo/commits/90c4ff7edbe5a96236f66e125d65831a7a3d7ab9/statuses` | 1 |

Total: 197 calls.

### By hour

| hour (UTC) | runs | calls | 304 | by workflow |
| --- | --- | --- | --- | --- |
| 2027-01-01 21:00 | 11 | 390 | 70 | Atomaton Validate PR: 137, Atomaton Check: 19, Atomaton Runner: 234 |
| 2027-01-01 23:00 | 1 | 53 | 0 | Atomaton Patrol: 53 |
| 2027-01-02 01:00 | 1 | 14 | 1 | Atomaton Validate PR: 14 |
| 2027-01-02 02:00 | 8 | 183 | 38 | Atomaton Validate PR: 183 |

### Quotas by hour

Lowest `remaining` / `limit` GitHub returned in the hour. Jobs read it now and then, not after every call, so the real low can be lower. `unknown`: not read in that hour. A quota is shared by everything that uses its token, so figures of two repositories are not to be added.

| hour (UTC) | github.token core | github.token graphql | github.token search | github.token code_search | ATOMATON_UPDATE_TOKEN core | ATOMATON_UPDATE_TOKEN graphql |
| --- | --- | --- | --- | --- | --- | --- |
| 2027-01-01 21:00 | 4851 / 5000 | 4948 / 5000 | 30 / 30 | 10 / 10 | unknown | unknown |
| 2027-01-01 23:00 | 4958 / 5000 | 4995 / 5000 | 30 / 30 | 10 / 10 | unknown | unknown |
| 2027-01-02 01:00 | unknown | unknown | unknown | unknown | unknown | unknown |
| 2027-01-02 02:00 | unknown | unknown | unknown | unknown | unknown | unknown |

### By run (latest 20)

| run | workflow / job | endpoint | calls | 304 | core.used Δ | graphql.used Δ |
| --- | --- | --- | --- | --- | --- | --- |
| **53199005841#1** |  |  | 35 | 7 |  |  |
| 53199005841 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53199005841 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...5ee4f15a0369312de7ac991ba36af28dc5c705a1` | 1 |  |  |  |
| 53199005841 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53199226028#1** |  |  | 18 | 1 |  |  |
| 53199226028 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53199226028 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...5ee4f15a0369312de7ac991ba36af28dc5c705a1` | 1 |  |  |  |
| 53199226028 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53199362715#1** |  |  | 3 | 0 |  |  |
| 53199362715 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53199362715 | Atomaton Check / signal-validation | `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` | 1 |  |  |  |
| 53199362715 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| **53199509598#1** |  |  | 18 | 1 |  |  |
| 53199509598 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53199509598 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53199509598 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53199614670#1** |  |  | 8 | 0 |  |  |
| 53199614670 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53199614670 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 2 |  |  |  |
| 53199614670 | Atomaton Check / signal-validation | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 1 |  |  |  |
| 53199614670 | Atomaton Check / signal-validation | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53199614670 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53199614670 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53199614670 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53199675206#1** |  |  | 17 | 1 |  |  |
| 53199675206 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53199675206 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53199675206 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 2 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53199675206 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53199141579#1** |  |  | 129 | 28 | 49 | 13 |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 30 |  |  |  |
| 53199141579 | Atomaton Runner / run | `run list` | 17 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 15 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 12 |  |  |  |
| 53199141579 | Atomaton Runner / run | `pr view` | 7 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api graphql` | 5 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 5 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n/jobs` | 4 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 4 |  |  |  |
| 53199141579 | Atomaton Runner / run | `workflow run` | 4 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 3 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 3 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` | 2 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/compare/main...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 2 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/actions/jobs/:n/logs` | 1 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53199141579 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53199141579 | Atomaton Runner / run | `issue view` | 1 |  |  |  |
| 53199141579 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 53199141579 | Atomaton Runner / run | `pr list` | 1 |  |  |  |
| **53199798872#1** |  |  | 17 | 1 |  |  |
| 53199798872 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53199798872 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53199798872 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 2 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53199798872 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53200158946#1** |  |  | 32 | 6 |  |  |
| 53200158946 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53200158946 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53200158946 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 6 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `run list` | 4 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 2 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 2 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/statuses` | 1 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 1 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53200158946 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53199720316#1** |  |  | 105 | 25 | 58 | 20 |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 23 |  |  |  |
| 53199720316 | Atomaton Runner / run | `run list` | 14 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 12 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 10 |  |  |  |
| 53199720316 | Atomaton Runner / run | `pr view` | 8 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api graphql` | 5 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/commits/4b22d029c2d8e05c7587664b1be8de5b6c2f4e96/check-runs` | 4 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 4 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 3 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 3 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 2 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/compare/main...4b22d029c2d8e05c7587664b1be8de5b6c2f4e96` | 2 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/commits/atomaton/update-v0.46.2/check-runs` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels/atomaton%2Fin-progress` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `issue view` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 53199720316 | Atomaton Runner / run | `workflow run` | 1 |  |  |  |
| **53219397489#1** |  |  | 53 | 0 | 56 | 4 |
| 53219397489 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 53219397489 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 40 |  |  |  |
| 53219397489 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 53219397489 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 53219397489 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 53219397489 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 53219397489 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **53232154794#1** |  |  | 14 | 1 |  |  |
| 53232154794 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `api repos/:repo/commits/90c4ff7edbe5a96236f66e125d65831a7a3d7ab9/check-runs` | 2 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...90c4ff7edbe5a96236f66e125d65831a7a3d7ab9` | 1 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53232154794 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53233793346#1** |  |  | 28 | 7 |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 9 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/commits/90c4ff7edbe5a96236f66e125d65831a7a3d7ab9/check-runs` | 2 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/commits/90c4ff7edbe5a96236f66e125d65831a7a3d7ab9/statuses` | 1 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...90c4ff7edbe5a96236f66e125d65831a7a3d7ab9` | 1 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53233793346 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53234203187#1** |  |  | 14 | 1 |  |  |
| 53234203187 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 2 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53234203187 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53234326846#1** |  |  | 13 | 1 |  |  |
| 53234326846 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 2 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53234436760#1** |  |  | 13 | 1 |  |  |
| 53234436760 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 2 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53234436760 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53234627567#1** |  |  | 8 | 1 |  |  |
| 53234627567 | Atomaton Validate PR / validate | `api repos/:repo/commits/b3abd3300e52c1a9a00a575425d5d18fc88b5263/check-runs` | 2 |  |  |  |
| 53234627567 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53234627567 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53234627567 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53234627567 | Atomaton Validate PR / validate | `pr view` | 1 |  |  |  |
| 53234627567 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53234627567 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53234842400#1** |  |  | 29 | 6 |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 6 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `run list` | 4 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api graphql` | 2 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 2 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 2 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/statuses` | 1 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 1 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53234842400 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53234875706#1** |  |  | 41 | 12 |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 10 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `run list` | 8 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api graphql` | 4 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 2 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 2 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/statuses` | 1 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53234875706 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53235229532#1** |  |  | 37 | 9 |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 9 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `run list` | 8 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api graphql` | 7 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 4 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api repos/:repo/commits/b3abd3300e52c1a9a00a575425d5d18fc88b5263/check-runs` | 2 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53235229532 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
