---
name: project-bootstrap
description: Load when decomposing a new project that has no code yet — the order of the first sub-issues, so that something deploys and passes an end-to-end test before any feature is built.
---

# Decomposing a new project

Read this when the issue is a whole new product and the repository has no
application yet. The order of the children matters more than their number: a
feature built before there is a way to ship it is built blind.

## The order

1. **Decide the technology stack.** Language, framework, hosting, and how the
   result is delivered. One child, finished before the others are written, because
   every later child depends on the choice. If the choice is a product decision
   rather than a technical one, ask for it now.
2. **Deploy an application that does nothing, and pass one end-to-end test through
   it.** This is the first completion condition of the project, not a step on the
   way to it (a walking skeleton). The test drives the deployed thing from the
   outside the way a user would, and asserts the one trivial behaviour it has.
   What "deployed" means depends on what is built:
   - a web service or app: the empty version is reachable at its real address;
   - a library: an empty version is published to its registry and installed from
     there by the test;
   - a command-line tool: an empty version is published and the test runs the
     installed binary.

   Verification and deployment are declared in `config.yaml`; how to write it is in
   the `pipeline-setup` skill, not here.
3. **Then implement, adding tests as you go.** Every later child lands on a
   pipeline that already deploys and already runs an end-to-end test, so each one
   is verified the way the finished product will be. Read the `testing` and
   `object-design` skills for how tests are written and how the code is shaped.

## Consequences for the decomposition

- Children after step 2 depend on it. Keep them pending until the skeleton is
  merged; do not launch features in parallel with it.
- A child that only adds a feature and cannot say how it will be seen working in
  the deployed skeleton is not finished being specified.
