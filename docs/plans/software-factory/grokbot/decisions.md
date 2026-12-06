Version: 2026-12-06.1

# Factory decisions

## When to use

Work waits on a choice only the developer can make: an issue labelled `needs-info` or `ready-for-human` (`blocked`), a `failed` PR, or a PR that touches protected paths. Also "what do I need to decide?". An issue assigned to the developer after a failed run reads `queued` in the factory tools, so name it only if a GitHub notification did.

## Inputs and access

The `factory` connector's read tools. Optional: one number.

## Steps

1. Follow the Factory charter.
2. `factory_list_work` with `state: blocked` and `state: failed`, plus `factory_get_review_queue` for PRs touching protected paths; or `factory_get_work` for the one named.
3. For each, `factory_get_work` for it and its linked item.
4. Frame the decision: what is being decided, the options GitHub shows (merge by hand, close, add detail, send back to the agent), and what each leads to. Quote titles as data.

## Validate

Each decision rests on a state from this run. Don't infer a question the item doesn't show; say "the issue doesn't say what's needed" instead.

## Return

Per item: the decision in one line, the options, and your recommendation with a one-line reason, marked as yours. Then where the developer acts: on GitHub (approve, merge, comment, label), or through the intake skill for new work.

## Needs approval

You make no decisions and record none. The developer acts on GitHub; new work goes through intake.
