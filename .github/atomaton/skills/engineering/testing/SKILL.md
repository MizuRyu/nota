---
name: testing
description: Load before writing, changing, or reviewing tests — which layer a test belongs in, what may be mocked, how the database is handled, what an e2e test is, how to tell a failing test's cause, and how to fix a flaky one.
---

# Testing

A repository's `conventions` skill overrides anything here.

## Layers

- **The centre: tests at the use-case boundary** that observe behaviour — call
  the operation the way its caller does and check what the caller can see.
- **A thin but mandatory e2e layer** on top (see below).
- **Mock only communication with external services.** Everything inside the
  system boundary is real: the code, the database, the in-process collaborators.

A test that fails under a behaviour-preserving refactoring is excessive: it
pins how the code works, not what it does. Delete or rewrite it against
behaviour instead of keeping it.

## Database

The database is a throwaway one used only by tests. It is brought up once
before the whole suite using the same migrations as production, and the data is
cleared after every single test. Tests never touch the production database.
Do not replace the database with a fake in use-case boundary tests.

## e2e

An e2e test uses the **built artifact** through its **outermost public
interface**.

- **Web:** browser e2e covers the main flows only. The backend behind it is the
  real one. Locate elements by role, label, or visible text. Never wait a fixed
  time; wait for the condition.
- **CLI:** start it as a child process. Check the exit code, the output users
  rely on, and the files it creates.
- **Library:** install the packaged artifact into a temporary project and use
  only the public API.

## A test failed: find the cause

Run the same test several times on the pull request commit and several times on
the commit where the branch diverged, then compare.

- Fails only on the pull request commit: the change broke it. Fix the change.
- Fails on both: it was already unreliable. The pull request does not merge
  while any test fails, and a re-run that happens to pass does not change
  that. Fix the unreliable test itself first (see below), then continue.

Never quarantine (skip) a test to get past it, and never ignore it.

## Fixing a flaky test

Find the cause and remove it. These are forbidden: adding a wait, lengthening a
timeout, retrying inside the test, loosening what the test checks, deleting the
test. After the fix, run the test dozens of times in a row and put the record
of those passes in the pull request.
