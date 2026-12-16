# AGENTS.md: read this before you change anything

This file is for any coding agent (Claude Code, Codex, Cursor or another) and for people new to the
repo. It says how the project is laid out, how to test a change, and what you must never do.
The company rules in [CLAUDE.md](CLAUDE.md) and the owner's rules in
[docs/golden-rules.md](docs/golden-rules.md) win over this file, over any brief and over any plan.
When two rules seem to clash, follow the stricter one and ask.

## What this is

RationMart: an Indian grocery platform (website, staff Console, customer app, delivery app) on one
Postgres (Supabase) backend, plus a separate analytics warehouse in Snowflake built with dbt.

| Folder | What lives there |
| --- | --- |
| `apps/web`, `apps/admin` | Next.js website and the staff Console (Console 1; Console 2 is the same build plus the owner's tools) |
| `apps/mobile`, `apps/rider` | Expo (React Native) customer app and delivery app |
| `packages/api`, `packages/shared` | Shared TypeScript: API calls, words on screen, legal texts, database types |
| `supabase/migrations` | The database, one numbered SQL file per change (`NNNN_name.sql`) |
| `supabase/tests` | SQL tests, each in a transaction that is rolled back |
| `supabase/functions` | Edge functions (payments webhooks, notifications, rider assignment) |
| `services`, `ai` | Python services, the store simulator (`ai/twin`) and the self-hosted models |
| `analytics/dbt`, `analytics/app` | dbt project on Snowflake and the read-only warehouse API |
| `scripts/snowflake` | Warehouse setup, loads, roles and checks, run in order |
| `infra/production`, `docs` | How production runs, the runbook, go-live checklist and playbooks |

## Before you start

1. Read [CLAUDE.md](CLAUDE.md) and [docs/golden-rules.md](docs/golden-rules.md).
2. Find the task's Skill in [`.claude/skills`](.claude/skills) and follow it:
   - [database-change](.claude/skills/database-change/SKILL.md): a new table, column, function, rule or grant.
   - [dbt-model](.claude/skills/dbt-model/SKILL.md): a new or changed warehouse model.
3. Write the test cases first, in plain words, then the code.

## How to test

CI runs in GitLab (`.gitlab-ci.yml`, generated from `.github/workflows-disabled/ci.yml` and including
`ci/snowflake.gitlab-ci.yml`). A change is done only when its pipeline is green.

| Change | Run locally | CI job |
| --- | --- | --- |
| TypeScript, apps, packages | `npm ci`, `npm run typecheck`, `node --test "scripts/*.test.mjs"`, the apps' lint and build | `app` |
| Expo apps | `npx expo-doctor` in the app folder | `expo` (allowed to fail on version drift) |
| Edge functions | `deno check` and `deno test` in `supabase/functions` | `functions` |
| Database | apply every migration to Postgres 17 + PostGIS, then the tests listed in the CI file | `database` |
| Warehouse | `pytest analytics/app`, `dbt parse` (no account needed) | `analytics_unit`, `dbt_build`, `warehouse_app` |

## Never

- **Never edit a committed migration.** CI compares each one with its recorded checksum
  (`scripts/migration-checksums.mjs`). Fix a mistake with a new migration.
- **Never let AI decide.** AI output that changes money, stock, orders, prices, accounts or people is
  stored as a suggestion for a person to accept, edit or reject (CLAUDE.md).
- **Never build a Console feature for only one Console** (CLAUDE.md).
- **Never put secrets in code, chat, logs or tickets**: keys, passwords, webhook secrets, the
  Snowflake private keys. They live in the system's settings file or in masked, protected CI variables.
- **Never use real customer data outside production.** Tests, demos and the warehouse use the
  simulated store (`python -m ai.twin.run`). Personal data stays out of AI prompts and out of the marts.
- **Never weaken a test to make it pass**, or skip a failing one. Fix the code, or ask.
- **Never widen a role's access** (database grants, row-level security, Snowflake roles) without a
  test that proves who can and cannot see the data.

## When you are unsure

Stop and ask the owner. Open decisions go to the person who owns them (the owner for product, the
chartered accountant for tax and invoices, the lawyer for legal texts), never guessed.
When an agent repeats a mistake, the rule that would have stopped it is added here or to CLAUDE.md.
