# Production technical design

Technical design behind `docs/PRODUCTION_PLAN.md` (owner-confirmed, 30 Oct 2026). This file covers the
main project (production) and the generic contracts that plug-in parts use. The test system and
Console 2 have their own design files in their private repositories (`ration-test/docs/DESIGN.md`,
`ration-owner/docs/DESIGN.md`). Code in this repository stays neutral: it knows plug-in parts only
through the contracts below, so removing a part leaves nothing behind.

## 1. The PC

| | Production (main project) | Test system (plug-in part) |
|---|---|---|
| Folder | `D:\r` (this repository, branch `production`) | `D:\r\test-system` (clone of `ration-test`) |
| App code | `D:\r` | `D:\r\test-system\code` (its own clone of this repository, branch `main`) |
| Docker project | `ration-prod` | `ration-test` (unchanged, so its data stays) |
| API / DB / shadow / inspector | 56321 / 56322 / 56320 / 8283 | 55321 / 55322 / 55320 / 8183 |
| Website / Console | 3300 / 3400 (Console 1) | 3100 / 3200 (Test Console) |
| Console extension (Console 2) | web 3500, service 3501, both on 127.0.0.1 | built into the Test Console; service 3601 |
| Internet | its own Tailscale node `ration-prod` (container) | host Tailscale `ration-pc` (unchanged) |
| Settings | `infra/production/production.env` (untracked) | `test-system/data/test.env` |

- **One system on at a time** until market launch: `npm run switch -- <name>` stops the active
  system (data kept) and starts the other. The active system is recorded in `.active-system`
  (untracked). After market launch production stays on (`npm run switch -- production --keep`).
- **Plug-in parts** register themselves in `systems.local.json` (untracked):
  `{ "parts": { "<name>": { "kind": "system" | "console-extension", "dir": "<folder>", "run": "<script>", "log": "<file>" } } }`.
  Attaching a part adds its entry and its folder to `.git/info/exclude` (local, never committed);
  detaching removes both. Nothing in tracked files names a part. When the scheduled tasks run a
  part, its output goes to its own `log` (relative to its folder, default `.logs/server.log`); the
  main project's `server.log` only notes "<name> <task>: exit <code>".
- **One command at a time:** start, stop, backup, restore, update and the 10-minute check hold a
  per-system busy mark (`<work>/busy.json`: process, time, boot); the check skips while another
  command holds it, and an update's own `start --build` carries the mark on. A switch holds
  `.switching` in the main project; meanwhile the scheduled tasks wait and no system starts by hand.
- **Updates:** production runs the `production` branch. `npm run prod -- update` fast-forwards it,
  installs packages, rebuilds and restarts. A release is moving `production` to a commit already
  tried in the test system.

## 2. Generic runner (`scripts/system/`)

Extracted from the old `scripts/test-env.mjs`; every system is a **profile**:

```js
{
  name: "production",            // used in titles, backup names, markers
  title: "RATION production",    // window titles: "<title> - website" (no title is a prefix of another)
  project: "ration-prod",        // Supabase CLI project id → containers supabase_<svc>_<project>, volumes
  root: "<repo root of the code that runs>",
  dir: "infra/production",       // base folder for .workdir, .logs, backups, apps
  settings: "infra/production/production.env", example: "infra/production/production.example.env",
  ports: { api, db, shadow, inspector, web, console },
  seeds: [],                     // production: none (it starts from push #0)
  testOtp: (sys) => [],          // [phone, code] pairs; production: FIXED_LOGIN_CODES for named people until SMS works
  tunnel: { kind: "tailscale-container" | "tailscale-host" | "cloudflare" | "none", ... },
  consoleExtension: null | { dir, service: { port } },
  backupPrefix: "ration-prod",
}
```

Modules: `profile.mjs` (load settings and secrets per profile), `stack.mjs` (config.toml and
functions.env, Supabase CLI, status keys, notify config, migrations), `apps.mjs` (build and start the
website and Console; fingerprints per profile and per Console variant), `procs.mjs` (processes,
logs, pid files; quotes every argument and path), `tunnel.mjs`, `backup.mjs` (backup, restore, watch,
prune; restore now includes the `core` schema), `systems.mjs` (switch, active system, parts).

- `secrets.json` is per profile (a separate JWT secret, so test keys never work on production), with
  the system's own `publishable_key` and `secret_key`. `config.toml` also sets an empty
  `signing_keys_path` list (logins and app keys are signed with the JWT secret only) and turns the
  storage S3 endpoint off: otherwise the Supabase CLI uses built-in keys that are the same in every
  copy of it (its secret key, a signing key whose private half it ships, fixed S3 keys). Every start
  checks this and stops the stack if it does not hold; `supabase start`'s key table is shown hidden.
- `restore` stops the website, Console and edge functions, saves the current data, then truncates and
  reloads `public`, `core`, `auth` (without sessions and tokens) and `storage` and resets the identity
  sequences in one transaction (any error leaves the data as it was, and the system starts again).
- `watch` and the Windows scheduled tasks act only on the active system. A Tailscale tunnel's last
  public name is kept (`<work>/tunnel.json`), so a slow connection never builds the website for
  localhost; `watch` rebuilds when the live address differs from the one the build was made for.

