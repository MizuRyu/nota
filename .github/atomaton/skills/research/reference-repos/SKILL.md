---
name: reference-repos
description: Load when what the work needs may live in another repository — a prior implementation, a worked example, or how another project made the same decision — and this repository does not hold it. Says how to read another project's code, how to find its issue and pull request discussion, and how to search the issue index an Atomaton-built project publishes on its atomaton-index branch.
---

# Reading another repository

## What is worth going outward for

Three kinds of thing, and they cost very different amounts:

- **A decision** — why another project abandoned the obvious approach. This is the
  most valuable of the three, because code cannot tell you what was ruled out, and
  it is the one no amount of reading the code recovers.
- **A worked example** — a configuration, an API shape, a test that shows the
  behaviour wanted. One file, one call.
- **A landscape** — which projects to look at at all, when you cannot name one.

Most questions want the first or the second. Decide which before choosing a route.

## Code from another repository

A file whose path you know is one `fetch` from `raw.githubusercontent.com`:

```text
fetch(url: "https://raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>")
```

Name a tag or a commit as `<ref>` rather than a branch when what you learn will be
written down: a branch moves, and the claim stops being checkable.

For a path you do not know yet, fetch the directory page —
`https://github.com/<owner>/<repo>/tree/<ref>/<path>` — which comes back as a list
of file and folder names wrapped in a page of navigation. Read the names from it
and `fetch` the raw file itself; the page is for finding the path, not for reading
the code.

To read a repository as a whole — grep it, follow a call from one file into
another — clone it shallow, outside the work tree:

```bash
git clone --depth 1 https://github.com/<owner>/<repo>.git /tmp/ref-<name>
```

`--depth 1` is what keeps it cheap, and a public repository needs no credentials.
The history is not in a shallow clone, so `git log` and `git blame` answer nothing
there; deepen it (`--depth 50`, or `--branch <tag>`) only when the history is the
thing you need.

**`search_remote_code` cannot see another repository.** It searches the one this
run is working on, so an empty answer is a statement about this repository and
nothing at all about theirs.

## A discussion in another repository

`search_public_issues` searches somebody else's issues and pull requests by
keyword, and `read_public_thread` reads the one you picked — the opening body and
the conversation, with a pull request's reviews as well. Search, pick, read: that
is the whole route.

**Not every agent has those two.** A server is started only where the agent's own
definition names it, and `github_public` is not named everywhere. Without it the
same thread is one `fetch` of its page away —
`https://github.com/<owner>/<repo>/issues/<number>`, or `/pull/<number>` — which
returns the body and the conversation with a page of navigation around it. An
issue is also in the `atomaton-index` below, which needs no server at all; a pull
request's thread is not.

## A project built with Atomaton

A repository built with Atomaton publishes its issue history as one JSON file on a
branch of its own, `atomaton-index` — every issue's number, title, body, state and
comments. **Issues only:** pull requests are left out, because their bodies are
largely the generated summary of the issue they close, so a pull request's
conversation is in no index. One clone and one query cover every *issue*
discussion that project ever had, which no search API does for you at that price.

A query that comes back `0 of N issues match` is therefore not evidence that
nobody discussed it. Search the pull requests before concluding that.

1. **Find the projects.** [awesome-atomaton](https://github.com/yuma-seno/awesome-atomaton)
   lists public repositories built this way, each with a line on what it is. The
   runner clones it before a run starts, into `atomaton-repositories/awesome-atomaton`
   under its temporary directory, so look there before cloning anything. When it is
   not there:

   ```bash
   git clone --depth 1 https://github.com/yuma-seno/awesome-atomaton.git /tmp/awesome-atomaton
   ```

2. **Check the branch exists.** A repository not built with Atomaton has no index,
   and asking costs one call:

   ```bash
   git ls-remote https://github.com/<owner>/<repo>.git atomaton-index
   ```

   One line of output means yes; no output means no, and the routes above are what
   is left — `search_public_issues` if you have it, or the pull request pages.
3. **Clone that branch alone.** The index is the branch's only commit, so a depth
   of one is the whole of it:

   ```bash
   git clone --depth 1 --branch atomaton-index https://github.com/<owner>/<repo>.git /tmp/ref-index
   ```

4. **Query it.** The file is `/tmp/ref-index/issue-index.json`, shaped
   `{"issues": [{"number", "title", "body", "state", "updatedAt", "comments": [...]}]}`,
   with further fields that belong to the stored search index rather than to a
   reader.

   **Two properties of that file cost a run each if met blind.** It is written as
   a single line, so every match is on line 1 and a plain `grep` prints the whole
   index back at you — tens of megabytes, for a project of a few hundred issues.
   And `jq` refuses it: the stored search index holds tokens cut mid-emoji, so a
   lone `"\ud83c"` sits in it as a whole key, and a strict parser stops with
   `Invalid \uXXXX\uXXXX surrogate pair escape`. Parse it with `bun`, which the
   runner already has:

   ```bash
   bun -e '
   const dir = process.argv[1], pattern = new RegExp(process.argv[2], "i");
   const { issues } = await Bun.file(`${dir}/issue-index.json`).json();
   const hits = issues.filter((i) => pattern.test([i.title, i.body, ...i.comments].join("\n")));
   for (const i of hits) console.log(`#${i.number} [${i.state}] ${i.title} (${i.comments.length} comments)`);
   console.log(`${hits.length} of ${issues.length} issues match`);
   ' /tmp/ref-index "backoff|retry"
   ```

   Measured on one project's index of 540 issues: 35 MB, and the query above
   answered in about half a second.

5. **Read the thread you picked.** The index is cut down: an issue body stops at
   6000 characters, a comment at 3000, and a long conversation keeps its first 40
   comments. So it tells you which thread holds the answer and never what the
   answer is. Read that one with `read_public_thread` if your tools include it, or
   `fetch` its page.

## What you carry back

- **Say where it came from** — `owner/repo` and the ref you read. A claim read out
  of another project is worth less than one read out of this repository, and the
  person reading the report needs to know which they have.
- **The code shows what; the thread shows why.** When a project has both, the
  thread is the one that stops the next person undoing it.
- **Read it, do not paste it.** What comes back is the approach — the interface,
  the sequence, the trade-off. Another project's licence and its conventions are
  not this project's, and code that ends up here is written here.
