---
name: database-change
description: Add a database change safely to RationMart (a new table, column, function, trigger, rule, grant or row-level security policy). Use for any change under supabase/migrations.
---

# Add a database change safely

The database is built only from numbered migrations in `supabase/migrations`, applied in order on
every system, once each. A system never re-runs a migration, so a change has to be right the first
time, proven by a test, and never edited after it is committed.

## 1. Write the cases first

Before any SQL, list in plain words what must be true afterwards, including who must be refused.
For example: "a rider sees only their own deliveries; a customer cannot call this function; a
refund above Rs 500 waits for an admin; an AI role can write only a suggestion".

## 2. One new migration

- Next number after the highest file: `ls supabase/migrations | tail -1`, then `NNNN_short_name.sql`.
- One migration per change. Start it with a comment: what it does, why, and which earlier
  migrations it touches.
- **Never edit a committed migration.** To change a function, copy its latest definition (search
  the migrations for the newest `create or replace function <name>`), change only what the task needs,
  and mark the changed block in a comment.
- Every new table: row-level security on, policies for each role that needs it, and grants given
  only to the roles that need them. Every function: `security definer` only when it must, with
  `set search_path`, and an explicit `grant execute` to the right roles.
- Money, stock, orders, prices, accounts or people changed by AI: store a suggestion, never the
  change (CLAUDE.md, "AI never decides").
- A setting the team controls goes to Settings, with every change written to the settings log.

## 3. A test that proves it

- Add `supabase/tests/<name>.sql`: `\set ON_ERROR_STOP on`, `begin;`, the cases from step 1 as
  checks that raise an exception when wrong, then `rollback;`. Act as each role with the `pg_temp.act`
  helper used in the other tests.
- Test the refusals as well as the happy path.
- Add the test to the `database` job in `.github/workflows-disabled/ci.yml`, then regenerate
  `.gitlab-ci.yml` with the converter.

## 4. Record and run

```bash
node scripts/migration-checksums.mjs record   # records the new migration's checksum
node scripts/migration-checksums.mjs          # must pass: no committed migration changed
```

Apply every migration to a fresh Postgres 17 + PostGIS and run the tests, as the `database` CI job
does. If the change touches tables the apps read, regenerate the types (`npm run db:types`) and
run `npm run typecheck`.

## 5. Done when

- The pipeline is green, including `Committed migrations are unchanged`.
- The runbook (`docs/RUNBOOK.md`) says how a person uses or checks the change, if they need to.
