# RATION

> **About this repository.** A public snapshot of RationMart's private production repository, taken on 15 December 2026 with its full commit history (1,545 commits). RationMart was built by directing AI coding agents (Claude Code): I wrote the specs and the rules the agents follow (see `CLAUDE.md` and `docs/golden-rules.md`), and reviewed and tested every change. CI workflows are kept in `.github/workflows-disabled/` so they do not run in this copy. The same pipeline is also ported to GitLab CI/CD in `.gitlab-ci.yml`. Agents start from `AGENTS.md` and the project Skills in `.claude/skills`. Internal planning documents (the to-do list, discussion lists, audits and server details) stay private, so some docs mention files that are not in this copy. Maintained by Kudali Kevin Benson.

## Quality

Every pipeline ends with a **release readiness report**: the results of every test, tied to the 15
workflows where a bug costs most (checkout, payments, refunds, cash, access, login, GST, the
warehouse, Salesforce), with open defects and the risks left, so a release can be decided without a
meeting. On 18 December 2026 it read **Ready to release**: 15 of 15 workflows tested, 1,520 tests
passed, Salesforce matching the warehouse to the paisa. Real outputs, including the AI-assisted
testing runs and what their checks caught, are in [`docs/quality-evidence/`](docs/quality-evidence/);
how it all works is in [`quality/README.md`](quality/README.md).

