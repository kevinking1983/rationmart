# RationMart: the 120 speed techniques, checked against our code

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
- **Unconfirmed**: could not be checked from the code.

## Count per status

| Status | Count |
|---|---|
| Done | 46 |
| Done by the platform (default) | 14 |
| Partly | 24 |
| Planned | 7 |
| Not done but worth it | 3 |
| Not needed for us | 25 |
| Unconfirmed | 1 |
| **Total** | **120** |

Counted by the first status in each row. 12 more rows also have a planned part next to their main status
(#1, 45, 47, 73, 84, 94, 95, 96, 100, 110, 113, 119), so 19 techniques in all touch a review point or TODO item.

Two gaps found that no plan covers yet: the store's Home package is probably not kept at Cloudflare (#14), and
calls to the payment gateway, SMS and push have no time limit (#98).

Note on accuracy: money, stock, orders and payments are always checked live. Every caching idea below keeps that
rule (the cart, checkout and `place_order` always read the server's own record; review point 22).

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
| 21 | Clustering | Not needed for us (now) | Website and Console run as one `next start` each (`scripts/system/apps.mjs`); load test: CPU 29% at 800 people, memory was the limit (TODO, 10 Nov 2026) | More processes would use more memory, which is what runs out first; revisit only if CPU becomes the limit. |
| 22 | Horizontal scaling | Not needed for us | One server (point 31); a second server is planned only as a standby (point 52) | One machine serves our expected load; adding machines adds cost and failure points. |
| 23 | Vertical scaling | Planned (TODO "M. Production"; points 52, 68) | TODO: "Plan around 400 at once; move to 32 GB or the cloud when 300 at once is regular"; move signals: 3,000 orders a day, CPU over 60% at peak | The next step up is a bigger machine, with clear signals for when. |
| 24 | Auto-scaling | Not needed for us | One server; the only automatic switch is the pooler at 70% (point 27) | Nothing to add or remove automatically with one machine. |
| 25 | Load balancing | Not needed for us | One server; Cloudflare's tunnel carries all traffic (`infra/production/README.md`); zero-downtime updates are point 43 | Nothing to balance between until a second server exists. |
| 26 | Geographic distribution | Not needed for us | One city; point 31 skips several regions | Customers and the server are in the same city. |
| 27 | Edge computing | Planned (TODO "M. Production": website on Cloudflare itself, after the cloud move) | TODO M "Website and console hosting on Cloudflare itself (needs an adapter such as OpenNext)"; today only caching happens at Cloudflare | Running code at Cloudflare comes after the move; edge caching already works. |
| 28 | Container resource tuning | Partly | Done: unused Supabase parts off (Studio, mail catcher, analytics in `stack.mjs`), Docker log size limits (`linux/server-setup.sh`), swap with `vm.swappiness = 10`. Waiting: Docker's memory cap `memory=8GB` (owner's step, TODO A1). Missing: no memory limit per container | Memory is our limit; a cap per less important container (e.g. the map server) would protect the database in a squeeze. |
| 29 | Workload isolation | Partly | Done: AI runs on the owner's laptop, not the server (`infra/production/laptop-ai.ps1`, 0115); AI and analytics database roles with their own time limits (0091); Console 1 on Tailscale only. Planned: lanes per service (point 27), heavy reports from a copy (point 29) | Heavy or risky work is kept away from the order path; more comes with points 27 and 29. |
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
| 59 | TCP tuning | Not needed for us | Cloudflare holds the customers' connections; our server only makes outgoing tunnel connections | Nothing to tune on our side. |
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
| 101 | NVMe SSD storage | Unconfirmed | The settings assume an SSD (`random_page_cost = 1.1`, `effective_io_concurrency = 200`), but the PC's and the future server's disk type is not in the code | Worth confirming the PC has an NVMe SSD; the database expects one. |
| 102 | Disk I/O optimisation | Partly | `effective_io_concurrency = 200`; Docker log files capped (`max-size 20m`, 3 files); swap used only when short (`vm.swappiness = 10`) | Basic care is in place; nothing more needed at our size. |
| 103 | Memory buffer optimisation (shared_buffers etc.) | Partly | `work_mem 8MB`, `maintenance_work_mem 256MB`, `effective_cache_size 2GB` set; `shared_buffers` deliberately left at the image's default (`stack.mjs` comment: memory is the limit) | Right for the 16 GB PC; raise the database's own memory at the move to a bigger machine (see "Worth adding" 7). |
| 104 | CPU affinity | Not needed for us | CPU was 29% at 800 people | The processor is not our limit. |
| 105 | NUMA-aware allocation | Not needed for us | One PC with one processor | Only matters on large multi-processor servers. |
| 106 | SIMD vectorisation | Not needed for us | No heavy number work on the server | Nothing to speed up this way. |
| 107 | GPU acceleration | Not needed for us (the shop) | The shop has no GPU work; AI runs on the owner's laptop and free cloud GPUs (`laptop-ai.ps1`, RUNBOOK bake-off) | The server never needs a graphics card. |
| 108 | Hardware-assisted cryptography | Done by the platform (default) | Secure connections end at Cloudflare; processors and OpenSSL use built-in encryption instructions by default | Nothing to build. |
| 109 | Zero-copy data transfer | Not needed for us | Small answers; the operating system already does this for files | Nothing to gain. |
| 110 | Storage tiering | Not needed for us (live data); Planned for backups (points 51, 56) | Nightly backups copied off the machine (`ration-backup` timer, rclone); extra copies and a write-once copy are points 51 and 56 | Live data fits on one disk; backups go to cheaper storage. |

## 12. Measuring and testing

| # | Technique | Status | Evidence | What it means for us |
|---|---|---|---|---|
| 111 | Application profiling | Partly | Every server function timed with a `Server-Timing` header (`_shared/timing.ts`, 0152); no CPU or memory profiler | We know which call is slow, not yet why inside it; profile when a target goes red. |
| 112 | Distributed tracing | Not needed for us | One server; `Server-Timing` per function is enough | Tracing tools pay off with many services; we have one. |
| 113 | APM | Partly; Planned (point 62) | Reports > Speed with the seven targets (0152); error reporting (Sentry or our own) is point 62 and TODO P0 | Our own speed page covers the basics; errors are not collected yet. |
| 114 | Slow query monitoring | Done | Weekly ten slowest database questions from `pg_stat_statements` (0152, `speed_slow_queries`); records "not available" if the extension is not loaded | The owner sees the slow questions each Monday in Reports > Speed. |
| 115 | Load testing | Done | `ration-test/loadtest`: 25 to 800 people, 3 minutes per step; 800 with no failures (10 Nov 2026) | We know the PC comfortably serves 400 people at once. |
| 116 | Stress testing | Partly | The load test stops once a step is too much, but 800 still passed, so the breaking point is not known; it runs on the PC's own addresses, not through Cloudflare (`profile.localApi`, `127.0.0.1`) | We know it holds 800; not where it breaks, nor how the tunnel copes. See "Worth adding" 1 and 12. |
| 117 | Spike testing | Not done but worth it (now, before the first festival or campaign) | The load test only climbs step by step; "many buyers at once" is part of point 48 | A festival or push message brings everyone in the same minute; see "Worth adding" 1. |
| 118 | Soak testing | Planned (point 48) | Point 48 "long-run memory test" | Finds slow memory leaks before a long festival day does. |
| 119 | Performance regression testing | Partly; Planned (point 30) | CI times the website on a slowed phone and 4G and keeps the numbers, without failing the build (`ci.yml` "Timing pass on a slowed phone") | We record speed on every change; point 30 makes a slow change stop the release. |
| 120 | Automated performance budgets | Planned (point 30) | Targets stored in Console > Settings > Speed targets (0152); the release gate is point 30 | The targets exist; enforcing them is point 30. |

## Worth adding for us, beyond what is planned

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

7. **Watch the database's memory, and raise it at the move.** What: show the share of reads served from memory
   (cache hit rate) on Reports > Speed; at the move to a bigger machine, raise `shared_buffers` (needs a database
   restart, so at the 3 am quiet hour). Why it fits: memory is our known limit and `shared_buffers` is left at
   the image default today. Size: small. When: the cache hit rate drops below 99%, or at the move to 32 GB or the
   cloud.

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

12. **One load test through Cloudflare.** What: run the load test once against the real addresses through the
    tunnel (with the test store), not only against the PC's own addresses. Why it fits: everything goes through
    one tunnel and the PC's upload (800 people needed 26 Mbps); the test has never checked that path. Size: small
    (point the test at the public addresses, with the Cloudflare rate limit in mind). When: before launch
    marketing, and after each internet plan change.
