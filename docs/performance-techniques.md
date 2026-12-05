# RationMart: the 1170 speed techniques, checked against our code

Checked on 4 Dec 2026 against the main code (`/home/user/sunproj`: migrations up to 0159, edge functions,
`scripts/system/stack.mjs`, `infra/production`, `.github/workflows/ci.yml`), the load test
(`/home/user/ration-test/loadtest`), `docs/next-level-review.md` and `docs/TODO.md`. Nothing was changed.

How to read the status:
- **Done**: the code does it (evidence given).
- **Done by the platform (default)**: Postgres, Supabase, Next.js, Expo or Cloudflare do it by themselves; we did not
  switch it off, and the reason is given.
- **Partly**: some of it is done; what is missing is said.
- **Planned**: a review point or TODO item covers it. Points 18 to 27 are decided; points 28 to 71 are on the review
  list but not decided yet, so "Planned (point N)" for those means "on the list to decide".
- **Not done but worth it**: with when (now, or the size or signal to wait for).
- **Not needed for us**: with the reason in a few words.
- **Do at the move**: a setting or check for the Hostinger server (see "Checklist for the move").
- **Unconfirmed**: could not be checked from the code.

Judged for production after its planned move to the Hostinger cloud server (KVM 8: 8 vCPU, 32 GB, NVMe, Mumbai,
Ubuntu 24.04; the same Docker Supabase stack under systemd, Cloudflare tunnel, Tailscale, nightly backups; the
laptop keeps the test system: `infra/production/README.md`, "Moving production to the cloud server", and
`infra/production/linux/server-setup.sh`). Rows the move changes say so.

