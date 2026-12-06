# modern-app-scratchpad

A bleeding-edge playground, built on Effect, for remote assessment: an assessor runs one-on-one image-hotspot assessments with the people they assess, in temporary live sessions with two-way video. It is a Turborepo and bun monorepo with a TanStack Start web app and Workers for auth, sync and live sessions, deployed to Cloudflare's Free plan with Alchemy, plus a native mobile app on Nitro UI. Read [AGENTS.md](AGENTS.md) for how the repo is laid out and how to work in it, and [GLOSSARY.md](GLOSSARY.md) for the domain's terms.

## Software factory

Agents implement and verify issues in this repo. The [factory plan](docs/plans/software-factory/PLAN.md) describes how, and [Grok Bot's skills](docs/plans/software-factory/grokbot/README.md) cover its side of the factory.