### Production commands (`npm run prod -- <command>`, `scripts/prod.mjs`)
`start`, `stop`, `status`, `backup`, `restore [name]`, `watch`, `update`, `owner <phone>` (records the
company owner, see 4), `ordering open|closed` (see 5), `app-keys`, `app-env`, `publish-app`.

### Production internet: a Tailscale container
`docker run -d --name ration-prod-tailscale --restart unless-stopped` with the image from
`TAILSCALE_IMAGE` (default `tailscale/tailscale:stable`), `TS_AUTHKEY` (owner types it into
`production.env`), `TS_HOSTNAME=ration-prod`, `TS_USERSPACE=true`, state volume
`ration-prod-tailscale-state` and `TS_SERVE_CONFIG=/config/serve.json`. The serve config declares
Funnel on 443 → website, 8443 → Console 1, 10000 → API, each proxied to `host.docker.internal:<port>`.
The node's DNS name comes from `tailscale status --json` inside the container. Console 2 is never on
the internet: it listens on 127.0.0.1 only.

### Windows scheduled tasks
`infra/production/server-run.ps1 <start|watch|backup>` → `node scripts/systems.mjs <command>`, which
acts on the active system. `server-setup.ps1` registers the same three tasks as before.

## 3. Console extension hook (`apps/admin`)

- `next.config.ts`: when `CONSOLE_EXTENSION` (a folder relative to the code root) is set,
  `turbopack.resolveAlias["@ration/console-extension"]` points at `<that folder>/src/index.tsx`
  (relative "./" path from `apps/admin`); otherwise at `src/extension/none.ts`. With
  `CONSOLE_EXTENSION_API` set, `rewrites()` maps `/x-api/:path*` to that address (the extension's own
  service). With `CONSOLE_STANDALONE=1` the build uses `output: "standalone"`.
- `src/extension/types.ts` defines the contract; `none.ts` exports `{}`:
  `nav`, `pages` (rendered by `app/x/[...slug]/page.tsx`), `OrderPanel`, `SettingsCards`,
  `PeopleTools`, `StatsFilter` (dashboard and reports), `canUse(profile)`.
- Console 1 build: no extension. Console 2 build: `CONSOLE_EXTENSION=owner/console`,
  `CONSOLE_EXTENSION_API=http://127.0.0.1:3501`, `NEXT_DIST_DIR=.next-console2`.
- Owner-only pages and components move out of this repository into the extension.

## 4. Database changes (migrations 0049+)

- **Company owner:** `public.owners(user_id)` and `public.is_owner(uid default auth.uid())`. Set with
  `npm run prod -- owner <phone>` (SQL as the database owner); Console 1 cannot change it. Global
  role changes (`staff_set_role`, adding or removing people with global roles) move to the extension;
  shop-level team functions stay.
- **Owner powers leave the public schema:** the create / edit / void / unvoid order functions, the
  simulation functions, `act_as`, `admin_log` and their tables (`admin_order_log`, `voided_orders`,
  `admin_simulations`, `simulated_orders`, `simulated_stock_offsets`) are moved by migration 0049 into a
  holding schema `import_hold` (data kept), and the functions are dropped. The extension installs its
  own functions in an `owner` schema while its service runs, imports `import_hold` into its own
  record book on first start, then drops `import_hold`. Production never has `import_hold` content
  (it is created before push #0 and push #0 never copies it).
- **Simulations count as real:** every public special case for simulated orders goes (stock
  balancing, batch skip, report and suggestion exclusions); `rider_locations.sim_until` becomes the
  neutral `hold_until`.
- **Exclusion lists for real-stats views:** the dashboard and report functions get internal cores
  `report_*_core(..., p_exclude uuid[], p_only uuid[])` (not executable by `authenticated`); the public
  functions call them with nulls. Only services with database access (the extension) pass lists.
- **Event pieces** (stage E): `event_codes` with anonymous sign-up, a customer-ordering switch that
  only the owner bypasses, and `app_status` for the "please update" screen.

## 5. Event and apps (stage E)

- **Event code:** anonymous sign-in (`[auth] enable_anonymous_sign_ins`, raised rate limits) checked
  by a `BEFORE INSERT` trigger on `auth.users` against `event_codes` (hashed code, 100 seats, time
  window). Verifying a phone later uses `updateUser({ phone })` + `verifyOtp(type: "phone_change")`,
  keeping the same account; a trigger copies the confirmed phone into `profiles.phone`.
- **Ordering switch:** `public.ordering_settings(customer_ordering_open boolean)`, owner-only to change.
  While closed, store lists report stores as offline to everyone except the owner, and
  `place_order`, `b2b_place_order` and `create_photo_request` refuse with `ORDERING_PAUSED` unless the
  customer is the owner. Customers browse everything.
- **Please update:** `public.app_status(app, min_version, latest_version, update_url, message)`,
  readable without login; both apps check it before login and on returning to the foreground.
- **Production apps:** the base app ids are already the production ids. `eas.json` keeps only
  production profiles (`production` and a signed `production-apk`) with `environment: "production"`;
  the app config takes optional `APP_ID_SUFFIX` and `APP_NAME_SUFFIX` so another system can build its
  own variant without anything system-specific here.

## 6. Order of work

A. Runner, production system, switch, scheduled tasks; the test system's tooling moves to its part.
B. Owner split (0049), the Console extension hook, Console 2 and the Test Console with the extension.
C. Push system and push #0 (in the test system's part).
D. Attach and detach for both parts.
E. Event pieces and production apps.
