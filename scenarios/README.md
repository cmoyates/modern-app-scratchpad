# Acceptance scenarios

What the product must do, written from the user's side. A verifier checks a change against these, independently of the tests the implementer wrote (software factory G21; `docs/plans/software-factory/DECISIONS.md` D-016).

They come from product requirements, decisions and past defects (the issues and `docs/plans/remote-assessment.md`), not from the code. They name what a user does and what must be observable, never how the code does it.

## Authority

- **The authoritative copy is the one on `main`.** A verifier reads scenarios from `main` at a recorded commit, never from the change under test or from a feature branch. Every verdict names that commit.
- **This folder is a protected path.** A change here is flagged for the developer's review.
  - Adding a scenario only adds a check.
  - Changing or removing one loosens a check, so it never merges without the developer (D-015).
- **This is not access control.** The flag and `main`'s ruleset stop mistakes and other identities. An unattended implementer does have write access here (D-017). What keeps its edits from becoming authoritative is that a verifier reads scenarios only from `main`, and nothing merges into `main` without the developer.
- A scenario that turns out wrong is fixed by the developer, or with the developer's approval: never to make a change pass.

## Format

One file per scenario, `SC-NNN-<slug>.md`. Every file has the same sections, in this order:

- **Intent**: what the user wants, in one or two sentences.
- **Sources**: the requirements, decisions and defects it comes from.
- **Actors and interfaces**: who acts, and through which supported interface (the web app, a phone browser, the RPC API). Only interfaces a real user or client has.
- **Initial state and preconditions.**
- **Steps**: numbered. Each pairs an action with the observable result that must follow.
- **Persisted effects**: what must be stored afterwards, read back through a supported interface.
- **Invariants**: what must hold throughout.
- **Evidence**: what a verdict must include to count as a pass.

A step names a user-visible result ("the guest sees the session ended"), not a component, function or table. Exact UI names and commands live in the `verify-web` skill's feature recipes; a scenario may point to one for how to drive it.

## Evidence from tests

Some steps can't be run in a browser (hours of waiting, a failing store) and name a deterministic test as their evidence. That test must be one the verifier trusts: the copy on `main`, or one the verifier wrote. Never the change's own test, which the implementer controls.

## Verdicts

Per scenario: `pass`, `fail`, `blocked` (a precondition can't be met), `inconclusive` (the evidence doesn't decide it) or `stale` (the change or the scenario moved after the run). A failed deterministic check is never overridden by judgement.

## Library

| Id | Scenario |
| --- | --- |
| SC-001 | [An assessor runs a full assessment with a guest](SC-001-complete-assessment.md) |
| SC-002 | [A guest joins with an invitation, and only one browser holds the seat](SC-002-guest-seat.md) |
| SC-003 | [The viewer never learns the answers and can't steer the session](SC-003-viewer-secrecy.md) |
| SC-004 | [Every ending is final, and stores exactly what it should](SC-004-endings.md) |
| SC-005 | [A dropped session can be resumed within the window, then times out](SC-005-resume-window.md) |
| SC-006 | [Assessors see and change only their own records](SC-006-assessor-isolation.md) |
| SC-007 | [Image links are issued only after an access check, last minutes, and open one image](SC-007-stimulus-access.md) |
| SC-008 | [Secrets never leave where they belong](SC-008-secrets-stay-put.md) |
