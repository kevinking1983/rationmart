# Browser journeys

**Each new feature comes with its journey:** a test here that does what a person does on the screen and
checks what they should see (point 213). A new Console page is not finished until a journey visits it
(`scripts/completeness/tested.test.mjs` fails otherwise).

They run in CI's job "End-to-end on the open-source stack" (`.github/workflows/ci.yml`) against the
open-source stack: `npm run oss:start`, the website on port 3000 and the Console on port 3001 (`next start`),
then `npx playwright test`.

| File | Journeys |
|---|---|
| `storefront.spec.ts` | The website: order and pay, cancel rules, 2-day slots, B2B order, list photo, help |
| `storefront-journeys.spec.ts` | Vegetarian home: a shelf and search with non-veg hidden, at the bottom, off |
| `console.spec.ts` | The order board; goods received and a physical count |
| `console-money.spec.ts` | A failed refund from Needs you today to Paid by transfer; a rider's cash handover confirmed |
| `console-b2b.spec.ts` | Built, waiting for you to Automatic B2B prices and a held move accepted; a standing order from the website to Ops > Standing orders and the shop's partner Console |
| `console-ops.spec.ts` | A transfer with a gap settled; the packing out-of-stock call and Stock checks; the 2-day sheets; the rider and store scorecards; What-if; notifications (rules and an admin message); the area waitlist |
| `speed.spec.ts` | The website on a slowed phone |

How a journey is written:

- It makes its own data: people through Auth (`console-helpers.ts`, `ensurePerson`; each journey that logs
  someone in has its own test number in `supabase/config.toml`), anything a person could not do on a screen in
  a few seconds (an order delivered last week, a refund the gateway gave up on) through a plant
  (`journey-plants.ts`, run by `plant()` in `journey-helpers.ts`), named with the run's tag. So it runs alone,
  in any order, and again after a retry.
- It waits for what the screen shows (`expect(...).toBeVisible()`, `waitForURL`, a server's answer), never a
  fixed time.
- It writes a Console address as `` `${CONSOLE_URL}/…` ``, so the completeness check sees which pages it
  visits.
- A journey that switches something on switches it back off (or its plant starts it from Off).
