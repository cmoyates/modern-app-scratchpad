# Claude Code adapter for the pstack skills

`create-verification-skill` and `maintain-verification-skill` are vendored (`skills-lock.json`) and written for Cursor. Don't edit them; read their Cursor terms as follows in this repo.

| The skill says | In this repo, with Claude Code |
| --- | --- |
| `.cursor/skills/verify-<app>/` | `.agents/skills/verify-<app>/`, plus a symlink `.claude/skills/verify-<app>` → `../../.agents/skills/verify-<app>` (root `AGENTS.md`, Verification) |
| "read-only subagent" | the Agent tool with `subagent_type: "Explore"` (no Edit or Write) |
| "launched concurrently" / "in parallel" | several Agent calls in one message |
| "ask the user" | the AskUserQuestion tool, only for what the code can't answer |
| "open a PR" | `gh pr create` from a feature branch; never merge (root `AGENTS.md`, Hard rules) |

Both skills are user-invoked: run them only when the developer asks (`/create-verification-skill`, `/maintain-verification-skill`).
