# Release readiness: Ready to release

Commit `74cabc84` on `main`, 2026-12-18 17:23 UTC. [Pipeline](https://gitlab.com/rationmart-group/rationmart/-/pipelines/3219304870)

| | |
|---|---|
| High-risk workflows tested | 15 of 15 |
| Passing / failing | 15 / 0 |
| Tests run | 1520 (1520 passed, 0 failed, 6 skipped) |
| Open defects | 0 (0 critical or high) |
| Open risks | 5 |

## High-risk workflows

| | Workflow | Result | Tests | Why it matters |
|---|---|---|---|---|
| HR-01 | Checkout and placing an order | Passed | 25 passed, 0 failed | A broken checkout stops all sales; a double order charges a customer twice. |
| HR-02 | Online payments (Cashfree, with Razorpay as backup) | Passed | 51 passed, 0 failed | A forged or repeated payment event can mark an unpaid order as paid, or pay twice. |
| HR-03 | Refunds, wallet and money rules | Passed | 23 passed, 0 failed | A wrong refund loses money or a customer's trust; totals must always add up. |
| HR-04 | Rider cash handover and closing the day | Passed | 8 passed, 0 failed | Cash collected on delivery has to reach the store and the books, to the rupee. |
| HR-05 | Stock levels and stock movements | Passed | 4 passed, 0 failed | Wrong stock sells what is not on the shelf, or hides what is. |
| HR-06 | Who can see and change what (roles and row-level security) | Passed | 7 passed, 0 failed | One customer must never see another's orders; staff see only their store. |
| HR-07 | Logging in (phone code, bot check, admin two-step) | Passed | 35 passed, 0 failed | A weak login lets someone into a customer's or an admin's account. |
| HR-08 | Assigning riders and delivering orders | Passed | 9 passed, 0 failed | An unassigned or wrongly assigned order is a late or lost delivery. |
| HR-09 | Business (B2B) orders and GST invoices | Passed | 40 passed, 0 failed | A wrong tax invoice is a legal problem for the business and its customer. |
| HR-10 | Prices and offers | Passed | 19 passed, 0 failed | A wrong price sells at a loss or overcharges a customer. |
| HR-11 | AI suggests, people decide | Passed | 5 passed, 0 failed | An AI output must never change money, stock, orders or accounts without a person. |
| HR-12 | Database changes are safe | Passed | 4 passed, 0 failed | A bad migration can corrupt production data with no way back. |
| HR-13 | Backups and restore | Passed | 37 passed, 0 failed | Without a working restore, one failure can lose every order. |
| HR-14 | Warehouse numbers are right and private | Passed | 19 passed, 0 failed | Wrong revenue misleads the business; personal data must not reach the marts. |
| HR-15 | Order to cash in Salesforce | Passed | 9 passed, 0 failed | Orders, revenue and accounts in the CRM must match the warehouse exactly. |

## Open defects

None open.

## Risks left

- **R-01** The browser (Playwright) journeys need the full Supabase stack and run only in the GitHub workflow, not in this GitLab pipeline. *Impact:* A screen-level break in checkout or the Console could pass this pipeline. *Owner:* Kevin
- **R-02** Live payment keys and webhooks are not switched on yet; payment tests use test signatures and sample events. *Impact:* A difference between Cashfree's test and live behaviour would show only at launch. *Owner:* Kevin
- **R-03** A full restore of production from a backup has not been rehearsed on real hardware. *Impact:* Recovery time after a failure is a guess until it is. *Owner:* Kevin
- **R-04** Text messages for login codes wait on the sender approval (DLT) for the live template. *Impact:* Customers could not log in by phone at launch. *Owner:* Kevin
- **R-05** The Expo app check is allowed to fail while package versions catch up with Expo's latest patch. *Impact:* An app build could break on the next Expo update. *Owner:* Kevin
