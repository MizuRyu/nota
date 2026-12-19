# Agent metrics

Read from the sessions stored on this branch. Nothing here is recorded specially: every number is something the agents already wrote down while working.

Generated 2026-12-19.

A session appears in a dated window only if it recorded when its runs ended. Sessions from before run recording existed are counted under All time alone, so the dated windows are thinner than the project was — that gap closes as new sessions arrive, not by anything changing here.

## Runs

| window | runs | gave up | median seconds | longest | median round trips | median seconds each |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last 7 days | 156 | 0% | 25 | 230 | 1 | 8.3 |
| Last 30 days | 156 | 0% | 25 | 230 | 1 | 8.3 |
| Last year | 156 | 0% | 25 | 230 | 1 | 8.3 |
| All time | 156 | 0% | 25 | 230 | 1 | 8.3 |

**Gave up** is every ending that is not `completed` — a ceiling reached, a person asking, a provider hanging up, a loop cut short. Each one is a mechanism deciding the run should not continue, which is worth watching whether or not it was right.

What is left over is not the same as work delivered. `completed` is the core saying its own loop ended rather than being stopped — it says nothing about whether the run produced a report. **Ran to an end without a report**, in each window below, is that question asked separately.

| ended because | runs |
| --- | ---: |
| `completed` | 156 |

## Last 7 days

78 sessions.

**Ran to an end without a report:** 5 of 78 sessions whose last run the core recorded as `completed` — 6.4%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**35,725,923 tokens** over 118 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the 115 of 118 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 35,725,923 |
| messages per session | 17 | 46 | 87 | 87 | 1,698 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 30 | 38.5% |
| `engineer` | 27 | 34.6% |
| `atomaton` | 20 | 25.6% |
| `architect` | 1 | 1.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 114 | 6 | 3 | 5.3% |
| `read` | 56 | 0 | 0 | 0% |
| `grep` | 46 | 1 | 0 | 2.2% |
| `check_merge_readiness` | 24 | 0 | 0 | 0% |
| `commit_and_push` | 21 | 1 | 0 | 4.8% |
| `create_pr` | 21 | 5 | 0 | 23.8% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_check_runs` | 21 | 2 | 0 | 9.5% |
| `get_pr` | 15 | 0 | 0 | 0% |
| `get_issue` | 11 | 1 | 0 | 9.1% |
| `get_branch` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `list_workflow_runs` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `sync_branch` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 86 | 75.4% |
| `edit` | 24 | 21.1% |
| `open` | 3 | 2.6% |
| `search` | 1 | 0.9% |

No skill recorded.

## Last 30 days

78 sessions.

**Ran to an end without a report:** 5 of 78 sessions whose last run the core recorded as `completed` — 6.4%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**35,725,923 tokens** over 118 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the 115 of 118 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 35,725,923 |
| messages per session | 17 | 46 | 87 | 87 | 1,698 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 30 | 38.5% |
| `engineer` | 27 | 34.6% |
| `atomaton` | 20 | 25.6% |
| `architect` | 1 | 1.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 114 | 6 | 3 | 5.3% |
| `read` | 56 | 0 | 0 | 0% |
| `grep` | 46 | 1 | 0 | 2.2% |
| `check_merge_readiness` | 24 | 0 | 0 | 0% |
| `commit_and_push` | 21 | 1 | 0 | 4.8% |
| `create_pr` | 21 | 5 | 0 | 23.8% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_check_runs` | 21 | 2 | 0 | 9.5% |
| `get_pr` | 15 | 0 | 0 | 0% |
| `get_issue` | 11 | 1 | 0 | 9.1% |
| `get_branch` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `list_workflow_runs` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `sync_branch` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 86 | 75.4% |
| `edit` | 24 | 21.1% |
| `open` | 3 | 2.6% |
| `search` | 1 | 0.9% |

No skill recorded.

## Last year

78 sessions.

