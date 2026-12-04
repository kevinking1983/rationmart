# RationMart: the 340 speed techniques, checked against our code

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

## Count per status

| Status | 1-120 | 121-340 | All 340 |
|---|---|---|---|
| Done | 46 | 55 | 101 |
| Done by the platform (default) | 14 | 26 | 40 |
| Partly | 24 | 24 | 48 |
| Planned | 7 | 4 | 11 |
| Not done but worth it | 3 | 6 | 9 |
| Do at the move | 1 | 5 | 6 |
| Not needed for us | 25 | 99 | 124 |
| Unconfirmed | 0 | 1 | 1 |
| **Total** | **120** | **220** | **340** |

Counted by the first status in each row. Judged for the Hostinger server: #101 (NVMe) moved from Unconfirmed to
"Do at the move"; #28, #102 and #103 are "Partly" with a step at the move. In 1-120, 12 more rows have a planned
part next to their main status (#1, 45, 47, 73, 84, 94, 95, 96, 100, 110, 113, 119). In 121-340, 31 rows repeat
an earlier technique ("same as #N") and are not new gaps; of the 6 "Not done but worth it" there, 2 are repeats
(#222 fillfactor, #308 thumbnails) and 4 are new (#206, #224, #309, #332).

Gaps that no plan covers yet: the store's Home package is probably not kept at Cloudflare (#14); calls to the
payment gateway, SMS and push have no time limit (#98); every order using a coupon locks the coupon's row (#180,
#328); the daily clean-up job runs at 08:47 India time (#291).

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
Claude is `claude-opus-5-5` with server-side fallbacks). The vision service runs RapidOCR and CLIP on ONNX Runtime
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
| 206 | Prompt prefix caching | Not done but worth it (when a feature is routed to Claude) | No `cache_control` in `AnthropicProvider` (`providers.ts`); the instructions are fixed text with the changing part after them (the right shape), about 1,200-1,300 tokens, above Claude Opus 5.5's 512-token minimum | Cached instructions cost 0.05 of the normal input price on Claude Opus 5.5; see "Worth adding (from 121-340)" 7. |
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
   input price on Claude Opus 5.5 and answers start sooner. Size: tiny. When: the day any feature's route includes
   Claude (today all default to the local model, 0097). Accuracy: not affected; AI still only suggests.

8. **Cheaper row rules for live updates.** What: write `(select auth.uid())` instead of `auth.uid()` in the row
   rules of the tables people read directly or listen to (orders, rider positions, support messages). Why it
   fits: Realtime checks each change against each listener's rules; with the Console and riders listening to every
   order (#197), that check runs often in a rush. Size: small (one migration, with the existing policy tests).
   When: with point 28, or when live updates lag in the spike test. Accuracy: the same people see the same rows.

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
