# Quality: release readiness, qTest, AI-assisted testing, Salesforce

Four pieces, all run by GitLab CI (`ci/quality.gitlab-ci.yml`), all with their own tests
(`quality/tests`, `integrations/salesforce/test_sync_offline.py`), which run in `quality_unit` on
every pipeline.

## 1. Release readiness report (every pipeline)

Every test job writes JUnit (Node through `quality/node-junit-reporter.mjs`, Deno with
`--junit-path`, Python with xmlrunner or pytest, each SQL test file through `quality/bin/sqltest`,
dbt through `quality/dbt_junit.py`). After them, `release_report` reads it all and answers one
question without a meeting: can this commit be released?

- `high-risk-workflows.yml`: the 15 workflows that matter most (checkout, payments, refunds, cash,
  stock, access, login, riders, GST, prices, AI, migrations, backups, the warehouse, Salesforce),
  each with why it matters and which tests prove it.
- Open defects: issues labelled `defect`, with `severity::critical|high|medium|low` and the
  workflow's id as a label (`hr-03`). If the project is private, add a `QUALITY_API_TOKEN` variable
  (a project access token with `read_api`, masked and protected).
- `risks.yml`: the open risks, with impact and owner.

"Ready to release" needs every workflow tested and passing, no open critical or high defect, and
the defects readable. The report is on each pipeline as **Release readiness report**
(`release-report.md` for people, `.json` for tools).

Locally: `python -m quality.release_report --junit 'reports/**/*.xml'`.

## 2. qTest (when its variables are set)

