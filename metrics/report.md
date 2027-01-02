# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2027-01-02.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 26 | 0% | 81 | 665 | 14 | 6.8 |
| Last 30 days | 184 | 0% | 26 | 665 | 2 | 7.8 |
| Last year | 184 | 0% | 26 | 665 | 2 | 7.8 |
| All time | 184 | 0% | 26 | 665 | 2 | 7.8 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 184 |

## Last 7 days

17 sessions.

**Ran to an end without a report:** 1 of 17 sessions whose last run the core recorded as `completed` — 5.9%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**15,010,309 tokens** over 19 runs that reported them, **99.1% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.2% of that prompt was served from cache**, over the runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 884,150 | 1,351,232 | 1,926,291 | 1,926,291 | 15,010,309 |
| messages per session | 53 | 73 | 74 | 74 | 849 |

| agent | sessions | share |
| --- | ---: | ---: |
| `engineer` | 9 | 52.9% |
| `reviewer` | 7 | 41.2% |
| `atomaton` | 1 | 5.9% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 99 | 2 | 2 | 2% |
| `read` | 66 | 0 | 0 | 0% |
| `grep` | 49 | 0 | 0 | 0% |
| `get_issue_comments` | 17 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `load_skill` | 16 | 0 | 0 | 0% |
| `check_merge_readiness` | 14 | 0 | 0 | 0% |
| `fetch` | 11 | 0 | 0 | 0% |
| `commit_and_push` | 9 | 0 | 0 | 0% |
| `get_pr` | 9 | 0 | 0 | 0% |
| `list_workflow_runs` | 9 | 0 | 0 | 0% |
| `get_check_runs` | 7 | 1 | 0 | 14.3% |
| `get_pr_diff` | 7 | 0 | 0 | 0% |
| `list_prs` | 4 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `create_pr` | 2 | 1 | 0 | 50% |
| `get_issue` | 2 | 0 | 0 | 0% |
| `glob` | 2 | 0 | 0 | 0% |
| `search_issues` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `write` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `edit` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 86 | 86.9% |
| `edit` | 12 | 12.1% |
| `verify` | 1 | 1% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 16 | 100% |

## Last 30 days

95 sessions.

**Ran to an end without a report:** 6 of 95 sessions whose last run the core recorded as `completed` — 6.3%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**51,231,173 tokens** over 139 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.1% of that prompt was served from cache**, over the 136 of 139 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 209,856 | 965,511 | 2,436,544 | 3,215,497 | 51,231,173 |
| messages per session | 19 | 59 | 87 | 87 | 2,562 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 37 | 38.9% |
| `engineer` | 36 | 37.9% |
| `atomaton` | 21 | 22.1% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 214 | 7 | 5 | 3.3% |
| `read` | 122 | 0 | 0 | 0% |
| `grep` | 95 | 0 | 0 | 0% |
| `check_merge_readiness` | 39 | 0 | 0 | 0% |
| `commit_and_push` | 30 | 1 | 0 | 3.3% |
| `get_check_runs` | 28 | 3 | 0 | 10.7% |
| `get_pr` | 24 | 0 | 0 | 0% |
| `create_pr` | 23 | 5 | 0 | 21.7% |
| `edit` | 22 | 0 | 0 | 0% |
| `fetch` | 19 | 0 | 0 | 0% |
| `get_issue_comments` | 19 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `load_skill` | 16 | 0 | 0 | 0% |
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
| `list_prs` | 4 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `create_root_issue` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_issues` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 172 | 80.4% |
| `edit` | 36 | 16.8% |
| `open` | 3 | 1.4% |
| `search` | 2 | 0.9% |
| `verify` | 1 | 0.5% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 16 | 100% |

## Last year

95 sessions.

**Ran to an end without a report:** 6 of 95 sessions whose last run the core recorded as `completed` — 6.3%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**51,231,173 tokens** over 139 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.1% of that prompt was served from cache**, over the 136 of 139 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 209,856 | 965,511 | 2,436,544 | 3,215,497 | 51,231,173 |
| messages per session | 19 | 59 | 87 | 87 | 2,562 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 37 | 38.9% |
| `engineer` | 36 | 37.9% |
| `atomaton` | 21 | 22.1% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 214 | 7 | 5 | 3.3% |
| `read` | 122 | 0 | 0 | 0% |
| `grep` | 95 | 0 | 0 | 0% |
| `check_merge_readiness` | 39 | 0 | 0 | 0% |
| `commit_and_push` | 30 | 1 | 0 | 3.3% |
| `get_check_runs` | 28 | 3 | 0 | 10.7% |
| `get_pr` | 24 | 0 | 0 | 0% |
| `create_pr` | 23 | 5 | 0 | 21.7% |
| `edit` | 22 | 0 | 0 | 0% |
| `fetch` | 19 | 0 | 0 | 0% |
| `get_issue_comments` | 19 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `load_skill` | 16 | 0 | 0 | 0% |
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
| `list_prs` | 4 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `create_root_issue` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_issues` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 172 | 80.4% |
| `edit` | 36 | 16.8% |
| `open` | 3 | 1.4% |
| `search` | 2 | 0.9% |
| `verify` | 1 | 0.5% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 16 | 100% |