Two checks are in this file. **Part 1** (techniques 1 to 340) came first. **Part 2** (techniques 341 to 1170,
the owner's second catalogue, with the 40 performance dimensions and the 20 principles) was checked the same day
the same way, by five helpers and then checked again by me; it starts at "Part 2" below. The new ideas from Part 2
are review points 99 to 126 in `docs/next-level-review.md`, and the move checklist at the end now has items 15 to 30.

## Count per status

| Status | 1-120 | 121-340 | 341-540 | 541-740 | 741-1000 | 1001-1100 | 1101-1170 | All 1170 |
|---|---|---|---|---|---|---|---|---|
| Done | 46 | 55 | 33 | 65 | 48 | 56 | 35 | 338 |
| Done by the platform (default) | 14 | 26 | 34 | 16 | 18 | 0 | 3 | 111 |
| Partly | 24 | 24 | 14 | 22 | 21 | 17 | 18 | 140 |
| Planned | 7 | 4 | 9 | 2 | 7 | 4 | 2 | 35 |
| Not done but worth it | 3 | 6 | 2 | 3 | 5 | 0 | 1 | 20 |
| Do at the move | 1 | 5 | 9 | 0 | 1 | 0 | 0 | 16 |
| Not needed for us | 25 | 99 | 99 | 92 | 160 | 23 | 11 | 509 |
| Unconfirmed | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| **Total** | **120** | **220** | **200** | **200** | **260** | **100** | **70** | **1170** |

Counted by the first status in each row. Judged for the Hostinger server: #101 (NVMe) moved from Unconfirmed to
"Do at the move"; #28, #102 and #103 are "Partly" with a step at the move. In 1-120, 12 more rows have a planned
part next to their main status (#1, 45, 47, 73, 84, 94, 95, 96, 100, 110, 113, 119). In 121-340, 31 rows repeat
an earlier technique ("same as #N") and are not new gaps; of the 6 "Not done but worth it" there, 2 are repeats
(#222 fillfactor, #308 thumbnails) and 4 are new (#206, #224, #309, #332).

Gaps that no plan covers yet: the store's Home package is probably not kept at Cloudflare (#14); calls to the
payment gateway, SMS and push have no time limit (#98); every order using a coupon locks the coupon's row (#180,
#328); the daily clean-up job runs at 08:47 India time (#291).

In 341-1170 (830 techniques), 116 rows repeat an earlier technique ("Same as #N") and take its status. Most of
the 385 "Not needed for us" rows there are about compilers, kernels, big clusters, Kafka-style brokers, GraphQL,
several regions, gaming or the JVM: one short reason each. The 20 principles at the end of the catalogue are all
already our way of working (measure first, fix the slowest step, keep money and stock live); none is a new task.

## 1. Database basics

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1 | Connection pooling | Done (the API's pool); Planned for the rest (point 27) | PostgREST shares a few database lines among all requests (review point 27 text); `[db.pooler] enabled = false` in `scripts/system/stack.mjs` | The app, website and Console already share connections; timed jobs, live updates and server functions get the shared pooler when it switches on at 70% (point 27). |
| 2 | Indexing | Done | About 244 `create index` lines across `supabase/migrations`; 0087 "indexes for lakhs of orders" | The tables people search and filter on have indexes. |
| 3 | Composite indexing | Done | About 113 indexes on two or more columns, e.g. `stock_movements_item_time_idx (store_id, product_id, created_at, id)` in 0128 | Questions like "this store, this item, this week" read one index instead of the whole table. |
| 4 | Partial indexing | Done | About 85 indexes with `where`, e.g. `orders_delivered_at_idx ... where status = 'delivered'` (0061) | Indexes only cover the rows that matter, so they stay small and fast. |
| 5 | Covering indexes | Done (where measured) | `stock_movements_item_time_idx ... include (quantity, quantity_after)` (0128) | The stock registers add up history from the index alone; used where a slow report proved the need. |
| 6 | Query optimisation | Done | 0061 (margin and registers from 11-13 s to seconds), 0128 (registers on 3.2 million stock lines), weekly slow-question list (0152) | Slow Console reports were rewritten and are now watched weekly. |
| 7 | Table partitioning | Not done but worth it (later) | No `partition by` on any table; history kept in single tables (`stock_movements`, `analytics_events`, `speed_samples`) | Not needed today (3.2 million stock lines run fine); worth it when a history table passes about 20 to 50 million rows or the nightly clean-up gets slow. |
| 8 | Database sharding | Not needed for us | Point 31 (skip) | One database is enough for one city; the review already chose to skip this. |
| 9 | Read replicas | Planned (point 29) | Review point 29 "Heavy reports from a copy (needs the second server)" | Heavy reports would read a copy so they never slow down orders; needs the second server first. |
| 10 | Materialized views | Partly (done as prepared tables) | No materialized views; prepared tables instead: `home_store_packages` (0148), nightly stock levels (0087), discover tables (0118); report totals are point 23 ("must watch upgrade later") | We prepare answers in our own tables, which do the same job with more control; report totals wait for the 2-second signal on the speed page. |

## 2. Caching

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 11 | In-memory caching | Done | `delivery-eta/eta.ts` keeps road answers 30 s in memory; React Query in the apps (`mobile/src/lib/query.ts`: 60 s fresh, 10 min kept); Next.js keeps product and category pages 60 s (`revalidate = 60`) | Repeated questions are answered from memory instead of the database or the road map. |
| 12 | Distributed caching (e.g. Redis) | Not needed for us | One server; prepared packages live in Postgres; Cloudflare is the shared outer cache | A separate cache server would add a part to break without a gain at our size. |
| 13 | Browser caching | Done | Photos: browser keeps 1 day (Cloudflare rule 4, done 10 Nov 2026); `/_next/static` files kept by default; ETag and "nothing changed" (304) answers on the Home package and catalogue pages (0148, 0152) | Phones and browsers do not download the same photo or file twice. |
| 14 | CDN caching | Partly | Done: photos (rule 4) and website files. Waiting: catalogue pages (owner's Cloudflare step 7, point 22). Gap found: the step 7 rule matches only `/product/` and `/category/`, so the website's `/home-package/` answer (marked `s-maxage=20`) is probably not kept by Cloudflare, and the app asks for its Home package straight from the database (`home_store` RPC, a POST), which Cloudflare cannot keep | Photos already come from Cloudflare; the store's Home, the busiest answer in a rush, still comes from our PC every time. See "Worth adding" 2. |
| 15 | API response caching | Done | Store Home package prepared once per store (0148); payment options `private, max-age=60` (`payment-options/index.ts`); product and category pages 60 s in Next.js | The same answer is built once and served many times; prices and stock in the cart stay live. |
| 16 | Database query caching | Not needed for us | Postgres has no result cache by design; it keeps hot data in memory by itself; we prepare packages instead (0148) | Prepared packages already give us the benefit, without stale-result risks. |
| 17 | Multi-level caching | Done | Phone (Home kept 24 h, point 20) → Cloudflare (photos, pages) → Next.js (60 s) → prepared package in the database (0148) | Each layer catches what the one above missed, so few requests reach the database. |
| 18 | Cache warming | Done | `cloudflare-purge` fetches purged pages again so the next visitor gets a fresh copy (`warmPages`); the minute job rebuilds marked Home packages before anyone asks (`ration-home-packages`); CI warms every server function before browser tests | Fresh copies are ready before customers ask for them. |
| 19 | Stale-while-revalidate | Done | Catalogue pages `s-maxage=300, stale-while-revalidate=60` (`apps/web/src/lib/described.ts`); Home package `s-maxage=20, stale-while-revalidate=10` (`packages/api/src/home.ts`); the app shows its saved Home and refreshes at once | Customers see something at once while the new copy is fetched; never for price or stock. |
| 20 | Cache stampede prevention | Done | `pg_try_advisory_xact_lock('home_store:' ...)` in 0148: one rebuild per store at a time; a change only marks the package, rebuilt at most once a minute; "one rebuild at a time" for pages (point 22) | When a festival sale changes many prices, the server rebuilds each Home once, not once per customer. |

## 3. Servers and capacity

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 21 | Clustering | Not needed for us (now) | Website and Console run as one `next start` each (`scripts/system/apps.mjs`); load test: CPU 29% at 800 people, memory was the limit (TODO, 10 Nov 2026) | More processes would use more memory, which runs out first; still true on the 8-vCPU Hostinger server. Revisit only if CPU passes 60% at peak there. |
| 22 | Horizontal scaling | Not needed for us | One server (point 31); a second server is planned only as a standby (point 52) | One machine serves our expected load; adding machines adds cost and failure points. |
| 23 | Vertical scaling | Planned (the move to Hostinger) | `infra/production/README.md` "Moving production to the cloud server": Hostinger KVM 8 (8 vCPU, 32 GB, NVMe) or KVM 4, Mumbai, Ubuntu 24.04; TODO M signals (300 people at once regularly, 3,000 orders a day, CPU over 60% at peak) | The move is the step up. Choose KVM 8: memory was the limit at 800 people, and KVM 4 has no more memory than the PC. |
| 24 | Auto-scaling | Not needed for us | One server; the only automatic switch is the pooler at 70% (point 27) | Nothing to add or remove automatically with one machine. |
| 25 | Load balancing | Not needed for us | One server; Cloudflare's tunnel carries all traffic (`infra/production/README.md`); zero-downtime updates are point 43 | Nothing to balance between until a second server exists. |
| 26 | Geographic distribution | Not needed for us | One city; point 31 skips several regions | Customers and the server are in the same city. |
| 27 | Edge computing | Planned (TODO "M. Production": website on Cloudflare itself, after the cloud move) | TODO M "Website and console hosting on Cloudflare itself (needs an adapter such as OpenNext)"; today only caching happens at Cloudflare | Running code at Cloudflare comes after the move; edge caching already works. |
| 28 | Container resource tuning | Partly; Do at the move | Done: unused Supabase parts off (Studio, mail catcher, analytics in `stack.mjs`), Docker log size limits and swap with `vm.swappiness = 10` (`linux/server-setup.sh`). The Windows memory cap (`.wslconfig`, TODO A1) does not apply on the Linux server, where Docker has no cap at all; no container has its own memory limit | On the server, give the less important containers (map tiles, road map, vision) a memory ceiling so the database always has room (move checklist). |
| 29 | Workload isolation | Partly | Done: AI runs on the owner's laptop over Tailscale (`infra/production/laptop-ai.ps1`, 0115); AI and analytics database roles with their own time limits (0091); Console 1 on Tailscale only; after the move the test system stays on the laptop, so the server runs production only. Planned: lanes per service (point 27), heavy reports from a copy (point 29) | Heavy or risky work is kept away from the order path; the move adds a clean split between production and testing. |
| 30 | Pre-provisioned capacity (cold starts) | Done | Edge functions keep warm workers (`policy = "per_worker"` in `stack.mjs`); the app warms the payment browser (`WebBrowser.warmUpAsync`, 0156) | Server functions do not start from cold for each request, so checkout does not wait for a start-up. |

## 4. Processing

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 31 | Asynchronous processing | Done | Rider picked just after the order (0156, `assign-riders`); timings recorded after the answer goes out (`_shared/timing.ts`); notifications and refunds sent by the database through `pg_net` (0008, 0011) | The customer gets "Order placed" without waiting for the rider pick, pushes or logging. |
| 32 | Multithreading | Done by the platform (default) | Postgres, Deno and Node handle many requests at once by themselves | Nothing to build. |
| 33 | Multiprocessing | Done by the platform (default) | Postgres runs a process per connection; each part (database, API, functions, website) is its own process | Nothing to build. |
| 34 | Parallel processing | Done | `Promise.all` in about 41 places (functions, apps, shared code); Postgres runs big queries in parallel by default | Independent lookups run at the same time instead of one after another. |
| 35 | Non-blocking I/O | Done by the platform (default) | Deno (functions), Node (website), React Native all wait for the network without blocking | Nothing to build. |
| 36 | Worker pools | Done | `payments-worker` claims refunds in batches (`claim_due_refunds`, 0011, 0065); pg_cron runs about 20 timed jobs; edge functions' worker pool | Background work is shared out to workers that pick up the next job. |
| 37 | Algorithm optimisation | Done | Report rewrites 0061 and 0128; the 2-day route planner (`plan-two-day/planner.ts`) | Known slow reports were redesigned instead of given more hardware. |
| 38 | Data structure optimisation | Done | Search index (`tsvector` GIN) and spelling-tolerant index (`gin_trgm_ops`) in 0001; map index (GiST) for stores; covering index 0128 | Search and "nearest store" use the right index shape. |
| 39 | Memory allocation optimisation | Not needed for us | Managed languages (TypeScript, SQL); database memory per sort set to 8 MB (`DB_SETTINGS`) | Nothing hand-managed to tune. |
| 40 | Object pooling | Done by the platform (default) | Database connection pool (PostgREST); FlashList reuses list rows; `expo-image` `recyclingKey` | The platforms reuse the expensive objects for us. |

## 5. The API

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 41 | API batching | Done (main screens); one part kept for later | Home: 2 packages instead of 14 calls in the app and 6 on the website (0148); local names asked for a whole list at once (`useLocalNames`); "fewer trips inside Place order" is point 26 B (measure first) | Screens make a few big calls instead of many small ones. |
| 42 | Pagination | Done | Category pages load 40 at a time as you scroll (`useInfiniteQuery`, mobile and web); API returns at most 1,000 rows (`max_rows = 1000`) | Long shelves never load all at once. |
| 43 | Cursor-based pagination | Partly | Settings log pages by last id (`beforeId`, `apps/admin/src/app/settings/log/page.tsx`); category pages use offsets (`nextOffset`) | Fine at today's size; worth switching long Console lists when they reach lakhs of rows (see "Worth adding" 9). |
| 44 | Field projection | Done | About 51 explicit column lists against 11 `select("*")` in `packages/api/src`; most calls are prepared functions (about 198 `.rpc(`) that return only what the screen needs | Phones download only the fields they show. |
| 45 | Response compression | Partly; Planned (point 25, owner's step 9) | Cloudflare compresses by default and Next.js gzips; Brotli switch is the owner's Cloudflare step 9 (TODO "Cloudflare: the four settings") | Text answers are already smaller; Brotli makes them a bit smaller again on 4G. |
| 46 | Binary serialization | Not needed for us | JSON answers are small | The gain would be tiny and debugging harder. |
| 47 | Request coalescing | Partly; Planned (point 27, owner's idea) | Same-route ETA answers shared (`delivery-eta/eta.ts`); one Home build per store (0148). "Merge repeated searches" is TODO P3, measure first | The busiest repeated questions are already answered once; searches wait for the measurement. |
| 48 | API aggregation | Done | The store package and the customer package (0148, Business Home 0154) | One answer holds a whole screen. |
| 49 | Persistent HTTP connections | Done by the platform (default) | Cloudflare tunnel keeps long-lived connections to Cloudflare; Node, Deno and Android keep connections open by default | Nothing to build. |
| 50 | Response streaming | Not needed for us | Answers are small; Next.js streams pages by default where `Suspense` is used | Nothing worth building. |

## 6. Network

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 51 | CDN | Done | Cloudflare in front through the tunnel (`npm run prod -- cloudflare-setup`); photo cache rule done 10 Nov 2026 (TODO A5) | Photos and website files come from Cloudflare near the customer. |
| 52 | DNS optimisation | Done by the platform (default) | `rationmart.in` DNS on Cloudflare (README "Or: the company domain through Cloudflare"; TODO "Done since 30 Oct") | Cloudflare answers address lookups fast. |
| 53 | DNS prefetching | Not done but worth it (now, tiny) | No `preconnect` or `dns-prefetch` in `apps/web/src`; the website calls `api.rationmart.in`, a second address | One line lets the browser open the API connection while the page loads; helps target 7 (first page on 4G). |
| 54 | HTTP/2 multiplexing | Done by the platform (default) | Cloudflare serves HTTP/2 to browsers by default | Nothing to build. |
| 55 | HTTP/3 and QUIC | Planned (point 25, owner's step 10) | `infra/production/README.md` step 10; TODO "Cloudflare: the four settings" still open | One switch; helps phones on patchy 4G. |
| 56 | TLS session resumption | Done by the platform (default) | Secure connections end at Cloudflare, which resumes them by default | Nothing to build. |
| 57 | Network route optimisation | Not needed for us | Customers and server in the same city; Cloudflare's paid smart routing would add little | Not worth paying for. |
| 58 | Anycast routing | Done by the platform (default) | Cloudflare's network is anycast | Nothing to build. |
| 59 | TCP tuning | Not needed for us; one related setting at the move (#155) | Cloudflare holds the customers' connections; the server only makes outgoing tunnel connections. The tunnel prefers QUIC (UDP), whose buffers Linux keeps small by default; `server-setup.sh` sets only `vm.swappiness` | Nothing to tune for TCP; raise the UDP buffer limits for the tunnel at the move (#155, move checklist). |
| 60 | Connection pre-establishment | Done | The tunnel stays connected; the cart fetches payment options early, the website loads the payment script early, the app warms the payment browser (0156, point 26 C) | The payment page opens fast because its connections are ready. |

## 7. Screens (apps and website)

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 61 | Lazy loading | Done | Photos `loading="lazy"` below the first screen (`apps/web/src/components/catalog/ProductCard.tsx`); maps loaded only when shown (`next/dynamic`) | Only what is on screen is downloaded first. |
| 62 | Eager loading | Done | First photos `loading="eager"` with `preload` (`ProductCard.tsx`, `Gallery.tsx`) | The photos at the top show at once. |
| 63 | Prefetching | Done | `router.prefetch("/checkout")` and payment options fetched in advance (`apps/web/src/lib/checkoutReady.ts`, 0156) | The next screen is ready before the tap. |
| 64 | Preloading | Done | Top photos preloaded; payment script loaded early (0156) | Important files start downloading first. |
| 65 | Code splitting | Done | Next.js splits per page by default; maps and pickers split out with `next/dynamic` | The first page downloads only its own code. |
| 66 | Tree shaking | Done by the platform (default) | Next.js production builds remove unused code | Nothing to build for the website; app code arrives once with the app or its update. |
| 67 | Minification | Done by the platform (default) | Next.js and Expo release builds minify | Nothing to build. |
| 68 | Virtualised rendering (lists) | Partly | FlashList on category and search screens (`apps/mobile/src/app/category/[slug].tsx`, `search.tsx`); FlatList on others; website lists not virtualised | Long app lists stay smooth; the website's long category pages draw every loaded card. |
| 69 | Image optimisation (WebP/AVIF, sizes) | Partly | Website: AVIF and WebP, sized per screen (`images.formats` in `apps/web/next.config.ts`). App: shows the original photo file at any size (`apps/mobile/src/components/catalog/ProductImage.tsx`, no resizing) | Phones download full photos for small tiles; see "Worth adding" 3. |
| 70 | Optimistic UI updates | Done | Add to cart changes the phone's cart at once and is timed (`apps/mobile/src/stores/cart.ts`, target 5 "instant"); the server checks everything at checkout | Taps feel instant; the order itself is always checked live. |

## 8. Architecture

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 71 | Event-driven architecture | Done | Database triggers call functions through `pg_net` (order pushes 0008, refunds 0011); triggers mark Home packages and page purges (0148, 0152); Cashfree webhooks | Things happen because something changed, not because someone polled. |
| 72 | Message queues | Done (inside the database) | Queue tables claimed with `for update skip locked`: refunds (0011, 0065), page purges (0152), riders waiting (0156); 29 such claims in all | Jobs survive restarts and are never done twice; no Kafka needed (point 31). |
| 73 | Publish-subscribe | Done; Planned refinement (point 28) | Supabase Realtime on orders, rider positions, support messages, family cart (0001, 0017, 0122) | Live tracking and order updates reach phones without polling; point 28 moves rider positions to live broadcast. |
| 74 | CQRS | Partly | Read models separate from writes: Home packages (0148), report cores; heavy reports from a copy is point 29 | Busy read screens use prepared answers; full separation waits for the second server. |
| 75 | Data locality | Not needed for us | One server, one city | Data is already next to the code and the customers. |
| 76 | Consistent hashing | Not needed for us | One server, one cache | Only matters with many cache servers. |
| 77 | Selective eventual consistency | Done | Description pages may be up to 5 minutes old; price, stock, offers and delivery time always live (point 22, 0152) | Exactly the safe split: words and photos may lag, money and stock never. |
| 78 | Hedged requests | Not needed for us | One server; sending a payment twice would risk a double charge | Conflicts with accuracy for payments; no second server to hedge to. |
| 79 | Scatter-gather | Not needed for us | One database | Nothing to gather from. |
| 80 | Data affinity | Not needed for us | One server | Only matters with many servers. |

## 9. Database tuning

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 81 | Denormalisation | Done | Stock held per item (`inventory.reserved`), running balance on each stock line (`quantity_after`), Home packages, stored order totals | Screens read ready numbers instead of adding up history. |
| 82 | Prepared statements | Done by the platform (default) | PostgREST prepares statements by default; database functions keep their plans; 0128 forces fresh plans where a kept plan was wrong (`plan_cache_mode = force_custom_plan`) | Nothing to build; already tuned where it hurt. |
| 83 | Bulk inserts and updates | Done | Catalogue import in batches of 500 (`scripts/catalog/images-v1.mjs`); refunds claimed and updated in one statement (0011) | Big loads go in batches, not row by row. |
| 84 | N+1 query elimination | Partly; Planned (point 26 B) | Home and lists batched (0148, `useLocalNames`); Place order still makes about 14 trips one after another (TODO, point 26 B, measure first) | Screens are batched; checkout waits for the speed page to show whether it matters. |
| 85 | Transaction optimisation | Done | Rider pick moved out of the order (0156); "Start packing" no longer waits for the rider pick; timings logged after the answer | Orders hold locks for less time, so many orders at once wait less. |
| 86 | Vacuum tuning | Done by the platform (default) | Autovacuum is on by default in Postgres 17; no per-table settings in any migration | Fine today; busy tables (rider positions, stock, riders waiting) may want their own settings later (see "Worth adding" 6). |
| 87 | Planner statistics tuning | Partly | `random_page_cost = 1.1`, `effective_cache_size = 2GB` (`DB_SETTINGS` in `stack.mjs`); fresh plans per call in 0128; no extra statistics | The planner knows it runs on a fast disk; enough for now. |
| 88 | Lock contention reduction | Done | `skip locked` in 29 places; try-locks for rebuilds (0148); lock order fixed in the rider run (0158); per-slot locks (0089) | Workers and checkouts do not queue behind each other. |
| 89 | Precomputation | Done | Nightly analytics, stock levels and discover tables (0059, 0087, 0118); Home packages every minute (0148); customer's Home arrangement once a day | Heavy work is done at night or once, not on each tap. |
| 90 | Hot and cold data separation | Partly | Old rows deleted on a timer: usage events after 400 days (0035), speed samples after 120 days (0152), SMS checks after 2 days (0063); no archive tables | Fine now; big history tables are the later step (see 7). |

## 10. Staying up under load

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 91 | Rate limiting | Done | Cloudflare rule on login codes (done 10 Nov 2026); login service limits (`[auth.rate_limit]` in `stack.mjs`); SMS per number and per hour (0063); waitlist daily limits (0139) | Nobody can flood the login codes or the waitlist. |
| 92 | Request throttling | Done | Search waits 250 ms after typing (`apps/mobile/src/app/search.tsx`); rider position every 5 to 60 s (`apps/rider/src/lib/location.ts`); Home rebuilt at most once a minute | Phones send fewer, better-timed requests. |
| 93 | Circuit breakers | Partly | Road map not asked again for 15 s after it fails (`DOWN_TTL_MS`, `delivery-eta/eta.ts`); AI buttons hidden while the laptop does not answer (0115). None for the payment gateway, SMS or push | Slow helpers stop being asked; payments have a backup gateway but no automatic switch. |
| 94 | Bulkhead isolation | Partly; Planned (point 27) | AI on its own machine and database role (0091, 0115); lanes per service with reserved lines planned (point 27) | One busy part cannot use up all database lines once point 27 is built. |
| 95 | Backpressure | Done (riders); Planned (database, point 27) | Busy rule: a store pauses new 10-minute orders over its orders-per-rider limit and tells customers when to try again (0081; starts Off); point 27 pauses background work at 85% | When riders are full we say so honestly instead of breaking the 10-minute promise. |
| 96 | Load shedding | Partly; Planned (point 27) | Busy rule (0081) sheds new orders per store; background work pauses at 85% planned (point 27) | Orders, riders, payments and tracking keep going; non-urgent work waits. |
| 97 | Priority queuing | Planned (point 27) | Reserved lines for rider picking, order placing and the Console (point 27, TODO) | The important jobs always get a database line first. |
| 98 | Deadline propagation (timeouts) | Partly | Timeouts on road map (5 s), AI calls, Home package fetch (8 s), page purge (8 s); database roles' time limits (Supabase default; analytics role 10 min, 0091). No timeout on payment-gateway, SMS and push calls (`_shared/cashfree.ts`, `_shared/razorpay.ts`, `notify-order/index.ts`) | A stuck payment gateway could hold checkout open; see "Worth adding" 4. |
| 99 | Exponential backoff with jitter | Partly | Refunds retried after 1, 2, 4, 8, 16 minutes (0011); page purge every 5 s; no random spread ("jitter") anywhere | Retries back off, but all start at the same moment; see "Worth adding" 11. |
| 100 | Graceful degradation | Done; Planned addition (point 58) | Distance-only ETA when the road map fails (`eta.ts`); saved description shown while price loads (0152); app opens on its saved Home (point 20); AI buttons hidden when the laptop is off (0115); "back in a few minutes" page is point 58 | When a helper fails, customers see less, not an error. |

## 11. Hardware

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 101 | NVMe SSD storage | Do at the move (check) | Hostinger's KVM plans are sold on NVMe; the PC's disk type is not recorded anywhere; the settings already assume a fast disk (`random_page_cost = 1.1`, `effective_io_concurrency = 200`) | On the new server, check once that the database's disk is NVMe (`lsblk -d -o name,rota,model` shows rota 0). |
| 102 | Disk I/O optimisation | Partly; Do at the move | Done: `effective_io_concurrency = 200`; Docker log files capped (`max-size 20m`, 3 files); swap used only when short (`vm.swappiness = 10`). Not set: WAL size (#127), mount options | On NVMe the Ubuntu defaults are good; check them at the move and change only if Reports > Speed shows disk waits. |
| 103 | Memory buffer optimisation (shared_buffers etc.) | Partly; Do at the move | `DB_SETTINGS` in `stack.mjs` (`work_mem 8MB`, `maintenance_work_mem 256MB`, `effective_cache_size 2GB`) was written for the 16 GB PC and is the same on every machine; `shared_buffers` is left at the image's default; `server-setup.sh` changes neither, and sets up no huge pages | On the 32 GB server: give the database more of its own memory (start with `shared_buffers` about 4 GB, `effective_cache_size` about 12 GB) and watch the cache hit rate (move checklist; Worth adding 7). |
| 104 | CPU affinity | Not needed for us | CPU was 29% at 800 people | The processor is not our limit. |
| 105 | NUMA-aware allocation | Not needed for us | One PC with one processor | Only matters on large multi-processor servers. |
| 106 | SIMD vectorisation | Not needed for us | No heavy number work on the server | Nothing to speed up this way. |
| 107 | GPU acceleration | Not needed for us (the shop) | The shop has no GPU work; AI runs on the owner's laptop and free cloud GPUs (`laptop-ai.ps1`, RUNBOOK bake-off) | The server never needs a graphics card. |
| 108 | Hardware-assisted cryptography | Done by the platform (default) | Secure connections end at Cloudflare; processors and OpenSSL use built-in encryption instructions by default | Nothing to build. |
| 109 | Zero-copy data transfer | Not needed for us | Small answers; the operating system already does this for files | Nothing to gain. |
| 110 | Storage tiering | Not needed for us (live data); Planned for backups (points 51, 56) | On the server, backups every night at 03:30 India time, newest 14 kept (`ration-backup.timer`), copied hourly to the owner's PC, encrypted (`pc-backup.ps1`); extra copies and a write-once copy are points 51 and 56 | Live data fits on one NVMe disk; backups go to cheaper storage elsewhere. |

## 12. Measuring and testing

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 111 | Application profiling | Partly | Every server function timed with a `Server-Timing` header (`_shared/timing.ts`, 0152); no CPU or memory profiler | We know which call is slow, not yet why inside it; profile when a target goes red. |
| 112 | Distributed tracing | Not needed for us | One server; `Server-Timing` per function is enough | Tracing tools pay off with many services; we have one. |
| 113 | APM | Partly; Planned (point 62) | Reports > Speed with the seven targets (0152); error reporting (Sentry or our own) is point 62 and TODO P0 | Our own speed page covers the basics; errors are not collected yet. |
| 114 | Slow query monitoring | Done | Weekly ten slowest database questions from `pg_stat_statements` (0152, `speed_slow_queries`); records "not available" if the extension is not loaded | The owner sees the slow questions each Monday in Reports > Speed. |
| 115 | Load testing | Done | `ration-test/loadtest`: 25 to 800 people, 3 minutes per step; 800 with no failures (10 Nov 2026) | We know the PC comfortably serves 400 people at once. |
| 116 | Stress testing | Partly | The load test stops once a step is too much, but 800 still passed, so the breaking point is not known; it runs on the machine's own addresses, not through Cloudflare (`profile.localApi`, `127.0.0.1`) | We know the PC holds 800; not where the new server breaks, nor how the tunnel copes. Run it at the move (Worth adding 1 and 12; move checklist). |
| 117 | Spike testing | Not done but worth it (now, before the first festival or campaign) | The load test only climbs step by step; "many buyers at once" is part of point 48 | A festival or push message brings everyone in the same minute; see "Worth adding" 1. |
| 118 | Soak testing | Planned (point 48) | Point 48 "long-run memory test" | Finds slow memory leaks before a long festival day does. |
| 119 | Performance regression testing | Partly; Planned (point 30) | CI times the website on a slowed phone and 4G and keeps the numbers, without failing the build (`ci.yml` "Timing pass on a slowed phone") | We record speed on every change; point 30 makes a slow change stop the release. |
| 120 | Automated performance budgets | Planned (point 30) | Targets stored in Console > Settings > Speed targets (0152); the release gate is point 30 | The targets exist; enforcing them is point 30. |

## Worth adding for us, beyond what is planned (from 1-120)

Strongest first. None of these needs Kubernetes, sharding, Kafka, microservices or several regions (point 31).
Each keeps the rule that money, stock, orders and payments are always checked live.

1. **A festival spike test.** What: a load-test mode that jumps from 25 to 800 people within seconds, with many of
   them buying the same 20 items at the same store, and then checks that no item was sold twice and no payment was
   doubled. Why it fits: festival offers and push messages bring everyone in the same minute; today's test only
   climbs step by step. Size: small (the load test already has steps and orders; add a "jump" mode and the
   accuracy checks). When: before the first festival campaign or marketing push; extends point 48. Accuracy: the
   test itself checks stock and money.

2. **The store's Home through Cloudflare, for the app too.** What: add `/home-package/` to the owner's Cloudflare
   cache rule (step 7 matches only `/product/` and `/category/` today), and let the app fetch its store package
   the same way (a GET to that address) instead of a POST straight to the database. Why it fits: at a festival
   start, every app open asks the PC for the same store Home; Cloudflare could answer most of them. Size: small to
   medium (a rule change and one call in `packages/api/src/home.ts`). When: now, together with the owner's steps
   7 to 10. Accuracy: the package already allows prices up to 30 seconds behind (point 21); cart and checkout
   re-check every price.

3. **Small photos for the app, and website photos kept at Cloudflare.** What: make sized WebP copies (for example
   200 px for tiles, 800 px for the product page) when a photo is uploaded or imported, and have the app use them;
   add a Cloudflare cache rule for `/_next/image` so the PC does not resize the same website photo again for
   each new visitor. Why it fits: the app downloads the full original for a small tile
   (`ProductImage.tsx`), which costs customers data and time on 4G (Home target: 2 seconds) and memory on the
   phone. Size: medium. When: before launch, or when Home on the speed page goes red. Accuracy: not affected.

4. **Time limits on payment, SMS and push calls.** What: a time limit (about 10 seconds) on every call to
   Cashfree, Razorpay, MSG91 and Expo push. Why it fits: today these calls have none, so a slow gateway during a
   rush holds checkout and the function workers open. Size: small. When: now. Accuracy: on a time-out the
   server must ask Cashfree for the order's real status (the code already has `fetchCashfreeOrder`) and never
   assume "failed" or create a second payment.

5. **A planned "rush window".** What: in Settings, set times (Diwali evening, Sankranti, salary days) when
   non-urgent background work pauses ahead of time and every store's Home package is built fresh just before.
   Why it fits: point 27 pauses at 85%; on a known festival it is better to be ready before the rush than to
   react at 85%. A fixed rule the team sets, not AI. Size: small (reuses point 27's pause switch). When: build
   with point 27.

6. **Keep the busiest tables light.** What: leave free space in each page ("fillfactor") and give autovacuum its
   own, more frequent settings for the tables updated all the time: rider positions, stock held, riders waiting,
   Home packages. Why it fits: each rider position is a database update every 5 to 60 seconds (point 28 cuts
   this); this keeps those updates cheap. Size: one small migration. When: when more than about 50 riders are
   online, or when the slow-question list shows these tables.

7. **Set the database's memory at the move, and watch it.** What: make the database settings follow the machine
   (`DB_SETTINGS` in `stack.mjs` is written for the 16 GB PC), give the 32 GB server about 4 GB of `shared_buffers`
   (needs a database restart, so before the first start or at the 3 am quiet hour), and show the share of reads
   served from memory (cache hit rate) on Reports > Speed. Why it fits: memory was the limit at 800 people, and
   `shared_buffers` is still at the image default. Size: small. When: at the move to Hostinger; afterwards when
   the cache hit rate drops below 99%. Accuracy: not affected.

8. **Split big history tables by month.** What: stock lines, usage events, speed samples and order events kept
   per month, so old months are cheap to read, back up and remove (deleting a month becomes instant). Why it
   fits: the clean-up jobs delete row by row today (usage events after 400 days). Size: medium. When: a table
   passes about 20 to 50 million rows, or the nightly clean-up takes more than a minute. Accuracy: money and stock
   history is moved, never lost.

9. **Page long lists by "the last one I saw".** What: cursor paging for the Console's long lists (orders, stock
   lines, customers) and the category pages, as the settings log already does. Why it fits: offset paging gets
   slower the further you scroll. Size: small per list. When: when orders reach lakhs, or a list's later pages
   show on the slow-question list.

10. **Open the API connection early on the website.** What: one `preconnect` line for `api.rationmart.in` in the
    website's layout. Why it fits: the first page on 4G (target 7: 2.5 seconds) saves one address lookup and
    secure handshake. Size: tiny. When: now.

11. **Random spread on retries and reconnects.** What: add a small random delay to automatic retries (the Place
    order retry of point 27, refunds, page purges) and to reconnecting live updates. Why it fits: after a restart
    or the pooler switch in a rush, 400 phones would otherwise all reconnect in the same second. Size: small. When:
    with point 27. Accuracy: Place order keeps its one-time key, so a retry never makes a second order.

12. **One load test through Cloudflare, against the new server.** What: run the load test once against the
    real addresses through the tunnel (with the test store), not only against the machine's own addresses. Why it
    fits: everything goes through one tunnel; on the PC the home upload was the limit (800 people needed 26 Mbps),
    and the server's link is much wider, but the tunnel path itself has never been tested. Size: small (point the
    test at the public addresses, with the Cloudflare rate limit in mind). When: at the move to Hostinger, before
    launch marketing. Accuracy: uses the test store only.
---

# Techniques 121 to 340

Same rules and status words as above. "Same as #N" means the row repeats an earlier technique: it gets that row's
status and is not a new gap. Groups that do not fit a one-server Supabase app (24 Kubernetes, 29 GPU compute, and
most of 16, 28 and 33) have one line for the group; the rows in them that do apply are checked like any other.

## 13. Advanced PostgreSQL

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 121 | Parallel query execution | Done by the platform (default) | Same as #34: Postgres 17 splits big queries over a few workers by default; nothing switched off | The 8 vCPUs of the new server give big reports more room by themselves. |
| 122 | Partition pruning | Not needed for us | No partitioned tables (#7) | Comes for free if we ever split tables by month (#7). |
| 123 | BRIN indexing | Not needed for us (now) | Time columns use ordinary indexes, e.g. `stock_movements_created_idx` (0128) | Tiny indexes for huge, time-ordered tables; consider together with #7 at the same signal. |
| 124 | GIN indexing | Done | Search words (`products_search_idx`) and spelling-tolerant names (`gin_trgm_ops`) in 0001; dish words (0119) | Search uses the right index. |
| 125 | GiST indexing | Done | `stores_location_idx` (0001) | "Which store serves this address" is an index lookup. |
| 126 | Expression indexing | Done | `lower(term)` on search words, `payload->>'order_id'` on usage events, `extract(year ...)` on festival dates | Indexes match the way the questions are written. |
| 127 | WAL tuning | Do at the move (check) | No WAL settings in `DB_SETTINGS` or the migrations; Postgres defaults (`max_wal_size` 1 GB) | If the server's database log says "checkpoints are occurring too frequently" during a rush, raise `max_wal_size` to 2-4 GB. |
| 128 | Checkpoint optimisation | Do at the move (check) | Same as #127 | Checked together with #127. |
| 129 | JIT compilation | Done | Switched off where it cost more than it saved: `set jit = off` on the shopping-list searches (0104: 1.5 s with it) | Postgres's JIT is kept for big reports and kept away from short searches. |
| 130 | Tablespace optimisation | Not needed for us | One NVMe disk | Nothing to spread over. |

## 14. Advanced caching

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 131 | Cache-aside | Done | Same as #11: React Query in the apps, the ETA cache in `delivery-eta` | Ask the cache first, fetch on a miss. |
| 132 | Read-through caching | Done | `home_store` rebuilds a store's package on read when it is due (`core.home_store_due`, 0148) | The first reader after a change gets a fresh package; later readers share it. |
| 133 | Write-through caching | Not needed for us | Writes only mark packages and pages stale (triggers in 0148, 0152); the rebuild reads the database | Safer than writing copies: the database stays the one source of truth. |
| 134 | Write-behind caching | Not needed for us | Money, stock and orders are written at once inside the order's transaction; only timings are written after the answer (`_shared/timing.ts`) | Delaying writes would risk accuracy. |
| 135 | Negative caching | Done | A road map that did not answer is not asked again for 15 s (`DOWN_TTL_MS`, `delivery-eta/eta.ts`) | Nobody waits 5 seconds on every refresh while the road map is down. |
| 136 | Adaptive TTL | Not needed for us | Fixed, short lifetimes chosen per kind of data (point 22: 5 minutes for descriptions, 20 + 10 s for Home) | Simple fixed times are easier to reason about for prices. |
| 137 | LFU eviction | Not needed for us | Small caches | Nothing to gain. |
| 138 | LRU eviction | Done by the platform (default) | Phones drop the oldest photos past 250 MB (`expo-image`, point 24); the ETA cache is capped at 500 entries (`eta.ts`) | Caches stay bounded. |
| 139 | Cache key optimisation | Done | ETA keys rounded to about 11 m (`eta.ts`); one Home package per store, not per customer (0148); Cloudflare rule leaves out the app's `_rsc` variants (README step 7) | More people share each cached answer. |
| 140 | Probabilistic early expiration | Not needed for us | Same job done by stale-while-revalidate and one rebuild at a time (#19, #20) | Covered. |

## 15. API and communication

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 141 | gRPC | Not needed for us | Phones and browsers talk HTTP and JSON through Cloudflare | No gain at our size. |
| 142 | WebSocket connections | Done | Same as #73: Supabase Realtime | Live order and rider updates. |
| 143 | Server-Sent Events | Not needed for us | Realtime already covers live updates | Nothing to add. |
| 144 | Delta updates | Partly | "Nothing changed" answers: the whole package or a one-line "no change" (point 25; 0148, 0152); no field-by-field changes | Enough: a package is small once it has changed. |
| 145 | Conditional HTTP requests | Done | Same as #13: ETag and 304 on the Home package and catalogue pages | Unchanged answers cost almost nothing. |
| 146 | Backend for Frontend | Done | Prepared functions shaped per screen (Home packages, 0148); the website's own `/home-package` route (`apps/web/src/app/home-package/[source]/route.ts`) | Each screen gets exactly what it shows. |
| 147 | Persisted GraphQL queries | Not needed for us | No GraphQL calls in the apps or website (they use the REST API and prepared functions) | Nothing to persist. |
| 148 | API payload deduplication | Not needed for us | Small answers | Nothing to gain. |
| 149 | RPC channel reuse | Done by the platform (default) | One Supabase client per app; all Realtime channels share one connection | Nothing to build. |
| 150 | Adaptive flow control | Not needed for us | Cloudflare and the platforms handle it | Nothing to build. |

## 16. Networking and the operating system

Mostly for large fleets of servers. On the Hostinger Linux server, two rows now apply: UDP buffers for the tunnel
(#155) and a quick look at the disk scheduler (#160). The rest stays "Not needed for us".

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 151 | Kernel bypass | Not needed for us | One server, modest traffic | No gain. |
| 152 | eBPF networking | Not needed for us | Same | No gain. |
| 153 | TCP Fast Open | Not needed for us | Visitors connect to Cloudflare, not to us; the tunnel connection stays open | No gain. |
| 154 | TLS offloading | Done by the platform (default) | Secure connections end at Cloudflare; the tunnel carries traffic to the server | The server spends no effort on encryption for visitors. |
| 155 | Socket buffer tuning | Do at the move | The tunnel (`cloudflared`) prefers QUIC over UDP, and Linux's default UDP buffer limit is small (cloudflared warns about it); `server-setup.sh` writes only `vm.swappiness = 10` to `/etc/sysctl.d/60-ration.conf` | Add `net.core.rmem_max` and `net.core.wmem_max` (7500000, as cloudflared's QUIC library advises) to that file at the move. |
| 156 | DNS caching | Done by the platform (default) | Ubuntu's own resolver caches answers; Docker has its own name service for containers | Nothing to build. |
| 157 | MTU optimisation | Not needed for us | Cloudflare and Tailscale handle packet sizes | Nothing to build. |
| 158 | NIC multi-queue | Not needed for us | A virtual server's network card is the provider's | Nothing we can tune. |
| 159 | Connection draining (deploys) | Partly; Planned (point 43) | `npm run prod -- update` saves, rebuilds and restarts with "a few minutes of downtime" (README "Updates"); zero-downtime updates are point 43 (needs the second server) | Updates happen at night; see "Worth adding (from 121-340)" 5 for a cheaper first step. |
| 160 | Kernel I/O optimisation | Do at the move (check) | Not set by `server-setup.sh`; Ubuntu uses the `none` scheduler for NVMe disks by default | One look at the move (`cat /sys/block/*/queue/scheduler`); nothing to change if it says `none`. |

## 17. Website and app rendering

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 161 | Server-side rendering | Done | Product and category pages rendered on the server (`apps/web/src/app/product/[slug]/page.tsx`) | The first page shows text before the app code loads. |
| 162 | Static site generation | Done | Legal and marketing pages stay static (`apps/web/next.config.ts` comment) | Served as ready files. |
| 163 | Incremental static regeneration | Done | `revalidate = 60` on product and category pages; sitemap hourly | Pages rebuilt at most once a minute. |
| 164 | Partial hydration | Partly | Server components exist, but 46 of 58 pages are client pages (`"use client"`) | Fine for now; look again if the website's first-page target (7) goes red. |
| 165 | Progressive hydration | Done by the platform (default) | React and Next.js bring `Suspense` parts to life one by one | Nothing to build. |
| 166 | Critical CSS inlining | Not needed for us (now) | Tailwind keeps the CSS small; not switched on | Look again only if target 7 goes red. |
| 167 | Web Workers | Not needed for us | No heavy work in the browser | Nothing to move. |
| 168 | Component memoization | Done | React Compiler on in the customer app (`reactCompiler: true`, `apps/mobile/app.json`); about 113 `useMemo`/`memo` in the website and app | Screens redraw only what changed. |
| 169 | Layout thrashing prevention | Done by the platform (default) | React batches screen changes; photos have fixed sizes | Nothing to build. |
| 170 | Adaptive resource loading | Not needed for us (now) | The app cannot read the network type yet (TODO, rest of point 19) | Revisit if 2G-like networks show up in the timings. |

## 18. Distributed architecture

Mostly for many servers and regions, which point 31 skips. Two rows apply: the critical path (#178) and hot rows (#180).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 171 | Leaderless replication | Not needed for us | One database (point 31) | |
| 172 | Quorum optimisation | Not needed for us | One database | |
| 173 | Cell-based architecture | Not needed for us | One city, one server | |
| 174 | Shared-nothing | Not needed for us | One server | |
| 175 | Change Data Capture | Done by the platform (default) | Supabase Realtime reads changes from the database's own log | Live updates without polling. |
| 176 | Event stream compaction | Not needed for us | Same as #200: one row per rider, latest position only | |
| 177 | Actor model | Not needed for us | | |
| 178 | Synchronous dependency reduction (critical path) | Done | Same as #31 and #85: rider pick moved out of the order (0156); "fewer trips" is point 26 B | Place order waits for less. |
| 179 | Adaptive load balancing | Not needed for us | One server | |
| 180 | Hot partition mitigation | Partly | New finding: every order that uses a coupon locks that coupon's row until it commits (`select ... from coupons ... for update` in `place_order`, 0141), even when the coupon has no total limit; a hot item's stock row is locked the same way (needed for stock accuracy). Items are locked in a fixed order, so no deadlocks | A festival coupon used by everyone makes orders queue one by one; see "Worth adding (from 121-340)" 1. |

## 19. Search and maps

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 181 | Inverted indexing | Done | Same as #124 | |
| 182 | Prefix autocomplete | Partly | Search finds word beginnings through `ilike` and the spelling-tolerant index (`search_products`, 0087); typing waits 250 ms | Fine; a separate autocomplete index is not needed at our catalogue size. |
| 183 | Bloom filters | Not needed for us | | |
| 184 | Approximate nearest neighbour | Not needed for us (now) | "Find from a photo" compares the photo with every listed product's fingerprint at the store (`ai_lens_candidates`, 0076, arrays of numbers) | Fine for a store's few thousand photos; move to pgvector with an HNSW index if the answer takes over a second or a store passes about 20,000 photos. |
| 185 | HNSW (pgvector) | Not needed for us (now) | Same as #184 | |
| 186 | Geohashing | Not needed for us | PostGIS does the maps | |
| 187 | H3 | Not needed for us | Same | |
| 188 | R-tree / GiST spatial (PostGIS) | Done | Same as #125 | |
| 189 | Search result pre-ranking | Partly | Ranking worked out per search (`ts_rank`, similarity, brand match); popular items prepared nightly for Home only (0118) | Fine at our size. |
| 190 | Search index segmentation (per store) | Done | Every search joins that store's own inventory (`search_products`, 0087) | Customers only see their store's shelf. |

## 20. Real time and transactions

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 191 | Idempotency | Done | Place order carries a one-time key (`place-order/idempotency.ts`); the app's retry reuses it (point 27) | A retry never makes a second order. |
| 192 | Event deduplication (webhooks) | Done | `webhook_events` (0003); `cashfree-webhook` records an event only after handling it | A payment confirmation sent twice counts once. |
| 193 | Optimistic concurrency control | Done | The order goes through only if the total the customer saw is still right (`PRICE_CHANGED`, 0141) | Price changes during checkout are shown, never charged silently. |
| 194 | Lock striping | Done | Locks per key, not one big lock: per slot (0089), per device (0151), per store package (0148). One exception: a single lock for all login-code checks (`sms_send_check`, 0063) | Fine: the login check is very short. |
| 195 | Lock-free programming | Not needed for us | | |
| 196 | Atomic database operations | Done | The whole order in one database function (`place_order`); stock held with `reserved = reserved + n` under a row lock | All or nothing. |
| 197 | Event filtering (realtime) | Partly; Planned (point 28) | Customers listen to their own order only (`filter: id=eq.`); the rider app and the Console listen to every order change (`apps/rider/src/app/(tabs)/index.tsx`, `apps/admin/src/app/orders/page.tsx`) | Point 28 makes the rider app listen only to its own orders. |
| 198 | Adaptive micro-batching | Not needed for us | | |
| 199 | Subscription multiplexing | Done by the platform (default) | Same as #149 | |
| 200 | Real-time update conflation | Done | One row per rider in `rider_locations` (0001): only the latest position | Old positions never pile up. |

## 21. AI

What our AI runs today: every text feature defaults to the local model on the owner's laptop (`qwen3.5:4b` through
Ollama, route `{local}`, 0097), with Gemini and Claude as optional routes per feature (`ai-assist/providers.ts`;
the Claude route names one model, with server-side fallbacks). The vision service runs RapidOCR and CLIP on ONNX Runtime
on the processor (`services/vision/app.py`). The AI workshop trains small forecast models at night on the processor
and fine-tunes the local model with LoRA on a free cloud GPU (`ai/README.md`, `ai/finetune`). AI only suggests
(company rule).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 201 | Quantisation | Done | The fine-tuned model ships as a 4-bit file (`ration-assistant-q4_k_m.gguf`, `ai/finetune/README.md`) | A 4B model fits and runs on a laptop. |
| 202 | Pruning | Not needed for us | The bake-off picks the smallest model that reaches each target instead (`ai/README.md`) | Choosing a small model does the same job. |
| 203 | Distillation | Partly | Small models fine-tuned (LoRA) on our own made-up examples for our jobs (`ai/finetune`); not trained from a bigger model's answers | A small, specialised model instead of a big general one. |
| 204 | Speculative decoding | Not needed for us | Short answers on a laptop | |
| 205 | KV cache optimisation | Done by the platform (default) | Ollama keeps the model loaded 15 minutes (`keep_alive: "15m"`) and reuses a repeated prompt start by itself | No reload for each question. |
| 206 | Prompt prefix caching | Not done but worth it (when a feature is routed to Claude) | No `cache_control` in `AnthropicProvider` (`providers.ts`); the instructions are fixed text with the changing part after them (the right shape), about 1,200-1,300 tokens, above the Anthropic model's 512-token minimum | Cached instructions cost 0.05 of the normal input price on the Anthropic model; see "Worth adding (from 121-340)" 7. |
| 207 | Continuous batching | Not needed for us | Few AI requests at once | |
| 208 | FlashAttention | Not needed for us | Laptop model, short prompts | |
| 209 | Intelligent model routing | Done | Each feature has its own route tried in order (`route` in `ai_features`, 0097; router in `providers.ts`); AI buttons hidden when the laptop does not answer (0115) | The cheapest model that does the job, with a fallback. |
| 210 | Semantic caching | Not needed for us | AI answers are per customer or per admin request | Reusing answers between people could leak personal data (privacy rule). |

## 22. Runtime

Mostly compiler and language internals. On the Linux server, huge pages (#219) becomes possible.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 211 | GC tuning | Not needed for us | Node, Deno and Hermes defaults | |
| 212 | AOT compilation (Hermes bytecode) | Done by the platform (default) | Expo SDK 58 builds with Hermes by default; no other engine set in `apps/mobile/app.json` | The app starts from ready bytecode. |
| 213 | Profile-guided optimisation | Not needed for us | Same as #312 | |
| 214 | Function inlining | Not needed for us | Compilers do it | |
| 215 | Arena allocation | Not needed for us | | |
| 216 | CPU cache locality | Not needed for us | | |
| 217 | False sharing prevention | Not needed for us | | |
| 218 | Work-stealing scheduling | Not needed for us | | |
| 219 | Huge pages | Do at the move (optional) | Postgres uses huge pages only when the server sets them aside (`vm.nr_hugepages`); `server-setup.sh` does not | Small gain once `shared_buffers` is a few GB (#103); optional. |
| 220 | Asynchronous logging | Done | Timings recorded after the answer (`_shared/timing.ts`); Docker writes logs in the background with size caps | Logging never slows an answer. |

## 23. Database storage

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 221 | HOT updates | Done by the platform (default) | Postgres does them when the changed column has no index and the page has room; `rider_locations` has only its key (0001) | Rider position updates are cheap already; fillfactor (#222) helps them more. |
| 222 | Fillfactor | Not done but worth it (later) | Same as "Worth adding" 6 (no `fillfactor` in any migration) | Same signal: more than about 50 riders online. |
| 223 | TOAST | Done by the platform (default) | Big Home packages are compressed and stored apart by Postgres | Nothing to build. |
| 224 | Index bloat management | Not done but worth it (later) | No index rebuild job; 244 indexes, busy tables updated all day (orders, stock held) | Signal: an index grows much faster than its table; then rebuild it at night without locking (`reindex concurrently`). |
| 225 | Index-only scans | Done | Same as #5 (0128) | |
| 226 | Join strategy | Done by the platform (default) | The planner chooses; fresh plans forced where a kept plan was wrong (0128) | |
| 227 | Predicate pushdown | Done by the platform (default) | Postgres does it | |
| 228 | Columnar storage | Done (for AI) | The analytics store is Parquet files, read off-peak (`ai/analytics/snapshot.py`) | Models read columns fast; orders stay in the row database where they belong. |
| 229 | Vectorised execution | Not needed for us | Reports run in seconds (0061, 0128) | |
| 230 | Incremental materialized view maintenance | Partly; Planned (point 23) | Only the changed store's Home package is rebuilt (0148); running report totals are point 23 | Report totals wait for their 2-second signal. |

## 24. Kubernetes and containers

Not needed for us: one server with Docker and systemd; point 31 skips Kubernetes.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 231 | HPA | Not needed for us | No Kubernetes (point 31) | |
| 232 | VPA | Not needed for us | Same | |
| 233 | Cluster autoscaling | Not needed for us | Same | |
| 234 | Pod affinity | Not needed for us | Same | |
| 235 | Pod anti-affinity | Not needed for us | Same | |
| 236 | Topology-aware scheduling | Not needed for us | Same | |
| 237 | Container image optimisation | Not needed for us | Supabase's own images through the pinned CLI (2.121.0); the vision image is built once with its models inside | |
| 238 | Image pre-pulling | Not needed for us | The first start downloads the images once (README "Step 2") | |
| 239 | CPU pinning | Not needed for us | Same as #104 | |
| 240 | Sidecar overhead | Not needed for us | No sidecars | |

## 25. Server functions

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 241 | Cold-start mitigation | Done | Same as #30 (`policy = "per_worker"`) | |
| 242 | Provisioned concurrency | Done | Same as #30 | |
| 243 | Execution environment reuse | Done | Same as #30 | |
| 244 | Dependency minimisation | Done | The tax invoice PDF is written without packages (`tax-invoice/pdf.ts`); versions pinned (`deno.lock`) | Small functions start fast. |
| 245 | Lazy dependency init | Not needed for us | Workers stay warm, so start-up cost is rare | |
| 246 | Function memory tuning | Not needed for us | Platform defaults | |
| 247 | Startup snapshotting | Not needed for us | | |
| 248 | Invocation batching | Done | Refunds 10 per call (`claim_due_refunds`), riders waiting up to 100 per minute (0156), purges in batches (0152) | |
| 249 | Edge function execution | Planned (TODO "M. Production") | Same as #27 | |
| 250 | Function chaining elimination | Done | No function calls another function; the database calls them directly through `pg_net` | |

## 26. Login and security speed

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 251 | Local JWT verification | Partly | The database API checks login tokens itself with the system's own signing key (`signing_keys_path`, `stack.mjs`); the server functions call `auth.getUser(token)` (`_shared/supabase.ts`), one extra trip to the login service on every call, Place order included | See "Worth adding (from 121-340)" 2. |
| 252 | JWKS caching | Done by the platform (default) | The API holds the signing key in its settings | |
| 253 | Authorization decision caching | Not needed for us | The database decides each time (row rules) | Cached permissions could go stale. |
| 254 | Session store | Done by the platform (default) | Supabase Auth keeps sessions; refresh tokens rotate (`enable_refresh_token_rotation`) | |
| 255 | Centralised identity | Done | One login service for apps, website and Consoles; authenticator apps for admins (0067) | |
| 256 | Token refresh coordination | Done by the platform (default) | supabase-js refreshes in one place; `refresh_token_reuse_interval = 10` | |
| 257 | Crypto key caching | Not needed for us | | |
| 258 | Password hashing isolation | Not needed for us | No passwords: phone codes | |
| 259 | Security policy compilation | Not needed for us | | |
| 260 | RLS policy optimisation | Partly | Most reads go through prepared functions (about 198 `.rpc(` calls); of 264 policies, 63 lines call `auth.uid()` directly, none as `(select auth.uid())`, which lets Postgres work it out once per query instead of once per row | Matters for direct table reads and for live updates; see "Worth adding (from 121-340)" 8. |

## 27. Outside services

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 261 | Timeout tuning | Partly | Same as #98 ("Worth adding" 4) | |
| 262 | Webhooks instead of polling | Done | Cashfree and Razorpay webhooks (`cashfree-webhook`, `razorpay-webhook`) | |
| 263 | Connection reuse | Done by the platform (default) | Deno keeps connections to outside services open | |
| 264 | Per-dependency concurrency limits | Partly | Refunds 10 at a time; SMS per hour (0063); nothing for push or the gateway | Fine at our size. |
| 265 | Provider failover | Partly | Razorpay is the backup gateway, chosen by a setting (`PAYMENT_PROVIDER`, `_shared/gateway.ts`); AI tries its route in order; one SMS provider (MSG91) | Payments must never switch automatically in the middle of a payment (accuracy). |
| 266 | External reference-data caching | Done | Own road map (OSRM) and map tiles on our server; own copies of catalogue photos (`photos --copy`) | No outside call for maps or photos. |
| 267 | Request consolidation | Done | Push messages sent as one list per call (`notify-order/index.ts`) | |
| 268 | Deferred external processing | Done | Same as #31: pushes and refunds sent after the order commits | |
| 269 | Adaptive provider selection | Not needed for us | | |
| 270 | Quota management | Done | SMS limits (0063), AI monthly budget (`ai_begin_checks`), login-code ceiling in Settings | |

## 28. Storage and files

Mostly storage-engine internals that Postgres and Linux handle. One row ties to a plan: fewer rider-position writes (#278).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 271 | Async disk I/O | Not needed for us | Postgres 17 handles it | |
| 272 | io_uring | Not needed for us | Postgres 17 does not use it | |
| 273 | Direct I/O | Not needed for us | | |
| 274 | Read-ahead | Done by the platform (default) | Linux and Postgres read ahead by themselves | |
| 275 | Write buffering | Done by the platform (default) | Postgres's log buffers | |
| 276 | Block-size tuning | Not needed for us | | |
| 277 | LSM compaction | Not needed for us | Postgres is not an LSM store | |
| 278 | Write amplification reduction | Planned (point 28) | Each rider position is a database write today (`apps/rider/src/lib/location.ts`); point 28 moves positions to live broadcast | Fewer writes from riders. |
| 279 | Erasure coding | Not needed for us | The provider's disks | |
| 280 | Multipart upload | Not needed for us | Photos are at most 5 MB (`file_size_limit`); backups copied with ssh and rclone | |

## 29. GPU and AI computing

Not needed for us: the shop's server has no GPU work. One row applies to the fine-tuning (done off the server).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 281 | CUDA Graphs | Not needed for us | No GPU on the server | |
| 282 | Tensor parallelism | Not needed for us | Same | |
| 283 | Pipeline parallelism | Not needed for us | Same | |
| 284 | Expert parallelism | Not needed for us | Same | |
| 285 | Kernel fusion | Not needed for us | Same | |
| 286 | Pinned host memory | Not needed for us | Same | |
| 287 | Mixed precision | Done (fine-tuning only) | The kit trains in 16-bit where the GPU allows (`is_bfloat16_supported`, `ai/finetune/build_notebook.py`) | Off the server. |
| 288 | PagedAttention | Not needed for us | | |
| 289 | Chunked prefill | Not needed for us | | |
| 290 | Disaggregated prefill/decode | Not needed for us | | |

## 30. Scheduling and concurrency

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 291 | Workload-aware scheduling | Partly | Nightly jobs 01:37 to 03:17 India time (0059, 0087, 0118), backups 03:30 (`ration-backup.timer`), AI snapshots off-peak and waiting while 6 or more queries run (`ai/README.md`). New finding: `ration-housekeeping` is scheduled `17 3 * * *` (0011), and the database's timer runs in UTC (the other jobs' comments convert it), so it runs at 08:47 India time | Move the clean-up job to the night; see "Worth adding (from 121-340)" 6. |
| 292 | Earliest-deadline-first | Partly | Riders waiting are picked oldest first (`order by waiting_since`, 0156) | Close enough: older orders are nearer their promise. |
| 293 | Weighted fair queuing | Not needed for us | | |
| 294 | Adaptive concurrency control | Planned (point 27) | Pooler at 70%, background pause at 85% | |
| 295 | Coroutine scheduling | Done by the platform (default) | async/await everywhere | |
| 296 | Cooperative multitasking | Done by the platform (default) | Same | |
| 297 | Lock granularity | Done | Same as #194 and #88; the exceptions are the coupon row (#180) and the login-code lock (#194) | |
| 298 | Thread affinity | Not needed for us | | |
| 299 | Context-switch reduction | Not needed for us | CPU is not the limit | |
| 300 | Priority inversion mitigation | Planned (point 27) | Reserved lines for order placing and rider picking | Important jobs never wait behind background work for a database line. |

## 31. Photos and video

No video in the product: rows 301 to 304 and 310 are "Not needed for us".

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 301 | Adaptive bitrate | Not needed for us | No video | |
| 302 | Video segments | Not needed for us | Same | |
| 303 | HW video decoding | Not needed for us | Same | |
| 304 | HW video encoding | Not needed for us | Same | |
| 305 | Responsive images | Partly | Same as #69 | |
| 306 | On-demand image transformation | Partly | Same as #69: the website resizes on our server (Next.js image optimiser); the app does not | "Worth adding" 3. |
| 307 | Progressive image rendering (placeholders) | Partly | A mint placeholder when there is no photo and a short fade-in (`ProductImage.tsx`); no blurred preview | Fine. |
| 308 | Thumbnail pre-generation | Not done but worth it | Same as "Worth adding" 3 | |
| 309 | Origin shielding | Not done but worth it (with the Cloudflare steps) | No tiered cache set in the Cloudflare guide (README steps 1 to 10) | See "Worth adding (from 121-340)" 4. |
| 310 | Low-latency streaming | Not needed for us | No video | |

## 32. Mobile apps

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 311 | Startup optimisation | Done | Same as #17 and point 20: the app opens on its saved Home | |
| 312 | Android Baseline Profiles | Not needed for us (now) | Hermes bytecode already (#212) | Revisit if the "reopen" target (0.5 s) is red on mid-range Android. |
| 313 | Local database | Not needed for us | The owner's rule: nothing sensitive on the phone (point 20); public data kept in plain storage | |
| 314 | Offline-first | Partly; Planned (point 59) | Cart kept on the phone; the website's offline page (`sw.js`); orders always need the network (accuracy); the packing screen keeping orders is point 59 | |
| 315 | Differential sync | Partly | Same as #144 | |
| 316 | Background sync | Done | Rider positions sent by a background task and again when the network returns (`apps/rider/src/lib/location.ts`, `onNetworkBack`) | |
| 317 | Frame rendering | Done | Same as #68 and #168 (FlashList, React Compiler) | |
| 318 | Main-thread reduction | Done by the platform (default) | `expo-image` decodes photos off the main thread | |
| 319 | Native bridge optimisation (New Architecture/JSI) | Done by the platform (default) | Expo SDK 58 runs the New Architecture by default; nothing switches it off in `app.json` | |
| 320 | Thermal-aware workload | Partly | The rider app sends positions every 60 s when not on a delivery and every 10 s on one (`location.ts`), which saves battery | Enough. |

## 33. Transactions across systems

Mostly for many databases, which we do not have. These rows apply: 321, 322, 323, 325, 328 and 330.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 321 | Saga | Done | Place order cancels the order (stock, coupon and wallet back) when the gateway's order cannot be opened (`place-order/index.ts`, step 3) | A failed payment start leaves nothing held. |
| 322 | Transactional outbox | Done | Refunds and page purges are rows written in the same transaction and sent by a worker (0011, 0152); pushes go through `pg_net`, which queues the call inside the transaction and sends it only after commit. `pg_net`'s own queue is a light one, so a push could be lost if the database crashed at that moment; money uses our own tables | Nothing is sent for an order that did not commit. |
| 323 | Transaction scope minimisation | Done | Same as #85 | |
| 324 | Distributed lock optimisation | Not needed for us | One database | |
| 325 | Group commit | Done by the platform (default) | Postgres flushes several commits together under load by itself; `synchronous_commit` left on | Orders and money survive a crash. |
| 326 | Consensus batching | Not needed for us | | |
| 327 | Leader placement | Not needed for us | | |
| 328 | Escrow concurrency (stock, coupons) | Partly | Stock: held at order with `reserved = reserved + n` after checking what is free, under a row lock (`place_order`, 0141). Coupons: the use count is checked under a lock on the coupon row, even for coupons with no total limit (#180) | Stock is right; coupons queue needlessly. |
| 329 | Single-writer | Not needed for us | | |
| 330 | Commutative operations | Done | Stock holds and releases add and subtract (`reserved + n`, `greatest(0, reserved - n)`, 0145) | Two orders never overwrite each other's hold. |

## 34. Browser and Cloudflare

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 331 | Service worker precaching | Not needed for us | The service worker keeps only the offline page, on purpose: prices change by the minute (`apps/web/public/sw.js`) | |
| 332 | Navigation preload | Not done but worth it (now, tiny) | The service worker answers every page navigation (`fetch` handler for `navigate`) without navigation preload, so a page waits for the worker to start before it is fetched | See "Worth adding (from 121-340)" 3. |
| 333 | Page prerendering (speculation rules) | Not needed for us | Next.js already prefetches links (#63) | |
| 334 | Back-forward cache | Unconfirmed | Depends on each page's headers in the browser; not checked | |
| 335 | 103 Early Hints | Not needed for us (now) | Our pages send no preload link headers for Cloudflare to pass on | Revisit if target 7 is red. |
| 336 | Fetch priority | Done | Same as #62: the first photos are preloaded | |
| 337 | Font subsetting | Done | One font, Latin letters only, served by our own website (`Inter({ subsets: ["latin"] })`, `apps/web/src/app/layout.tsx`) | Add Telugu and Hindi letters only when those languages go on screen. |
| 338 | Brotli | Partly; Planned (point 25) | Same as #45 | |
| 339 | Content-addressable assets | Done | Website files have hashed names (`/_next/static`); a replaced photo gets a new address (point 24) | Files can be kept for a long time safely. |
| 340 | Third-party script isolation | Done | Turnstile loads only on the login and waitlist forms (`HumanCheck.tsx`); Cashfree's script only for payment (0156) | |

## Worth adding (from 121-340)

New ideas only (not in the first 12). Strongest first.

1. **Festival coupons without a queue.** What: in `place_order`, lock a coupon's row only when the coupon has a
   total limit; for a limited coupon, count the use with one conditional update at the end ("add one if still
   under the limit"); the per-customer limit stays a lookup. Why it fits: today every order using the same coupon
   waits for the previous one to finish (`for update`, 0141), so a festival coupon turns checkout into a single
   queue. Size: small (one migration plus a CI test with many buyers at once). When: before the first festival
   coupon campaign, or when the spike test ("Worth adding" 1) shows orders waiting on the coupon. Accuracy: a
   coupon can never be used more than its limit or more than each customer's limit.

2. **Check the login inside server functions without an extra trip.** What: functions that only read
   (delivery-eta, payment-options) check the login token's signature themselves with the system's own key, instead
   of asking the login service (`auth.getUser` in `_shared/supabase.ts`). Why it fits: one trip saved on every
   call, in the rush too. Size: small. When: now, or when server timing shows the login check as a real part of
   the answer. Accuracy: Place order, payments, refunds and account changes keep the full check, because a
   logged-out or deleted account must be refused at once, not when its token expires (up to an hour).

3. **Navigation preload in the website's service worker.** What: switch on navigation preload in `sw.js` and
   answer with the preloaded page. Why it fits: today each page waits for the service worker to start before it
   is even requested; on a mid-range phone that adds time to target 7 (first page under 2.5 s on 4G). Size: tiny
   (a few lines). When: now. Accuracy: not affected (pages are still always fetched live).

4. **Cloudflare's tiered cache (origin shielding).** What: switch on Cloudflare's Smart Tiered Cache, so Cloudflare
   sites in India copy photos and saved pages from one another instead of each asking our server. Why it fits:
   after a purge or at the start of a rush, fewer requests reach the one server. Size: one switch for the owner,
   with the Cloudflare steps 7 to 10. When: at the move, with those steps. Accuracy: only what is already cached
   (photos, descriptions) is affected; price and stock stay live.

5. **Build first, switch second (shorter updates before the second server).** What: `npm run prod -- update`
   builds the new website and Consoles into a new folder while the old ones keep serving, then switches in
   seconds. Why it fits: updates now take "a few minutes of downtime"; zero downtime (point 43) needs the second
   server, which is further off. Size: medium. When: at the move, or once orders come at all hours. Accuracy:
   database changes still follow the two-step rule (point 39).

6. **Move the daily clean-up job to the night.** What: reschedule `ration-housekeeping` from `17 3 * * *` (08:47
   India time, because the database's timer runs in UTC) to the night window with the other jobs. Why it fits: it
   deletes old rows during the morning shopping hours. Size: tiny (one migration). When: now. Accuracy: not
   affected.

7. **Prompt caching for features routed to Claude.** What: mark the fixed instructions of each AI feature as
   cacheable (`cache_control`) in `AnthropicProvider`. Why it fits: the instructions (about 1,200 to 1,300 tokens)
   are the same on every call and already come before the changing part; cached reads cost 0.05 of the normal
   input price on the Anthropic model and answers start sooner. Size: tiny. When: the day any feature's route includes
   Claude (today all default to the local model, 0097). Accuracy: not affected; AI still only suggests.

8. **Cheaper row rules for live updates.** What: write `(select auth.uid())` instead of `auth.uid()` in the row
   rules of the tables people read directly or listen to (orders, rider positions, support messages). Why it
   fits: Realtime checks each change against each listener's rules; with the Console and riders listening to every
   order (#197), that check runs often in a rush. Size: small (one migration, with the existing policy tests).
   When: with point 28, or when live updates lag in the spike test. Accuracy: the same people see the same rows.

# Part 2: techniques 341 to 1170 (the second catalogue)

Checked on 4 Dec 2026, read only, against the same code and judged for the same Hostinger server. Groups 35 to
124. "Point N" means a review point in `docs/next-level-review.md`; points 99 to 126 were added from this check.
"Problems found (341-1170)" means the list near the end of this part.

## 35. Algorithms

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 341 | Time-complexity reduction | Done | Same as #37: report rewrites 0061 and 0128 (11-13 s down to seconds on 3.2 million stock lines) | Slow reports were redesigned, not given more hardware. |
| 342 | Space-complexity reduction | Done | 0061: the net register's check works "in two passes instead of sorting every item's history into an array"; 0128 builds full lines only for the period shown | Big reports no longer hold all of history in memory. |
| 343 | Dynamic programming | Not needed for us | Routes use nearest neighbour then 2-opt (`plan-two-day/planner.ts:8`, `morning-route/route.ts`) | Exact route maths is not needed for a rider's 10 to 30 stops. |
| 344 | Greedy algorithms | Done | Nearest neighbour and cheapest insertion in the 2-day planner (`planner.ts:8`, `:236`); nearest free rider (`assign-riders/index.ts`) | Fast, good-enough answers; the database still checks every hard limit. |
| 345 | Divide and conquer | Done | The planner first splits orders into areas, then plans each (`clusterAreas`, `planner.ts:86`) | Each rider's route is a small problem. |
| 346 | Amortised optimisation | Done | Same as #89: one Home package per store, built once and shared (0148) | The cost of building is shared by every customer who opens Home. |
| 347 | Short-circuit evaluation | Done by the platform (default) | JavaScript and Postgres stop checking a condition once the answer is known | Nothing to build. |
| 348 | Early termination | Done | About 450 `exists (select` checks that stop at the first row; 0128 reads only the period's lines in full | Questions stop as soon as they have their answer. |
| 349 | Bit manipulation | Not needed for us | No low-level number work | |
| 350 | Probabilistic algorithms | Not needed for us | Counts and totals are exact; the spelling-tolerant search (`gin_trgm_ops`) is exact too | Money and stock must never be approximate. |

## 36. Compiler

All done by the compilers we use (V8 in Node, Deno, Hermes, the Next.js and Expo builds, Postgres's own JIT,
#129). Nothing for us to set, as for #213-218.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 351 | Loop unrolling | Not needed for us | Compilers do it | |
| 352 | Loop fusion | Not needed for us | Compilers do it | |
| 353 | Loop interchange | Not needed for us | Compilers do it | |
| 354 | Loop tiling | Not needed for us | No heavy number work | |
| 355 | Dead code elimination | Done by the platform (default) | Same as #66: Next.js and Expo release builds remove unused code; TypeScript and lint in CI (`ci.yml` lines 20-25) | Nothing to build. |
| 356 | Constant folding | Not needed for us | Compilers and minifiers do it | |
| 357 | Common subexpression elimination | Not needed for us | Compilers do it | |
| 358 | Link-time optimisation | Not needed for us | No code of our own compiled to machine code | |
| 359 | Escape analysis | Not needed for us | V8 does it | |
| 360 | Register allocation optimisation | Not needed for us | Compilers do it | |

## 37. Memory

Managed languages and Postgres handle memory for us (#39). One row ties to a move item: huge pages (#369).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 361 | Memory prefetching | Not needed for us | Processor and Postgres read-ahead (#274) | |
| 362 | Memory alignment | Not needed for us | Compilers do it | |
| 363 | Structure-of-arrays layout | Not needed for us | No heavy number work on the server | |
| 364 | Data structure packing | Not needed for us | Tables are small enough; Postgres packs rows itself | |
| 365 | Slab allocation | Not needed for us | Inside the Linux kernel | |
| 366 | Memory mapping | Done by the platform (default) | Postgres shares its memory between processes this way | Nothing to build. |
| 367 | Copy-on-write | Done by the platform (default) | Docker image layers; Linux when Postgres starts a process for each connection | Nothing to build. |
| 368 | Memory deduplication | Not needed for us | A host-side feature for many virtual machines | |
| 369 | Page-fault reduction | Do at the move (optional) | Same as #219: huge pages for Postgres, not set by `server-setup.sh` | Small gain once `shared_buffers` is a few GB (move checklist 4). |
| 370 | Memory fragmentation control | Not needed for us | Postgres, Node and Linux manage it | The real memory risk is running out, not fragments; see point 124. |

## 38. Linux kernel

The Hostinger server is Ubuntu 24.04. Its defaults are good for us; swap is already set; one real limit was found
in the gateway in front of the database (#379).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 371 | Read-copy-update (RCU) | Done by the platform (default) | Inside the Linux kernel | Nothing to set. |
| 372 | Tickless kernel | Done by the platform (default) | Ubuntu's kernel skips timer ticks on idle processors by default | Nothing to set. |
| 373 | System call batching | Not needed for us | Inside Node, Deno and Postgres | |
| 374 | epoll event handling | Done by the platform (default) | Node, Deno, the gateway (nginx inside Kong) and Postgres all use epoll on Linux | Nothing to build. |
| 375 | kqueue event handling | Not needed for us | macOS and BSD only; the server runs Linux | |
| 376 | Scheduler tuning | Not needed for us | CPU was 29% at 800 people (#104) | |
| 377 | IRQ affinity | Not needed for us | A virtual server; Ubuntu spreads interrupts by itself | |
| 378 | Swap tuning | Done | 4 GB swap file and `vm.swappiness = 10` (`server-setup.sh:174`, `:180-182`) | Swap only when memory is really short (move checklist 6). |
| 379 | File descriptor and connection limits | Not done but worth it (now) | New finding. The Supabase CLI (2.121.0) runs its gateway (Kong, nginx inside) with **one worker** (`KONG_NGINX_WORKER_PROCESSES` defaults to "1") and a template whose `events` block sets no `worker_connections`, so nginx's built-in 512 applies. `stack.mjs:444` starts the CLI without changing it. Every app, website and Console call, and every live update, passes through it (the tunnel sends `api.rationmart.in` there) | One worker can hold about 512 connections. A live-update screen holds 2 (phone side and Realtime side) for as long as it is open. About 200 to 250 open order-tracking, rider and Console screens could leave no room for new calls, so Home, cart and Place order would fail too. The load test never held live connections, so it never saw this. See point 99. |
| 380 | Process wake-up minimisation | Not needed for us | About 20 database timers every minute or less; server checks every 3 and 10 minutes (`systemd/*.timer`) | A few wake-ups a minute cost nothing. |

## 39. Network card

The network card of a virtual server belongs to Hostinger (same as #158). Linux turns on the usual offloads by
itself where the virtual card has them.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 381 | Receive Side Scaling (RSS) | Not needed for us | The provider's virtual card | |
| 382 | Receive Packet Steering (RPS) | Not needed for us | Modest traffic, all through one tunnel | |
| 383 | Receive Flow Steering (RFS) | Not needed for us | Same | |
| 384 | Transmit Packet Steering (XPS) | Not needed for us | Same | |
| 385 | Generic Receive Offload (GRO) | Done by the platform (default) | On by default in Linux | |
| 386 | Generic Segmentation Offload (GSO) | Done by the platform (default) | On by default in Linux | |
| 387 | TCP Segmentation Offload (TSO) | Done by the platform (default) | On by default where the virtual card has it | |
| 388 | Checksum offloading | Done by the platform (default) | Same | |
| 389 | Interrupt coalescing | Not needed for us | The provider's virtual card | |
| 390 | NIC ring-buffer tuning | Not needed for us | Same | |

## 40. Network transport

Visitors connect to Cloudflare, not to us; the server only makes outgoing tunnel and Tailscale connections (#59).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 391 | RDMA | Not needed for us | Data-centre clusters only | |
| 392 | DPDK | Not needed for us | Same as #151 | |
| 393 | AF_XDP sockets | Not needed for us | Same as #151 | |
| 394 | Congestion-control choice (e.g. BBR) | Not needed for us | Customers' connections end at Cloudflare; the tunnel prefers QUIC with its own control; only backup copies and the AI laptop use the server's own TCP, over Tailscale | No visible gain for customers. |
| 395 | TCP window scaling | Done by the platform (default) | On by default in Linux | |
| 396 | Selective acknowledgements | Done by the platform (default) | On by default in Linux | |
| 397 | Explicit Congestion Notification | Not needed for us | Linux's default (used when the other side asks) is enough | |
| 398 | Active queue management | Done by the platform (default) | Ubuntu sets `fq_codel` as the default queue | |
| 399 | Network traffic prioritisation | Not needed for us | One link, one tunnel; priority inside the database is point 27 | |
| 400 | Bufferbloat mitigation | Done by the platform (default) | Same as #398 | |

## 41. SQL execution

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 401 | Extended statistics | Not needed for us (now) | No `create statistics` in any migration; the one known bad plan was fixed with fresh plans per call (0128, `plan_cache_mode = force_custom_plan`) | Add one only when the slow-question list shows a plan that guesses rows badly on two linked columns (for example store and status on orders). |
| 402 | Join-order optimisation | Done by the platform (default) | The planner chooses; nothing switched off | Nothing to build. |
| 403 | Subquery decorrelation | Done | 0061: "each figure worked out once for all locations (grouped), not once per location"; Postgres flattens simple subqueries itself | Reports no longer repeat a question per row. |
| 404 | Semi-join optimisation | Done by the platform (default) | About 450 `exists (select` checks, which Postgres runs as semi-joins | Nothing to build. |
| 405 | Anti-join optimisation | Done | About 348 `not exists (select`; only 2 `not in (select` (0099:168, 0108:41), both on the small stores table with ids that are never empty | Exclusions are written the fast and safe way. |
| 406 | Sort-memory tuning | Partly; Do at the move | Same as #103: `work_mem` 8 MB (`stack.mjs:515`), 16 MB for the analytics role (0091:176); 16 MB at the move (checklist 2) | Bigger sorts stay in memory on the 32 GB server. Whether any sort spills to disk is not watched yet (point 120). |
| 407 | Hash-operation memory tuning | Done by the platform (default) | Postgres 17 gives hashes twice `work_mem` (`hash_mem_multiplier` 2.0, not changed) | Follows `work_mem` at the move. |
| 408 | Predicate sargability (conditions that can use an index) | Partly | Most filters match their indexes (expression indexes, #126). New finding: the cash reconciliation turns each payment's time into an India date before comparing (`0020_staff_locations.sql:198` and `:205`), so the index made for it (`payments_cod_collected_idx`, 0142:177) cannot be used for the day | The cash page reads every cash-on-delivery payment ever made, each time it opens; see "Problems found (341-1170)" 7. |
| 409 | Redundant sort elimination | Done by the platform (default) | Postgres skips a sort when an index already gives the order | Nothing to build. |
| 410 | Early aggregation | Done | 0061 (refunds summed per order in one pass); 0128 (opening balances summed per item from the index alone) | Reports add up early and carry few rows forward. |

## 42. PostgreSQL internals

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 411 | Shared buffer tuning | Do at the move | Same as #103: `shared_buffers` left at the image default; about 4 GB on the 32 GB server (checklist 2, point 92) | The database's own memory grows with the machine. |
| 412 | Effective cache-size estimate | Do at the move | Same as #103: 2 GB today (`stack.mjs:515`), about 12 GB on the server (checklist 2) | The planner learns the server has much more file cache. |
| 413 | Maintenance memory tuning | Do at the move | Same as #103: 256 MB today, 512 MB on the server (checklist 2) | Index builds and clean-up run faster. |
| 414 | Autovacuum worker tuning | Done by the platform (default) | Same as #86: autovacuum on with Postgres 17 defaults (3 workers); no per-table settings in any migration; busy tables are point 78 | Fine today; point 78 covers rider positions, stock holds, rider waits and Home packages. |
| 415 | Parallel vacuum | Not needed for us | Only a hand-run `VACUUM` uses it; our tables are cleaned by autovacuum in seconds | |
| 416 | Visibility-map maintenance | Done by the platform (default) | Postgres 17 also cleans tables that only receive new rows (stock lines, usage events, speed samples), which keeps their pages marked "all visible" | The covering index of 0128 keeps answering from the index alone. |
| 417 | Freeze scheduling | Done by the platform (default) | Default freeze settings; at our write rate the safety limit is years away | Nothing to build. |
| 418 | Temporary file spill reduction | Partly | `work_mem` set (#406), but spills are not watched: the weekly list keeps only calls, time and rows from `pg_stat_statements` (`0152_speed.sql:319-320`), not `temp_blks_written`; `log_temp_files` is not set | We would not know if a report starts writing to disk; see point 120. |
| 419 | Page locality (CLUSTER) | Not needed for us (now) | History tables are written in time order already; BRIN and monthly tables (#123, #7) are the later step | |
| 420 | WAL compression | Do at the move (check) | Not in `DB_SETTINGS` or any migration; off by default in Postgres 17 | One reload setting that writes less to the disk after each checkpoint; see point 125. |

## 43. Distributed databases

Not needed for us: one database (point 31). The read-copy rows belong to point 29.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 421 | Shard-key optimisation | Not needed for us | Same as #8 (point 31) | |
| 422 | Co-located joins | Not needed for us | One database | |
| 423 | Follower reads | Planned (point 29) | Same as #9: heavy reports from a copy, with the second server | |
| 424 | Adaptive replica selection | Not needed for us | One copy at most | |
| 425 | Partition splitting | Not needed for us | No shards | |
| 426 | Partition merging | Not needed for us | No shards | |
| 427 | Distributed secondary indexes | Not needed for us | One database | |
| 428 | Replica lag-aware routing | Planned (point 29) | Comes with the copy for reports; money and stock always read the main database | |
| 429 | Online shard rebalancing | Not needed for us | No shards | |
| 430 | Bounded-staleness reads | Done | Same as #77: descriptions may be up to 5 minutes old, Home prices up to 30 s; price, stock and payments always live | |

## 44. Key-value stores

Not needed for us: Postgres is not a key-value or LSM store (#277).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 431 | SSTable indexing | Not needed for us | No LSM store | |
| 432 | Compaction strategy | Not needed for us | Same | |
| 433 | Memtable sizing | Not needed for us | Same | |
| 434 | Block cache tuning | Do at the move | Same as #411 (Postgres's block cache is `shared_buffers`) | |
| 435 | Key-prefix compression | Not needed for us | Postgres 13+ already removes repeated index keys by itself | |
| 436 | Tombstone management | Done by the platform (default) | Same as #86: autovacuum removes deleted rows | |
| 437 | Multi-get operations | Done | Same as #41: lists asked for in one call (`useLocalNames`, Home packages) | |
| 438 | Key distribution | Not needed for us | One node | |
| 439 | Value-log separation | Done by the platform (default) | Same as #223: Postgres stores big values (Home packages) apart, compressed | |
| 440 | Range-scan optimisation | Done | Time-ordered indexes, e.g. `stock_movements_item_time_idx` (0128), `speed_samples_at` (0152) | |

## 45. Big data

Not needed for us: no Spark or data cluster. The AI workshop's analytics store is a set of Parquet files on the
laptop (#228). Two rows apply.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 441 | Adaptive query execution | Not needed for us | No cluster engine | |
| 442 | Broadcast joins | Not needed for us | Same | |
| 443 | Shuffle partition tuning | Not needed for us | Same | |
| 444 | Skew join handling | Not needed for us | Same | |
| 445 | Dynamic partition pruning | Not needed for us | Same as #122 | |
| 446 | Predicate elimination | Done by the platform (default) | Postgres drops conditions it can prove | |
| 447 | Column pruning | Done | The analytics views list only the columns the models need, with no phone or address (`0091_ai_workshop.sql`, e.g. `analytics.customers`) | Smaller copies, and privacy kept. |
| 448 | File compaction | Done | Each analytics table is rewritten as one file each night (`write_table`, `ai/common/tables.py:54`) | No pile of small files. |
| 449 | Data-skipping indexes | Done by the platform (default) | Parquet keeps per-block summaries by itself | |
| 450 | Approximate aggregation | Not needed for us | Reports must be exact | |

## 46. ETL (copying data for analysis)

The nightly snapshot (`ai/analytics/snapshot.py`) is already built the right way.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 451 | Incremental ETL | Done | "after the first night copies only what changed since the last snapshot" (`snapshot.py` header) | The live database does little work each night. |
| 452 | High-water-mark extraction | Done | Each table's own time column and a saved watermark, with an hour of overlap (`state.json`, `snapshot.py:179-203`) | |
| 453 | Pipeline stage parallelisation | Not needed for us | Tables are copied one at a time on purpose, with pauses and a wait while the database is busy (`_wait_if_busy`) | Staying light matters more than finishing fast. |
| 454 | Transformation pushdown | Done | The shaping is done in the database's `analytics` views (0091) | |
| 455 | Intermediate-result reuse | Done | The models read the merged `current` tables, not the database | |
| 456 | Columnar file formats | Done | Same as #228: Parquet | |
| 457 | Schema projection | Done | Same as #447 | |
| 458 | Dependency graph optimisation | Not needed for us | A short fixed nightly order | |
| 459 | Checkpoint reuse | Done | The watermark is saved after each table (`snapshot.py:213`), so a stopped run starts again where it was | |
| 460 | Incremental data validation | Not needed for us | Row counts per night in `manifest.json`; the nightly proof of the live data is point 47 | |

## 47. Streams

Not needed for us: no stream processor. Live updates come from Supabase Realtime and database triggers (#73, #71).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 461 | Incremental checkpoints | Not needed for us | No stream processor | |
| 462 | Unaligned checkpoints | Not needed for us | Same | |
| 463 | Watermark tuning | Not needed for us | Same | |
| 464 | Window-size optimisation | Not needed for us | Same | |
| 465 | Window pre-aggregation | Not needed for us | Same | |
| 466 | Operator chaining | Not needed for us | Same | |
| 467 | Stateful operator partitioning | Not needed for us | Same | |
| 468 | State TTL management | Partly | Same as #90: old rows removed on a timer (usage events 400 days, speed samples 120 days, purges 7 days, 0152:605-609) | |
| 469 | Asynchronous enrichment | Done | Same as #31: pushes, refunds and rider picking after the order commits | |
| 470 | State backend selection | Not needed for us | Postgres holds all state | |

## 48. Message queues

Our queues are database tables claimed with `skip locked` (#72); no Kafka (point 31). Rows about brokers'
partitions and consumer groups do not apply.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 471 | Producer linger (send in batches) | Done | The apps send usage events in batches of up to 20, or every 5 seconds (`packages/api/src/analytics.ts:47-69`) | |
| 472 | Consumer fetch size | Done | Same as #248: refunds 10 per call, riders waiting up to 100 a minute, purges 300 per take (`cloudflare-purge/index.ts:44`) | |
| 473 | Message batch compression | Not needed for us | Small messages | |
| 474 | Partition count | Not needed for us | No broker | |
| 475 | Consumer group scaling | Not needed for us | One worker per queue is enough | |
| 476 | Acknowledgement tuning | Not needed for us | A job is done when its row changes in the same transaction | |
| 477 | Cooperative rebalancing | Not needed for us | No broker | |
| 478 | Lag-based scaling | Partly | Alerts on queues that wait too long: page purges (`catalog_purge_alert_json`, 0152) and riders waiting (0156); no automatic scaling (one server) | Staff see a stuck queue. |
| 479 | Prefetch limits | Done | Same as #472 | |
| 480 | Poison-message isolation | Done | A refund stops after 6 tries and is marked failed (`0011:267`, `:286`); a purge that fails is retried with an alert and does not block the others (`cloudflare-purge/index.ts:64-71`) | One bad job never blocks the rest. |

## 49. Several regions

Not needed for us: one city, one server (point 31). Three rows are already true through Cloudflare or the move.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 481 | Regional request routing | Done by the platform (default) | Same as #58: Cloudflare sends each visitor to its nearest site | |
| 482 | Active-active deployment | Not needed for us | Point 31 | |
| 483 | Regional write ownership | Not needed for us | One database | |
| 484 | Locality-aware replication | Not needed for us | One database | |
| 485 | Data residency | Done (after the move) | The server is in Mumbai (`infra/production/README.md`), so customers' data stays in India | Fits the DPDP Act. |
| 486 | Geo DNS routing | Done by the platform (default) | Same as #52 | |
| 487 | Failover pre-warming | Planned (points 52, 54) | A second, smaller server and one command to take over | |
| 488 | Cross-region traffic minimisation | Do at the move (check) | The AI laptop (Hyderabad) and the owner's PC (backups) are reached over Tailscale; `server-setup.sh` opens 41641/udp so the link can be direct | If Tailscale falls back to a relay, AI answers and backup copies take a detour; see point 124. |
| 489 | Regional dependency placement | Done | Database, API, functions, road map and map tiles all on one server in Mumbai; payments (Cashfree) in India | |
| 490 | Availability-zone-aware routing | Not needed for us | One server | |

## 50. Service mesh and proxies

Not needed for us as a mesh: no microservices (point 31). Our one proxy is the Supabase gateway (Kong), set up
by the Supabase CLI; one row ties to the connection finding (#379).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 491 | Ambient service mesh | Not needed for us | No mesh | |
| 492 | Proxy filter-chain optimisation | Done by the platform (default) | The CLI's gateway runs only two plugins (`request-transformer`, `cors`) | |
| 493 | Connection pool isolation | Planned (point 27) | Same as #94: lanes per service with reserved lines | |
| 494 | Least-request load balancing | Not needed for us | One copy of each service | |
| 495 | Outlier detection | Partly | Same as #93: the road map is skipped 15 s after a failure | |
| 496 | Locality-weighted balancing | Not needed for us | One server | |
| 497 | Proxy buffer optimisation | Done by the platform (default) | The CLI sets the gateway's buffers (`KONG_NGINX_PROXY_PROXY_BUFFERS` "64 160k") | Big answers such as Home packages are buffered without disk. |
| 498 | Upstream connection pre-warming | Done | Same as #60: the tunnel stays connected | |
| 499 | Service discovery caching | Done by the platform (default) | The gateway keeps container addresses for a few seconds (`KONG_DNS_VALID_TTL`) | |
| 500 | Incremental configuration distribution | Not needed for us | One gateway | |

## 51. Virtual machines

The Hostinger KVM 8 is itself a virtual machine; the host is Hostinger's. One row is worth a check at the move:
shared processors (#505).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 501 | SR-IOV | Not needed for us | The provider's choice | |
| 502 | Virtio drivers | Done by the platform (default) | KVM servers use virtio disks and network cards; Ubuntu 24.04 has the drivers built in | |
| 503 | Device passthrough | Not needed for us | No special hardware | |
| 504 | vCPU topology | Not needed for us | CPU is not our limit (#104) | |
| 505 | CPU overcommit control | Do at the move (check) | A VPS shares the physical processors with other customers; nothing in `server-setup.sh` or the README measures "steal" time | If neighbours take our processor time, answers slow down with no change on our side; see point 124. |
| 506 | Memory ballooning | Not needed for us | Fixed 32 GB plan; checked with `free -g` at the move | |
| 507 | Paravirtualised storage | Done by the platform (default) | Same as #502 | |
| 508 | Snapshot-chain consolidation | Not needed for us | Our backups are our own nightly copies (`ration-backup.timer`), not a chain of server snapshots | |
| 509 | MicroVM deployment | Not needed for us | One long-running server | |
| 510 | Hypervisor scheduling | Not needed for us | The provider's | |

## 52. Cloud capacity

One fixed server, so automatic scaling does not apply. The rows that apply are point 27's switch and the
"rush window".

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 511 | Resource bin packing | Not needed for us | Everything runs on one server | |
| 512 | Instance rightsizing | Planned (point 91) | Same as #23: KVM 8 chosen from the load test (memory was the limit at 800 people) | |
| 513 | Predictive scaling | Not needed for us | Fixed capacity; preparing for a known rush is #514 | |
| 514 | Scheduled scaling | Planned (point 77) | The "rush window": background work paused and Home packages built just before a known festival | |
| 515 | Multi-metric autoscaling | Not needed for us | Nothing to add automatically | |
| 516 | Autoscaling hysteresis | Planned (point 27) | The pooler switches on only after 70% for 2 minutes | No flapping on a short burst. |
| 517 | Scale-in stabilisation | Planned (point 27) | The pooler is switched off by hand only | |
| 518 | Burst-capacity management | Partly | Fixed server with headroom (KVM 8), 4 GB swap, the store busy rule (0081); but the gateway and live-update ceilings are low (#379) | A burst of open order screens hits the gateway before the server; see point 99. |
| 519 | Hardware-aware placement | Done | Same as #29: AI on the owner's laptop, vision on the server's processor (ONNX), the shop on the server | |
| 520 | Interference-aware scheduling | Partly; Planned (point 94) | Same as #29: test system on the laptop; the AI snapshot waits while the database is busy (`snapshot.py` `_wait_if_busy`); memory ceilings are point 94 | |

## 53. Cost of watching (observability)

We have no tracing system (#112). What we have is light: phone events are batched, server timings are written
after the answer, and the labels are few. Two gaps: logs on the server are never trimmed, and every server
function call makes one extra database write.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 521 | Head-based trace sampling | Not needed for us | No tracing (#112) | |
| 522 | Tail-based trace sampling | Not needed for us | Same | |
| 523 | Adaptive telemetry sampling | Not needed for us (now) | Every server function call is recorded, one row each (`timing.ts:13-20`, `speed_log_server`, `0152_speed.sql:226`) | Fine at launch; see point 121 for the signal. |
| 524 | Metric cardinality reduction | Done | Timings labelled only by function or screen name (`^[a-z0-9-]{1,40}$`, 0152:223); screen timings carry no user (0152:165) | The speed tables stay small and private. |
| 525 | Log-level optimisation | Done by the platform (default) | Default log levels; each function writes one short line per call (`timing.ts` header) | |
| 526 | Telemetry export batching | Partly | Phone events batched (`analytics.ts:47-69`); server timings one write per call | See point 121. |
| 527 | Log compression and rotation | Do at the move | Docker's container logs are capped (`server-setup.sh:204`), but the logs of the parts started as processes (website, Consoles, edge functions, tunnel) are appended forever (`scripts/system/procs.mjs:287-289`), as are `server.log`, `watch.log` and `ai-check.log`; nothing trims them | On a server that runs for months they only grow; see point 124 (with point 69). |
| 528 | Metric aggregation at source | Partly | The weekly slow list keeps 10 rows a week (0152); server timings are stored raw and the speed page works out the 95th percentile from them (0152:672) | |
| 529 | Continuous profiling sampling | Not needed for us | No profiler (#111) | |
| 530 | Telemetry workload isolation | Done | Timings are written after the answer (`EdgeRuntime.waitUntil`, `timing.ts:67`) and a failed write is ignored; the slow list runs once a week | Measuring never slows a customer. |

## 54. Performance analysis and testing

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 531 | Critical-path analysis | Partly; Planned (point 26 B) | `Server-Timing` gives each function's total only (`timing.ts`); no step times inside Place order; "fewer trips" is point 26 B (measure first) | |
| 532 | Flame graphs | Not needed for us (now) | Same as #111: profile when a target goes red | |
| 533 | Off-CPU profiling (waiting time) | Partly | Waits on outside services are visible in `Server-Timing`; waits on locks are not logged (`log_lock_waits` is not in `DB_SETTINGS`) | A queue on one hot row (the coupon, #180) would not show anywhere; see point 120. |
| 534 | CPU hardware counters | Not needed for us | A VPS usually hides them; CPU is not our limit | |
| 535 | Queueing-model analysis | Not needed for us | The load test measures directly; the store busy rule (0081) already limits orders per rider | |
| 536 | Capacity saturation testing | Partly | Same as #116: 800 passed, the breaking point is unknown, and the tunnel path is untested (point 89) | |
| 537 | Open-loop load testing | Not done but worth it (before the first festival) | The load test is closed: each simulated person waits for an answer, then pauses 2 to 6 s (`engine.mjs` header, `think`, line 160) | When the server slows, the test sends fewer requests, while a real festival crowd keeps arriving; see point 116. |
| 538 | Coordinated omission correction | Partly | Times are measured per request and kept as 50th, 95th and 99th percentiles (`engine.mjs:80`), from when each request was actually sent | A slow server looks a little better than a crowd would feel it; fixed with #537. |
| 539 | Production traffic replay | Not needed for us | The load test plays realistic visits (`engine.mjs` header); recording real customers' requests would raise privacy questions | |
| 540 | Canary performance comparison | Planned (points 36, 30) | Demo store first for 30 minutes after each release (point 36); a speed gate on releases (point 30) | |

## 55. Advanced browser execution optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 541 | Long-task decomposition | Not needed for us (now) | No heavy work in the browser (same as #167); CI times the website on a 4x slower phone (`ci.yml`, "Timing pass on a slowed phone") | Look again only if target 7 (first page under 2.5 s) goes red. |
| 542 | Idle-time scheduling | Done | Usage events and page timings are queued and sent in batches when the tab is hidden or at the first tap (`apps/web/src/lib/analytics.ts`, `apps/web/src/lib/speed.ts`) | Sending them never competes with drawing the page. |
| 543 | Asynchronous script loading | Done | Turnstile loaded with `async`, only on the login and waitlist forms (`apps/web/src/components/auth/HumanCheck.tsx:25-27`); payment scripts added by code, which never blocks the page (`apps/web/src/lib/payments.ts:25-33`); Next.js's own scripts do not block | Only the tiny theme script runs first, on purpose, so dark mode never flashes white (`apps/web/src/app/layout.tsx`). |
| 544 | Deferred script execution | Done by the platform (default) | Next.js runs the page code after the HTML has arrived | Nothing to build. |
| 545 | DOM-size reduction | Same as #68: Partly | The website's long category pages draw every loaded card; point 97 | |
| 546 | CSS containment | Not needed for us | Point 97 (draw only the cards on screen) covers the one long list | |
| 547 | Content-visibility optimisation | Planned (point 97) | No `content-visibility` in `apps/web/src` | One CSS line on the cards is the cheapest first step of point 97. |
| 548 | GPU-composited animations | Done by the platform (default) | Only Tailwind's `animate-pulse` (fading), `animate-spin` and `animate-ping` (moving), which browsers run off the main thread; no own animations in `globals.css` | Nothing to build. |
| 549 | WebAssembly acceleration | Not needed for us | No heavy computing in the browser | |
| 550 | JavaScript dependency elimination | Done | The website uses 7 runtime packages (`apps/web/package.json`); the map library (about 1 MB) loads only where a map is shown (`next/dynamic`), the QR code maker only on `app/download/page.tsx` | Everyday pages download no map code. |

## 56. Advanced mobile device optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 551 | Android Startup Profiles | Same as #312: Not needed for us (now) | Hermes bytecode already (#212) | |
| 552 | R8 code optimisation | Not done but worth it (before the Play Store launch build) | No `expo-build-properties` plugin in `apps/mobile/app.json` or `apps/rider/app.json`, so release builds keep Expo's default: no code shrinking | A smaller download and a slightly quicker start; see point 114. |
| 553 | Resource shrinking | Not done but worth it (with #552) | Same as #552 | Same setting, same test. |
| 554 | Bitmap memory optimisation | Done by the platform (default) | `expo-image` decodes each photo at the size it is drawn (`apps/mobile/src/components/catalog/ProductImage.tsx`); photo cache capped at 250 MB (point 24) | Memory is fine; the download is still the full photo (point 76). |
| 555 | Bitmap reuse | Done by the platform (default) | `recyclingKey` on product photos (`ProductImage.tsx:54`); FlashList reuses rows (#40) | |
| 556 | Dynamic feature modules | Not needed for us | Expo apps ship as one bundle; fixes arrive as over-the-air updates (`updates.url` in `app.json`) | |
| 557 | Mobile network request scheduling | Partly | Done: requests wait while offline (`onlineManager`, `apps/mobile/src/lib/online.ts`); timed refreshes stop when their screen closes; the login refresh pauses in the background (`apps/mobile/src/lib/supabase.ts`). Not done: React Query is not told when the app goes to the background (no `focusManager` linked to `AppState` in either app), so timed refreshes (Home every 60 s, tracking every 20 s) rely on the phone pausing the app | Fine now; link the two if battery complaints or background traffic show up. |
| 558 | Wake-lock minimisation | Done | No keep-awake in either app; the rider app's location service runs only while the rider is online, with its notification (`apps/rider/src/lib/location.ts:95-101`) | |
| 559 | Device-capability adaptation | Partly | The opening animation follows the phone's "reduce motion" (`OpeningAnimation.tsx`); microphone features show only where the phone can listen; nothing changes for slow or low-memory phones | Small photos for the app (point 76) is the change that helps low-end phones most. |
| 560 | Application state restoration | Same as #311: Done | Home package, cart, location and language kept on the phone (`persist` in `apps/mobile/src/stores/homePackage.ts`, `cart.ts`, `location.ts`, `language.ts`) | Nothing sensitive (point 20). |

## 57. Gaming and graphics rendering optimisation

Not needed for us: no game and no 3D drawing. The maps draw themselves from vector tiles (MapLibre), which already
handle their own detail per zoom level.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 561 | Occlusion culling | Not needed for us | No 3D | |
| 562 | Frustum culling | Not needed for us | Same | |
| 563 | Level-of-detail rendering | Not needed for us | Same; map tiles come per zoom level by design | |
| 564 | Mesh simplification | Not needed for us | Same | |
| 565 | GPU instancing | Not needed for us | Same | |
| 566 | Static draw-call batching | Not needed for us | Same | |
| 567 | Texture atlasing | Not needed for us | Same | |
| 568 | Shader optimisation | Not needed for us | Same | |
| 569 | Baked lighting | Not needed for us | Same | |
| 570 | Dynamic resolution scaling | Not needed for us | Same | |

## 58. Multiplayer gaming and simulation optimisation

No game, but four ideas have a shopping twin, checked as repeats.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 571 | Client-side prediction | Same as #70: Done | Add to cart changes the phone's cart at once (`apps/mobile/src/stores/cart.ts`) | |
| 572 | Server reconciliation | Same as #193: Done | The server re-checks the cart at Place order; a changed total is shown, never charged silently (`PRICE_CHANGED`, 0141) | |
| 573 | Entity interpolation | Not needed for us (now) | The rider's marker jumps to each new position (every 10 s on a delivery, `apps/rider/src/lib/location.ts:45`); the maps move only the camera (`easeTo`, `apps/mobile/src/components/orders/LiveMap.tsx:46`) | A smooth glide is a nicety; look again with point 28. |
| 574 | Interest management | Same as #197: Partly; Planned (point 28) | The rider app and the Console listen to every order change | |
| 575 | Adaptive network tick rates | Same as #320: Done | Rider position every 10 s on a delivery, 30 to 60 s otherwise (`location.ts:38-97`) | |
| 576 | State snapshot compression | Not needed for us | Small updates | |
| 577 | Broad-phase collision detection | Not needed for us | | |
| 578 | Spatial partitioning | Same as #125: Done | Map index for stores (0001); riders filtered by distance (`st_dwithin`, `core.free_rider_near`, 0150) | |
| 579 | Entity-component-system | Not needed for us | | |
| 580 | Physics substep tuning | Not needed for us | | |

## 59. Video streaming and encoding optimisation

Not needed for us: no video in the product (same as #301 to #304).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 581 | Per-title encoding | Not needed for us | No video | |
| 582 | Content-aware encoding | Not needed for us | Same | |
| 583 | Encoding ladder optimisation | Not needed for us | Same | |
| 584 | Codec selection | Not needed for us | Same | |
| 585 | GOP-size optimisation | Not needed for us | Same | |
| 586 | Parallel video transcoding | Not needed for us | Same | |
| 587 | Chunked media delivery | Not needed for us | Same | |
| 588 | Common media packaging | Not needed for us | Same | |
| 589 | Playback buffer tuning | Not needed for us | Same | |
| 590 | Video segment prefetching | Not needed for us | Same | |

## 60. Voice, audio and video-call optimisation

Not needed for us: no calls run through our system. The store calls the customer from its own phone (photo orders,
`packages/api/src/photoCall.ts`), and the shopping assistant's speech is turned into text on the phone
(`expo-speech-recognition`).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 591 | Adaptive jitter buffers | Not needed for us | No calls | |
| 592 | Audio codec bitrate adaptation | Not needed for us | Same | |
| 593 | Discontinuous transmission | Not needed for us | Same | |
| 594 | Forward error correction | Not needed for us | Same | |
| 595 | Packet-loss concealment | Not needed for us | Same | |
| 596 | Selective Forwarding Unit | Not needed for us | Same | |
| 597 | Simulcast | Not needed for us | Same | |
| 598 | Scalable video coding | Not needed for us | Same | |
| 599 | Media-server regional placement | Not needed for us | Same | |
| 600 | ICE candidate prioritisation | Not needed for us | Same | |

## 61. Advanced search engine optimisation

Our search is Postgres itself (point 31 skips a search engine). Rows about engine internals are handled by Postgres.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 601 | Search shard routing | Same as #190: Done | Every search reads only that store's shelf (`search_products` joins `store_stock` for the store, 0087:886) | One database, no shards. |
| 602 | Search index sorting | Not needed for us | Small result sets | |
| 603 | Search refresh interval tuning | Done by the platform (default) | Postgres updates the search indexes in the same transaction as the product change | A new or renamed product can be found at once. |
| 604 | Search segment merging | Done by the platform (default) | Postgres folds the search index's pending list in during autovacuum (#86) | |
| 605 | Filter-context optimisation | Done | Ranking runs only on products active and listed at that store (`join public.store_stock ... and i.listed`, `where p.is_active`, 0087) | Fine for a store's few thousand items. |
| 606 | Doc-value optimisation | Not needed for us | Postgres sorts small result sets in memory | |
| 607 | Search query rewriting | Done | Customer words mapped to catalogue words (Telugu, Hindi, everyday names: `search_words`, `search_terms`, 0041, 0104, 0105); typed text read by `websearch_to_tsquery`; brand words weighted lower (0105) | "rava" finds sooji. |
| 608 | Top-K retrieval | Done | `order by ... limit p_limit` (40 by default, 100 from the app, `apps/mobile/src/app/search.tsx:215`) | New finding: a search then makes two more trips, one after another (product groups, then sizes: `packages/api/src/catalog.ts:495-516`, `sizesFor` at :314-329); the category page the same (:452-475). See point 100. |
| 609 | Search aggregation precomputation | Partly | The category list is prepared in the store's Home package (0148:396); a category page's brand list and veg mark are counted on each page call (`browse_products`, `catalog.ts:452-465`) | Fine at a store's size. |
| 610 | Fuzzy-search expansion limits | Partly | Spelling-tolerant matching uses Postgres's default threshold (0.3); customer words match whole words only (0105); the AI path cuts each term to 80 characters and 30 rows (0108:154). The typed search goes to the database at any length (`catalog.ts:495`; no `maxLength` in `search.tsx`) | Low risk: the database's time limit stops a very long text; a 100-character cap would be one line. |

## 62. Recommendation engine optimisation

Our "recommendations" are fixed rules the owner sets in Console > Settings > Home rows (not AI, 0118).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 611 | Candidate pruning | Done | Pairs need at least "pair_min_orders" orders together, combos "combo_min_orders" (`home_row_settings`, 0118) | |
| 612 | Multi-stage ranking | Done | Nightly pairs, combos and trending (0118), then at read time only listed, in-stock items with a photo (`core.discover_row`, 0118) | |
| 613 | Offline recommendation generation | Same as #89: Done | `ration-discover-nightly` at 02:22 India time (0118:396); Home packages built by the minute job (0148) | |
| 614 | Incremental recommendation updates | Partly | Home packages rebuild only the stores marked as changed (0148); bought-together tables are rebuilt in full each night (`core.discover_refresh` per store, 0118) | Seconds at our size; fine. |
| 615 | Online feature-store optimisation | Not needed for us | The nightly tables are read by index (`discover_pairs_rank`, `discover_combos_store`, 0118) | |
| 616 | Embedding precomputation | Done | One picture fingerprint per catalogue photo, made ahead (`product_photo_fingerprints`, 0076); Lens works out only the customer's photo at request time | |
| 617 | Two-tower retrieval | Not needed for us | Fixed rules, not models (0118 header) | |
| 618 | Popularity-based fallback | Done | "Popular in {area} this week" and the store's best sellers in Kitchen basics (0148:457-474); a row with too few items hides itself (0118) | A new customer still sees full rows. |
| 619 | Category-restricted candidates | Done | Kitchen basics from the kitchen departments (0148:457); combo names matched by category (`combo_names`, 0118) | |
| 620 | Lightweight re-ranking | Done | Re-sorted at read time by stock and rank (`core.discover_row`, 0118) | |

## 63. AI agent orchestration optimisation

Our AI features are single requests with fixed steps around them, not free-running agents. AI only suggests (company
rule).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 621 | Parallel tool execution | Partly | Together: list lines matched (`ai-assist/vision.ts:177`), a photo's fingerprint and text read (`vision.ts:319`), the admin assistant's reads (`ai-assist/admin.ts:533-568`). One after another: "Ask your data" reads its up to three reports in turn (`ai-assist/ask_data.ts:87-91`) | About a second saved per owner's question if read together; small, Console only. |
| 622 | Deterministic workflow substitution | Done | Fixed rules first, AI only for what they cannot do: shopping-list lines (`ai-assist/index.ts:162-178`), assistant intents by phrase when no AI answers (`intents.ts`, `RULES`), support triage (`support.ts`) | Fewer and shorter AI calls. |
| 623 | Tool-call result caching | Partly | Within one question, reports already read are reused when the next AI route is tried (`fetched`, `ask_data.ts:89`); nothing kept between questions | Right as it is: figures must be fresh. |
| 624 | Agent context pruning | Done | Text budget per route (12,000 characters for the laptop model, 60,000 for the cloud ones: `providers.ts:43, 107, 174`); report digests (`digests.ts`); personal data removed (`redact`, `util.ts:69`) | Also keeps prompts inside the privacy rule. |
| 625 | Agent task decomposition | Not needed for us | Short jobs | |
| 626 | Agent step-budget enforcement | Done | At most 3 reports and two AI calls per question (`ask_data.ts:86`); an output cap on every call (`providers.ts`); monthly AI budget (`ai_begin_checks`, #270) | |
| 627 | Speculative tool execution | Not needed for us | | |
| 628 | Agent intermediate-state reuse | Done | Same as #623 within a question; the AI workshop resumes its nightly jobs where they stopped (`ai/tests`, run in `ci.yml`) | |
| 629 | Agent routing by complexity | Same as #209: Done | Rules, then the laptop model, then a cloud route, per feature (0097, `providers.ts`) | |
| 630 | Agent handoff minimisation | Not needed for us | No chain of agents | |

## 64. Retrieval-Augmented Generation (RAG) optimisation

We keep no document library for AI to search; the "retrieval" is product search for the assistant and Lens. The rows
about document chunks do not apply.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 631 | Document chunk-size optimisation | Not needed for us | No documents searched | |
| 632 | Chunk-overlap optimisation | Not needed for us | Same | |
| 633 | Metadata prefiltering | Done | Candidates only from the customer's store, orderable, within the budget and the veg choice (`ai_store_candidates`, 0108:127-157) | |
| 634 | Hybrid retrieval | Done | Search mixes word search, spelling-tolerant match, customer words and brand match (0087); Lens mixes the picture fingerprint with the text read on the pack (`vision.ts:319`, 0076) | |
| 635 | Hierarchical retrieval | Not needed for us | | |
| 636 | Retrieval query embedding caching | Not needed for us | The customer's photo is not kept (privacy); each photo is new | |
| 637 | Contextual compression | Partly | Each report goes with a plain digest (`digests.ts`), but its data is cut at a character count, which can stop mid-row (`ask_data.ts:94-96`) | Fine: every figure in the answer is checked against the reports (`figures.ts`). |
| 638 | Retrieval candidate-count tuning | Done | 5 per term (at most 10), at most 25 terms, 30 rows searched per term (0108:132-154) | |
| 639 | Selective cross-encoder re-ranking | Not needed for us | | |
| 640 | Incremental vector indexing | Done | Only photos without a fingerprint (or with a changed address) are fingerprinted (0076:124-136) | |

## 65. GPU execution and accelerator optimisation

Not needed for us, as group 29: the server has no GPU. One row applies to the fine-tuning on a free cloud GPU.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 641 | CUDA stream concurrency | Not needed for us | No GPU on the server | |
| 642 | Asynchronous memory transfers | Not needed for us | Same | |
| 643 | Tensor Core utilisation | Same as #287: Done (fine-tuning only) | Trains in 16-bit where the GPU allows (`ai/finetune/build_notebook.py:729-730`) | Off the server. |
| 644 | GPU kernel autotuning | Not needed for us | Same | |
| 645 | GPU occupancy optimisation | Not needed for us | Same | |
| 646 | GPU shared-memory optimisation | Not needed for us | Same | |
| 647 | Coalesced memory access | Not needed for us | Same | |
| 648 | GPUDirect | Not needed for us | Same | |
| 649 | GPU memory pool reuse | Not needed for us | Same | |
| 650 | Warp-divergence reduction | Not needed for us | Same | |

## 66. Machine learning training and deployment optimisation

Small forecast models train at night on the processor; the local AI model is fine-tuned with LoRA on one free cloud
GPU (`ai/README.md`, `ai/finetune`). Rows for many GPUs do not apply.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 651 | Training data prefetching | Not needed for us | Small data sets | |
| 652 | Parallel data loading | Not needed for us | Same | |
| 653 | Distributed data parallelism | Not needed for us | One GPU | |
| 654 | Fully sharded data parallelism | Not needed for us | Same | |
| 655 | Gradient accumulation | Done (fine-tuning only) | `gradient_accumulation_steps=max(1, 8 // TRAIN_BATCH)` (`build_notebook.py:716`) | |
| 656 | Activation checkpointing | Done (fine-tuning only) | `use_gradient_checkpointing` (`build_notebook.py:673`), with 4-bit loading and an 8-bit optimiser (:391, :721) | Fits a free GPU. |
| 657 | Gradient communication compression | Not needed for us | One GPU | |
| 658 | Communication-computation overlap | Not needed for us | Same | |
| 659 | Operator graph optimisation | Done by the platform (default) | ONNX Runtime optimises the model graph by itself (vision service, `services/vision/app.py`) | |
| 660 | Inference-engine compilation | Same as #201: Done | 4-bit model file for the local engine; vision on ONNX Runtime with 2 threads per model (`VISION_THREADS`, `app.py:32`) | |

## 67. Payment processing performance

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 661 | Payment-intent precreation | Not needed for us | The gateway's order is opened only after Place order fixes the total (`place-order/index.ts`, step 3); the connections are warmed early instead (#60, 0156) | Opening a payment before the total is final would risk the wrong amount. |
| 662 | Asynchronous payment confirmation | Done | Webhooks (`cashfree-webhook`, `razorpay-webhook`), `verify-payment` answers "pending" for UPI still waiting, and orders unpaid after 30 minutes are checked with the gateway (`reconcileUnpaidOrders`, `_shared/payments.ts:131`) | The customer never waits on the screen for a slow bank. |
| 663 | Indexed payment reference lookup | Done | `payments_provider_order_idx`, `provider_payment_id unique` (0001:300-310); `webhook_events` (0003) | |
| 664 | Payment reconciliation batching | Done | 20 unpaid orders and 10 refunds per worker run (`stale_unpaid_orders` with `p_limit: 20`, `processDueRefunds` limit 10, `_shared/payments.ts`) | |
| 665 | Incremental ledger reconciliation | Partly | Only orders still unpaid are checked (`payments.ts:131`); matching Cashfree's settlements to the books is by hand (TODO, settlement check in Cashfree's dashboard) | Fine at launch size. |
| 666 | Payment-provider SDK reuse | Done | No gateway package on the server (plain calls, `_shared/cashfree.ts`); the website loads Cashfree's script once (`ready()` check, `apps/web/src/lib/payments.ts:25-35`); the app warms its payment browser (#60) | |
| 667 | Payment status transition optimisation | Same as #192: Done | `confirm_payment` records each payment once (`_shared/payments.ts` header) | |
| 668 | Payment session reuse | Done | Pay again on an order whose Cashfree checkout is still open and for the same amount gets the same checkout (`pay-order/index.ts:57-75`) | Trying again never charges twice. |
| 669 | Settlement workload isolation | Done | Refunds and reconciliation run in `payments-worker` every 5 minutes, never inside checkout (`ration-payments-worker`) | Shares the function workers with checkout until point 27's lanes. |
| 670 | Risk-scoring pipeline | Not needed for us | The gateway checks fraud; cash-on-delivery has fixed rules (cash off after a refused delivery, codes for big cash orders) | |

## 68. E-commerce and quick-commerce optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 671 | Product catalogue pre-aggregation | Same as #48: Done | Store and customer Home packages (0148; Business Home 0154) | Search and category pages are not prepared yet (point 100). |
| 672 | Store-specific inventory projections | Done | `store_stock` per store, stock shown capped at 50 (0087); inventory per location (0029) | |
| 673 | Precomputed delivery serviceability | Done | Worked out on request with the map index (`find_serving_store` inside `serving_store`, 0141:329); the app keeps the answer per rounded location (`queryKeys.servingStore`, `apps/mobile/src/lib/query.ts`) | Precomputing adds nothing for one city. |
| 674 | Promotion rule compilation | Not needed for us | Coupons are looked up once at Place order (0141); the coupon queue is point 72 | |
| 675 | Incremental cart recalculation | Done | The cart lives on the phone; live prices are read again only when the set of items changes (`["cart-prices", source, productIds]`, `apps/mobile/src/app/cart.tsx:192`); the server works out everything again at Place order | |
| 676 | Category-tree materialisation | Done | Categories inside the store's Home package (0148:396, 588); the tree built on the phone from one list (`packages/api/src/catalogTree.ts`) | |
| 677 | Product attribute indexing | Done | Category, shelf and size-group indexes (0001:170, 0009:26, 0072:118); brand and veg filters applied inside the category's rows (`browse_products`, 0108) | |
| 678 | Inventory reservation optimisation | Same as #328: Partly | Stock held right under a row lock; coupons queue (point 72) | |
| 679 | Incremental price-list generation | Done | A price change marks only that store's Home package and that product's page (triggers in 0148, 0152); price history in `price_changes` (0078) | |
| 680 | Product variant pre-assembly | Partly | Sizes are grouped on each request with an extra lookup (`sizesFor`, `catalog.ts:314-329`, used by search, category and product pages) | Part of point 100. |

## 69. Maps, logistics and route optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 681 | A* pathfinding | Done by the platform (default) | Our own road map (OSRM) does the route search | |
| 682 | Bidirectional shortest-path search | Done by the platform (default) | OSRM searches from both ends | |
| 683 | Contraction hierarchies | Done | OSRM prepared with its multi-level method, a close cousin (`osrm-partition`, `osrm-customize`, `--algorithm mld`: `scripts/system/osrm.mjs:80-87`) | Contraction hierarchies would answer big travel tables a little faster; not needed for one city. |
| 684 | Distance matrix caching | Partly | Live-map route answers kept 30 s (`delivery-eta/eta.ts`, #11); travel tables for the 2-day plan and the morning round are asked fresh each run (`plan-two-day/travel.ts:40`) | Fine: a few tables a night. |
| 685 | Vehicle-routing heuristics | Done | Nearest neighbour, then 2-opt (`plan-two-day/planner.ts` header) | |
| 686 | Incremental route replanning | Done | The 10-minute job plans only slots with no plan; staff move one order at a time (`plan-two-day/index.ts` header) | |
| 687 | Geographic candidate filtering | Done | Only riders within the store's assign radius, seen in the last 10 minutes (`st_dwithin`, `core.free_rider_near`, 0150) | |
| 688 | Map tile caching | Partly | Our own tile server, no outside map service (`scripts/system/maptiles.mjs`); phones keep tiles they have seen (MapLibre). Not kept at Cloudflare: Cloudflare does not keep `.pbf` tiles without a rule, the guide has none (README steps 1 to 10), and every tile passes through the website's own process (`rewrites` in `apps/web/next.config.ts`) | See point 106. |
| 689 | Route geometry simplification | Done | No route lines are sent at all (`overview=false`, `delivery-eta/eta.ts:101`) | |
| 690 | GPS sampling adaptation | Same as #320: Done | 10 s on a delivery, 30 to 60 s otherwise, 5 s or 15 m while the app is open (`apps/rider/src/lib/location.ts`) | |

## 70. Advanced security-processing optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 691 | AES hardware instructions | Same as #108: Done by the platform (default) | | |
| 692 | Hardware-accelerated signature verification | Done by the platform (default) | Webhook signatures checked with the runtime's built-in crypto (`verifyCashfreeWebhook`, `_shared/cashfree.ts:255-260`) | |
| 693 | Certificate-chain caching | Done by the platform (default) | Visitors' secure connections end at Cloudflare (#154) | |
| 694 | TLS cipher-suite optimisation | Done | Minimum TLS 1.2 and always HTTPS (README Cloudflare step 2); Cloudflare picks modern ciphers | |
| 695 | OCSP stapling | Done by the platform (default) | Cloudflare | |
| 696 | TLS certificate compression | Done by the platform (default) | Cloudflare | |
| 697 | WAF rule-order optimisation | Not needed for us | One rate-limit rule (README step 3); Bot Fight Mode off on purpose (step 5) | |
| 698 | Security event deduplication | Same as #192: Done | `webhook_events` (0003) | |
| 699 | Incremental malware scanning | Not needed for us | Uploads limited by type and size per bucket (`allowed_mime_types`, `file_size_limit`: `stack.mjs`, 0011, 0015, 0144); seen only by staff and the customer | |
| 700 | Sensitive-data classification precomputation | Not needed for us | Personal data is removed from AI text on each request by fixed patterns, cheaply (`redact`, `ai-assist/util.ts:69`); riders' names become labels (`names.ts`) | |

## 71. CI/CD and software delivery performance

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 701 | Incremental compilation | Partly | Type checks run in full per package (`npm run typecheck --workspaces`); website and Console builds start without Next.js's saved build cache in CI | See point 113. |
| 702 | Build artefact caching | Not done but worth it (with point 32) | The website and Console are built twice in every run, in the "app" job and again in "e2e" (`ci.yml:27-37` and `:495-512`); no `.next/cache` kept between runs | See point 113. |
| 703 | Remote build caching | Not needed for us | One developer, one CI | |
| 704 | Parallel test execution | Done | Seven jobs run side by side (`ci.yml`); browser tests run one at a time on purpose, as they share one database (`workers: 1`, `playwright.config.ts:13`) | |
| 705 | Test impact analysis | Not needed for us (now) | Every push runs every job; no `paths` filters | Fine while the suite fits in under an hour. |
| 706 | Docker layer caching | Done | The vision image copies its package list before its code, so a code change reuses the installed packages (`services/vision/Dockerfile`) | Built on our own machine, not in CI. |
| 707 | Multi-stage container builds | Not needed for us | One small image on a slim base with its models inside (`services/vision/Dockerfile`) | |
| 708 | Dependency caching | Partly | npm packages kept (`cache: npm`, `ci.yml:18`); the test browser (`npx playwright install --with-deps chromium`, `ci.yml:476`), Python and Deno packages downloaded every run | See point 113. |
| 709 | Distributed build execution | Not needed for us | | |
| 710 | Incremental deployment | Partly; Planned (point 87) | `npm run prod -- update` rebuilds the website and Console 1 every time, with a few minutes' downtime (README "Updates") | Point 87 shortens the gap. |

## 72. Object storage and file-transfer optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 711 | Parallel object downloads | Done by the platform (default) | Browsers and `expo-image` fetch several photos at once over HTTP/2 (#54) | |
| 712 | Byte-range fetching | Not needed for us | Photos are small | |
| 713 | Object prefix distribution | Not needed for us | Photos sit on the server's own disk (Supabase Storage); Cloudflare serves most of them (rule 4) | |
| 714 | Direct-to-storage uploads | Done | Apps and Consoles upload straight to storage under the person's own login (`packages/api/src/support.ts:238`, `photoCall.ts:214`); door photos through a one-time upload link (`packages/api/src/morning.ts:356`, `apps/web/src/app/door-photo/page.tsx:63`) | No server function carries photo bytes. |
| 715 | Resumable uploads | Not needed for us | Files at most 5 to 10 MB (`file_size_limit`); door photos shrunk to 1,600 px before upload (`door-photo/page.tsx:30-40`); app photos sent at 60 to 70% quality (`apps/mobile/src/lib/photo.ts:28`) | A failed upload is simply tried again. |
| 716 | Multipart part-size tuning | Same as #280: Not needed for us | | |
| 717 | Storage transfer acceleration | Done by the platform (default) | Cloudflare carries photos to customers; backups go over Tailscale (`pc-backup.ps1`) | |
| 718 | Storage metadata caching | Done | Public photos from Cloudflare (rule 4) and the phone (point 24); private photo links made per view and kept by React Query for the screen (`queryKeys.supportPhoto`) | |
| 719 | Object lifecycle tier optimisation | Planned (TODO P, "How long data is kept") | No code deletes stored files (no storage `remove` call and no delete on `storage.objects` anywhere); private photos (door, support, list photos, supplier bills) stay forever today; the periods wait for the lawyer | Disk is no worry on the server for years. To check with that decision: whether a deleted account's photo files go too (the erase removes table rows, `core.account_erase`, 0146:529). |
| 720 | Small-object packing | Not needed for us | | |

## 73. Serialization and data encoding

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 721 | Zero-copy deserialization | Not needed for us | Small JSON answers | |
| 722 | Schema-driven serialization | Not needed for us | Same as #46 | |
| 723 | Variable-length integer encoding | Not needed for us | | |
| 724 | Fixed-width encoding | Not needed for us | | |
| 725 | Dictionary encoding | Same as #228: Done (for AI) | The analytics store is Parquet (`ai/analytics/snapshot.py`), which encodes repeated values this way by default | |
| 726 | Run-length encoding | Same as #228: Done (for AI) | Same | |
| 727 | Delta encoding | Same as #144: Partly | "Nothing changed" answers by version, not field-by-field changes | |
| 728 | Selective field decoding | Same as #44: Done | Explicit column lists and prepared functions | |
| 729 | Serialization buffer reuse | Not needed for us | | |
| 730 | Generated serialization code | Not needed for us | Database types are generated for checking (`packages/shared/src/database.types.ts`); JSON reading is the platform's | |

## 74. Tail-latency engineering

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 731 | Tail-tolerant request fan-out | Same as #100: Done | Home's two packages come separately, so a slow one does not hold the other (0148); fallbacks when a helper fails | |
| 732 | Safe straggler-task replication | Same as #78: Not needed for us | Repeating a payment would risk a double charge | |
| 733 | Redundant request cancellation | Not needed for us | Searches wait 250 ms after typing (#92); an older search's answer is simply not shown (`queryKeys.search`) | |
| 734 | Request fan-out limits | Done | AI asks at most 3 reports (`ask_data.ts:86`) and 25 terms (0108); the rider run takes up to 100 orders a minute (0156); 10 refunds and 20 unpaid orders per worker run | |
| 735 | Per-stage latency budgeting | Partly | Same as #98, with more found: the human check at login (`login-code/handler.ts:78`), Cloudflare's purge calls (`cloudflare-purge/purge.ts:64, 99`) and the second cloud AI route (`AnthropicProvider`, `ai-assist/providers.ts:177-195`) have no time limit of their own; the other AI routes have one (90 s and 60 s, `providers.ts:67, 130`) | See "Problems found". |
| 736 | Queue residence-time limits | Done | Waiting riders alert after 5 minutes (0156); unpaid online orders closed after 30 minutes with a gateway check (`payments.ts:131`); rider offers expire (`offer_accept_s`, 0156); proposals expire every 5 minutes (`ration-expire-proposals`); a stuck page purge alerts after 5 minutes (0152) | Nothing waits forever unseen. |
| 737 | Shortest-job-first scheduling | Not needed for us | Riders waiting are served oldest first, which is right for promises (#292) | |
| 738 | Long-job isolation | Same as #29: Partly | AI on the laptop and its own role; vision limited to 2 threads per model (`VISION_THREADS`); heavy reports from a copy is point 29, lanes point 27 | |
| 739 | Cost-aware request admission | Partly | AI checks its monthly budget before each request (`ai_begin_checks`); the busy rule pauses new orders per store (0081); heavy Console reports have no admission check (point 27 lanes) | |
| 740 | Latency-aware traffic steering | Not needed for us | One server | |

## 75. Advanced Redis optimisation

Not needed for us: we run no Redis (#12: one server, prepared packages live in Postgres, Cloudflare is the outer
cache).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 741 | Redis command pipelining | Not needed for us | No Redis (#12) | |
| 742 | Redis server-side scripting | Not needed for us | Same | The same idea is already ours in Postgres: the rules run next to the data (#996). |
| 743 | Cluster hash tags | Not needed for us | Same | |
| 744 | Redis data-type selection | Not needed for us | Same | |
| 745 | Redis compact encodings | Not needed for us | Same | |
| 746 | Redis active defragmentation | Not needed for us | Same | |
| 747 | Redis lazy freeing | Not needed for us | Same | |
| 748 | Redis expiration-cycle tuning | Not needed for us | Same | |
| 749 | Redis persistence scheduling | Not needed for us | Same | |
| 750 | Redis command-complexity optimisation | Not needed for us | Same | |

## 76. GraphQL performance engineering

Not needed for us: no GraphQL anywhere (#147); the apps and website call the REST API and prepared database
functions.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 751 | DataLoader batching | Not needed for us | No GraphQL (#147) | The same aim (fewer trips) is #41 and #84. |
| 752 | Resolver-level caching | Not needed for us | Same | |
| 753 | GraphQL query-depth limits | Not needed for us | Same | |
| 754 | GraphQL complexity limits | Not needed for us | Same | |
| 755 | Resolver parallelisation | Not needed for us | Same | |
| 756 | Deferred GraphQL fields | Not needed for us | Same | |
| 757 | Incremental GraphQL list delivery | Not needed for us | Same | |
| 758 | GraphQL federation query-plan optimisation | Not needed for us | Same | |
| 759 | GraphQL GET-based caching | Not needed for us | Same | The same aim for us is point 74 (the store's Home as a GET that Cloudflare can keep). |
| 760 | Selection-set-aware data fetching | Not needed for us | Same | The same aim is #44 (field projection, Done). |

## 77. Advanced LLM latency optimisation

What runs today: every AI feature defaults to the small local model through Ollama on the owner's laptop (over
Tailscale after the move), with Google's and Anthropic's cloud models as optional routes per feature
(`supabase/functions/ai-assist/providers.ts`, route per feature in `ai_features`, 0097). AI only suggests (company
rule). One gap found: the laptop unloads the model after 15 minutes without a request (`keep_alive: "15m"`,
`providers.ts:60`) and the 3-minute check only lists the models (`/api/tags`, `scripts/system/laptopai.mjs:28`), so
the first customer after a quiet spell waits for the model to load (see point 108).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 761 | Input token reduction | Done | Text cut before the model: 3,000 characters (`ai-assist/index.ts:138`), 600 for the shopping assistant (`shopping.ts:114`), 1,000 for questions (`ask_data.ts:75`); reports cut to the model's share (`ask_data.ts:94`; 12,000 characters for the local model, `providers.ts:43`), tables to 30 rows; fixed rules answer first and the model is asked only when they are not sure (`ops_rules.ts`, the list-to-cart rules in `index.ts`); phone numbers removed (`redact`) | Short prompts keep the laptop model fast and keep personal data out (privacy rule). |
| 762 | Output token reduction | Done | Each feature sets its own answer ceiling, from 600 tokens (a summary, `admin.ts:173`; a voice command, `ops.ts:53`) to 4,000 (a price list); an answer that is cut off counts as a failure and is not used (`providers.ts`) | Short answers come back sooner. |
| 763 | Reasoning-budget selection | Partly | Local model: thinking switched off (`think: false`, `providers.ts:59`). Google's route sends no thinking setting, so the provider's default applies (its thinking tokens are already counted, `providers.ts:137`); Anthropic's route asks for none | Fine today (every feature defaults to the local model); see point 112 for the day a feature uses Google's route. |
| 764 | Predicted outputs | Not needed for us | Every answer is new, short JSON | |
| 765 | LLM request consolidation | Not needed for us | One model call per request, except Ask your data (choose the reports, then answer from them: the second needs the first, `ask_data.ts:85-97`) and the admin assistant's summary of figures RATION worked out (`admin.ts:173`) | Merging them would break the check that every figure comes from our own reports. |
| 766 | Structured output minimisation | Done | Each feature has its own small answer shape (schemas in `prompts.ts`, e.g. a summary and the figures used); every answer is checked against it (`ask` in `providers.ts`) | |
| 767 | Static prompt-prefix ordering | Done | Fixed instructions first (system text), the changing part after (noted in #206); two prompts put the date near the top (`prompts.ts:129`, `:451`), so their reusable start changes once a day | Ollama reuses a repeated start by itself (#205); the cloud cache switch is point 86. |
| 768 | KV cache quantisation | Not needed for us | 8,192-token window on a small model (`num_ctx: 8192`, `providers.ts:61`); the laptop script sets only where Ollama listens (`infra/production/laptop-ai.ps1`) | The window's memory is already small. |
| 769 | Sliding-window attention | Not needed for us | A property of the model, not of our code | |
| 770 | Constraint-aware decoding | Done | Every route is held to the answer's JSON shape while it writes: Ollama `format: schema` (`providers.ts:56`), Google `responseJsonSchema` (`:127`), Anthropic `output_config` json_schema (`:195`) | No retries for broken JSON; the shape is checked again before use. |

## 78. Vector database and similarity search

"Find from a photo" (Lens) compares the photo's fingerprint (512 numbers) with every listed photo at the store in
plain SQL, exactly, without an index (`ai_lens_candidates`, 0076); the upgrade to pgvector with an HNSW index is
written there for "a few tens of thousands of photos" (#184, #185).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 771 | Product quantisation | Not needed for us | Exact search over one store's photos (0076) | |
| 772 | Scalar vector quantisation | Not needed for us | 512 numbers per photo (`real[]`, 0076) | |
| 773 | Inverted file indexing | Same as #184: Not needed for us (now) | No vector index (0076) | Signal: a Lens answer over 1 second, or a store past about 20,000 photos. |
| 774 | HNSW search-depth tuning | Same as #185: Not needed for us (now) | Same | |
| 775 | Vector dimensionality reduction | Not needed for us | 512 numbers is already small | |
| 776 | Vector index memory mapping | Not needed for us | No index file | |
| 777 | Vector index pre-warming | Not needed for us | No vector index; the vision service loads its models in the background as it starts (`services/vision/app.py`, lifespan) | The first Lens search after a restart does not wait for a model load. |
| 778 | Vector distance-metric selection | Done | Fingerprints stored at length 1, so cosine similarity is a plain dot product, "a third of the work" (0076, `ai_lens_candidates`; `unit_vector` in `services/vision/reading.py`) | |
| 779 | Approximate candidate oversampling | Not needed for us | The search is exact; it returns 24 candidates and the text on the pack puts the exact one first (0076) | |
| 780 | Selective exact vector re-scoring | Not needed for us | Every score is already exact | |

## 79. Graph database and relationship processing

Not needed for us: no graph database. Relations (substitutes, product links, households, category trees) are
ordinary tables with indexes; category trees are a few levels deep.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 781 | Adjacency-list optimisation | Not needed for us | No graph database | |
| 782 | Compressed sparse row representation | Not needed for us | Same | |
| 783 | Traversal depth limitation | Not needed for us | Same; the few recursive queries walk shallow category trees | |
| 784 | Relationship-type filtering | Not needed for us | Same | |
| 785 | Graph query index anchoring | Not needed for us | Same | |
| 786 | Graph neighbourhood precomputation | Not needed for us | Same | |
| 787 | Graph partitioning | Not needed for us | Same | |
| 788 | Community-based graph decomposition | Not needed for us | Same | |
| 789 | Incremental graph updates | Not needed for us | Same | |
| 790 | Bidirectional graph traversal | Done by the platform (default) | Road times come from our own road map (OSRM, #266), whose route search works from both ends by itself | Nothing to build. |

## 80. Time-series database optimisation

We have no time-series database; the time-ordered tables are usage events, speed samples, stock lines and order
events in Postgres.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 791 | Time-based chunk sizing | Same as #7: Not done but worth it (later) | Now review point 79 (split big history tables by month) | |
| 792 | Timestamp compression | Not needed for us | History tables are small enough (#7) | |
| 793 | Time-series downsampling | Partly | Nightly summaries: stock levels (`stock_levels`, 0087), forecasts per day (`demand_forecast_days`, 0059); weekly speed figures (0152). Report pages still add up raw orders (point 23) | Report totals wait for their 2-second signal (point 23). |
| 794 | Continuous aggregates | Same as #230: Partly; Planned (point 23) | | |
| 795 | Automatic retention policies | Same as #90: Partly | Usage events after 400 days (0035), speed samples after 120 days (0152), SMS checks after 2 days (0063) | |
| 796 | Time-series tag cardinality optimisation | Not needed for us | | |
| 797 | Ordered time-series ingestion | Not needed for us | History tables already take counting numbers in time order (`analytics_events`, `0035_data_groundwork.sql:17`; `speed_samples`, `0152_speed.sql:206`) | |
| 798 | Late-arriving data isolation | Not needed for us | | |
| 799 | Time-range query restriction | Done | Reports take a period: the admin assistant holds days to 1-365 (`ai-assist/admin_intents.ts:48`), Reports > Speed reads this week (0152); time indexes such as `stock_movements_created_idx` (0128) | Reports never scan all history by accident. |
| 800 | Time-series segment compression | Not needed for us | The AI's copy is Parquet already (#228) | |

## 81. Advanced compression engineering

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 801 | Adaptive compression levels | Done by the platform (default) | Cloudflare picks the level for visitors (#45). Our own files: the AI workshop's CSV at the fastest gzip level (`ai/common/tables.py:49`); Console 2's Excel and zip files at the best level, stored plain when that does not shrink them (`ration-owner/service/xlsx.mjs:46-48`) | |
| 802 | Zstandard dictionary training | Not needed for us | | |
| 803 | Parallel compression | Not needed for us (now) | The nightly `pg_dump -Fc` compresses on one core (`scripts/system/backup.mjs:40`); it prints how long it took | Signal: the 03:30 backup takes more than about 15 minutes. |
| 804 | Block-based compression | Not needed for us | | |
| 805 | Streaming compression | Done | `pg_dump` writes as it goes; the PC's copy is encrypted while it streams, never held whole in memory (`sealingStream` and `pipeline` in `scripts/system/backuppull.mjs`) | |
| 806 | Content-type-specific compression | Done by the platform (default) | Cloudflare compresses text, not photos; website photos as AVIF or WebP (`images.formats`, `apps/web/next.config.ts`) | |
| 807 | Precompressed asset delivery | Done by the platform (default) | `/_next/static` files have hashed names and are kept at Cloudflare (#339), which keeps the compressed copy | |
| 808 | Compression threshold tuning | Done by the platform (default) | Cloudflare and Next.js leave very small answers alone; Console 2 stores a file plain when compressing does not help (`xlsx.mjs:47`) | |
| 809 | Entropy coding optimisation | Not needed for us | | |
| 810 | Sparse data representation | Done by the platform (default) | Postgres stores an empty (null) column as one bit; settings and packages in `jsonb` hold only what is set | |

## 82. Node.js and JavaScript runtime optimisation

Node runs the website and Console 1 (Console 2 is the same Console with the owner's extension) with
`next start` (`scripts/system/apps.mjs:299`), the runner scripts, and Console 2's own small service
(`ration-owner/service/server.mjs`, owner and CA only). The edge functions run on Deno, not Node.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 811 | Event-loop delay reduction | Not needed for us (now) | The website's server only puts pages together; heavy work runs in the database. Console 2's service compresses Excel and zip files in one go (`deflateRawSync`, `xlsx.mjs:46`), which holds its server for that moment, but only the owner and the CA use it | The load test measures the website's answers (slowest 5%, `ration-test/loadtest/engine.mjs:48`); look here only if they slow down. |
| 812 | libuv thread-pool sizing | Not needed for us | Little file or encryption work in the servers | |
| 813 | Node.js worker-thread isolation | Not needed for us | Same as 811 | |
| 814 | V8 hidden-class stabilisation | Not needed for us | Engine internals | |
| 815 | JavaScript deoptimisation prevention | Not needed for us | Same | |
| 816 | Typed-array utilisation | Not needed for us | No number crunching in Node | |
| 817 | Promise-chain simplification | Not needed for us | | |
| 818 | Streaming JSON parsing | Not needed for us | API answers have at most 1,000 rows (`max_rows = 1000`, `scripts/system/stack.mjs`); big files (backups) are streamed (`backuppull.mjs`) | |
| 819 | JavaScript regular-expression optimisation | Not needed for us | | |
| 820 | V8 heap-size tuning | Done by the platform (default) | No `NODE_OPTIONS` or heap flag in `apps.mjs`; Node sizes its heap from the machine's memory | Generous on the 32 GB server; the memory ceilings at the move are for other containers (checklist 9). |

## 83. Java and JVM performance engineering

Not needed for us: no Java in our code.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 821 | Z Garbage Collector | Not needed for us | No Java | |
| 822 | G1 Garbage Collector tuning | Not needed for us | Same | |
| 823 | Shenandoah garbage collection | Not needed for us | Same | |
| 824 | JVM heap generation tuning | Not needed for us | Same | |
| 825 | Class Data Sharing | Not needed for us | Same | |
| 826 | Java virtual threads | Not needed for us | Same | |
| 827 | JVM code-cache tuning | Not needed for us | Same | |
| 828 | Autoboxing elimination | Not needed for us | Same | |
| 829 | Java reflection reduction | Not needed for us | Same | |
| 830 | JVM startup warm-up | Not needed for us | Same | |

## 84. Python performance engineering

Python runs the vision service (`services/vision`: the text reader and the picture fingerprints on ONNX Runtime,
processor only, about 700 MB) and the AI workshop (`ai/`: pandas and NumPy, at night, off the order path).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 831 | NumPy vectorisation | Done | The workshop works on whole tables with pandas and NumPy (`ai/requirements.txt`); the vision service hands photos to ONNX Runtime as arrays (`np.asarray`, `services/vision/app.py`); a few row loops run at night only (`ai/workshop/outcomes.py:48`) | |
| 832 | Cython compilation | Not needed for us | Heavy work is in native libraries already (837) | |
| 833 | Numba JIT compilation | Not needed for us | Same | |
| 834 | uvloop event-loop utilisation | Not needed for us | The vision endpoints are plain functions run in threads, one photo at a time per model (locks in `app.py`); plain `uvicorn` (`requirements.txt`) | The model is the limit, not the event loop. |
| 835 | Python generator utilisation | Not needed for us | Small results (at most 80 lines a photo, `reading.py`) | |
| 836 | Python memoryview utilisation | Not needed for us | One photo of at most about 4.5 MB per request (`MAX_BASE64`, `reading.py`) | |
| 837 | Native extension utilisation | Done | ONNX Runtime, Pillow and NumPy do the heavy work (`services/vision/requirements.txt`); photos scaled to 1,600 px first (`MAX_SIDE`, `reading.py`) | |
| 838 | Python import optimisation | Done | The models are imported and loaded in the background as the service starts (`VISION_WARM`, `app.py`); the model files are built into the image (`Dockerfile`, `fetch_models.py`) | The first photo after a restart waits for no download. |
| 839 | Python `__slots__` utilisation | Not needed for us | | |
| 840 | Free-threaded Python execution | Not needed for us | Python 3.11 (`Dockerfile`); one request per model at a time on purpose, to save memory (`app.py`) | |

## 85. .NET performance engineering

Not needed for us: no .NET in our code.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 841 | .NET Native AOT | Not needed for us | No .NET | |
| 842 | ReadyToRun compilation | Not needed for us | Same | |
| 843 | Tiered compilation | Not needed for us | Same | |
| 844 | Dynamic PGO | Not needed for us | Same | |
| 845 | Span and Memory utilisation | Not needed for us | Same | |
| 846 | ArrayPool utilisation | Not needed for us | Same | |
| 847 | ValueTask optimisation | Not needed for us | Same | |
| 848 | Entity Framework compiled queries | Not needed for us | Same | |
| 849 | Entity Framework no-tracking queries | Not needed for us | Same | |
| 850 | .NET large-object heap optimisation | Not needed for us | Same | |

## 86. Go, Rust and native backend optimisation

Not needed for us: we write no Go or Rust (the road map and map-tile servers are ready-made programs we run).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 851 | Go goroutine lifecycle optimisation | Not needed for us | No Go or Rust code of ours | |
| 852 | Go channel-buffer tuning | Not needed for us | Same | |
| 853 | Go `sync.Pool` utilisation | Not needed for us | Same | |
| 854 | Go garbage collection target tuning | Not needed for us | Same | |
| 855 | Go interface-boxing reduction | Not needed for us | Same | |
| 856 | Rust zero-cost abstractions | Not needed for us | Same | |
| 857 | Rust borrowing optimisation | Not needed for us | Same | |
| 858 | Rust monomorphisation | Not needed for us | Same | |
| 859 | Rust asynchronous executor tuning | Not needed for us | Same | |
| 860 | Native foreign-function interface optimisation | Not needed for us | Same | |

## 87. High-performance computing (HPC)

Not needed for us: no scientific computing; one row is done for us by the libraries we use.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 861 | MPI communication optimisation | Not needed for us | No HPC work | |
| 862 | Collective operation optimisation | Not needed for us | Same | |
| 863 | Domain decomposition | Not needed for us | Same | |
| 864 | Task graph scheduling | Not needed for us | Same | |
| 865 | Sparse matrix optimisation | Not needed for us | Same | |
| 866 | Cache-blocked matrix multiplication | Not needed for us | Same | |
| 867 | BLAS library acceleration | Done by the platform (default) | NumPy and ONNX Runtime come with fast maths libraries (`ai/requirements.txt`, `services/vision/requirements.txt`) | Nothing to build. |
| 868 | Parallel reduction | Not needed for us | | |
| 869 | Communication topology mapping | Not needed for us | | |
| 870 | FPGA acceleration | Not needed for us | | |

## 88. IoT and edge-device optimisation

No devices of our own; the rider's phone is the nearest thing, and three rows apply to it.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 871 | Local sensor-data aggregation | Not needed for us | No sensors | |
| 872 | Device-side event filtering | Done | The rider app sends a position only after its interval or after moving 25 m (`apps/rider/src/lib/location.ts:39`, `:66`) | Fewer writes from riders standing still. |
| 873 | Edge AI inference | Not needed for us | Phones run no models; photos are read on our own machine (`services/vision`) | |
| 874 | MQTT persistent sessions | Not needed for us | Phones use HTTPS and Supabase Realtime | |
| 875 | MQTT QoS selection | Not needed for us | Same | |
| 876 | CoAP communication | Not needed for us | Same | |
| 877 | Device telemetry batching | Not needed for us | Only the latest rider position matters (#200); a missed one is sent when the network returns (`location.ts:208`) | |
| 878 | Adaptive sensor sampling | Done | Every 10 seconds on a delivery, less often otherwise (`location.ts:45`, `:65`; #320) | Saves the rider's battery. |
| 879 | Device-side rule execution | Done | The packer's and rider's voice commands are matched by fixed rules on the phone when the AI is off or does not answer (`packages/api/src/opsRules.ts`, the same file as `ai-assist/ops_rules.ts`) | Plain commands work without a server trip. |
| 880 | Local gateway aggregation | Not needed for us | | |

## 89. Messaging and notification systems

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 881 | Fan-out on write | Done | Each reminder is planned as one row per customer when its occasion comes (`notify_sends`, 0143; latest planner 0154); order pushes go to each person's phones (`pushTo`, `notify-order/index.ts:204`) | |
| 882 | Fan-out on read | Not needed for us | No shared feeds; every message is personal | |
| 883 | Hybrid feed fan-out | Not needed for us | Same | |
| 884 | Notification collapse keys | Not needed for us | Reminders are paced instead: one per occasion, at least 6 hours apart, a customer's items grouped in one message (`notify_settings`, 0143); an order sends a few updates; no collapse setting is sent (`notify-order/index.ts`, `nudge.ts`) | Nothing piles up on the phone. |
| 885 | Presence-state coalescing | Not needed for us | Same idea as #200 (latest rider position only) | |
| 886 | Typing-indicator debouncing | Not needed for us | No typing indicator in the help chats | |
| 887 | Conversation-level partitioning | Not needed for us | One database | |
| 888 | Push-provider batching | Partly | Order pushes: all of one person's phones in one call (`notify-order/index.ts:214-219`, #267). Reminders: the database hands over 50 customers per call (`0154_b2b_home.sql:1879`), but notify-order then looks up each customer's phones and calls Expo once per customer, one after another (`nudge.ts:72-80`, `index.ts:132-148`); Expo takes up to 100 messages per call | See point 104 and "Problems found (341-1170)" 3. |
| 889 | Unread-counter materialisation | Not needed for us | No inbox with counts in the apps yet | |
| 890 | Connection-aware message routing | Not needed for us | One push path per system: Expo in production, ntfy on the test system (`PUSH_PROVIDER`, `index.ts:205`) | |

## 90. Advanced CDN and edge-cache optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 891 | Hierarchical CDN caching | Same as #309: Not done but worth it | Now review point 85 (Cloudflare's tiered cache) | |
| 892 | CDN cache-key normalisation | Not done but worth it (with the owner's Cloudflare step 7) | Cloudflare keeps one copy per full address, query included; step 7's rule leaves out only `_rsc` (`infra/production/README.md`, step 7). The server never reads the query on these pages (`apps/web/src/app/product/[slug]/page.tsx`, `category/[slug]/page.tsx`), but our own links add `?sub=` (`CategoryClient.tsx:86`), and shared or advertised links carry `utm_...` or `fbclid` | Each such address is a separate miss that reaches the server; see point 107. |
| 893 | Query-string cache-key filtering | Same as #892: Not done but worth it | | |
| 894 | Tag-based cache invalidation | Done | Changed product pages purged by address, category pages by prefix so their `?sub=` copies go too (`supabase/functions/cloudflare-purge/purge.ts:33-40`, 0152) | The same effect as tags, without tagging pages. |
| 895 | Edge-side includes | Not needed for us | The saved page holds only the description; the browser fetches price and stock live (`apps/web/src/lib/described.ts`) | The same split, done in the browser. |
| 896 | Edge response transformation | Same as #27: Planned (TODO "M. Production") | Code at Cloudflare comes after the move | |
| 897 | CDN origin connection reuse | Done by the platform (default) | The tunnel keeps long-lived connections (#49) | |
| 898 | Persistent upper-tier cache storage | Not needed for us | Cloudflare's stored cache is a paid extra; photos are kept a month at the edge (rule 4) and the tiered cache (point 85) covers misses | |
| 899 | Multi-CDN traffic steering | Not needed for us | One city, one CDN | |
| 900 | Selective cache bypass | Done | Only photos, `/product/` and `/category/` pages are kept; the app's page data (`rsc` header, `_rsc`) is never marked (`apps/web/next.config.ts`, headers); everything else reaches the server | Price, stock and orders are never served from a cache. |

## 91. Database schema and physical design

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 901 | Vertical table partitioning | Done (where it helps) | Big or rarely read parts kept apart: photo fingerprints in their own table (`product_photo_fingerprints`, 0076), Home packages in their own table (0148), the description page reads only its columns (`DESCRIBED_PRODUCT_SELECT`, `described.ts`) | |
| 902 | Database data-type optimisation | Done | Money as whole paise in `bigint` (`orders`, `0001_init.sql:248-253`), statuses as enums, time-ordered counting numbers for history (0035, 0152) | Exact money with no rounding, in small columns. |
| 903 | Surrogate-key optimisation | Done | `uuid` ids for business rows, `bigint` identity for history rows; order numbers as a separate unique code (0001) | |
| 904 | Monotonic primary-key selection | Partly | History tables use counting numbers (`analytics_events`, `speed_samples`); stock lines and orders use random ids (`gen_random_uuid()`, `0013_locations_sections.sql:265`, `0001_init.sql:241`), which spread inserts over the index | Fine at 3.2 million stock lines; Postgres 17 has no built-in time-ordered id. Revisit with the month split (point 79). |
| 905 | Foreign-key indexing | Partly | A rough count over the migrations (a script, not the live database) finds about 290 of about 500 foreign-key columns without an index that starts with them; nearly all are "who did it" columns (`created_by`, `updated_by`, `decided_by`) and product or brand links on history tables. The lookups people use have indexes (order, customer, store, e.g. `support_tickets_order_idx`, 0017). Customers' rows are anonymised, not deleted (0112), so the missing ones rarely cost anything | The weekly slow-question list (0152) shows any that start to matter. |
| 906 | Redundant index elimination | Done (one small leftover) | A check over the migrations found one index covered by another: `product_reviews_user_idx` (`0087_console_controls.sql:1038`) inside `product_reviews_user_product_idx` (`0084_browsing_and_ratings.sql:117`) | Tiny cost; see "Problems found (341-1170)" 10. |
| 907 | Physical table clustering | Not needed for us | No `cluster` anywhere; covering indexes serve the registers (#5) | |
| 908 | Sparse indexing | Same as #4: Done | About 85 partial indexes | |
| 909 | Generated-column indexing | Done | Product search words are a generated column with its own index (`search_text ... generated always as`, `0001_init.sql:163`; `products_search_idx`) | |
| 910 | Historical table archival | Same as #90: Partly | Old rows deleted on a timer; no archive tables; point 79 | |

## 92. Database concurrency and connection management

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 911 | Session-level connection pooling | Same as #1: Done (the API's pool); Planned for the rest (point 27) | `[db.pooler] enabled = false` (`scripts/system/stack.mjs`) | |
| 912 | Transaction-level connection pooling | Planned (point 27) | The pooler switches on at 70% (point 27) | |
| 913 | Statement-level connection pooling | Not needed for us | It breaks multi-step transactions such as Place order | |
| 914 | Adaptive connection pool sizing | Same as #294: Planned (point 27) | | |
| 915 | Connection acquisition deadlines | Done by the platform (default) | The API waits only a limited time for a free database line (PostgREST's default) and each role has a time limit per question (Supabase defaults; the analytics role 10 minutes and 5 seconds for locks, `0091_ai_workshop.sql:173-175`) | Point 27's reserved lines decide who waits first. |
| 916 | Transaction isolation-level selection | Done | Everything runs at Postgres's default level (no `serializable` or `repeatable read` in any migration); accuracy comes from row locks and conditional updates (`place_order`, 0141; #193, #196) | Fewer retries than a stricter level, the same accuracy. |
| 917 | Database advisory locks | Done | 15 uses: per delivery slot (0089, 0141), one Home rebuild per store as a try-lock (`0148_home_next.sql:651`, `:772`), per waitlist device (0139, 0151), the login-code check (0063, 0087) | |
| 918 | Skip-locked queue processing | Same as #72: Done | 29 `skip locked` claims | |
| 919 | Atomic upsert operations | Done | About 306 `on conflict` across the migrations | |
| 920 | Database sequence caching | Not needed for us | Two sequences left (purchase orders 0037, morning bookings 0144); the order-number sequence was dropped in 0012 | |

## 93. Perceived performance and user-experience engineering

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 921 | Skeleton screen rendering | Done | Home skeletons in the app and website (`apps/mobile/src/components/home/Skeleton.tsx`, `apps/web/src/components/home/parts.tsx`), also on account, festival and family-cart pages | |
| 922 | Progressive content disclosure | Done | Product pages show the saved description at once, price and stock as they arrive (0152, `described.ts`); the app opens on its saved Home (point 20) | |
| 923 | Instant local interaction feedback | Same as #70: Done | Cart (`apps/mobile/src/stores/cart.ts`); preferences shown before the server answers (`SubstitutionChoice.tsx:49`); a haptic tick at once (`DishNudge.tsx:49`). The rider app's delivery steps wait for the server on purpose (`apps/rider/src/app/order/[id].tsx:126`) | Money, stock and order steps are never shown as done before the server says so. |
| 924 | Placeholder image rendering | Same as #307: Partly | | |
| 925 | Progressive search results | Done | Plain search results first; AI search only on request, on top of them (`apps/mobile/src/app/search.tsx:111-137`, `:213`) | |
| 926 | Background content refresh | Same as #19: Done | Also the previous answer kept on screen while the next loads (`keepPreviousData`, `apps/mobile/src/app/festival.tsx:46`, `cook.tsx:55`) | |
| 927 | Navigation state preservation | Done by the platform (default) | Screens stay in the app's navigation stack; React Query keeps answers 10 minutes (`apps/mobile/src/lib/query.ts`) | |
| 928 | Scroll-position restoration | Done by the platform (default) | Next.js and the app's stack keep the scroll position | The browser's back-forward cache is still unconfirmed (#334, point 81). |
| 929 | Immediate cancellation support | Done by the platform (default) | Search waits 250 ms after typing (`search.tsx:105`); answers for older words are dropped (each word is its own React Query key) | |
| 930 | Partial interface rendering | Done by the platform (default) | React redraws only what changed; React Compiler in the app (#168) | |

## 94. Performance governance and continuous engineering

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 931 | Latency SLO enforcement | Partly | Seven targets with this week's slowest 5% shown green or red (0152, Reports > Speed; goals in Settings > Speed targets); nothing stops a release or alerts when one is red | Point 30 makes a slow change stop the release. |
| 932 | Tail-latency regression gates | Same as #120: Planned (point 30) | CI's timing pass never fails the build (`ci.yml:514-519`) | |
| 933 | Real-user monitoring | Done | The app and website send screen timings with app version and network type, no user id (0152, 0159); every server function times itself (`_shared/timing.ts`) | The owner sees real customers' speed in Reports > Speed. |
| 934 | Synthetic transaction monitoring | Partly; Planned (points 61, 64) | UptimeRobot on two pages today (`docs/where-we-stand.md`, "PC care"); the outside check and a test order every 10 minutes are points 61 and 64 | |
| 935 | Geographic performance benchmarking | Not needed for us | One city | |
| 936 | Device-tier benchmarking | Partly | CI slows the processor 4 times (`ci.yml:514`); timings carry the app version and network type, not the phone model (0152) | Enough: the slowed-phone pass stands in for a mid-range Android. |
| 937 | Network-condition simulation | Done | CI's timing pass runs on a simulated 4G link (`ci.yml:514-519`) | |
| 938 | Capacity forecasting | Partly | The load test's comfortable number (`ration-test/loadtest`), the move signals in TODO M (300 people at once, 3,000 orders a day, CPU over 60%), the pooler counter (point 27); no projection from the trend | Enough for one server: check the signals monthly. |
| 939 | Cost-per-transaction benchmarking | Partly; Planned (point 68) | AI cost per request recorded (`costUsd`, `providers.ts`); true profit per order (point 3); the monthly cost of the setup is point 68 | |
| 940 | Performance-aware chaos testing | Planned (point 48) | Failure tests in point 48 | |

## 95. iOS and Apple platform optimisation

Not needed for us: the apps are Expo React Native (no SwiftUI or Core Data of our own), and the iPhone app comes
when iPhone orders justify it (`docs/where-we-stand.md`, decision log). One row applies to both phones.

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 941 | SwiftUI dependency reduction | Not needed for us | No SwiftUI | |
| 942 | SwiftUI view identity optimisation | Not needed for us | Same | |
| 943 | SwiftUI lazy containers | Not needed for us | Same; FlashList does this in our app (#68) | |
| 944 | ImageIO downsampling | Same as #69: Partly | The app shows the full photo for a small tile (`ProductImage.tsx`); point 76 | |
| 945 | Core Data batch fetching | Not needed for us | No Core Data | |
| 946 | Core Data batch updates | Not needed for us | Same | |
| 947 | Grand Central Dispatch queue tuning | Not needed for us | Expo handles it | |
| 948 | Swift actor contention reduction | Not needed for us | No Swift | |
| 949 | Dynamic library startup optimisation | Not needed for us | Expo's build | |
| 950 | Automatic Reference Counting optimisation | Not needed for us | No Swift | |

## 96. Advanced web rendering and asset optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 951 | CSS selector optimisation | Done by the platform (default) | Tailwind's simple one-class rules | |
| 952 | Unused CSS elimination | Done by the platform (default) | Tailwind writes only the classes the pages use (`@tailwindcss/turbopack`, `next.config.ts`) | |
| 953 | Responsive font loading | Same as #337: Done | One font, Latin letters only (`apps/web/src/app/layout.tsx:23`) | |
| 954 | Font-display optimisation | Done | `display: "swap"` (`layout.tsx:23`) | Text shows at once in a fallback font. |
| 955 | Layout recalculation batching | Same as #169: Done by the platform (default) | | |
| 956 | Browser compositing-layer optimisation | Not needed for us | No heavy animation | |
| 957 | Animation frame scheduling | Not needed for us | Same | |
| 958 | Passive event listeners | Done | The Home scroll listener is passive (`apps/web/src/components/home/next/HomeNext.tsx:340`); React's own touch and wheel listeners are passive | |
| 959 | Intersection Observer utilisation | Done | The category page loads the next 40 as you near the bottom (`apps/web/src/app/category/[slug]/CategoryClient.tsx:68`); lazy photos (#61) | |
| 960 | Debouncing and throttling user events | Same as #92: Done | Search waits 250 ms after typing | |

## 97. Advanced Kubernetes infrastructure optimisation

Not needed for us: one server with Docker and systemd; point 31 skips Kubernetes. One row carries a lesson for
plain Docker on the server (#965).

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 961 | Kubernetes CPU Manager policies | Not needed for us | No Kubernetes (point 31) | |
| 962 | Kubernetes Topology Manager | Not needed for us | Same | |
| 963 | Kubernetes Memory Manager | Not needed for us | Same | |
| 964 | Guaranteed QoS workload allocation | Not needed for us | Same | |
| 965 | CFS throttling mitigation | Do at the move | No container has a limit today (`linux/server-setup.sh`); the move adds memory ceilings for map tiles, road map and vision (checklist 9). A processor ceiling (`--cpus`) uses the same throttling that causes sudden pauses | Give ceilings for memory only; no processor ceiling on the database or API. See point 124. |
| 966 | Event-driven Kubernetes scaling | Not needed for us | Same as 961 | |
| 967 | EndpointSlice optimisation | Not needed for us | Same | |
| 968 | Kubernetes IPVS service routing | Not needed for us | Same | |
| 969 | Node-local DNS caching | Not needed for us | Same; Docker's own name service (#156) | |
| 970 | NUMA-aligned pod placement | Not needed for us | Same as #105 | |

## 98. Backup, recovery and maintenance performance

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 971 | Incremental backups | Partly | The PC copies only new backups and each photo once, by its fingerprint (SHA-256) (`scripts/system/backuppull.mjs:10`, `:242`). The database is a full dump every night (`backup.mjs:40`), and the server copies all uploaded files again for each of its 14 backups (`docker cp` of the storage, `backup.mjs`) | Fine at our size; the running record of every change (point 53) is the real next step. Watch the server's disk as photos grow (checklist 5). |
| 972 | Differential backups | Planned (point 53) | Point 53: a running record of every change | |
| 973 | Snapshot-based backups | Done by the platform (default) | `pg_dump` reads one consistent snapshot while orders carry on | A snapshot of the clean server is in point 117. |
| 974 | Parallel backup execution | Not needed for us (now) | One-process dump (`-Fc`, `backup.mjs:40`); it prints its time | Signal: the 03:30 backup takes more than about 15 minutes. |
| 975 | Parallel database restoration | Not needed for us (now) | The restore writes the data as one script and loads it in one transaction, all or nothing (`backup.mjs:476`; README "Restore") | Keep all-or-nothing; time it once on the server against the 30-minute target (point 49; point 117). |
| 976 | Backup bandwidth throttling | Not needed for us | Copies run at night and hourly to the PC over Tailscale; the server's link is wide; no limit set (`rclone` in `backup.mjs`, `backuppull.mjs`) | |
| 977 | Backup replica offloading | Planned (point 52) | No copy of the database yet; the second server is point 52 (heavy reports from a copy, point 29) | |
| 978 | Online index maintenance | Same as #224: Not done but worth it (later) | No index rebuild job; now review point 78 | |
| 979 | Maintenance-window workload balancing | Same as #291: Partly | Nightly jobs 01:37-03:17, backup 03:30; clean-up at 08:47 India time (points 73, 95) | |
| 980 | Lazy restoration | Not needed for us | A restore is small and all-or-nothing | |

## 99. Advanced synchronisation and bandwidth optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 981 | Content-defined chunking | Not needed for us | Photos are copied whole and once; the dump once a day (`backuppull.mjs`) | |
| 982 | Rolling checksum synchronisation | Not needed for us | Same | |
| 983 | Version-vector optimisation | Not needed for us | One database | |
| 984 | Merkle-tree synchronisation | Not needed for us | The PC compares each file's SHA-256 with the server's list (`backupserve.mjs:83`) | Enough for one server. |
| 985 | Conflict-free Replicated Data Types | Not needed for us | The family cart lives in the database and each change is checked there (0122) | |
| 986 | Operation-based synchronisation | Not needed for us | The family cart sends a small "something changed" signal and the app reads the short list again (`household_pings`, `0122_family_cart.sql:167`) | Keeps names and items out of the live channel (privacy). |
| 987 | Selective synchronisation | Same as #197: Partly; Planned (point 28) | | |
| 988 | Bandwidth-aware transfer scheduling | Same as #170: Not needed for us (now) | | |
| 989 | Change-notification-driven synchronisation | Same as #71: Done | Also the family cart's signal (0122) | |
| 990 | Synchronisation checkpointing | Partly | The PC's copy resumes file by file: photos already copied are skipped, and a backup counts only when its last file is checked (the `complete` marker, `backuppull.mjs:236-246`); a half-copied database file starts again (`.part` removed, `:120`) | Fine: the dump is one file of moderate size. |

## 100. Application architecture and structural optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 991 | Modular monolith architecture | Done | One database holding the business rules in functions, a few server functions, apps and Consoles from one code base; point 31 skips separate small services | |
| 992 | Performance-aware service boundaries | Done | Same as #250: no function calls another; the database calls them through `pg_net`; AI and photo reading run apart (laptop, `services/vision`) | |
| 993 | Data-oriented design | Not needed for us | | |
| 994 | Hot-path specialisation | Done | Place order is one database function (`place_order`, 0141) with its own speed work (0156); the busiest reads have prepared packages (0148) | |
| 995 | Fast-path and slow-path separation | Done | Rider pick after the order (0156); fixed rules before AI (`ops_rules.ts`, the list-to-cart rules in `ai-assist/index.ts`); refunds and pushes after commit (#31) | |
| 996 | Function shipping | Done | About 198 `.rpc(` calls to database functions (#44); reports worked out inside the database (0061, 0128) | |
| 997 | Static-versus-dynamic workload separation | Same as #77: Done | Saved descriptions, live price and stock (point 22, 0152) | |
| 998 | Performance-aware tenant isolation | Partly | Per store: the busy rule pauses one store's new orders (0081); per person: AI daily allowances and monthly budgets per feature (`ai_features`, 0040); login codes per number (0063); lanes per service are point 27 | One busy store or a big B2B day cannot take everything once point 27's lanes are built. |
| 999 | Request workload classification | Partly; Planned (point 27) | Each AI feature has its own route and limits (0097); lanes per service with reserved lines planned (point 27) | |
| 1000 | End-to-end critical-path elimination | Same as #178: Done | Rider pick out of Place order (0156); "fewer trips" is point 26 B (measure first) | |

## 101. Inventory availability and stock management

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1001 | Inventory reservation striping | Not needed for us (now) | One stock row per store and item (`inventory` primary key `(store_id, product_id)`, 0001); `place_order` locks only the items in the order, in a fixed order (0141) | Orders for different items never wait for each other. Orders for the same hot item wait a few milliseconds each; the real queue today is the coupon row (#180, point 72). The festival spike test (point 88) will show if one item ever becomes a queue. |
| 1002 | Available-to-promise precomputation | Same as #81: Done | `inventory.quantity` and `inventory.reserved` kept up to date; free stock is `quantity - reserved`; customers see at most 50 (`store_stock`, 0108) | "How many can I sell" is one subtraction on one row, never a sum over history. |
| 1003 | SKU-level concurrency isolation | Same as #194: Done | Row lock per store and item (`for update` in `place_order`, 0141); cancel releases with `reserved - n` (0114) | A rush on one item does not slow the rest of the shelf. |
| 1004 | Expiring inventory reservations | Done | Unpaid online orders hold stock; after 30 minutes `expire_unpaid_orders(30)` (every 10 min, 0011:600, 0015:854) or the payments worker (asks the gateway first, every 5 min, `_shared/payments.ts:131`) cancels them and `cancel_order` gives the stock back (0114:146). A UPI payment still "pending" keeps its stock up to 3 hours (`PENDING_GRACE_MS`, `payments.ts:129`), on purpose | Abandoned checkouts free their stock by themselves. The worker settles at most 20 such orders per run (240 an hour); see point 103. |
| 1005 | Inventory change-only broadcasting | Same as #144: Partly | The store's Home package is marked stale only when price, listing or free stock really changes (`core.home_inventory_changed`, 0148) and answers "nothing changed" otherwise; stock is not pushed to phones: the cart asks again every 60 s while open | Enough: the cart and checkout always check stock live; nothing needs a live stock feed. |
| 1006 | Batch-level inventory indexing | Done | `stock_batches_pick_idx (store_id, product_id, status, expiry_date nulls last, received_at)` (0036) | Finding "which batch to take" is one index read. |
| 1007 | Expiry-date indexing | Done | `stock_batches_expiry_idx (store_id, expiry_date) where quantity_left > 0 and expiry_date is not null` (0036); freshness report and throw-outs (0130) | Near-expiry stock is found without reading every batch. |
| 1008 | FEFO allocation optimisation | Done | Every stock line out takes the batch that expires first (`stock_movements_batches`, 0036, latest 0130:306); a sale takes the batches the packer typed first (0130); the pick list shows the batch to take (`packer_pick_list`, 0088) | First to expire goes out first, in the database and on the packer's screen. |
| 1009 | Stock availability bitmap indexing | Not needed for us | Search and lists filter one store's listed items (`store_stock`, 0108); Postgres builds bitmaps by itself when it helps | A store's few thousand items need no special index. |
| 1010 | Inventory ledger snapshotting | Same as #81: Done | Running balance on each stock line (`quantity_after`, 0013); `inventory.quantity` is the balance; nightly stock levels (0087) | Stock is never rebuilt from the full history. |

## 102. Dark-store selection and serviceability

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1011 | Customer-to-store mapping cache | Done | The app and website keep the stores for the chosen area (`stores` saved in `apps/mobile/src/stores/location.ts`, `refreshStore`); `place_order` checks again that the address is served by the nearest store (`ADDRESS_NOT_SERVICEABLE`, 0141) | The phone remembers its store; the server still checks at every order. |
| 1012 | Delivery polygon indexing | Not needed for us (now) | Circles decided 11 Nov 2026 (TODO "Delivery areas and weights"); the store's point has a map index (`stores_location_idx`, 0001); the polygon column `service_area` exists but is unused and has no index (0001:78); TODO "Delivery areas drawn on a map instead of circles" (P2, future) | Circles need no polygon index. When map-drawn areas are built, add a map index on `service_area` in the same step. |
| 1013 | Nearest eligible store lookup | Same as #125: Done | `core.find_serving_location_for` (0116): open stores first, then nearest, one row | One short query per location check. |
| 1014 | Capacity-aware store selection | Done | Busy rule (0081): over its orders-per-rider limit a store stretches the promise or pauses new orders and says when to try again; customers never choose their store (decided: the nearest serves, 0141) | A full store says so honestly instead of breaking the 10-minute promise; no sending orders to a farther store, by design. |
| 1015 | Store-specific cache invalidation | Done | Only the changed store's Home package is marked (`core.home_mark_stores`, 0148); only the changed product's pages are purged at Cloudflare (`products_catalog_purge`, 0152) | One store's change does not rebuild every store. |
| 1016 | Store-specific workload partitioning | Not needed for us | One database for one city (point 31); locks are already per store item, per slot, per store package | Nothing to split. |
| 1017 | Multi-store fulfilment candidate pruning | Not needed for us | One order comes from one store; only the nearest dark store and nearest godown are looked at (`serving_locations`, 0141) | No split orders to calculate. |
| 1018 | Store-level demand forecasting | Done | Per store and item forecasts (`demand_forecasts`, 0059, nightly); delivery-time estimates per store (`delivery_time_models`, 0059); staffing advice per store (0078) | Stores know what to stock and how many people to roster; forecasts only suggest (company rule). |
| 1019 | Dynamic delivery-zone optimisation | Partly | The busy rule pauses or stretches a whole store (0081); the circle itself never shrinks (`service_radius_m`); circles decided for now | Enough at launch. Shrinking areas when busy would need map-drawn areas first (TODO). |
| 1020 | Address geocoding reuse | Done | Saved addresses keep their map point (`lat`, `lng`, 0002); the phone looks an address up once when it is set (`apps/mobile/src/lib/maps.ts`); ETA answers kept per rounded point (#139) | An address is turned into a point once, not on every order. |

## 103. Grocery catalogue and product search

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1021 | Store-specific search indexes | Same as #190: Done | `search_products` joins that store's listed items (0087) | Customers find only what their store sells. |
| 1022 | Grocery synonym dictionaries | Done | `search_words` (term, language, meaning; 0041), used by `search_terms` (0105); admins add words | "Biyyam" finds rice. |
| 1023 | Regional-language search normalisation | Done | Telugu and Hindi words in Latin letters map to the catalogue word (`search_words`, `lang in ('te','hi','en')`, 0041); local product names (`product_names`, 0041) | Customers can type the word they use at home. |
| 1024 | SKU barcode lookup indexing | Done | `products_barcode_idx` unique on `barcode` (0036); used at goods received and when checking items (0088) | A scan finds its product in one index read. |
| 1025 | Product unit normalisation | Done | Sizes stored as amount and unit (`size_amount`, `size_unit`, 0072); weight worked out from the unit for riders and slots (0068) | Weights and sizes are worked out once, not per screen. |
| 1026 | Pack-size grouping | Done | `product_groups` and sizes of one product (0072); the size picker on the product page | Sizes show as one product with choices. |
| 1027 | Availability-aware search filtering | Done | Search and lists show only listed items, in-stock first (`order by i.available > 0 desc`, 0087; 0064) | No dead results; out-of-stock items still show, marked, at the end. |
| 1028 | Frequently purchased basket precomputation | Done | Buy again (`customer_buy_again`, 0108; `b2b_buy_again`, 0151); the customer's Home package (0148); the monthly list | Repeat buying is one tap and served from prepared answers. |
| 1029 | Grocery substitution indexing | Done | `product_links` keyed by product (0038); `substitution_options` for packers; the customer's substitution choice on the order (`substitution_pref`) | Packers see allowed replacements at once. |
| 1030 | Category facet precomputation | Not needed for us (now) | Brand and diet choices with counts worked out per category page (`browse_products`; `apps/mobile/src/app/category/[slug].tsx`); categories with stock per store (0064) | Fast at a store's few thousand items; website pages are kept 60 s anyway. |

## 104. Cart, checkout and pricing

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1031 | Cart-level inventory validation batching | Done | One call prices and checks all cart lines (`catalogApi.byIds`, `packages/api/src/catalog.ts:408`; `apps/mobile/src/app/cart.tsx:192`); `place_order` checks all lines in one database function (0141) | One trip for the whole cart, not one per item. |
| 1032 | Checkout dependency parallelisation | Same as #84: Partly | Place order runs its lookups one after another (login, test mode, payment settings, one-time key: `supabase/functions/place-order/index.ts:60-135`); point 26 B "fewer trips" is measure first | Waits for the speed page to show it matters. |
| 1033 | Promotion eligibility prefiltering | Partly | The cart lists only the coupons for the store and section (`couponsApi.list`, `packages/api/src/coupons.ts:21`). New finding: the code lookup `upper(code) = upper(trim(...))` has no matching index (the unique index is on `code`), so each coupon order reads the whole coupon table (0141:566, 0151:493), which grows with personal coupons (`coupons.user_id`, 0070); and every coupon order locks the coupon row (#180) | Small today; fix both together in point 72. See "Problems found (341-1170)" 8. |
| 1034 | Discount conflict resolution optimisation | Not needed for us | One coupon per order (`place_order` takes one `p_coupon_code`, 0141) | No offers to combine, so nothing to resolve. |
| 1035 | Tax-rule lookup caching | Done | GST rate kept on the product (`products.tax_rate`, only 0, 5, 18, 40: 0106) and copied onto each order line (`order_items.gst_rate`) | No tax lookup at checkout; old orders keep their old rate. |
| 1036 | Delivery fee lookup precomputation | Done | A store's fee rules fetched once (`pricing_fee_rules`, 0141) and kept 60 s in the cart (`cart.tsx:158-162`); the bill worked out on the phone by `packages/shared/src/pricing.ts`; `place_order` works it out again | The cart shows fees at once; the server's number is the one charged. |
| 1037 | Cart mutation coalescing | Not needed for us | The cart stays on each device for launch (TODO, decided 30 Nov 2026): no server call until checkout | Nothing to merge. |
| 1038 | Checkout state checkpointing | Same as #191: Done | One-time key for Place order (`place-order/idempotency.ts`); the cart stays on the phone; an unpaid order can be paid again (`pay-order`) | An interrupted checkout picks up where it stopped, without a second order. |
| 1039 | Basket-level pricing aggregation | Done | One bill function for the whole basket (`packages/shared/src/pricing.ts`), mirrored in `place_order` (0141) | Totals worked out once per change. |
| 1040 | Authoritative price-version validation | Same as #193: Done | `PRICE_CHANGED` when the total differs from the one the customer saw (0141) | Price changes are shown, never charged silently. |

## 105. Order processing and orchestration

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1041 | Order state-machine optimisation | Done | Orders only move forward (`advance_order`, 0013: `INVALID_TRANSITION`); the three ways an order moves check items first (0088) | No wasted or backward steps. |
| 1042 | Order-line parallel validation | Not needed for us | All lines priced and locked in one pass inside one database function (0141) | Already a single fast step; parallel checks would break the fixed lock order. |
| 1043 | Order-event versioning | Done | The forward-only rule rejects a late or repeated step (0013); `order_events` keeps each step with its time (0001) | A stale update cannot move an order back. |
| 1044 | Fulfilment-specific queue partitioning | Done | Channels `ten_min`, `two_day`, `b2b`, `morning`, each with its own timed job (`ration-two-day-plan` 0068, `ration-morning-jobs` 0144, `ration-b2b-jobs` 0151); the rider run leaves morning orders out (`core.rider_wanted`, 0156) | 2-day and morning work never delays 10-minute orders. |
| 1045 | Order deadline-aware scheduling | Done | Packing list sorted by promised time (`apps/admin/src/app/ops/packing/page.tsx:24`); riders waiting picked oldest first (0158; #292) | The order closest to its promise is packed and given a rider first. |
| 1046 | Incremental order progress calculation | Not needed for us | Progress is the order's status plus its event list | Nothing heavy to recalculate. |
| 1047 | Order-specific event routing | Same as #197: Partly | Customers listen to their own order only; the rider app and the Console hear every order change (`apps/admin/src/app/orders/page.tsx:110`) | Point 28 narrows the rider app; the Console stays broad (see 1092). |
| 1048 | Order exception isolation | Done | Standing orders made one by one, each in its own safe step (`core.standing_make`, 0151); the payments worker handles each order separately (`_shared/payments.ts`); the rider run skips orders being changed (0158) | One bad order does not stop the others. |
| 1049 | Selective order reprocessing | Done | Refunds retried one by one (0011); 2-day plans retried per slot (0068); riders waiting retried each minute per order (0156) | Only the failed step runs again. |
| 1050 | Cancellation compensation optimisation | Done | `cancel_order` gives back stock, the coupon use and the wallet part and queues refunds in one transaction (0114:146); a failed payment start cancels the order (#321) | One cancel puts everything back at once. |

## 106. Warehouse, godown and dark-store picking

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1051 | Warehouse pick-path optimisation | Partly | The pick list is in rack order, cold items last (`packer_pick_list`, ordered by `bin`, 0088) | Rack order is a good path in a small dark store; no store map, which only a big godown would need. |
| 1052 | Pick-list pre-generation | Not needed for us | The pick list is made when the order is opened (one query, 0088); the morning pick list is made nightly (0144) | Already instant. |
| 1053 | Shelf-location indexing | Done | Rack position per store and item (`inventory.bin`, 0036), shown on the pick list | Pickers walk straight to the rack. |
| 1054 | Zone-based picking | Not needed for us (now) | Dark stores are small; one packer picks a whole 10-minute order | Worth looking at only for a large godown. |
| 1055 | Batch picking optimisation | Partly | Morning deliveries: one pick list for all of tomorrow's morning orders (`staff_morning_pick_list`, 0144:1415). 10-minute orders are picked one by one (right for speed) | 2-day slots are still picked order by order (see 1056). |
| 1056 | Wave picking optimisation | Partly; Planned (TODO "2-day at volume") | Morning rounds of 18 doors with bag labels (0144); 2-day wave picking (one slot's orders picked together, loading by route) is in TODO "2-day at volume", built when 2-day orders grow | Planned at the right signal. |
| 1057 | Dynamic picker assignment | Not needed for us (now) | Packers open the next order from Ops > Packing (`ops/packing/page.tsx`); no assignment to a person | Fine with a few packers per store. |
| 1058 | ABC inventory slotting | Done | Weekly shelf guide per dark store: easy, middle, far by share of picks, bought-together pairs (0079); stored as a recommendation an admin accepts (company rule) | Fast movers go near the packing table, after a person approves. |
| 1059 | Barcode validation lookup optimisation | Done | Barcode index (0036); each scan matched to the order's lines by `check_item_code` (0088); a scanner's fast typing told apart from hand typing (`check-items.tsx`) | One short call per scan. |
| 1060 | Packing workload balancing | Not needed for us (now) | Staffing advice by packer orders per hour (0078); one packing table per dark store | Look again when a store has several packing tables. |

## 107. Rider allocation and last-mile delivery

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1061 | Real-time rider availability indexing | Partly | One row per rider with online flag and time (`rider_locations`, 0001, 0006). But "is this rider free?" reads the rider's whole order history: `free_rider_near` checks open orders and counts today's deliveries (0150:182, 0150:188) using only `orders_rider_idx (rider_id)` (0001:267) | Gets slower every day as riders deliver more; see point 102. |
| 1062 | Rider location spatial indexing | Not needed for us (now) | No map index on `rider_locations.location` (0001:334); tens of riders per city; no index keeps position updates cheap (#221) | Revisit past a few hundred riders. |
| 1063 | Dispatch candidate pruning | Done | Only online riders heard from in 10 minutes, within the store's radius, serving the store, not busy, not declined (0150:166-192) | Few riders are compared per order. |
| 1064 | Capacity-constrained delivery assignment | Done | Heavy orders go to an auto or van first (0150); 2-day plans keep each vehicle's weight and drops (0068, `plan-two-day/planner.ts`); re-trip for a heavy load (0085) | Riders are never given more than they can carry. |
| 1065 | Delivery time-window routing | Done | 2-day routes keep the slot window (`planner.ts`); morning rounds in 5:30 to 7:00 (0144) | Scheduled deliveries arrive inside the promised slot. |
| 1066 | Incremental ETA recalculation | Same as #11: Done | ETA answers kept 30 s per rounded route (`delivery-eta/eta.ts`) | Only a moved rider's ETA is worked out again. |
| 1067 | Rider offer expiration optimisation | Partly | An automatic pick is an offer for 60 s (`offer_accept_s`, 0085); the check runs once a minute (`ration-rider-offers`, 0085:815), so the next rider is asked 60 to 120 s later. The check also takes its locks in the order that 0158 fixed elsewhere (see "Problems found (341-1170)" 1) | Up to two minutes of a 10-minute promise per rider who does not answer; see point 101. |
| 1068 | Delivery order bundling | Done | Trips: up to 3 orders per rider within 5 extra minutes (`group_on`, `group_max`, 0068; `trip_join_cost`, 0150) | Nearby orders go together when the promise allows. |
| 1069 | Route deviation thresholding | Not needed for us | No in-app turn-by-turn route; positions sent every 5 s or 15 m when moving (`apps/rider/src/lib/location.ts:200`) | Nothing to recalculate. |
| 1070 | Traffic-aware dispatch optimisation | Planned (TODO "Real road times from Ola Maps") | Today the road map (OSRM) has no traffic; per-store delivery-time estimates learn from past orders (0059); TODO item is "must before launch" | Real road times come with that item. |

## 108. B2B grocery marketplace optimisation

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1071 | Supplier-specific catalogue partitioning | Same as #190: Done | Each B2B shop's catalogue is its own store stock (`store_stock`, 0108; shop's own items, `owner_store_id`) | A business sees only its shop's shelf. |
| 1072 | Buyer-specific pricing materialisation | Not needed for us (decided) | No prices per business: researched prices are the same for all (TODO, 3 Dec 2026) | Nothing to prepare. |
| 1073 | Quantity-tier pricing indexing | Not needed for us (decided "not now") | "No price slabs for now ... bulk price steps are part of the price review" (TODO, 3 Dec 2026) | Revisit with the price review. |
| 1074 | Minimum-order validation optimisation | Done | B2B minimum from Pricing and margins (`b2b.min_order` in `core.fee_rules`, 0141); `BELOW_MINIMUM` at the order | One lookup per order. |
| 1075 | Supplier inventory delta synchronisation | Not needed for us | Shops keep stock in RationMart or confirm each order (`order_mode` auto or confirm, 0151); no outside stock system to sync | Nothing to sync. |
| 1076 | Bulk-order ingestion batching | Not needed for us | B2B orders are cart-sized; standing orders are made in one run at 9 pm (`core.standing_make`, 0151) | Already one nightly batch. |
| 1077 | Multi-supplier order decomposition | Not needed for us | One B2B order goes to one shop (`b2b_place_order`, 0151) | Nothing to split. |
| 1078 | Commission-rule precomputation | Planned (TODO "B2B money in reports") | Waits on the marketplace question (TODO K) | Decided later. |
| 1079 | Supplier settlement aggregation | Planned (TODO "B2B money in reports") | Same; B2B is never on credit (paid online or at delivery, 3 Dec 2026), so there are no buyer balances to settle | Only the shop side remains, with the marketplace question. |
| 1080 | GST invoice generation pipelining | Done | Tax invoice made on request as a PDF without extra packages (`tax-invoice/pdf.ts`, #244); B2B bill and invoice numbers (0155, `tax_invoices`) | Invoices are quick and need no queue at our size. |

## 109. Scheduled and two-day bulk delivery

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1081 | Delivery-slot capacity materialisation | Not needed for us | Slot capacity worked out live from roster and bookings (`core.slot_capacity`, `available_slots`, 0068); the cart keeps it 30 s | Live is cheap at our size and always right. |
| 1082 | Atomic slot capacity reservation | Same as #194: Done | One booking at a time per slot (`pg_advisory_xact_lock` in `place_order`, 0141) and a second check at commit for bulky orders (`orders_slot_fits`, 0068) | A slot can never be overbooked. |
| 1083 | Slot expiry and capacity reclamation | Done | Capacity counts orders that are not cancelled or refunded (0068); unpaid orders expire after 30 minutes (1004) | An abandoned booking frees its slot by itself. |
| 1084 | Advance inventory allocation | Done | 2-day and morning orders hold stock when booked (`reserved`, 0141; morning orders made nightly with stock held, 0144) | Stock for future orders is set aside at once. |
| 1085 | Order consolidation by delivery window | Done | One plan per godown slot, orders grouped by area (`plan-two-day/planner.ts`) | Orders in the same slot and area share a route. |
| 1086 | Vehicle-load planning | Done | Drops and weight per vehicle (bike 15 kg, auto 150 kg, van 500 kg; 0068), checked again on save (`two_day_plan_save`) | Vans are filled without going over. |
| 1087 | Delivery cut-off rule precomputation | Done | Cut-off times are settings (`delivery_rules.cutoff_time`, 0068; morning and B2B cut-offs, 0144, 0151) | A simple time check, nothing to precompute. |
| 1088 | Scheduled fulfilment job partitioning | Done | One plan per godown and slot, made every 10 minutes for slots past their cut-off (`run_two_day_jobs`, 0068; `plan-two-day/index.ts`) | Work is split per slot already. |
| 1089 | Delivery slot demand prediction | Partly | Item forecasts per store (0059) and staffing advice by hour (0078); slot capacity follows the roster, not a forecast | Enough at launch volumes. |
| 1090 | Incremental bulk-delivery route planning | Partly | Staff can move one order to another rider without a new plan (`action: "move"`, `plan-two-day/index.ts`); a slot's plan is otherwise made whole | A slot's plan takes seconds, so a whole re-plan is fine. |

## 110. Staff consoles, real-time operations and omnichannel performance

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1091 | Dashboard aggregate materialisation | Same as #230: Partly | Report totals kept up to date is point 23 ("must watch upgrade later") | Built when a report passes 2 seconds on the speed page. |
| 1092 | Store-scoped real-time subscriptions | Same as #197: Partly | The orders board listens to every change on `orders` (`apps/admin/src/app/orders/page.tsx:110`); row rules decide what each person receives | Staff only receive their store's orders, but every change is checked against every listener (point 84). |
| 1093 | Role-scoped event filtering | Done | Row rules per role: riders read only their open orders (0085), store staff only their store's alerts (`console_alerts read`, 0088) | Nobody receives what their role should not see. |
| 1094 | Operational dashboard delta rendering | Partly | React redraws only changed rows; but any order change makes the board fetch its whole active list again, besides a fetch every 20 s (`orders/page.tsx:80, 110-111`) | Fine at our size; the load test does not cover it yet (point 115). |
| 1095 | Inventory adjustment upload batching | Partly | Goods received for a whole purchase order in one call (`admin_receive_purchase_order(p_lines jsonb)`, 0088); product import in one call (`staff_import_products`); other stock changes one item at a time | Enough: counts are done item by item at the shelf. |
| 1096 | Omnichannel cart synchronisation | Not needed for us (decided) | The cart stays on each device for launch (TODO, 30 Nov 2026); the family cart is shared live (0122) | A shared cart is a later idea. |
| 1097 | Reconnection snapshot-and-delta recovery | Partly | After a reconnect screens fetch again; Home and catalogue answer "nothing changed" when nothing did (0148, 0152); the family cart sends only a ping, then the list is read again (`household_pings`, 0122) | Small screens, so a full re-read is cheap. |
| 1098 | Offline barcode scanning with queued synchronisation | Planned (point 59) | Each scan is a server call today (`check-items.tsx`); point 59 keeps open orders on the packing device | Point 59 could also queue scans while the Wi-Fi drops; an order still cannot leave until every scan reached the server. |
| 1099 | Operational alert correlation | Done | One open alert per order or store and kind (`console_alerts_open_cold`, `console_alerts_open_road`, 0088); alerts close by themselves when the cause goes (0088, 0158) | No alert storms from one problem. |
| 1100 | End-to-end grocery transaction critical-path optimisation | Same as #178: Done | Rider pick after the order (0156); notifications and refunds after commit (#31) | Place order waits only for what it must. |

## 111. Mira, voice and chat shopping assistant

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1101 | Streaming speech recognition | Done | The phone turns speech into text as the customer speaks, on the phone itself where it can (`interimResults: true`, `requiresOnDeviceRecognition`, `apps/mobile/src/lib/speech.ts:91-94`); the wake listener acts on partial text ("Mira, add milk") and opens the assistant 1.5 s after the sentence ends (`apps/mobile/src/components/assistant/WakeListener.tsx`) | Nothing we hear goes to our server; only the finished sentence after "Mira" is sent. |
| 1102 | Voice activity detection | Done by the platform (default) | The phone's recogniser stops after a pause and our listener restarts it (`onEnd` → `again(300)`; back-off on errors up to 30 s, `WakeListener.tsx`); no audio ever reaches our server | Silence costs nothing on the server. Listening only while the app is open and the customer switched it on (off by default). |
| 1103 | Shopping intent classification | Partly | On the phone, fixed rules answer yes, no and "the second one" without any server call (`yesNo`, `pickOption`, `packages/api/src/assistant.ts:211-223`). Every new sentence goes to the AI model first (`voiceOrder`, `supabase/functions/ai-assist/shopping.ts:110-121`); the fixed-phrase reader (`ruleRead`, `ai-assist/intents.ts:125`) is used only when no model answers (`shopping.ts:124-127`) | Plain orders like "add 2 milk" wait for the model, which runs on the owner's laptop. See point 109 (rules first). Fixed rules are not AI, so this fits the company rule. |
| 1104 | Product entity resolution | Done | All spoken items matched in one database call per round, up to 3 rounds of fallback words (`matchItems`, `shopping.ts:66-78`, `ai_store_candidates` in 0053); the AI only reads words, prices and stock come from the database | Spoken names become real items at the customer's store in one trip. |
| 1105 | Streaming text-to-speech | Not needed for us | The model returns a small structured answer, not prose (`stream: false`, `ai-assist/providers.ts:55`); the spoken lines are short fixed phrases built on the phone and spoken by the phone (`speak`, `speech.ts`) | Nothing long to stream; the phone starts speaking at once. |

## 112. Handwritten shopping list recognition

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1106 | OCR image preprocessing | Partly | Done: the photo is turned upright from its EXIF rotation and made plain RGB (`services/vision/reading.py:46`); the reader's own angle step handles tilted lines. Not done: contrast or shadow fixing | Fine for phone photos of lists; add contrast fixing only if the share of "unread" lines is high. |
| 1107 | Region-of-interest cropping | Done by the platform (default) | The open-source text reader first finds the text boxes, then reads only those (`services/vision/app.py`, `read_result` keeps boxes as fractions of the photo) | Blank paper is not read. |
| 1108 | Adaptive image resolution | Done | The phone sends a compressed photo (`quality: 0.6`, `apps/mobile/src/lib/photo.ts:28`, `app/photo-order.tsx:148`); the reader shrinks the long side to 1,600 px (`MAX_SIDE`, `reading.py:21`) and refuses over about 4.5 MB | Fast on the server's processor, small on 4G. |
| 1109 | Batch product matching | Partly | Typed lists: one call for the whole list (`match_shopping_list`, `ai-assist/index.ts:162`). Photo lists: one call per line, all at once (`Promise.all` over up to 60 lines, `ai-assist/vision.ts:177`) | One photo can send up to 60 database calls at the same moment. See point 110. |
| 1110 | Confidence-based recognition fallback | Done | Fixed rules match first; the model is asked only for lines the rules could not match (`matchReadLines`, `vision.ts:164-215`); lines read with low confidence go to the customer to type (`MIN_READ_CONFIDENCE = 0.6`, `vision.ts:123`) | The slow and costly step runs only where needed; the customer decides every line. |

## 113. Family carts and collaborative shopping

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1111 | Item-level cart versioning | Done | Each member has their own line per item (`family_cart_items_one_per_person`, 0122:133); a change locks only that line (`family_cart_update`, `for update`, 0122:651) | Two family members never overwrite each other's lines. |
| 1112 | Collaborative mutation reconciliation | Done | Row lock per line; a change that changes nothing is skipped (`is distinct from`, 0122:662); only the payer moves the list to the cart (`family_cart_to_cart`) | Simultaneous changes are safe without extra machinery. |
| 1113 | Cart subscription lifecycle management | Done | One live channel per household, opened only when there is one and removed when the screen closes (`subscribe` → `removeChannel`, `packages/api/src/familyCart.ts:232-239`; `apps/mobile/src/components/family/familyCart.ts`; website `FamilyCart.tsx:42-52`); the live row carries no names or items (`household_pings`, 0122:138-167) | No forgotten live connections; the live message is tiny. |
| 1114 | Recipient-specific delivery context | Done | The serving store for every section is worked out once for an address and kept (`findServingAll`, `apps/mobile/src/stores/location.ts`, without the house; the exact pin in the phone's safe); each order keeps its address copy (`address_snapshot`; family and "someone else" addresses, 0120) | Serviceability is not looked up again on every screen. |
| 1115 | Concurrent cart-session coordination | Not needed for us | By design each device keeps its own cart (0122 header: "public.carts is not used by them"); the shared list is the family cart on the server | Syncing every cart between phone and website would add server writes for little gain; the family cart already covers sharing. |

## 114. Recipes, monthly lists and festival planning

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1116 | Recipe-to-SKU mapping precomputation | Partly | Dish words are matched to products at every call, with a word index (`core.dish_spec_matches`, 0119:231; `products_dish_words_idx`, 0119:200). The customer's Home runs it live on every open (`dishes_close_to`, 0148:1011), even in Easy mode, which then hides the row ("cook" in `EASY_HIDES`, `packages/api/src/home.ts:260`) | Fine today; if the personal Home gets slow, prepare the matches. See point 111. |
| 1117 | Ingredient quantity scaling | Done | `cook_tonight(dish, people, store)` and `plan_meals(dishes, people, store)` (0119:462, 500), rounded to whole packs | Quantities follow the family size. |
| 1118 | Seasonal catalogue pre-generation | Done | Festivals, their dates and items are tables the team keeps (0119 section 6); the festival hero is inside the store's prepared Home package, rebuilt when festivals change (0148 header) | Festival Home costs nothing extra per customer. |
| 1119 | Recurring basket templates | Done | The monthly plan is saved (`ration_plans`), the first list from four answers (0149), the smart monthly list (`monthly_list_smart`, 0143:1105) | Fast monthly lists. Note: the monthly message that opens it is part of the reminders, which stay Off until the lawyer's check. |
| 1120 | Cross-recipe ingredient consolidation | Done | `plan_meals` adds quantities up per product before rounding to packs (0119 header, point 5) | One line per product across dishes. |

## 115. Supply chain and procurement

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1121 | Purchase-order line aggregation | Done | Reorder suggestions rounded to case size and minimum order (0037); "create draft purchase orders (one per supplier)" (`apps/admin/src/app/buying/suggestions/page.tsx:47-53`); a person checks and sends | Fits the rule: a fixed formula suggests, a person orders. |
| 1122 | Three-way invoice matching | Partly | Goods received against the order's lines; a price that moved over 5% is flagged (0037:261); the supplier's bill number and bill photos go with the receipt (`bill_reference`, `purchase_bill_photos`, 0042:196); the bill reader only fills the form for a person (AI rule). No separate invoice record matched line by line | Enough for a few suppliers; the CA sees purchases in the Books. |
| 1123 | Supplier scorecard incremental computation | Not needed for us (now) | `admin_supplier_scorecard(p_days)` adds up 90 days on demand (0130:728) | Few suppliers and orders; on-demand is fast enough. |
| 1124 | Replenishment calculation partitioning | Done | Suggestions per store and item (`admin_reorder_suggestions(p_store_id, ...)`, 0059:932), most urgent first (by days left) | Each store's list is worked out on its own. |
| 1125 | Supplier claim evidence processing | Partly | Rejected units become a claim at receiving (0037 header); bill photos are linked to the receipt by a trigger (0042:228); claims have no photos of their own | Fine at our size. |

## 116. Freshness, wastage and perishable stock

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1126 | Remaining shelf-life precomputation | Not needed for us (now) | Shelf life is the product's own value, else its kind's, looked up when packing (`core.product_shelf_life_days`, 0130); most products have their own value (0131) | One small lookup per packed line. |
| 1127 | Perishable expiry scheduling | Done | An index of only batches still in stock with a date (`stock_batches_expiry_idx ... where quantity_left > 0`, 0036:43); first-to-expire out (`stock_batches_pick_idx`, 0036:42) | "Expiring soon" never scans all stock. |
| 1128 | Batch recall propagation | Done | Block a batch (`admin_set_batch_status`, 0036:200); trace where it went (`batch_allocations` indexes, 0036:56-57; tracing in 0052:274; Console "Batches and expiry") | A recall finds the orders at once. One location at a time, which fits one city. |
| 1129 | Wastage classification aggregation | Done | `throw_outs` with reason, batch, supplier, days held; report on demand (`admin_freshness_report`, 0130); wastage on the morning page, which is timed (point 7, `speed_samples 'console'`) | Prepared totals wait for point 23's 2-second signal. |
| 1130 | Variable-weight reconciliation | Not needed for us | Loose items are sold in fixed sizes weighed from a basin ("Weigh 1 kg from the basin", 0072) | The customer pays the size's price; no final-weight price change. |

## 117. Wallet, COD and accounting

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1131 | Wallet ledger balance projection | Done | The balance is kept on the profile (`wallet_balance`, never below 0, 0001:43) and changed with its ledger line in the same transaction, under a lock (0089:370-410) | The balance is one read and always matches the history (point 46 finishes the history rule). |
| 1132 | COD collection reconciliation | Done | Cash to collect per order (`order_cash_to_collect`), rider cash today, handovers and `cash_reconciliation(day, store)` (0015:717-740, 0020); cash differences on the scorecard (0142) | Rider cash is checked daily per store. |
| 1133 | Refund eligibility pre-evaluation | Done | Limits in Settings: goodwill ₹50 an order, refunds ₹200 a ticket, above that an admin; 48/24-hour windows; photo needed (0070 header) | The agent knows at once whether a refund needs approval. |
| 1134 | Accounting journal aggregation | Not needed for us | No journal in our system; the Books give the CA monthly registers (sales, GST, payments, purchases, stock, rider pay; 0075) | The CA keeps the ledger; we give clean registers. |
| 1135 | Financial report read-model isolation | Same as #74: Partly | The Books run from Console 2's own service with report cores (0075, `ration-owner/service/books.mjs`) on the live database; heavy reports from a copy is point 29 | Month-end Books are run by one or two people; fine until the second server. |

## 118. Customer support and refunds

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1136 | Support context aggregation | Done | The ticket screen reads 7 things at once, then the order and payments at once, then the customer summary (`ticket`, `packages/api/src/support.ts:359-384`) | Three rounds for a staff screen; fine. |
| 1137 | Ticket priority indexing | Done | `support_tickets_inbox_idx (status, first_response_due)` (0017:171); urgent, high, normal order when handing out (0021:292) | Urgent tickets come first. |
| 1138 | Support knowledge-base indexing | Not needed for us | A small table of playbooks read whole (`support_playbooks`, `support.ts:249`) | Nothing to index. |
| 1139 | Refund approval queue | Done | `support_approvals_pending_idx (status, created_at)` (0017:244); never decided by the person who asked (0070) | One queue for admins; fits our size. |
| 1140 | Duplicate ticket correlation | Partly | Agents link a duplicate by hand (`support_link_duplicate`, 0017:496); tickets indexed by order (`support_tickets_order_idx`, 0017:173); no automatic "same order already has a ticket" hint | Fine now; a hint is cheap later if duplicates show up. |

## 119. Human-in-the-loop AI

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1141 | AI recommendation materialisation | Done | Every AI output stored in `ai_recommendations` (what, why, service, version, status, who decided, 0040:43-63); price suggestions as rows (`price_suggestions`, 0078:360) | Staff review stored suggestions; exactly the company rule. |
| 1142 | Recommendation prioritisation | Partly | Reorder suggestions most urgent first (`order by left_days`, 0059); price suggestions sorted by name, with the change % shown (0078:818-870) | Could sort prices by size of change; small gain. |
| 1143 | Recommendation freshness validation | Done | The review list shows the live price, not the one at suggestion time (`price_now` as `live_now`, 0078:826); a newer suggestion replaces an older one (`superseded`, 0078:588); the guard is checked again at Accept (0078:975) | Nobody accepts an out-of-date suggestion. |
| 1144 | Approval-triggered execution | Done | The AI's database role writes only suggestions (0040; CI checks the role switch, `ci.yml` e2e "AI requests run as their own database role"); Accept goes through the person's own function | This is the company rule, enforced by the database. |
| 1145 | Recommendation input fingerprinting | Not needed for us | AI is asked per person's request with a monthly budget (`ai_begin_checks`); a price suggestion equal to today's price is not stored (0078:579) | Nothing is regenerated in bulk for nothing. |

## 120. Privacy, governance and audit logs

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1146 | Audit-log partitioning | Same as #7: Planned (point 79) | About a dozen separate logs (settings, order, store, busy, banned goods, filing, reviewer, notify: e.g. `admin_settings_log`, 0095:46), each small and indexed; no partitions | Split by month only when a log passes tens of millions of rows. |
| 1147 | Incremental personal-data discovery | Done | One erase function extended by each feature (`core.account_erase`, last in 0146; family cart trigger 0122); "Download my data" built from the account's own reads at once (`apps/web/src/app/account/data/page.tsx`) | Erasing and exporting are one step each. |
| 1148 | Permission hierarchy materialisation | Same as #253: Not needed for us | Roles checked in the database on each call (`is_admin`, `current_role`) | Cached permissions could go stale (a removed admin must lose access at once). |
| 1149 | Sensitive-field projection | Same as #44: Done | Column lists in `packages/api`; share links and family cart show first names only (0120, 0122); timings keep no user (0152, 0159) | Privacy and speed both gain. |
| 1150 | Owner-console workload isolation | Same as #29: Partly | Console 2 is its own service on 127.0.0.1 or Tailscale (`ration-owner/README.md`), but reads the live database; heavy reports from a copy is point 29 | Fine while the owner and CA are the only users. |

## 121. Live tracking and delivery codes

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1151 | Movement-threshold location publishing | Done | Background: send only after 25 m or the pace time (`MOVED_M = 25`, `apps/rider/src/lib/location.ts:39`); app open: every 15 m (`distanceInterval: 15`, `location.ts:200`) plus a heartbeat (60 s, 10 s on a delivery) | Standing riders send little; point 28 moves positions off the database. |
| 1152 | Tracking-session lifecycle | Done | Shared map polled every 10 s only while the rider carries it, 30 s before, stopped after (`sharedTrackRefetchMs`, `packages/api/src/tracking.ts:51`); links close a set time after delivery (0120); every live channel removed when its screen closes (`removeChannel` in the order, rider and Console screens) | No tracking runs after the order is done. |
| 1153 | Shared-token lookup | Done | Only a hash of the token is kept, with a unique index (`order_shares.token_hash`, 0127:387-394); one lookup (`share_track`, 0140:103) | Fast and safe: the link itself is never stored. |
| 1154 | Delivery-code verification | Done | 4-digit code per order, wrong codes logged, locked after 5 (a setting 3 to 20, 0073:30, 60, 322); an admin override is logged | Secure and one small check per try. |
| 1155 | Delivery proof background uploading | Not needed for us (clashes with a rule) | Proof photos only for morning deliveries; taken through the website's photo page and checked by the server before "Done" (`apps/rider/src/app/morning.tsx:19-68`) | The owner's rule: delivery-app taps are live only, never saved and sent later (23 Nov). A queued upload would break it. |

## 122. Supabase-specific

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1156 | Realtime Broadcast versus Postgres Changes | Planned (point 28) | Only Postgres Changes today: 8 listeners (`orders`, `rider_locations`, `support_messages`, `household_pings`). The publication also holds `order_events` (0001:479), which nothing listens to | Point 28 moves rider positions to broadcast. `order_events` could leave the publication at the same time (tiny). |
| 1157 | Realtime channel authorisation | Same as #260: Partly | Row rules call `auth.uid()` directly; family cart uses one helper (`in_household`, 0122:165) | Point 84. |
| 1158 | Logical replication lag management | Not done but worth it | No file reads `pg_replication_slots` or sets `max_slot_wal_keep_size` (searched `supabase`, `scripts`, `infra`); whether the image caps it is unconfirmed | If live updates stop reading their slot, the database keeps its change log and the disk fills. See point 118 and point 125. |
| 1159 | PostgREST schema-cache management | Done by the platform (default) | Supabase's API reloads its schema after changes by itself; we send `notify pgrst, 'reload config'` where a setting changed (0040:208) | Nothing to build. |
| 1160 | RPC consolidation | Same as #84: Partly; Planned (point 26 B) | About 198 prepared-function calls; Home 2 packages (0148); Place order still about 14 trips | Measure first, as decided. |

## 123. Easy mode and accessibility

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1161 | Easy-mode component reduction | Done | Easy mode hides 12 kinds of Home rows (`EASY_HIDES`, `packages/api/src/home.ts:260`) and shows 3 everyday rows instead of 6 (`HomeNext.tsx:209`) | Fewer things to draw. The server still builds the hidden rows (see 1116). |
| 1162 | Theme-switch rendering | Done | One theme object per look, and styles built once per look and kept (`themeFor`, `makeStyles` cache by `theme.key`, `apps/mobile/src/lib/theme.tsx:49-129`) | Switching dark or Easy mode reuses ready styles. |
| 1163 | Reduced-motion rendering | Partly | The opening animation follows the phone's "reduce motion" (`OpeningAnimation.tsx`, customer and rider apps); the website's spinners and the listening pulse do not check it | Few animations anyway; a small accessibility touch for the website. |
| 1164 | Accessibility tree | Partly | About 600 labels in the app and 330 on the website; decorative parts hidden (89 places); long lists virtualised (FlashList, #68). No automatic accessibility check in CI | Fine; an accessibility test would protect it. |
| 1165 | Low-end device adaptive rendering | Same as #170: Not needed for us (now) | CI times the website on a 4x slowed phone (`tests/e2e/speed.spec.ts`); Easy mode already lighter | Revisit if Home is red on mid-range Android. |

## 124. Test environment and push to production

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 1166 | Synthetic grocery workload | Partly | Load test: browsing by shelves and search, cash orders, order follow-up, website pages, riders every 5 s (`ration-test/loadtest/engine.mjs:211-286`). It does not open the Home packages (`home_store`, `home_personal`, built 4 Dec), hold live-update connections, ask for the map's time or payment options, or do store and rider work | The "800 people" result (10 Nov) is from before the Home packages. See point 115. |
| 1167 | Production-scale test data | Done | Test Set 1: a made-up 3-year Hyderabad business, 60,000 customers, about 300,000 orders (`ration-test/testset/generate.mjs`; where-we-stand); reports tuned on 3.2 million stock lines (0128) | Slow reports show up before launch. |
| 1168 | Cross-platform testing | Partly | CI: website and Console in a browser, the apps' journeys through the same API calls (`tests/apps/journeys.test.mjs`), a slowed-phone timing pass for the website only (`ci.yml:516`) | App screens are not timed in CI (no device); their timings come from real phones (point 19 rest). |
| 1169 | Migration performance validation | Partly; Planned (points 34, 39) | CI applies every migration to a fresh database; the test system with Test Set 1 gets each change first; production updates in a short downtime (`stack.mjs:453`), so locks do not meet customers | The real copy (point 34) and two-step changes (point 39) cover big tables later. |
| 1170 | Simulated business isolation | Partly | After the move the test system stays on the laptop (README); Console 2's simulations and pushed orders still run on production's database, fitted between real deliveries (`ration-owner/simulator`, ration-test `push/fit.mjs`) | Run pushes and big simulations off-peak; they are small next to real traffic. |

## Worth adding (from 341-1170)

New ideas only (not a review point 1 to 98, not a "Worth adding" item above). Each one is now a review point,
placed in its section of `docs/next-level-review.md` (number in brackets). Strongest first inside each section.
Every one keeps the company rules: money, stock, orders and payments are always checked live; AI only suggests.
The full reasoning, with evidence, is in the helpers' files in `docs/state-2026-12-04/perf2/`.

### C. Speed

1. **Raise the gateway's and live updates' connection ceilings, and test with live connections (point 99).** Every
   call and every live screen passes through one gateway (Kong). The Supabase CLI we pin (2.121.0) starts it with one
   worker and nginx's default of about 512 connections, and seeds live updates (Realtime) with 200 users at once
   and 100 events a second; `stack.mjs` changes neither (`scripts/system/stack.mjs:444`). About 200 to 250 open
   tracking, rider and Console screens could fill it, and then Home, cart and Place order would fail too. What:
   check production with one query and the gateway's settings; set more gateway workers
   (`KONG_NGINX_WORKER_PROCESSES`) and higher Realtime limits; keep them after a restart. Size: small. When: now,
   before launch marketing. (#379, #493; from the CLI's defaults, not yet seen on our server.)
2. **Search and category pages in one trip (point 100).** Today each makes three calls one after another (the page,
   the products, the sizes: `packages/api/src/catalog.ts:452-516`), against a 400 ms search target. What: one
   database call that returns the full cards, as the Home packages do. Size: medium. (#608, #680)
3. **Hand an unanswered rider offer on sooner (point 101).** An offer lasts 60 seconds but the check runs once a
   minute, so the next rider is asked 60 to 120 seconds later. What: run the check every 15 seconds (pg_cron 1.5
   or later) and, in the same migration, take the order's lock first (fixes the lock-up in "Problems found" 1).
   Size: small. When: before launch. (#1067)
4. **Two small indexes for the rider pick (point 102).** Each pick reads every nearby rider's whole order history
   (`0150:182, 188`; the only rider index is `0001:267`), and the every-minute rider run reads the orders table to
   find orders with no rider (`0158:37`). What: an index on rider and status, and a small one for orders packing or
   ready with no rider. Size: one small migration. (#1061 to #1063)
5. **Release abandoned online checkouts faster in a rush (point 103).** The payments worker frees at most 20
   unpaid orders per 5-minute run (`_shared/payments.ts:132`), so after a festival push hot items can look out of
   stock while nobody is buying them. What: a bigger batch (each order still checked with the gateway first).
   Size: tiny. When: before the first festival campaign, with point 75. (#1004)
6. **Reminders sent in bulk and spread over their window (point 104).** Today notify-order sends one at a time,
   one lookup and one Expo call each, and everyone due at 07:00 is planned in the same run. What: one lookup per
   batch, up to 100 messages per Expo call, and a big occasion spread over its window. Size: small. When: before
   the reminders' sender is switched on (it stays Off until the lawyer's check). (#888)
7. **An honest "server answer" target (point 105).** Target 1 on Reports > Speed mixes background jobs and the AI
   assistant with what customers wait for (`0152_speed.sql:671-673`). What: count only customer answers, and show a
   per-function list. Size: small. When: before the speed gate (point 30) uses it.
8. **Our own map tiles kept at Cloudflare (point 106).** Once our map tiles are on, every tracking screen fetches
   them from our server through the website's process. What: one Cloudflare cache rule for `/map-tiles/` and a
   purge after each monthly map refresh. Size: small. (#688)
9. **Catalogue pages kept once per page at Cloudflare, whatever the extras on the address (point 107).** Shared and
   advertised links carry `?utm_...` or `fbclid`, so each click could reach our server, and the purge does not
   clear those copies. What: ignore the query in the cache key, with step 7. Size: tiny. (#892, #893)
10. **Keep the laptop's AI model loaded in shop hours (point 108).** It unloads after 15 quiet minutes, so the first
    voice order or AI search after a quiet spell waits for it to load. What: the 3-minute check keeps it loaded
    while stores are open. Size: tiny. When: at the move.
11. **Fixed rules first for plain spoken orders (point 109).** "Add 2 milk and 1 kg onions" waits for the AI model
    today, though fixed rules already read typed lists. What: rules first, the model only when they cannot read
    every item. Not AI, so fully inside the company rule; the customer still confirms every line. Size: small.
    When: when the voice-order time on Console > AI passes about 2 seconds. (#1103)
12. **One database call for a photo list (point 110).** A 60-line photo makes up to 60 calls at once
    (`ai-assist/vision.ts:177`). Size: small. (#1109)
13. **Prepared dish matches (point 111).** Every personal Home matches all dishes against the catalogue again
    (`0148:1011`). Measure first. (#1116)
14. **Lighter AI settings for short tasks on the cloud AI routes (point 112).** The day a feature uses a cloud
    route, send its lowest thinking setting for short tasks and give it the same time limit as the others. Size:
    tiny. With point 86. (#763)

### D. Releases

15. **Faster, cheaper CI runs (point 113).** Stop an older run when a newer push arrives, build the website and
    Console once instead of twice (`ci.yml:27-37` and `:495-512`), keep Next.js's build cache and the test browser.
    Same tests, nothing skipped. With point 32. (#702)
16. **Smaller Android apps (point 114).** Switch on code and resource shrinking for release builds, then test every
    screen once on a real phone (payment and background location included). Before the Play Store launch build.
    (#552, #553)

### E. Accuracy and tests

17. **Bring the load test up to today's app (point 115).** The "800 people" result was measured on 10 Nov, before
    the Home packages; a simulated visit still never opens the Home packages, a live update, the map's time or the
    payment options (`ration-test/loadtest/engine.mjs:211-258`), and the test has no staff, packers, rider accepts,
    2-day bookings into one slot or coupon orders. Before points 88 and 89, so both measure the real app.
18. **Arrivals that do not wait (point 116).** A load-test mode where new customers arrive at a fixed rate however
    slow the server is, as after a push message; with point 88. (#537, #538)

### F. Disaster

19. **Time the backup and one restore on the server, and keep a snapshot of the clean server (point 117).** Record
    how long the 03:30 backup and `restore` take there (target: 30 minutes back, point 49); if Hostinger offers
    snapshots, take one after `server-setup.sh` and before keys and data arrive. (#975)

### G. Watching production

20. **A server health watch (point 118).** Every few minutes record CPU, memory, free disk, open database
    connections and the live-updates slot; show them on Reports > Speed and ring a Console alert when free disk is
    under about 20% or the slot stops moving (a stopped slot keeps the database's change log until the disk is
    full). Nothing watches these in production today. (#1158)
21. **Watch the timed jobs, and clean their log (point 119).** A line on Reports > Speed and a Console alert when a
    timed job fails or runs too long; a nightly delete of the run history older than 14 days (nothing clears it
    today, about 10,000 rows a day).
22. **A slow-question list that also shows waits and spills (point 120).** Rank by total time as well as average,
    keep disk spills and memory misses per question, and log lock waits over a second (`log_lock_waits`). Today a
    40 ms question asked 50,000 times a day never shows (`0152_speed.sql:330, 343`). (#406, #418)
23. **Server timings counted per minute (point 121).** One row per function per minute instead of one per call; only
    when `speed_samples` passes about 10 million rows. (#528)

### I. The move to Hostinger

24. **Every timed job on the server (point 122).** Three jobs (2-day plan, morning jobs, B2B jobs) are scheduled only
    inside their migrations; neither the start nor a restore puts them back. Check the list (about 20 jobs) and the
    pg_cron version; better, schedule all of them at every start like the others.
25. **Road map, map tiles and vision on the server (point 123).** They are not in the code or the backup, and the
    move guide has no step for them; without the road map no 2-day plan or morning route is released.
26. **Server checks (point 124).** Clock synchronised; processor time taken by neighbours (`vmstat`, the `st` column
    under about 5%); no out-of-memory kills after the load test; a direct Tailscale link to the laptop and the PC (not
    a relay); our own logs trimmed (`logrotate`; the processes' logs grow forever, `procs.mjs:287-300`); memory
    ceilings, never processor ceilings, on containers.
27. **Database settings at the move (point 125).** WAL compression on; a cap on how much change log a stopped
    live-updates slot may keep (`max_slot_wal_keep_size`); a free-disk alarm from day one.
28. **Two real-path checks (point 126).** One real reminder batch of more than 50 through Expo (the test system sends
    through ntfy, so the real path never ran at batch size); and the gateway and live updates watched during the load
    test through Cloudflare (point 89).

Also added to point 75 (time limits on outside calls): the login's human check (`login-code/handler.ts:78`), the
second cloud AI route (`ai-assist/providers.ts:177-195`) and Cloudflare's purge calls (`cloudflare-purge/purge.ts:64,
99`). With point 72: an index on `upper(code)` for coupons (`0141:566`, `0151:493`).

## The 40 performance dimensions: what we measure today

From the owner's list at the end of the third catalogue. **We measure 7 of the 40 fully, 25 partly, 6 not at all,
and 2 do not apply to us** (no GPU; AI answers are short and not streamed). On the server, CPU, memory, disk and
network (rows 16, 17, 19, 20) start to matter, because nobody sits at the machine: point 118.

| # | Dimension | Measured? | Where | Gap |
|---|---|---|---|---|
| 1 | API response time | Partly | Every server function timed (`timed()`, `speed_samples 'server'`, 0152); target 1 on Reports > Speed; load test p50/p95/p99 per action | Target 1 mixes background jobs and AI with customer answers ("Problems found (341-1170)" 5); the database API (most app calls) is not timed (TODO, rest of point 19). |
| 2 | Database query time | Yes | Ten slowest questions each week from `pg_stat_statements` (`speed_slow_queries`, 0152); report pages timed (`speed_samples 'console'`) | Weekly only; check it works on the server (move checklist 13). |
| 3 | Website loading time | Yes | Target 7 from real visits (`screen_timing` `first_page`); CI slowed-phone pass (`tests/e2e/speed.spec.ts`) | The CI pass never fails a build (point 30). |
| 4 | App startup time | Partly | Target 3 "reopen" from real phones | Timed from when the code starts, not the tap on the icon (TODO, rest of point 19). |
| 5 | Screen rendering time | Partly | Home, search, add to cart, checkout to payment (`screen_timing`) | Other screens (product, category, order page) not timed. |
| 6 | Search response time | Yes | Target 4, app and website apart (`app_p95_ms`, `web_p95_ms`, 0152) | None. |
| 7 | Transaction processing time | Partly | `place-order` timed by name in `speed_samples`; target 6 (checkout to payment page); load test order p95 | No per-function view on the page; samples are kept by name but only shown mixed. |
| 8 | Payment processing latency | Partly | Target 6 up to the payment page; `verify-payment`, `pay-order` timed in total | The gateway's own share is not separated; no time limit on its calls (point 75). |
| 9 | Real-time event propagation | No | Nothing times a change reaching a phone | Worth a check in the updated load test (point 115). |
| 10 | Inventory sync delay | Partly | Stock is read live at cart and order (by design); Home packages rebuilt within a minute (0148); catalogue-page purge alert after 5 minutes (0152) | No number for how old a Home package is when served; low risk because checkout re-checks. |
| 11 | Cache hit ratio | No | Database: point 90 (planned). Cloudflare shows its own cache share in its dashboard (not ours) | Point 90. |
| 12 | DB connection acquisition time | No | Point 27 plans a Console counter per lane and the 70% alert (not built) | Point 27. |
| 13 | Concurrent user capacity | Yes | Load test 25 to 800 people (10 Nov 2026) | On the PC, before the Home packages, not through Cloudflare (points 89, point 115). |
| 14 | Requests per second | Yes | Load test per step (`perSecond`) | Load test only; nothing in production. |
| 15 | Orders per second | Yes | Load test `ordersPerMinute`; production: orders per day on the morning page (0142) | No peak-minute number in production. |
| 16 | CPU utilisation | Partly | Load test machine sampler and per-container `docker stats` (`ration-test/loadtest/engine.mjs:111`, `command.mjs:93`) | Nothing watches the server's CPU in production (point 118). |
| 17 | RAM utilisation | Partly | Same as 16 (memory was the limit at 800) | Same: nothing in production. |
| 18 | GPU utilisation | Not needed | No GPU on the server | None. |
| 19 | Disk I/O latency | No | Only the one-off NVMe check at the move (move checklist 5) | The slow-question list may hint; nothing direct. |
| 20 | Network bandwidth | Partly | Load test MB per action (found 26 Mbps upload at 800 on the PC) | Nothing in production; Hostinger's panel may show traffic (unconfirmed). |
| 21 | Queue processing latency | Partly | Riders waiting with an alert after 5 minutes (`no_rider`, 0156); catalogue purges alert after 5 minutes (0152); refunds keep attempts and next try (0011) | No "oldest waiting job" view for refunds. |
| 22 | Background job time | Partly | Job functions timed by name (`assign-riders`, `payments-worker`, `cloudflare-purge`, `plan-two-day`) | Database timed jobs: pg_cron's run log exists but nothing reads it, and nothing ever deletes it ("Problems found (341-1170)" 4). |
| 23 | Third-party API latency | Partly | Road map 5 s limit and alert (`road_map`, 0088); AI average seconds per feature (Console > AI, `avg_latency_ms`, 0040:142) | Payment gateway, SMS and push only inside each function's total. |
| 24 | AI time to first token | Not needed | Answers are short structured replies, not streamed (`stream: false`) | None. |
| 25 | AI token speed | Partly | Tokens and time kept per suggestion (`ai_recommendations`, 0040) | Not shown as a speed; enough to work out if needed. |
| 26 | Voice assistant response time | Partly | The server part: `voice_order` average seconds (Console > AI) and `ai-assist` timing | Listening and speaking on the phone are not timed; a rule-only answer is not recorded. |
| 27 | OCR processing time | Partly | Photo reading time kept with its suggestion; `ai-assist` timing | The vision service has no timing of its own. |
| 28 | Rider assignment latency | Partly | `rider_waits.waiting_since` and the 5-minute alert (0156); `assign-riders` timed | No weekly figure (how long orders waited for a rider). |
| 29 | GPS update propagation | No | Nothing times a rider's position reaching the customer's map | Check with point 28. |
| 30 | Route calculation time | Partly | `plan-two-day`, `morning-route`, `delivery-eta` timed by name; road map 5 s limit | Not shown per function. |
| 31 | Dark-store picking time | Partly | Inside the scorecard's packing time (placed to packed, 0142) | Picking is not split from packing. |
| 32 | Order packing time | Yes | Store scorecard "Packing time", median per week (`scorecard_packing`, 0142:939) | None. |
| 33 | End-to-end fulfilment time | Partly | On-time % on the morning page and scorecard (0142:934) | No minutes from order to door as a figure; the times are in `order_events`. |
| 34 | B2B bulk-order processing time | Partly | B2B orders in the same timings and scorecard (packing from the start of packing) | No B2B-only view. |
| 35 | Refund processing time | Partly | Tickets keep first response and resolution times; overdue first replies on the control room (0039:202) | Refunds have no "done at" figure on any page. |
| 36 | Financial reconciliation time | Partly | Daily cash reconciliation (`cash_reconciliation`) and cash differences on the scorecard | Point 47's nightly proof will check money every night; time itself not needed. |
| 37 | Backup and recovery time | Partly | `backup_runs`: made, size, copied (0115) | The restore has never been timed (points 49, 50, 60). |
| 38 | Performance during failures | Partly | Road map down: alert and distance fallback; AI hidden when the laptop is off (0115) | No failure test measures speed (point 48). |
| 39 | Infrastructure cost per order | No | AI cost per suggestion kept (`cost_usd`); true profit per order leaves the server out (point 3) | Point 68 (monthly cost) divided by orders would give it. |
| 40 | Battery and mobile data | Partly | Load test MB per action; rider app paces positions to save battery (`location.ts`) | No battery figure; app photos are full size (point 76). |

## Problems found in the code (341-1170)

Checked again by me after the helpers; all are now scheduled in `docs/TODO.md` ("Fixes from the 4 Dec 2026 code
check", second part).

1. **The rider offer check can lock up with a rider's Decline or a staff assignment** (confirmed by reading).
   `run_rider_offer_jobs` locks the offer, then the order (`0085_rider_app.sql:767-768`); Decline and a staff
   assignment lock the order, then the offer through the `orders_close_offers` trigger (`0007_auto_assign.sql:141,
   150`; `0020_staff_locations.sql:135`; `0085:788-798`). When both happen in the same second, Postgres fails one of
   them: the rider's or staff's press, or the whole offer run until the next minute. Same pattern 0158 fixed for the
   rider run. Fix with point 101.
2. **The gateway's and live updates' ceilings** (from the pinned CLI's defaults; not yet seen on our server). Point 99.
3. **Reminder batches can outlast the database's 5-second wait** (shape confirmed, effect not confirmed). 50
   customers per call (`0154_b2b_home.sql:1879`), `timeout_milliseconds := 5000` (`0073_at_the_door.sql:362`), one
   Expo call each inside notify-order. If the function is cut short, the rest of the batch is never handed over
   again and is marked "dropped" after 2 hours. The sender is still Off. Points 104 and 126.
4. **The timed jobs' run history is never cleared** (confirmed: nothing deletes from `cron.job_run_details`), about
   10,000 rows a day. Point 119.
5. **Target 1 on Reports > Speed mixes the wrong answers** (confirmed, `0152_speed.sql:671-673`). Point 105.
6. **The load test no longer matches the app** (confirmed, `ration-test/loadtest/engine.mjs:211-258`). Point 115.
7. **The cash reconciliation cannot use its indexes** (confirmed): it turns each payment's time into an India date
   before comparing (`0020_staff_locations.sql:198, 205`), so it reads every cash payment each time Console > Ops >
   Cash opens. Fix: compare with the day's start and end; same results.
8. **Coupon codes looked up without a usable index** (confirmed, minor): `upper(code)` (`0141:566`, `0151:493`)
   while the only index is on `code`. With point 72.
9. **Outside calls with no time limit** (confirmed): the login's human check, the second cloud AI route, Cloudflare
   purges. Added to point 75.
10. **Small:** a duplicate index (`product_reviews_user_idx`, `0087:1038`, covered by `0084:117`); `order_events` is
    in the live-updates publication but nothing listens to it (`0001_init.sql:479`); a photo list makes one call per
    line (point 110).

Two rows touch the owner's rules and stay as decided: #1155 (uploading delivery photos in the background would
break "delivery-app taps are live only") and #1119 (the monthly message stays Off with the reminders until the
lawyer's check). No technique in the third list asks AI to act by itself.

## Checklist for the move (performance)

For the Hostinger server (README "Moving production to the cloud server"). Each item is a setting or a check;
none needs Kubernetes, sharding or a second region.

1. **Plan: KVM 8 (32 GB).** Memory was the limit at 800 people on the 16 GB PC; KVM 4 has no more memory than
   the PC.
2. **Database memory for 32 GB.** Make `DB_SETTINGS` (`stack.mjs`) follow the machine instead of the PC's
   values: `shared_buffers` about 4 GB (needs a database restart, so set it before the first start or at the 3 am
   quiet hour), `effective_cache_size` about 12 GB, `work_mem` 16 MB, `maintenance_work_mem` 512 MB. Leave room
   for the rest of the stack (website, Consoles, vision service about 700 MB, road map, map tiles). Then watch
   the cache hit rate ("Worth adding" 7).
3. **WAL and checkpoints.** After the first busy day, check the database log for "checkpoints are occurring too
   frequently"; if it appears, raise `max_wal_size` to 2-4 GB (#127).
4. **Huge pages (optional).** With `shared_buffers` of a few GB, set aside huge pages (`vm.nr_hugepages`) so
   Postgres can use them (#219).
5. **Disk.** Check the disk is NVMe (`lsblk -d -o name,rota,model`: rota 0) and the scheduler is `none`
   (`cat /sys/block/*/queue/scheduler`); keep enough free space for 14 backups and the Docker images.
6. **Swap and swappiness.** Already set by `server-setup.sh` (4 GB swap, `vm.swappiness = 10`); check with
   `swapon --show` and `sysctl vm.swappiness`.
7. **UDP buffers for the tunnel.** Add `net.core.rmem_max = 7500000` and `net.core.wmem_max = 7500000` to
   `/etc/sysctl.d/60-ration.conf` (the file `server-setup.sh` writes), then `sysctl --system`; cloudflared's QUIC
   connections need them (#155).
8. **The tunnel's region.** `cloudflared tunnel info rationmart-server` should list connections to Cloudflare
   sites in India (Mumbai first); if not, check the server's outgoing network.
9. **Memory ceilings for the less important containers.** Map tiles, road map and vision get a limit, so the
   database always has room (#28).
10. **Load test through Cloudflare against the new server**, with the test store: the step test and the
    festival spike ("Worth adding" 1 and 12); record the new comfortable number for the speed targets.
11. **Backups and jobs off-peak.** Backups at 03:30 India time (`ration-backup.timer`) after the nightly jobs
    (01:37 to 03:17): fine. Security-update restarts happen at 04:30: check production is fully back before the
    5:30 morning round (`ration-start`). Move `ration-housekeeping` off 08:47 India time ("Worth adding (from
    121-340)" 6). Remember the database's timer runs in UTC while the server runs in India time.
12. **Cloudflare.** The owner's steps 7 to 10 (catalogue pages, purge token, Brotli, HTTP/3), the `/home-package/`
    rule ("Worth adding" 2) and the tiered cache ("Worth adding (from 121-340)" 4).
13. **The slow-question list.** After the first Monday, check Reports > Speed shows it (pg_stat_statements loaded
    on the server's database).
14. **Workload.** Only production on the server; the test system stays on the laptop (README).

**Added from Part 2 (341-1170):**

15. **Every timed job is there.** `select jobname, schedule from cron.job order by 1;` lists about 20 jobs,
    including `ration-two-day-plan`, `ration-morning-jobs` and `ration-b2b-jobs` (scheduled only in their
    migrations; a restore does not copy them). Check the pg_cron version too (1.5 or later for point 101). Point 122.
16. **Road map, map tiles and vision prepared on the server.** `npm run prod -- road-map prepare`, then `map-tiles
    prepare` and `vision prepare` if those are on, at night (tile making needs 2 to 4 GB for 10 to 30 minutes);
    `npm run prod -- status` shows them answering. Point 123.
17. **Clock synchronised.** `timedatectl` says "System clock synchronized: yes". Point 124.
18. **Neighbours' processor time.** `vmstat 5` during the load test: the `st` column under about 5%; `nproc` says
    8 and `free -g` about 31. Point 124.
19. **No out-of-memory kills.** After the load test and the first busy week, `journalctl -k | grep -i -E "out of
    memory|oom"` shows nothing. Point 124.
20. **A direct Tailscale link.** `tailscale ping` to the laptop and the PC says "via" an address, not "via DERP".
    Point 124.
21. **Our own logs trimmed.** A `logrotate` rule for the production system's logs (`procs.mjs:287-300`,
    `infra/production/.logs`). Point 124.
22. **Memory ceilings only.** No processor ceiling (`--cpus`) on the database, API or functions (item 9 gives
    memory ceilings to the less important containers). Point 124.
23. **WAL compression.** `show wal_compression;`; if off, add it to `DB_SETTINGS` (a reload, no restart). With
    item 3. Point 125.
24. **A cap on a stopped live-updates slot.** `show max_slot_wal_keep_size;`; if -1, set a cap that fits the disk
    (for example 10 GB); after the first busy day look once at `pg_replication_slots`. Point 125.
25. **A free-disk alarm from day one.** A daily check that rings a Console alert under 20% free, until the server
    health watch (point 118) is built. Point 125.
26. **Clean the timed jobs' log from day one.** A nightly delete of `cron.job_run_details` older than 14 days.
    Point 119.
27. **Gateway and live-updates ceilings.** Set more gateway workers and higher Realtime limits (point 99); during
    the load test through Cloudflare (item 10) watch the gateway container's processor and its log for
    "worker_connections are not enough". Point 126.
28. **One real reminder batch through Expo.** More than 50 test customers; Console > Notifications shows them sent,
    none "dropped". Point 126.
29. **Time the backup and one restore there; snapshot the clean server.** Target 30 minutes back (point 49). If the
    plan has snapshots, take one after `server-setup.sh`, before keys and data. Point 117.
30. **Keep the laptop's AI model loaded in shop hours.** Point 108.