`qtest_sync` sends every result to qTest Manager through its batch test-log API, filed in modules
by workflow ("High-risk workflows / HR-02 Online payments"). Each test keeps one qTest test case
across pipelines (its `automation_content` is the test's file and name), so its history builds up.

Setup: start a qTest trial, create a project and a test cycle, turn on Automation Integration
(Project Settings > Automation Settings) and map PASSED, FAILED and SKIPPED to Passed, Failed and
Unexecuted. Then add the variables `QTEST_URL`, `QTEST_PROJECT_ID`, `QTEST_TEST_CYCLE` and
`QTEST_TOKEN` (Resources > API & SDK; masked and protected). Check what would be sent with
`python -m quality.qtest_sync --dry-run`.

## 3. AI-assisted testing (the `ai_assist` job, run by hand)

A local open model (Qwen 2.5, 3B, in Ollama; nothing is sent to an outside service) drafts, and
code checks every draft before a person sees it:

| Tool | Drafts | Checks |
|---|---|---|
| `ai/draft_tests.py` | test cases from acceptance criteria (`ai/specs/`) | a case citing a criterion the spec lacks is dropped; no steps or no expected result, dropped; every criterion covered, else one follow-up, else listed for a person |
| `ai/draft_defect.py` | a defect report per failing high-risk test | every evidence line must be in the log word for word; no evidence left means "do not file"; severity only from the list; test, workflow, commit filled in from the report, not the model; phone numbers and emails masked before the model sees the log |
| `ai/summarize_release.py` | the release update for the team channel | same decision as the report; every number, workflow, risk and defect id must be in the report; one retry, then rejected and replaced by a plain summary from the report |

Every call is recorded in `reports/ai/trace.jsonl` (model, version, fingerprints of the input,
prompt and output, what the checks found). Every draft says it is an AI draft and needs review; a
person accepts, edits or rejects it, and files defects themselves. `ai/examples/seeded-refund-bug`
is a real failure from a planted bug, so the defect drafter can be seen on a green pipeline.

Locally: run Ollama (`ollama pull qwen2.5:3b`), then for example
`python -m quality.ai.draft_tests quality/ai/specs/family-cart.md`.

## 4. Order to cash in Salesforce (the `salesforce` job, when its variables are set)

`integrations/salesforce/sync.py` sends one store's delivered orders for one day from the Snowflake
marts to Salesforce (store = Account, order = Order with one line for its total, activated), then
checks Salesforce against `FCT_DAILY_SALES` to the paisa. `test_live.py` tests it against the real
org: login, record create/read/update/delete, refusals (`REQUIRED_FIELD_MISSING`), all-or-none
batches, the match with the warehouse, a second run changing nothing, a run cut short finished by
the next, cancelled orders never sent, no personal data sent.

Setup (a free Developer Edition org; its 5 MB is enough for one store-day):

1. Sign up at developer.salesforce.com/signup and log in.
2. Setup > Order Settings: tick **Enable Orders** if it is not on.
3. Setup > External Client App Manager > **New External Client App**: any name, your email;
   tick **Enable OAuth**; callback URL `https://localhost/callback`; scope **Manage user data via
   APIs (api)**; tick **Enable Client Credentials Flow**; create.
4. In the app, **Policies** tab > Edit > OAuth Policies: tick **Enable Client Credentials Flow** and
   set **Run As** to your own user; save.
5. **Settings** tab > OAuth Settings > **Consumer Key and Secret** (it emails you a code).
6. In GitLab (Settings > CI/CD > Variables), add `SF_DOMAIN` (your My Domain URL, from Setup > My
   Domain, starting `https://`), `SF_CLIENT_ID` (the consumer key) and `SF_CLIENT_SECRET` (the
   secret): masked and protected. Optional: `SF_STORE_CODE` and `SF_DAY` to choose the store-day.

Never paste the key or secret anywhere else.

### Salesforce configuration, as code

`integrations/salesforce/config` holds RationMart's Salesforce configuration, deployed by
`integrations/salesforce/deploy.py` (Metadata API) at the start of every `salesforce` job:

- `Order.Review_Required__c` and the flow `RM_Order_Review_Flag`: an activated order of Rs 5,000 or
  more is flagged for review (tested at Rs 4,999.99, 5,000 and above, and while still a draft)
- validation rules: every order carries its RationMart order number; no order starts in the future
- permission sets `RM_CI_Admin` (the pipeline's user) and `RM_Support_Read` (see everything, change
  nothing), and the read-only user "RationMart Support" (created once; Salesforce emails its welcome
  message to the admin's address, which can be ignored)

`integrations/salesforce/test_config.py` tests all of it through the API and in the Lightning
screens (Playwright, screenshots in `reports/ui`). The support user's own tests need a second
External Client App, because each app runs as one user:

1. After the first run of the job, open External Client App Manager > **New External Client App**:
   name `RationMart CI support`, the same settings as the first (OAuth on, callback
   `https://localhost/callback`, scope **api** only, Client Credentials Flow on).
2. **Policies** > OAuth Policies: Client Credentials Flow on, **Run As** = `RationMart Support`.
3. Add `SF_SUPPORT_CLIENT_ID` and `SF_SUPPORT_CLIENT_SECRET` (masked, protected) from its Consumer
   Key and Secret.

Until then those tests are skipped and say why.

### The screen tests' login (JWT bearer flow)

The three Lightning screen tests need a token with the `web` scope, which a client-credentials login
is never granted. They log in with the JWT bearer flow instead: a request signed with a private key,
valid for 3 minutes, as the pipeline's user and as the support user (`Salesforce.from_jwt`). Everything
else keeps the client-credentials login. On the first app (the one behind `SF_CLIENT_ID`):

1. Make a key and a self-signed certificate, for example `openssl req -x509 -newkey rsa:2048 -nodes
   -days 365 -keyout sf-jwt.key -out sf-jwt.crt -subj "/CN=RationMart CI"`. Renew it before it expires.
2. **Settings** > OAuth Settings: tick **Enable JWT Bearer Flow** and upload the certificate (never the
   key). Scopes: **api**, **web** and **Perform requests at any time (refresh_token, offline_access)**;
   without the last, Salesforce refuses the login ("refresh_token scope is required").
3. **Policies**: Permitted Users = admin-approved users. Approve the permission sets `RationMart CI
   (admin)` and `RationMart Support (read only)`, and the System Administrator profile. If Salesforce
   says "user is not admin approved to access this app", look here first; this also stops the
   client-credentials login, so the `quote_to_cash` job too. A change can take 10 minutes to apply.
4. In GitLab, add `SF_JWT_KEY_B64`: the private key file in base64, masked and protected. Then delete
   the key file from your computer, or keep it somewhere safe.

Without `SF_JWT_KEY_B64` the three tests skip and say why; with it, being refused the screens is a
failure. The key is only ever in memory, and no key, token or login address is shown in an error.

What the screens needed, now done by the deploy: the Order page layout shows the PO Number and the
review flag and no longer demands a contract, and the support user's profile has that layout. The first
run also completes the support user's first sign-in (password and security question) with random
values that are not kept.

## 5. Quote to cash across CRM, billing and books (the `quote_to_cash` job)

GitLab's business systems run Salesforce → Zuora (subscription billing) → NetSuite (the books). This
tests the same chain with free stand-ins: **Chargebee** (a test site) for billing and **Odoo
Community** (started fresh inside the job, thrown away after) for the books.

The chain starts at a **Salesforce Quote**. The deploy turns Quotes on
(`integrations/salesforce/config/settings/Quote.settings`), and each plan is a product in the
standard price book whose ProductCode is its Chargebee item price id. The quote has one line for the
plan; it is accepted and synced to the deal, and only then is the deal won.

`integrations/quote_to_cash/flow.py`: a won B2B deal for RationMart's monthly ration plan becomes a
Chargebee subscription on the plan its quote sells, not one guessed from the deal's amount (keyed by
the deal, written back to `Opportunity.Chargebee_Subscription__c`). Refused and left for a person: a
deal with no accepted, synced quote, a quote line whose price is not its plan's price, and a quote
that is not for exactly one plan. Every Chargebee invoice, credit
note and payment is booked in Odoo once (keyed by the Chargebee document id); `reconcile()` compares
billing and the books to the paisa.

`test_q2c_live.py` lives a subscription's whole life in one run with Chargebee's time machine, which
cannot go past the real present, so the scenario starts four months ago: a quote for 12,000 a month
accepted and its deal won,
upgrade on day 15 (billed for the days left only), two renewals at 15,000,
cancel 10 days into a month (credited for the unused days), then book everything and reconcile.
Expected amounts are worked out from our prices and the term dates, not read from Chargebee, with the
unused share of a month rounded to 5 decimals as Chargebee does. The job takes over half an hour, most
of it waiting for Chargebee's lists to show new documents.

Setup: a free Chargebee account (its test site), Time Machine turned on (Settings > Configure
Chargebee > Time Machine), a full-access API key on the test site, and the GitLab variables
`CHARGEBEE_SITE` (e.g. `rationmart-test`) and `CHARGEBEE_API_KEY` (masked, protected). Each run
starts the test site's time machine afresh.