## All time

95 sessions.

**Ran to an end without a report:** 6 of 95 sessions whose last run the core recorded as `completed` — 6.3%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**51,231,173 tokens** over 139 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**89.1% of that prompt was served from cache**, over the 136 of 139 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 209,856 | 965,511 | 2,436,544 | 3,215,497 | 51,231,173 |
| messages per session | 19 | 59 | 87 | 87 | 2,562 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 37 | 38.9% |
| `engineer` | 36 | 37.9% |
| `atomaton` | 21 | 22.1% |
| `architect` | 1 | 1.1% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 214 | 7 | 5 | 3.3% |
| `read` | 122 | 0 | 0 | 0% |
| `grep` | 95 | 0 | 0 | 0% |
| `check_merge_readiness` | 39 | 0 | 0 | 0% |
| `commit_and_push` | 30 | 1 | 0 | 3.3% |
| `get_check_runs` | 28 | 3 | 0 | 10.7% |
| `get_pr` | 24 | 0 | 0 | 0% |
| `create_pr` | 23 | 5 | 0 | 21.7% |
| `edit` | 22 | 0 | 0 | 0% |
| `fetch` | 19 | 0 | 0 | 0% |
| `get_issue_comments` | 19 | 0 | 0 | 0% |
| `get_workflow_run` | 17 | 0 | 0 | 0% |
| `load_skill` | 16 | 0 | 0 | 0% |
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
| `list_prs` | 4 | 0 | 0 | 0% |
| `delegate` | 3 | 0 | 0 | 0% |
| `delegate_readonly` | 3 | 0 | 0 | 0% |
| `get_job_log` | 3 | 3 | 0 | 100% |
| `create_root_issue` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_issues` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `sync_branch` | 2 | 0 | 0 | 0% |
| `update_pr` | 2 | 0 | 0 | 0% |
| `delegate_readonly_large` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 172 | 80.4% |
| `edit` | 36 | 16.8% |
| `open` | 3 | 1.4% |
| `search` | 2 | 0.9% |
| `verify` | 1 | 0.5% |

| skill | loads | share |
| --- | ---: | ---: |
| `japanese` | 16 | 100% |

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
| `atomaton-github-mcp/check_merge_readiness` | 14 | 120 | 8.6 | `api repos/:repo/pulls/:n/files` 21, `api repos/:repo/actions/runs` 14, `api repos/:repo/actions/workflows/atomaton-check.yml/runs` 14, `api repos/:repo/issues/:n/comments` 14, `api repos/:repo/rules/branches/main` 14, `pr view` 14, `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` 5, `api repos/:repo/compare/main...852196c1c0a8b773ab9c480e895b0970828b5138` 5, `api repos/:repo/commits/841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5/check-runs` 3, `api repos/:repo/compare/main...841f890bc21c9f3a7e06b5b6ca3afaddb5548ab5` 3, `api repos/:repo/commits/a2d23dafbe34d9f5824e4f6abdaf2344acec7b23/check-runs` 2, `api repos/:repo/compare/main...a2d23dafbe34d9f5824e4f6abdaf2344acec7b23` 2, `api graphql` 1, `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` 1, `api repos/:repo/commits/6f05a4edd147ba309be9802ade350c79c42e0271/check-runs` 1, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/commits/b3abd3300e52c1a9a00a575425d5d18fc88b5263/check-runs` 1, `api repos/:repo/compare/main...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` 1, `api repos/:repo/compare/main...6f05a4edd147ba309be9802ade350c79c42e0271` 1, `api repos/:repo/compare/main...9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca` 1, `api repos/:repo/compare/main...b3abd3300e52c1a9a00a575425d5d18fc88b5263` 1 |
| `atomaton-github-mcp/commit_and_push` | 7 | 43 | 6.1 | `api repos/:repo/issues/:n/comments` 11, `api repos/:repo/pulls/:n/files` 10, `pr list` 7, `run list` 6, `workflow run` 6, `api graphql` 1, `api repos/:repo/actions/runs/:n/jobs` 1, `api repos/:repo/git/matching-refs/heads/atomaton/issue-101` 1 |
| `atomaton-github-mcp/get_issue_comments` | 14 | 42 | 3.0 | `api graphql` 28, `issue view` 14 |
| `atomaton-github-mcp/get_workflow_run` | 17 | 34 | 2.0 | `api repos/:repo/actions/runs/:n` 17, `api repos/:repo/actions/runs/:n/jobs` 17 |
| `atomaton-github-mcp/get_pr_diff` | 7 | 16 | 2.3 | `api repos/:repo/pulls/:n/files` 9, `api repos/:repo/pulls/:n` 7 |
| `atomaton-github-mcp/create_root_issue` | 1 | 15 | 15.0 | `api repos/:repo/issues/:n/comments` 5, `api graphql` 3, `api repos/:repo/issues/:n` 2, `issue list` 2, `api repos/:repo/collaborators` 1, `issue create` 1, `workflow run` 1 |
| `atomaton-github-mcp/create_pr` | 2 | 12 | 6.0 | `api repos/:repo/issues/:n/comments` 3, `api graphql` 1, `api repos/:repo/collaborators` 1, `api repos/:repo/issues/:n` 1, `api repos/:repo/issues/comments/:n` 1, `api repos/:repo/pulls/:n/files` 1, `issue comment` 1, `pr create` 1, `run list` 1, `workflow run` 1 |
| `atomaton-github-mcp/update_pr` | 2 | 10 | 5.0 | `api repos/:repo/collaborators` 2, `api repos/:repo/issues/:n` 2, `api repos/:repo/issues/:n/comments` 2, `pr edit` 2, `pr view` 2 |
| `atomaton-github-mcp/get_pr` | 9 | 9 | 1.0 | `pr view` 9 |
| `atomaton-github-mcp/list_workflow_runs` | 9 | 9 | 1.0 | `api repos/:repo/actions/runs` 9 |
| `atomaton-search-mcp/search_issues` | 1 | 8 | 8.0 | `api repos/:repo/issues/comments` 6, `api rate_limit` 1, `api repos/:repo/issues` 1 |
| `atomaton-github-mcp/get_check_runs` | 7 | 7 | 1.0 | `api repos/:repo/commits/852196c1c0a8b773ab9c480e895b0970828b5138/check-runs` 2, `api repos/:repo/commits/5ee4f15a0369312de7ac991ba36af28dc5c705a1/check-runs` 1, `api repos/:repo/commits/9d35cb5d10d420ac6ec5f5de829d2c80e27ee8ca/check-runs` 1, `api repos/:repo/commits/atomaton/issue-91/check-runs` 1, `api repos/:repo/commits/atomaton/update-v0.46.2/check-runs` 1, `api repos/:repo/commits/atomaton/update-v0.46.4/check-runs` 1 |
| `atomaton-github-mcp/get_issue` | 2 | 6 | 3.0 | `api graphql` 4, `issue view` 2 |
| `atomaton-github-mcp/list_prs` | 3 | 4 | 1.3 | `pr list` 3, `api graphql` 1 |
| `atomaton-github-mcp/get_job_log` | 3 | 3 | 1.0 | `api repos/:repo/actions/jobs/:n/logs` 3 |
| `atomaton-shell-mcp/bash@untrusted` | 100 | 0 | 0.0 |  |
| `atomaton-files-mcp/read@untrusted` | 73 | 0 | 0.0 |  |
| `atomaton-files-mcp/read` | 61 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep@untrusted` | 54 | 0 | 0.0 |  |
| `atomaton-files-mcp/grep` | 49 | 0 | 0.0 |  |
| `atomaton-web-mcp/fetch` | 10 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate` | 3 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate_readonly` | 3 | 0 | 0.0 |  |
| `atomaton-files-mcp/glob@untrusted` | 3 | 0 | 0.0 |  |
| `atomaton-files-mcp/glob` | 2 | 0 | 0.0 |  |
| `atomaton-files-mcp/write` | 2 | 0 | 0.0 |  |
| `atomaton-delegate-mcp/delegate_readonly_large` | 1 | 0 | 0.0 |  |
| `atomaton-files-mcp/edit` | 1 | 0 | 0.0 |  |

### Last hour, all runs

| workflow | endpoint | calls |
| --- | --- | --- |
| **Atomaton Validate PR** | (all) | 56 |
| Atomaton Validate PR | `api repos/:repo/issues/:n/comments` | 9 |
| Atomaton Validate PR | `release download` | 9 |
| Atomaton Validate PR | `pr view` | 7 |
| Atomaton Validate PR | `api repos/:repo/commits/783fcc8ac8db03878e99f173c3325f4281f84959/check-runs` | 4 |
| Atomaton Validate PR | `api repos/:repo/issues/:n` | 3 |
| Atomaton Validate PR | `api repos/:repo/rules/branches/main` | 3 |
| Atomaton Validate PR | `issue list` | 3 |
| Atomaton Validate PR | `workflow run` | 3 |
| Atomaton Validate PR | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/check-runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/commits/43fec8705cb8560ead34d52c4ffd68bdbcf611c8/check-runs` | 2 |
| Atomaton Validate PR | `api repos/:repo/compare/22e22e02f75e63dcb2d703cd4e53f13ef986ab18...783fcc8ac8db03878e99f173c3325f4281f84959` | 2 |
| Atomaton Validate PR | `workflow view` | 2 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n` | 1 |
| Atomaton Validate PR | `api repos/:repo/actions/runs/:n/jobs` | 1 |
| Atomaton Validate PR | `api repos/:repo/check-runs/:n` | 1 |
| Atomaton Validate PR | `api repos/:repo/commits/783fcc8ac8db03878e99f173c3325f4281f84959/statuses` | 1 |
| Atomaton Validate PR | `api repos/:repo/compare/22e22e02f75e63dcb2d703cd4e53f13ef986ab18...43fec8705cb8560ead34d52c4ffd68bdbcf611c8` | 1 |

Total: 56 calls.

### By hour

| hour (UTC) | runs | calls | 304 | by workflow |
| --- | --- | --- | --- | --- |
| 2027-01-02 04:00 | 1 | 61 | 0 | Atomaton Patrol: 61 |
| 2027-01-02 07:00 | 3 | 29 | 4 | Atomaton Validate PR: 22, Atomaton PR Closed: 7 |
| 2027-01-02 08:00 | 1 | 14 | 1 | Atomaton Validate PR: 14 |
| 2027-01-02 09:00 | 2 | 42 | 8 | Atomaton Validate PR: 42 |

### Quotas by hour

Lowest `remaining` / `limit` GitHub returned in the hour. Jobs read it now and then, not after every call, so the real low can be lower. `unknown`: not read in that hour. A quota is shared by everything that uses its token, so figures of two repositories are not to be added.

| hour (UTC) | github.token core | github.token graphql | github.token search | github.token code_search | ATOMATON_UPDATE_TOKEN core | ATOMATON_UPDATE_TOKEN graphql |
| --- | --- | --- | --- | --- | --- | --- |
| 2027-01-02 04:00 | 4950 / 5000 | 4988 / 5000 | 30 / 30 | 10 / 10 | unknown | unknown |
| 2027-01-02 07:00 | unknown | unknown | unknown | unknown | unknown | unknown |
| 2027-01-02 08:00 | unknown | unknown | unknown | unknown | unknown | unknown |
| 2027-01-02 09:00 | unknown | unknown | unknown | unknown | unknown | unknown |

### By run (latest 20)

| run | workflow / job | endpoint | calls | 304 | core.used Δ | graphql.used Δ |
| --- | --- | --- | --- | --- | --- | --- |
| **53234326846#1** |  |  | 17 | 1 |  |  |
| 53234326846 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53234326846 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 2 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53234326846 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| **53233888741#1** |  |  | 127 | 26 | 64 | 24 |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 33 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 17 |  |  |  |
| 53233888741 | Atomaton Runner / run | `run list` | 16 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 10 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api graphql` | 8 |  |  |  |
| 53233888741 | Atomaton Runner / run | `pr view` | 7 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 4 |  |  |  |
| 53233888741 | Atomaton Runner / run | `workflow run` | 4 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 3 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/collaborators` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/compare/main...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `issue list` | 2 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/commits/90c4ff7edbe5a96236f66e125d65831a7a3d7ab9/check-runs` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `issue create` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `issue view` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 53233888741 | Atomaton Runner / run | `pr list` | 1 |  |  |  |
| **53234436760#1** |  |  | 17 | 1 |  |  |
| 53234436760 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53234436760 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234436760 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53234254370#1** |  |  | 84 | 16 | 77 | 25 |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 21 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api graphql` | 18 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 13 |  |  |  |
| 53234254370 | Atomaton Runner / run | `run list` | 9 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 5 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 3 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/collaborators` | 2 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/git/matching-refs/heads/atomaton/issue-101` | 2 |  |  |  |
| 53234254370 | Atomaton Runner / run | `pr list` | 2 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53234254370 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 53234254370 | Atomaton Runner / run | `issue comment` | 1 |  |  |  |
| 53234254370 | Atomaton Runner / run | `label create` | 1 |  |  |  |
| 53234254370 | Atomaton Runner / run | `pr create` | 1 |  |  |  |
| 53234254370 | Atomaton Runner / run | `workflow run` | 1 |  |  |  |
| **53234678962#1** |  |  | 7 | 0 |  |  |
| 53234678962 | Atomaton Check / atomaton-check | `api repos/:repo/commits/:sha/branches-where-head` | 1 |  |  |  |
| 53234678962 | Atomaton Check / atomaton-check | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53234678962 | Atomaton Check / signal-validation | `api repos/:repo/commits/b3abd3300e52c1a9a00a575425d5d18fc88b5263/check-runs` | 1 |  |  |  |
| 53234678962 | Atomaton Check / signal-validation | `api repos/:repo/pulls/:n/files` | 1 |  |  |  |
| 53234678962 | Atomaton Check / signal-validation | `pr view` | 1 |  |  |  |
| 53234678962 | Atomaton Check / signal-validation | `run list` | 1 |  |  |  |
| 53234678962 | Atomaton Check / signal-validation | `workflow run` | 1 |  |  |  |
| **53234838854#1** |  |  | 4 | 0 |  |  |
| 53234838854 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53234838854 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234838854 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
| **53234842400#1** |  |  | 33 | 6 |  |  |
| 53234842400 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53234842400 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234842400 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53234359641#1** |  |  | 117 | 30 | 70 | 20 |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 24 |  |  |  |
| 53234359641 | Atomaton Runner / run | `run list` | 17 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 16 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 11 |  |  |  |
| 53234359641 | Atomaton Runner / run | `pr view` | 9 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 5 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 5 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api graphql` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/compare/main...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `workflow run` | 3 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/commits/atomaton/update-v0.46.4/check-runs` | 1 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53234359641 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| **53234875706#1** |  |  | 45 | 12 |  |  |
| 53234875706 | Atomaton Validate PR / machinery | `release download` | 2 |  |  |  |
| 53234875706 | Atomaton Validate PR / machinery | `api repos/:repo/compare/c4672982537efd4051f9da03c53b1d74f9eed618...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 1 |  |  |  |
| 53234875706 | Atomaton Validate PR / machinery | `pr view` | 1 |  |  |  |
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
| **53235006409#1** |  |  | 83 | 25 | 18 | 4 |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 15 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 13 |  |  |  |
| 53235006409 | Atomaton Runner / run | `run list` | 12 |  |  |  |
| 53235006409 | Atomaton Runner / run | `pr view` | 7 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 6 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/commits/11eb87cbe28a62d6ae5d638893fa97d16fe14a04/check-runs` | 4 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 4 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api graphql` | 3 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 2 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 2 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/compare/main...11eb87cbe28a62d6ae5d638893fa97d16fe14a04` | 2 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 1 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels/atomaton%2Fin-progress` | 1 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53235006409 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53235006409 | Atomaton Runner / run | `label create` | 1 |  |  |  |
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
| **53235298911#1** |  |  | 104 | 26 | 23 | 13 |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/issues/:n/comments` | 18 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/issues/:n` | 16 |  |  |  |
| 53235298911 | Atomaton Runner / run | `run list` | 12 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api graphql` | 11 |  |  |  |
| 53235298911 | Atomaton Runner / run | `pr view` | 9 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/commits/b3abd3300e52c1a9a00a575425d5d18fc88b5263/check-runs` | 5 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/rules/branches/main` | 5 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/actions/runs` | 3 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 3 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/compare/main...b3abd3300e52c1a9a00a575425d5d18fc88b5263` | 3 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/pulls/:n/files` | 3 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api rate_limit` | 2 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels` | 2 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/issues/comments/:n` | 2 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/pulls/:n` | 2 |  |  |  |
| 53235298911 | Atomaton Runner / run | `label create` | 2 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/collaborators` | 1 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/issues/:n/labels/atomaton%2Fin-progress` | 1 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/pulls/:n/comments` | 1 |  |  |  |
| 53235298911 | Atomaton Runner / run | `api repos/:repo/pulls/:n/reviews` | 1 |  |  |  |
| 53235298911 | Atomaton Runner / run | `pr list` | 1 |  |  |  |
| **53249948952#1** |  |  | 61 | 0 | 50 | 8 |
| 53249948952 | Atomaton Patrol / prune-rescue | `api repos/:repo/git/matching-refs/heads/atomaton/rescue/` | 1 |  |  |  |
| 53249948952 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts/:n/zip` | 48 |  |  |  |
| 53249948952 | Atomaton Patrol / collect | `api rate_limit` | 2 |  |  |  |
| 53249948952 | Atomaton Patrol / collect | `api repos/:repo/actions/artifacts` | 2 |  |  |  |
| 53249948952 | Atomaton Patrol / collect | `api repos/:repo/issues/comments` | 1 |  |  |  |
| 53249948952 | Atomaton Patrol / dashboard | `api graphql` | 5 |  |  |  |
| 53249948952 | Atomaton Patrol / dashboard | `api rate_limit` | 2 |  |  |  |
| **53268576335#1** |  |  | 9 | 1 |  |  |
| 53268576335 | Atomaton Validate PR / validate | `api repos/:repo/commits/be941db26c2dec0c62a4879b9bd3da83f33a2c6a/check-runs` | 2 |  |  |  |
| 53268576335 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53268576335 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53268576335 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53268576335 | Atomaton Validate PR / validate | `issue comment` | 1 |  |  |  |
| 53268576335 | Atomaton Validate PR / validate | `pr view` | 1 |  |  |  |
| 53268576335 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53268576335 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53268996214#1** |  |  | 13 | 3 |  |  |
| 53268996214 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 3 |  |  |  |
| 53268996214 | Atomaton Validate PR / validate | `api repos/:repo/commits/be941db26c2dec0c62a4879b9bd3da83f33a2c6a/check-runs` | 2 |  |  |  |
| 53268996214 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 2 |  |  |  |
| 53268996214 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53268996214 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53268996214 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53268996214 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53268996214 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| **53269310497#1** |  |  | 7 | 0 |  |  |
| 53269310497 | Atomaton PR Closed / stop-run | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53269310497 | Atomaton PR Closed / reinvoke-origin-agent | `api repos/:repo/issues/:n/comments` | 1 |  |  |  |
| 53269310497 | Atomaton PR Closed / reinvoke-origin-agent | `pr view` | 1 |  |  |  |
| 53269310497 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/commits/be941db26c2dec0c62a4879b9bd3da83f33a2c6a/check-runs` | 1 |  |  |  |
| 53269310497 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/issues/:n` | 1 |  |  |  |
| 53269310497 | Atomaton PR Closed / strip-turn-labels | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53269310497 | Atomaton PR Closed / strip-turn-labels | `pr view` | 1 |  |  |  |
| **53275060483#1** |  |  | 14 | 1 |  |  |
| 53275060483 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `api repos/:repo/commits/783fcc8ac8db03878e99f173c3325f4281f84959/check-runs` | 2 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `api repos/:repo/compare/22e22e02f75e63dcb2d703cd4e53f13ef986ab18...783fcc8ac8db03878e99f173c3325f4281f84959` | 1 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53275060483 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
| **53275625559#1** |  |  | 28 | 7 |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n/comments` | 9 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/issues/:n` | 3 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `pr view` | 3 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/commits/783fcc8ac8db03878e99f173c3325f4281f84959/check-runs` | 2 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n` | 1 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/actions/runs/:n/jobs` | 1 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/check-runs/:n` | 1 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/commits/783fcc8ac8db03878e99f173c3325f4281f84959/statuses` | 1 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/compare/22e22e02f75e63dcb2d703cd4e53f13ef986ab18...783fcc8ac8db03878e99f173c3325f4281f84959` | 1 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53275625559 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| **53276075000#1** |  |  | 14 | 1 |  |  |
| 53276075000 | Atomaton Validate PR / validate | `release download` | 3 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `api repos/:repo/commits/43fec8705cb8560ead34d52c4ffd68bdbcf611c8/check-runs` | 2 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `pr view` | 2 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `api repos/:repo/actions/workflows/atomaton-check.yml/runs` | 1 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `api repos/:repo/check-runs` | 1 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `api repos/:repo/compare/22e22e02f75e63dcb2d703cd4e53f13ef986ab18...43fec8705cb8560ead34d52c4ffd68bdbcf611c8` | 1 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `api repos/:repo/rules/branches/main` | 1 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `issue list` | 1 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `workflow run` | 1 |  |  |  |
| 53276075000 | Atomaton Validate PR / validate | `workflow view` | 1 |  |  |  |
