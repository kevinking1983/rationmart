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
  detaching removes both (`systems.mjs`: `addPart`, `removePart`, which also records production as
  the active system when the part leaving was it, `addExclude`, `removeExclude`). Nothing in tracked files names a part. When the scheduled tasks run a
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
  main: "<the main project folder>", // its systems.local.json lists the attached parts (a console extension among them)
  dirs: { work, logs, backups, apps, data }, // production: infra/production/...; data = the system's own data folder
  settings: "infra/production/production.env", example: "infra/production/production.example.env",
  ports: { api, db, shadow, inspector, web, console },
  seeds: [],                     // production: none (it starts from push #0)
  testOtp: (sys) => [],          // [phone, code] pairs; production: FIXED_LOGIN_CODES for named people until SMS works
  tunnel: { kind: "tailscale-container" | "tailscale-host" | "tailscale-private" | "cloudflare" | "none", ... },
  backupPrefix: "ration-prod",
}
```

Modules: `profile.mjs` (load settings and secrets per profile), `stack.mjs` (config.toml and
functions.env, Supabase CLI, status keys, notify config, migrations), `apps.mjs` (build and start the
website and Console; fingerprints per profile and per Console variant), `procs.mjs` (processes,
logs, pid files; quotes every argument and path), `tunnel.mjs`, `backup.mjs` (backup, restore, watch,
prune; restore now includes the `core` schema), `systems.mjs` (switch, active system, parts),
`extension.mjs` (the runner's side of the Console extension contract, below), `visitor.mjs` (status's
visitor check: a category page's products, the same requests the website makes with the public app key,
and a product photo through the website's image optimiser `/_next/image` with the system's own storage
address; a red ✗ with the reason when either fails).

### Console extension (runner side, `extension.mjs`)

A part registered as `"kind": "console-extension"` is found in `<main>/systems.local.json` (one at
most). Without one, every system runs exactly as with Console 1 only. Every system's runner talks to
it only through its run script, `node <dir>/<run> ...` in its folder, with nothing secret on the
command line:

- `console-env --system <name> --code-root <code folder>` answers one JSON line
  `{ mode, folder, api, port, host, title, version }`. The runner checks it (the folder inside the
  code folder with `src/index.tsx`, the service and a separate Console on 127.0.0.1 or localhost,
  ports not the system's own, a window title that cannot clash with another part's) and keeps it in
  `<work>/console-extension.json`, so stop, status and restore act on what a start ran even after
  the part was taken out.
  - `separate` (production): the Console built again with `CONSOLE_EXTENSION=<folder>`,
    `CONSOLE_EXTENSION_API=<api>`, `NEXT_DIST_DIR=.next-console2`, its own sign-in cookie
    (`NEXT_PUBLIC_AUTH_COOKIE`: browsers share cookies across ports, so the two Consoles on this
    computer would otherwise share one sign-in) and the same public addresses as
    Console 1 (what it saves, such as a photo's link, must work for everyone); served by
    `next start --hostname 127.0.0.1 --port <port>`, its window "`<system title> - <title>`", its log
    and pid file beside the part's own log (`<system>-console.log`). The tunnel never serves it.
  - `inline` (other systems): the system's own Console is built with the extension (its own build
    folder and port); the part first copies its console folder into the code folder.
  - Fingerprints include the extension's folder, service address and version, so a Console with it is
    built again when the extension changes, and once more without it when it leaves; a build folder
    that something else built into since (its `BUILD_ID` changed) is built again too. Console 1 is
    always built with `CONSOLE_EXTENSION` empty. Before every build, the type files Next.js keeps in
    the app's other build folders are removed (the build type-checks against all of them).
- `service start|stop|status --system <name>` with `RATION_DB_PORT`, `RATION_DB_CONTAINER`,
  `RATION_API_URL` (local API), `RATION_ANON_KEY`, `RATION_SYSTEM_DATA` (`dirs.data`), `RATION_LOGS`.
- `backup --system <name>` after every backup of the system (its own records are not in the
  database), with the same environment plus `RATION_BACKUP_NAME` (the system's backup) and
  `RATION_BACKUP_COPY_DIR` (the system's folder in `BACKUP_COPY_DIR`, empty when none). The part keeps
  its copies in its own folders; its failing is said and never fails the system's backup.
- `refresh-extension` (a generic command of every system's runner): after a console extension was
  attached or taken out, without restarting the system. Running: the extension is asked again (what
  the last start ran of one no longer attached stops), only the Consoles whose build changes are built
  again and restarted (`buildApps`/`startApps` with a list of apps), its service and its own Console
  start. Stopped: every build that holds the code of an extension no longer attached is removed
  (`extensionBuilds`: the separate `.next-console2`, and a Console built with it inline, from
  `built.json`'s `extensions` or the last start's record); the next start builds what is needed. A
  start also removes `.next-console2` whenever the system runs without a separate extension. A part's
  attach and detach run it for production and every attached system.
- An extension that cannot be used (no answer, an unusable answer, a failed build or service) never
  stops a system: it runs as with Console 1 only, and says why (an inline Console is built again
  without it). When nobody watches (the scheduled tasks), the part's output goes to its own log.

| Command | Sequence |
|---|---|
| start | guard, settings, tunnel addresses, generated project → its service stopped (when the database runs) → database (re)started, migrations → edge functions → `console-env` → builds → `service start` → website, Console, its own Console → tunnel → ready checks → summary |
| stop | tunnel closed → Consoles (its own too) and website → edge functions, tunnel → `service stop` → database stopped |
| status | every service, then its own Console (separate) and `service status` |
| restore | website, Consoles, edge functions and `service stop` → backup, load → start |
| backup | `pg_dump -N owner` (the schema the service installs while it runs is never in a backup), the uploaded files, the copy, then its `backup` |

- `secrets.json` is per profile (a separate JWT secret, so test keys never work on production), with
  the system's own `publishable_key` and `secret_key`, its own ES256 signing key (`signing_keys_path`
  holds it alone: it signs every login token, and the database API, storage and realtime accept only
  tokens it signed) and its `anon_key` / `service_role_key`, signed with that key once (the CLI would
  sign new ones at every start). Storage's S3 endpoint is off. Otherwise the Supabase CLI uses built-in
  keys that are the same in every copy of it (its secret key, a signing key whose private half it
  ships, fixed S3 keys); and a signing keys file with no key leaves the database API with nothing to
  check tokens against, so it refuses every request. Every start checks all of this (including that
  the database API accepts the service role key) and stops the stack if it does not hold;
  `supabase start`'s key table is shown hidden.
- `restore` first compares the backup's migrations (`supabase_migrations.schema_migrations` in the
  dump) with the database's: a backup made with other migrations no longer fits it and is refused
  before anything changes. Then it stops the website, Console and edge functions, saves the current
  data, truncates and reloads `public`, `core`, `auth` (without sessions and tokens) and `storage` and
  resets the identity sequences in one transaction (any error leaves the data as it was, and the
  system starts again).
- When a start is about to apply new migrations to a database that holds data, it saves a backup
  named for them first (`<backupPrefix>-before-<version>-<time>`), which pruning never removes; if it
  cannot, production does not start on the new version.
- `watch` and the Windows scheduled tasks act only on the active system. A Tailscale tunnel's last
  public name is kept (`<work>/tunnel.json`), so a slow connection never builds the website for
  localhost; `watch` rebuilds when the live address differs from the one the build was made for.

### Production commands (`npm run prod -- <command>`, `scripts/prod.mjs`)
`start`, `stop`, `status`, `backup`, `restore [name]`, `watch`, `update`, `owner <phone>` (records the
company owner, see 4; a generic command every system's runner has), `ordering open|closed` (see 5),
`app-keys`, `app-env`, `publish-app`, `refresh-extension`.

### Production internet: a Tailscale container
`docker run -d --name ration-prod-tailscale --restart unless-stopped` with the image from
`TAILSCALE_IMAGE` (default `tailscale/tailscale:v1.104.7`, an exact version), `TS_AUTHKEY` (owner types it into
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
  service). With `CONSOLE_STANDALONE=1` the build uses `output: "standalone"`. The extension takes the
  Console's own pieces (Supabase client, sign-in, UI kit, API helpers, the contract's types) from
  `@ration/console-host` (`src/extension/host.ts`), and Tailwind also reads its folder
  (`scripts/extension-css-source.mjs` adds it as an `@source`), so its classes get their CSS.
- `src/extension/types.ts` defines the contract; `none.ts` exports `{}`:
  `nav`, `pages` (rendered by `app/x/[...slug]/page.tsx`), `OrderPanel`, `SettingsCards`,
  `PeopleTools` (above the People list and at the end of each row), `StatsFilter` (dashboard and
  reports) with `useStatsSource` (while the filter is on, the dashboard, margin, control-room and
  reorder pages load their numbers from the extension, in the public functions' shapes),
  `canUse(profile)` (nothing shows until it says yes) and an optional `name`; `accountantNav` (the
  whole menu of the company's accountant, role `accountant`: they reach only those pages, under
  `/x/books`, and the Console without the extension tells them the Books are in Console 2) and
  `HomeBanner` (on the dashboard). `src/extension/index.tsx` is the Console's side: `useExtension()`
  and the places the pages show.
- Console 1 build: no extension. Console 2 build: `CONSOLE_EXTENSION=owner/console`,
  `CONSOLE_EXTENSION_API=http://127.0.0.1:3501`, `NEXT_DIST_DIR=.next-console2`.
