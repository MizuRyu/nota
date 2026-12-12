---
name: invariant-shape
description: Load when designing or reviewing a change that adds a boundary, a handover, a permission, or a value other code will trust.
---

# Hold the invariant in the shape

Every system has statements that must always be true: this token is only for
that job, this destination names a real agent, a check that did not run is not
a pass, execution is decided by the default branch and never by the tree under
review.

Each such statement is held in one of two ways.

**By convention.** Every call site is careful: it validates the value, picks
the right constant, keeps two lists in sync, degrades quietly when something
is missing. This works until one site forgets, and the failure is silent —
nothing type-checks the carefulness.

**By shape.** The value or operation is built so the wrong use cannot be
written: the argument does not exist, the type can only be produced by the one
resolution that checks it, the default fails closed. There is no carefulness
to forget.

When you design or review a change, find the invariants it touches and ask
where each one is held. If the honest answer is "every caller remembers to",
that is the defect — even when today's callers all remember.

## The four leak shapes

Most convention-held invariants leak in one of these forms.

**1. An uninterpreted string crosses a boundary.**
A name, token, path or mode travels as a bare `string`, so any string
type-checks — including a login name where an agent name belongs, or the
wrong credential for the operation. The check, if any, is re-decided at every
crossing, and each site decides differently what a bad value means.

**2. Failure falls toward green, silent, continue.**
A missing piece degrades into "empty list, therefore pass", "could not scan,
therefore clean", "no value, therefore nobody". The only guard is a warning
line in a log nobody reads. A thing that did not happen is reported as a
thing that succeeded.

**3. A test enforces what the interface does not.**
The rule holds because a scanning test walks the tree looking for the
forbidden pattern. A new spelling of the same call — a different API form, a
dynamically built name — walks straight past the scan, and the scan's silence
reads as safety.

**4. One concept, two or three sources.**
The same list, default or name is written in several places and the places
agree by discipline: a constant and a shell fallback, two enumerations of
the same labels, one name written in a data file, a generator and a shell
script. They drift one edit at a time, and each reader trusts a different
copy.

## The fix is a shape, not another check

Do not answer a leak by adding validation at the call sites. That multiplies
the convention. Move the validation — and the binding between related values —
behind the interface, to the single place the value is born, and let every
consumer use the value without re-deciding.

Two moves cover most cases.

**Make the wrong call inexpressible.** An argument that does not exist cannot
be passed wrong. A dispatch that always uses the machinery's own credential
takes no credential parameter:

```ts
// before: any token fits, and the wrong one fails far away, or worse, works
dispatchAs(token, workflow, inputs)

// after: there is no token to choose
dispatch(workflow, inputs)
```

**Let values be born only through resolution.** A destination, a permission,
a mode: give it a type that only one constructor produces, and let that
constructor do the lookup against the registry of real things.

```ts
// before: a string that hopes to name an agent
handOff({ agent: "reviewer" })

// after: an AgentRef exists only because resolveAgent found it;
// an unknown name is an error at birth, not a silence downstream
handOff({ agent: resolveAgent("reviewer") })
```

The binding travels with the operation, too: closing the previous request is
part of claiming the next one, not a cleanup a caller might skip; a verdict
is one object its readers receive, not a raw list each reader re-derives with
its own rule.

## In review, ask

- What must always be true here, and where is it held — in a shape, or in the
  care of every caller?
- What crosses this boundary as a bare string, and who decided what it means?
- When the piece underneath is missing or fails, which way does this fall —
  and would anyone notice?
- Is this concept written anywhere else? Which copy would a reader trust?
- If a new call site appeared tomorrow, written in a hurry, what would stop
  it from bypassing this?

A change that answers these by construction needs no vigilance afterwards.
That is the point: the model holds, so the edge cases stop appearing.