RationMart: grocery delivery for India, built around the monthly ration of India's middle class
(2-day delivery), with daily needs delivered in minutes as a supporting service. Monorepo with the
customer and delivery apps, the customer website, Console 1 (the staff panel), shared packages and
the Supabase backend. Console 2 (the owner's tools) and the test system live in their own private
repositories.

## Layout

```
apps/mobile      Expo (React Native) customer app, iOS + Android
apps/rider       Expo delivery partner app (online toggle, pool, deliveries, live location)
apps/web         Next.js customer website
apps/admin       Next.js admin and dark-store panel (staff only)
packages/shared  Brand theme, pricing, domain types, generated DB types
packages/api     Client-injected data layer shared by app, web and admin
supabase/        Postgres schema, RLS policies, edge functions, seed, smoke test
infra/opensource Keyless test stack: mock payment gateway, ntfy push, rider simulator
infra/production Production on the owner's computer: settings example, server tasks, guide
scripts/system   The runner every system on the owner's computer uses (production and plug-in parts)
analytics/       Snowflake warehouse: dbt models and tests, read-only API, n8n morning summary
scripts/snowflake Warehouse setup, loads, roles and checks (simulated store data only)
```

## Branches

- `main`: the integration branch; every piece of work is merged and tested here.
- `production`: what production runs. It only moves forward, from `main`, when a release is approved;
  `npm run prod -- update` takes it, and only its newest commit goes to real phones (App update) and
  store builds (Android apps).

## Stack

| Concern | Production | Open-source test stand-in |
|---|---|---|
| Backend | Supabase: Postgres + PostGIS, phone OTP auth, storage, realtime, edge functions | Supabase CLI local stack |
| Mobile | Expo SDK 58, Expo Router, TypeScript | same |
| Web / admin | Next.js 16 + Tailwind, run by the production runner (`scripts/system`); the website through a Cloudflare tunnel, Console 1 only on the private Tailscale network | same |
| Payments | Cashfree (main; UPI first) with Razorpay as a switchable backup (`PAYMENT_PROVIDER`); cash on delivery when switched on | `mock-gateway` imitating Razorpay's endpoints and signatures |
| OTP SMS | MSG91 through the Supabase send-SMS auth hook | fixed test OTPs + OTP sink |
| Maps | Ola Maps (geocoding, search, vector tiles) | OpenStreetMap: Nominatim, Photon, OSM tiles on MapLibre |
| Live tracking | MapLibre map with rider position over Supabase realtime | same, plus `simulate-rider.mjs` |
| Push | Expo push via FCM / APNs | ntfy |

## Getting started

```bash
nvm use                                   # Node 22
npm install                               # installs every workspace
cp .env.example apps/mobile/.env          # fill in keys
npm run mobile                            # customer app, Expo dev server
npm run rider                             # delivery partner app (needs a development build for maps and background location)
npm run web                               # website at http://localhost:3000
npm run admin                             # admin at http://localhost:3001 (staff or admin role)
```

Local database (needs Docker and the Supabase CLI):

```bash
npm run db:start        # Postgres, Auth, Storage, Studio at :54323; prints keys
npm run db:reset        # applies migrations + seed.sql
npm run db:types        # regenerates packages/shared/src/database.types.ts
npm run functions:serve # edge functions with supabase/functions/.env
```

## Open-source test stack

Run everything with no paid accounts: local Supabase, the mock Razorpay/MSG91 gateway,
OpenStreetMap maps, ntfy push and a rider simulator. See `infra/opensource/README.md`.

```bash
npm run oss:start     # Supabase, mock gateway, ntfy, edge functions, env files for every app
npm run web           # then open http://localhost:3000, log in with 9999900001 / 123456
npm run oss:check     # health of every service
npm run oss:stop
```

Feature-by-feature mapping of production services to their free stand-ins: `docs/FEATURE_PARITY.md`.

## Production on the owner's computer

Production runs on the owner's computer from this folder (`D:\r`, branch `production`) with the
runner in `scripts/system`: `npm run prod -- start`, `stop`, `status`, `backup`, `restore`, `update`
and more (`infra/production/README.md`). Other systems plug in as parts from their own private
repositories and are registered in `systems.local.json` (not committed); `npm run switch` lists
them, and each part's guide is in its own folder. Until market launch one system runs at a time:
`npm run switch -- <name>` changes over. Design: `docs/PRODUCTION_PLAN.md` and
`docs/production/DESIGN.md`.

## Staff access

Everyone signs up as a customer. Only the company owner changes people's roles (the database checks
`public.is_owner`), and the owner is recorded only by the database owner, never from an app: on
production `npm run prod -- owner PHONE` (every system's runner has the same `owner` command). The
owner then gives roles in Console 1 (People). Never set roles with SQL on production or the test
system.

On a local database of your own (`npm run db:start`, nothing real in it), record yourself the way
the `owner` command does, in Studio's SQL editor, after logging in once with that number:

```sql
insert into public.owners (user_id) select id from public.profiles where phone = '91XXXXXXXXXX';
update public.profiles set role = 'admin' where phone = '91XXXXXXXXXX';
```

Delivery partners are customers given the `rider` role; the delivery app refuses any other role.

## Quality gates

CI (`.github/workflows/ci.yml`) typechecks every workspace, runs the systems runner's tests
(`node --test`), lints and builds the apps, typechecks the edge functions with Deno, and applies
every migration plus `supabase/tests/smoke.sql` on a PostGIS container.

## AI rule: AI never decides

Company rule. AI (language models, analytics, forecasting, scoring, any model or AI service)
**recommends and serves; people decide**. AI may serve information and drafts (search results,
estimates, descriptions, translations, answers, forecasts, alerts, draft replies). Anything that
changes money, stock, orders, prices, accounts or people is only ever a recommendation that a
person accepts, edits or rejects; accepting runs the normal human action, logged under that
person. AI services get no write access to business tables (only their own recommendations
record), and every AI suggestion is labelled as such on screen. Fixed rules the team configures
(e.g. auto-assigning the nearest rider) are not AI and stay allowed. See CLAUDE.md.

How it is built: the AI features run in the `ai-assist` edge function as the database role
`ai_service` (read functions plus `ai_record_recommendation`, nothing else), every output is a row
in `ai_recommendations` with the person's decision, and each feature is listed in the AI feature
register (Business Console > AI features), off until an admin turns it on. See RUNBOOK section 18.

## Money

All amounts are integer paise. Use `formatInr()` from `@ration/shared` for display. The
bill is computed in `packages/shared/src/pricing.ts` for previews and mirrored in the
`place_order` SQL function, which is the source of truth at checkout.

## Brand

Colours live in `packages/shared/src/theme/colors.ts` (app) and `apps/web/src/app/globals.css`
(web) with the measured contrast rules. Gold surfaces take dark text, never white.