- Owner-only pages and components move out of this repository into the extension.

## 4. Database changes (migrations 0049+)

- **Company owner:** `public.owners(user_id)` (one row: a unique index on `(true)`) and
  `public.is_owner(uid default auth.uid())`. Set with `npm run prod -- owner <phone>` (SQL as the
  database owner; it replaces the owner recorded before); Console 1 cannot change it. Global role
  changes (`staff_set_role`, adding or removing people with global roles) move to the extension;
  shop-level team functions stay, for shops (retailers) only. Shop and location links
  (`store_members`) change only through these functions: no app role writes them directly.
- **Functions:** nobody runs a function through PUBLIC (0050); each role runs only what is granted
  to it, so `ai_service` keeps only its own read functions.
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
  With `p_only`, figures that belong to no order (low stock, customers, write-offs, expiring batches,
  out-of-stock items people looked for, overdue purchase orders) are left out.
- **Event pieces** (stage E): a customer-ordering switch that only the owner bypasses, and
  `app_status` for the "please update" screen (the event code itself was removed in 0132).
- **Stock rules (migration 0052, owner's decisions, Nov 2026):**
  - *Influx IDs.* Every intake and opening line gets `stock_movements.influx_id`,
    `IN-<store code>-<YYMM>-<n>` (four digits, more after 9999), from `core.influx_series(store_id,
    period YYMM India time, next_value)` through `core.next_influx_id(store, at)` (skips an ID
    already taken). A `BEFORE INSERT` trigger sets it (a line that brings one keeps it; other kinds
    never have one: constraint `stock_movements_influx_check`). `core.backfill_influx_ids()`
    numbers lines without one in date order (the migration's backfill). The ID is stored only on the
    stock line: each intake or opening line has its own batch (`stock_batches.source_movement_id`,
    unique; the item's "no batch" pool is the active batch without code, expiry or source), sale
    lines reach it through `batch_allocations` ("taken from IN-…"), purchase-order receipts through
    the `movement_id` on each receipt line (`admin_purchase_receipts`). `batch_allocations.movement_id`
    now references `stock_movements` (allocations whose line was gone are removed).
  - *Kinds.* `failed_return` (in), `delivery_lost` (out), `missing_return` (in), all three with the
    order number as `reference`; `stock_lost` (out) and `stock_found` (in) with the ticket number.
    Each goes one way (`stock_movements_direction_check`). Lines written from a ticket carry
    `stock_movements.ticket_id`. Returns of every kind go back to the batches the order took from.
  - *Tickets no longer change orders.* `support_propose_order_edit`, `support_withdraw_order_edit`
    and `admin_decide_order_edit` are dropped; `support_order_edits` and `order_customer_copies` stay
    for reading (old customers' orders keep showing as placed). `record_ticket_change` is no longer
    called (Console 2 has no ticket edits either); it stays only so old installs keep working.
  - *Requests from a ticket* (`support_approvals.kind`: `refund`, `failed_delivery`, `missing_items`,
    `stock_left`; `details` jsonb, with `movement_ids` once made). `support_request_failed_delivery`,
    `support_request_missing_items`, `support_request_stock_left` file them; an admin decides with
    `support_decide_approval` (never the person who asked; an admin's own request is made at once).
    Making one goes through the same functions people use: `cancel_order` (refunds: wallet at once,
    online through `queue_refund`), `pay_support_refund` (its limits), `apply_stock_change`.
    `failed_deliveries(order_id, ticket, approval, store, rider, reason, goods, order_total,
    refund_online, refund_wallet, requested_by, approved_by, failed_at)` keeps the mark (support and
    the location's staff read it).
  - *Failed delivery and stock.* Goods that already left stock (a sale line): back in stock writes
    `failed_return`, lost turns the sale line into `delivery_lost`. Goods only held for the order:
    the hold ends; lost writes `delivery_lost`. Missing items write `missing_return` up to what the
    order took out.
  - *Reports.* `report_failed_deliveries_core(p_from, p_to, p_store_id, p_exclude, p_only)` /
    `admin_failed_deliveries`; the dashboard core adds `failed_today`, `failed_value_today`; the
    margin core adds per store `failed_orders`, `served_no_income`. Registers:
    `report_stock_inward_core`, `report_stock_outward_core` (rows `public.stock_register_line`) and
    `report_stock_net_core` (rows `public.stock_net_line`), each `(p_from, p_to, p_store_id,
    p_product_id, p_exclude_orders uuid[], p_adjust jsonb)` over `report_stock_lines_core`;
    `p_exclude_orders` hides every line naming those orders, `p_adjust` `[{movement_id, quantity}]`
    takes quantities off lines (0 hides one); the net register's `held` follows the same lists and
    `matches` compares the recorded lines with the stock held. Public wrappers
    `stock_inward_register`, `stock_outward_register`, `stock_net_register(p_from, p_to, p_store_id,
    p_product_id)` (support and admins; a shop's people for their shop). Cores revoked from every app
    role. The Console extension may serve `failedDeliveries`, `inward`, `outward` and `net` through
    `useStatsSource`.
  - *Usage* (0080): `report_usage_core(p_from, p_to, p_store_id, p_channel, p_exclude, p_only)`
    (Reports > Usage: the funnel by visit and returning customers by week; public wrapper
    `admin_usage_report`, admins). A visit follows its orders (its `order_placed` events): left out
    when one of them is excluded, and with `p_only` only visits with an order in the list count;
    returning customers use the orders through `report_order_passes`. Served as `usage`.
  - *Changing a past line* (`core.stock_line_set_quantity(p_movement_id, p_quantity)`, the database
    owner only): sets a line's quantity (same direction; 0 removes it) and carries it through: the
    `quantity_after` of that line and every later line for the item at the location, the batches
    (an intake or opening line's own batch grows or shrinks; out lines give back to or take from
    batches) and `inventory.quantity` (without a new line: `ration.stock_restate`). Refuses
    `STOCK_WOULD_GO_NEGATIVE`, `BATCH_USED` (units gone out since), `BATCH_SHORT`. Purchase orders,
    bills, orders and reservations are left to the caller.
  - *Inserting a past line* (`core.stock_line_insert_at(p_store_id, p_product_id, p_kind, p_quantity,
    p_at, p_reference, p_note, p_actor, p_unit_cost, p_batches, p_batch_code, p_expiry, p_ticket_id,
    p_influx_id)`, the database owner only; e.g. restoring a voided delivered order's sale at its
    time): the line's balance from the lines before it, every later `quantity_after`, the stock held
    (no extra line) and its batches follow. An intake or opening line starts its own batch received
    at `p_at` with an Influx ID for that month; an outgoing line takes first to expire from the
    batches there at `p_at`, or the batches named in `p_batches` `[{batch_id, quantity}]`. Same
    refusals (`STOCK_WOULD_GO_NEGATIVE` then or later, `BATCH_SHORT`, `BAD_REQUEST`).

## 5. Event and apps (stage E, built)

- **Event code (migration 0051): removed in 0132** (decided 28 Nov 2026). Its tables
  (`event_codes`, `event_signups`), functions (`event_sign_up`, `event_sign_up_state`), trigger and
  the runner's `event-code` command are gone. Anonymous sign-in is off (`[auth]
  enable_anonymous_sign_ins = false`, in `supabase/config.toml` and the runner's generated config) and
  a `BEFORE INSERT` trigger on `auth.users` refuses any anonymous sign-up (`ANONYMOUS_SIGN_UP_CLOSED`)
  should the setting be switched on by hand. A phone number confirmed later
  (`profile_phone_confirmed`) and the ordering switch stay.
- **Exclusion lists for real-stats views:** the dashboard and report functions get internal cores
  `report_*_core(..., p_exclude uuid[], p_only uuid[])` (not executable by `authenticated`); the public
  functions call them with nulls. Only services with database access (the extension) pass lists.
  With `p_only`, figures that belong to no order (low stock, customers, write-offs, expiring batches,
  out-of-stock items people looked for, overdue purchase orders) are left out.
- **Event pieces** (stage E): a customer-ordering switch that only the owner bypasses, and
  `app_status` for the "please update" screen (the event code itself was removed in 0132).
- **Stock rules (migration 0052, owner's decisions, Nov 2026):**
  - *Influx IDs.* Every intake and opening line gets `stock_movements.influx_id`,
    `IN-<store code>-<YYMM>-<n>` (four digits, more after 9999), from `core.influx_series(store_id,
    period YYMM India time, next_value)` through `core.next_influx_id(store, at)` (skips an ID
    already taken). A `BEFORE INSERT` trigger sets it (a line that brings one keeps it; other kinds
    never have one: constraint `stock_movements_influx_check`). `core.backfill_influx_ids()`
    numbers lines without one in date order (the migration's backfill). The ID is stored only on the
    stock line: each intake or opening line has its own batch (`stock_batches.source_movement_id`,
    unique; the item's "no batch" pool is the active batch without code, expiry or source), sale
    lines reach it through `batch_allocations` ("taken from IN-…"), purchase-order receipts through
    the `movement_id` on each receipt line (`admin_purchase_receipts`). `batch_allocations.movement_id`
    now references `stock_movements` (allocations whose line was gone are removed).
  - *Kinds.* `failed_return` (in), `delivery_lost` (out), `missing_return` (in), all three with the
    order number as `reference`; `stock_lost` (out) and `stock_found` (in) with the ticket number.
    Each goes one way (`stock_movements_direction_check`). Lines written from a ticket carry
    `stock_movements.ticket_id`. Returns of every kind go back to the batches the order took from.
  - *Tickets no longer change orders.* `support_propose_order_edit`, `support_withdraw_order_edit`
    and `admin_decide_order_edit` are dropped; `support_order_edits` and `order_customer_copies` stay
    for reading (old customers' orders keep showing as placed). `record_ticket_change` is no longer
    called (Console 2 has no ticket edits either); it stays only so old installs keep working.
  - *Requests from a ticket* (`support_approvals.kind`: `refund`, `failed_delivery`, `missing_items`,
    `stock_left`; `details` jsonb, with `movement_ids` once made). `support_request_failed_delivery`,
    `support_request_missing_items`, `support_request_stock_left` file them; an admin decides with
    `support_decide_approval` (never the person who asked; an admin's own request is made at once).
    Making one goes through the same functions people use: `cancel_order` (refunds: wallet at once,
    online through `queue_refund`), `pay_support_refund` (its limits), `apply_stock_change`.
    `failed_deliveries(order_id, ticket, approval, store, rider, reason, goods, order_total,
    refund_online, refund_wallet, requested_by, approved_by, failed_at)` keeps the mark (support and
    the location's staff read it).
  - *Failed delivery and stock.* Goods that already left stock (a sale line): back in stock writes
    `failed_return`, lost turns the sale line into `delivery_lost`. Goods only held for the order:
    the hold ends; lost writes `delivery_lost`. Missing items write `missing_return` up to what the
    order took out.
  - *Reports.* `report_failed_deliveries_core(p_from, p_to, p_store_id, p_exclude, p_only)` /
    `admin_failed_deliveries`; the dashboard core adds `failed_today`, `failed_value_today`; the
    margin core adds per store `failed_orders`, `served_no_income`. Registers:
    `report_stock_inward_core`, `report_stock_outward_core` (rows `public.stock_register_line`) and
    `report_stock_net_core` (rows `public.stock_net_line`), each `(p_from, p_to, p_store_id,
    p_product_id, p_exclude_orders uuid[], p_adjust jsonb)` over `report_stock_lines_core`;
    `p_exclude_orders` hides every line naming those orders, `p_adjust` `[{movement_id, quantity}]`
    takes quantities off lines (0 hides one); the net register's `held` follows the same lists and
    `matches` compares the recorded lines with the stock held. Public wrappers
    `stock_inward_register`, `stock_outward_register`, `stock_net_register(p_from, p_to, p_store_id,
    p_product_id)` (support and admins; a shop's people for their shop). Cores revoked from every app
    role. The Console extension may serve `failedDeliveries`, `inward`, `outward` and `net` through
    `useStatsSource`.
  - *Usage* (0080): `report_usage_core(p_from, p_to, p_store_id, p_channel, p_exclude, p_only)`
    (Reports > Usage: the funnel by visit and returning customers by week; public wrapper
    `admin_usage_report`, admins). A visit follows its orders (its `order_placed` events): left out
    when one of them is excluded, and with `p_only` only visits with an order in the list count;
    returning customers use the orders through `report_order_passes`. Served as `usage`.
  - *Changing a past line* (`core.stock_line_set_quantity(p_movement_id, p_quantity)`, the database
    owner only): sets a line's quantity (same direction; 0 removes it) and carries it through: the
    `quantity_after` of that line and every later line for the item at the location, the batches
    (an intake or opening line's own batch grows or shrinks; out lines give back to or take from
    batches) and `inventory.quantity` (without a new line: `ration.stock_restate`). Refuses
    `STOCK_WOULD_GO_NEGATIVE`, `BATCH_USED` (units gone out since), `BATCH_SHORT`. Purchase orders,
    bills, orders and reservations are left to the caller.
  - *Inserting a past line* (`core.stock_line_insert_at(p_store_id, p_product_id, p_kind, p_quantity,
    p_at, p_reference, p_note, p_actor, p_unit_cost, p_batches, p_batch_code, p_expiry, p_ticket_id,
    p_influx_id)`, the database owner only; e.g. restoring a voided delivered order's sale at its
    time): the line's balance from the lines before it, every later `quantity_after`, the stock held
    (no extra line) and its batches follow. An intake or opening line starts its own batch received
    at `p_at` with an Influx ID for that month; an outgoing line takes first to expire from the
    batches there at `p_at`, or the batches named in `p_batches` `[{batch_id, quantity}]`. Same
    refusals (`STOCK_WOULD_GO_NEGATIVE` then or later, `BATCH_SHORT`, `BAD_REQUEST`).

## 5. Event and apps (stage E, built)

- **Event code (migration 0051): removed in 0132** (decided 28 Nov 2026): the tables, functions,
  trigger and the PC's `event-code` command are gone; anonymous sign-in is off and refused in the
  database too (`ANONYMOUS_SIGN_UP_CLOSED`). Everyone logs in with a phone number.
- **Phone later:** `updateUser({ phone })` + `verifyOtp({ type: "phone_change" })` keep the account;
  an `AFTER UPDATE OF phone, phone_confirmed_at` trigger on `auth.users` copies the confirmed phone
  into `profiles.phone`. Website and app: "Add your phone number" in the account / profile screen
  for accounts without one.
- **Ordering switch:** `public.ordering_settings(customer_ordering_open)`, one row, open by default.
  `ordering_settings_get()` for anyone; `ordering_settings_set(open)` for the owner only (with
  `updated_at` and `updated_by`, as the Console's settings). While closed,
  `find_serving_location` (and with it `find_serving_store`, `serving_store`, `serving_locations`)
  and `b2b_retailers` report `is_open = false` to everyone but the owner (`ordering_open()`); the
  stores stay in the lists, so people browse everything (a B2B shop shown as Offline can still be
  opened). `place_order`, `b2b_place_order` and `create_photo_request` refuse with
  `ORDERING_PAUSED` unless the customer is the owner; the apps say "Ordering is not open yet". The
  `stores` table itself keeps the real flag (Console 1 shows it). Console 1 > Settings has an
  owner-only card (shown when `is_owner()`) with the switch and the app versions.
- **Please update:** `public.app_status(app, min_version, latest_version, update_url, message,
  updated_at)` for `customer` and `delivery`, readable by anon and authenticated, changed only with
  `app_status_set(...)` (owner only; versions are numbers with dots, minimum not above latest, an
  https link required once a version is set). Both apps read it before login (the splash screen
  waits up to 4 seconds) and whenever they return to the foreground: below `min_version` a "Please
  update" screen they cannot leave, with a button to `update_url`; below `latest_version` a notice
  that can be closed. The app version is `expo-constants`' `version` (app.json).
- **Production apps:** the base app ids are the production ids. `eas.json` keeps only `production`
  (store build, autoIncrement, channel production) and `production-apk` (signed APK, internal
  distribution, channel production), both with `"environment": "production"`. Production's
  `app-keys` (which stores the environment's values in Expo itself, `eas env:set`, from the system's own
  files) and the GitHub workflow "Android apps" build `production-apk` for publish-app. The workflow
  "App update" sends over-the-air updates (EAS Update) per channel, packed on Linux (Expo's packing
  crashes in hermesc on the Windows PC): `test` with environment `preview` and the test build profile's
  settings (`scripts/app-update.mjs`, the test system's `app-update`), `production` with environment
  `production` only.
  `app.config.js` takes optional `APP_ID_SUFFIX` (added to the Android package, the iOS bundle id
  and the link scheme) and `APP_NAME_SUFFIX` (added to the name), so another system can build its
  own variant with its own profile.

## 6. Order of work

A. Runner, production system, switch, scheduled tasks; the test system's tooling moves to its part.
B. Owner split (0049), the Console extension hook, Console 2 and the Test Console with the extension.
C. Push system and push #0 (in the test system's part).
D. Attach and detach for both parts.
E. Event pieces and production apps.
