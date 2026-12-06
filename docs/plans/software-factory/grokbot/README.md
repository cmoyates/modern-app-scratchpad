# Grok Bot skills for the factory (S27)

The canonical text of Grok Bot's factory skills. Grok Bot keeps skills in its own library and can't import them from a repository, so a change here does nothing until it's installed there by hand. Each file starts with a `Version:` line; the Bot can tell you which version it holds.

| Skill name in Grok Bot | File | What it does |
| --- | --- | --- |
| Factory charter | [charter.md](charter.md) | Rules every factory skill follows: the tools are the truth, the words for each state, report uncertainty, what never to do |
| Factory status | [status.md](status.md) | Overall status, or where one item is |
| Factory review prep | [review-prep.md](review-prep.md) | What's waiting for the developer's review, and what approving does |
| Factory intake | [intake.md](intake.md) | Drafts, confirms and files an investigation or implementation |
| Factory daily briefing | [daily-briefing.md](daily-briefing.md) | A ten-line morning summary |
| Factory decisions | [decisions.md](decisions.md) | Frames the choices only the developer can make |
| Factory chief of staff | [chief-of-staff.md](chief-of-staff.md) | Open questions: picks the skills, suggests the next three actions |

The skills name the factory's MCP connector "the `factory` connector". If yours has another name in Grok Bot, say so once when installing ("the factory connector is called <name>").

## Install or update

For each file, the charter first, send the Bot one message:

> Save the following as a private skill called "<Skill name>", replacing any existing skill with that name. Keep the text exactly as given.
>
> <the file's whole text>

Then:

1. Under **Connect apps → Private skills**, enable the seven skills for the Bot that has the factory connector.
2. Keep the "Ask first" rule on `factory_request_investigation` and `factory_request_implementation`.
3. Optional routine: "Every weekday at 8:00, run the Factory daily briefing skill." Each run spends usage.
4. Check: ask "Which version of the Factory charter do you have?" It should answer with the file's `Version:` line.

To update, resend the changed file the same way, then check its version.

## Changing a skill

- Bump `Version:` (date, then a counter for that day).
- Keep the sections: When to use, Inputs and access, Steps, Validate, Return, Needs approval.
- A rule that limits what the Bot may do goes in the charter, not in one skill.
- The Bot can't merge, deploy or change permissions however a skill is worded: those limits are in the factory's tools and GitHub ([PLAN.md](../PLAN.md), "Excluded by design"). The skills are how it reports, not access control.

## MCP Apps

None. The tools return short structured text and the skills format it. An MCP App (`ui://`) is added only if a real use shows text isn't enough, such as a review queue too long to read on a phone.
