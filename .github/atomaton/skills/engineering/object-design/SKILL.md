---
name: object-design
description: Load before writing or reviewing new code that defines classes, modules, or dependencies between layers — naming, and which way dependencies point.
---

# Object design

Applies to **newly written code**; existing code is not rewritten for it. A
repository's `conventions` skill takes priority and may override any rule
here. No lint rule enforces these by default.

## Naming (from Elegant Objects)

A class name says **what it is**. Do not create `Controller`, `Service`,
`Manager`, `Helper`, or `Util`: they say what it does to other things, so
anything can be added to them. Making an operation itself an object — placing
an order as `PlaceOrder`, say — is good.

## Direction of dependencies (from the Dependency Rule of Clean Architecture)

Source dependencies point inward. The inner layer defines the interface it
needs; the outer layer implements it and is injected. The database receives
domain types: `save(order)`, not rows or DTOs. This takes the dependency rule
only; the book's vocabulary (Interactor, Presenter, and the like) is not
adopted.

## Framework-controlled layers

In an outer layer the framework governs, follow the framework's conventions
rather than imposing the rules above.