**Ran to an end without a report:** 5 of 78 sessions whose last run the core recorded as `completed` — 6.4%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**35,725,923 tokens** over 118 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the 115 of 118 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 35,725,923 |
| messages per session | 17 | 46 | 87 | 87 | 1,698 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 30 | 38.5% |
| `engineer` | 27 | 34.6% |
| `atomaton` | 20 | 25.6% |
| `architect` | 1 | 1.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 114 | 6 | 3 | 5.3% |
| `read` | 56 | 0 | 0 | 0% |
| `grep` | 46 | 1 | 0 | 2.2% |
| `check_merge_readiness` | 24 | 0 | 0 | 0% |
| `commit_and_push` | 21 | 1 | 0 | 4.8% |
| `create_pr` | 21 | 5 | 0 | 23.8% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_check_runs` | 21 | 2 | 0 | 9.5% |
| `get_pr` | 15 | 0 | 0 | 0% |
| `get_issue` | 11 | 1 | 0 | 9.1% |
| `get_branch` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `list_workflow_runs` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `sync_branch` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 86 | 75.4% |
| `edit` | 24 | 21.1% |
| `open` | 3 | 2.6% |
| `search` | 1 | 0.9% |

No skill recorded.

## All time

78 sessions.

**Ran to an end without a report:** 5 of 78 sessions whose last run the core recorded as `completed` — 6.4%. These are not runs that gave up: nothing stopped them, they simply ended without writing a closing line, so the work is in a saved session and nowhere a person or the next agent reads.

**35,725,923 tokens** over 118 runs that reported them, **99.2% of it prompt** — what the agents were made to read, not what they wrote. Anything spent on making runs cheaper belongs on that side. No money here, deliberately: of the four providers only one reports a cost, and a price table goes quietly stale and then prints confident wrong numbers.

**88.9% of that prompt was served from cache**, over the 115 of 118 runs whose provider reported it. A cached prompt token costs a fraction of a fresh one, so this is most of what separates the counts above from the bill — and it is the figure that moves when what gets resent changes.

| | p50 | p90 | p99 | max | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| tokens per run | 194,474 | 508,156 | 2,436,544 | 3,215,497 | 35,725,923 |
| messages per session | 17 | 46 | 87 | 87 | 1,698 |

| agent | sessions | share |
| --- | ---: | ---: |
| `reviewer` | 30 | 38.5% |
| `engineer` | 27 | 34.6% |
| `atomaton` | 20 | 25.6% |
| `architect` | 1 | 1.3% |

**Refused** is the machinery saying no — a denylist, an allowlist, a hook. A guard working is not a tool breaking, and a reader cannot act on the two the same way, so they are counted apart. **Failed** is everything else that came back as an error, by string match, so it is an estimate.

| tool | calls | failed | refused | failure rate |
| --- | ---: | ---: | ---: | ---: |
| `bash` | 114 | 6 | 3 | 5.3% |
| `read` | 56 | 0 | 0 | 0% |
| `grep` | 46 | 1 | 0 | 2.2% |
| `check_merge_readiness` | 24 | 0 | 0 | 0% |
| `commit_and_push` | 21 | 1 | 0 | 4.8% |
| `create_pr` | 21 | 5 | 0 | 23.8% |
| `edit` | 21 | 0 | 0 | 0% |
| `get_check_runs` | 21 | 2 | 0 | 9.5% |
| `get_pr` | 15 | 0 | 0 | 0% |
| `get_issue` | 11 | 1 | 0 | 9.1% |
| `get_branch` | 10 | 0 | 0 | 0% |
| `merge_pr` | 9 | 0 | 0 | 0% |
| `request_close_issue` | 9 | 0 | 0 | 0% |
| `fetch` | 8 | 0 | 0 | 0% |
| `get_pr_diff` | 5 | 0 | 0 | 0% |
| `list` | 5 | 0 | 0 | 0% |
| `write` | 5 | 0 | 0 | 0% |
| `create_sub_issue` | 4 | 0 | 0 | 0% |
| `glob` | 3 | 0 | 0 | 0% |
| `get_issue_comments` | 2 | 0 | 0 | 0% |
| `launch_sub_agent` | 2 | 0 | 0 | 0% |
| `merge_base_into_branch` | 2 | 0 | 0 | 0% |
| `search_remote_code` | 2 | 0 | 0 | 0% |
| `create_root_issue` | 1 | 0 | 0 | 0% |
| `get_pr_reviews` | 1 | 0 | 0 | 0% |
| `list_workflow_runs` | 1 | 0 | 0 | 0% |
| `search_code` | 1 | 0 | 0 | 0% |
| `sync_branch` | 1 | 0 | 0 | 0% |

What the agents do when they reach for a shell. `search` without a matching `open` is the shape that produced this project's most expensive runs; `edit` against `verify` is the shape that turned out not to occur at all.

| act | calls | share |
| --- | ---: | ---: |
| `other` | 86 | 75.4% |
| `edit` | 24 | 21.1% |
| `open` | 3 | 2.6% |
| `search` | 1 | 0.9% |

No skill recorded.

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
- `japanese`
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
