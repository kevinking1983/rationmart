# RATION's AI workshop (AI programme, batch A: the foundation)

Everything here runs on the owner's PC (Windows with Ubuntu in WSL; CPU for all but the bake-off's
fine-tuning) and in CI in its small versions. Every model **recommends or serves**; nothing writes to the
live database: the analytics store reads through a read-only role, the workshop writes only files on
the PC, and a model's output reaches the business only as a suggestion a person accepts (CLAUDE.md).

| Folder | What it is |
|---|---|
| `twin/` | The agent-based digital twin: a seeded simulation of the business with **planted truths** recorded beside its tables |
| `analytics/` | The analytics store: nightly snapshots of the live tables (without personal data) into Parquet, off-peak and read-only |
| `workshop/` | The model workshop: jobs that resume across nights, model versions, backtests, champion and challenger, drift, outcome tracking |
| `service/` | The service scorecard per assistant and the role-by-role service map ([service/README.md](service/README.md)) |
| `bakeoff/` | The base-model bake-off: fine-tune each candidate with `finetune/`'s data, score every job, pick the smallest model that reaches each target |
| `finetune/` | The existing fine-tuning kit (its own README) |
| `common/` | The table format they share |

Python 3.11 or newer with numpy, pandas and pyarrow (`requirements.txt`); nothing is added to the npm
workspace. Database pieces: migration 0091 (the `analytics` views, the `ration_analytics` role,
`admin_ai_scorecard`), tested by `supabase/tests/aia.sql`.

## One-time steps (owner)

1. **Python for the workshop**, in Ubuntu (WSL): `bash /mnt/d/r/ai/setup.sh` (makes `~/ration-ai/venv`,
   installs psql, runs the tests).
2. **The snapshot's database login** (only when you want real data in the store). Migration 0091 creates
   `ration_analytics` without login. On the server PC, in PowerShell, give it a long password of your own:
   `docker exec -i supabase_db_ration-prod psql -U postgres -d postgres -c "alter role ration_analytics with login password '<a long password>'"`
   (the test system's database works the same way, for trying it first). Then in Ubuntu create
   `~/ration-ai/analytics.env` (never in the repository):
   ```
   RATION_ANALYTICS_DSN=postgresql://ration_analytics:<the password>@127.0.0.1:56322/postgres
   # optional: RATION_ANALYTICS_WINDOW=01:00-05:30
   # optional: RATION_EXCLUDE_ORDERS=/home/<you>/ration-ai/exclude-orders.txt   (Console 2's own and pushed orders)
   ```
   (56322 is production's database port on the PC; Ubuntu reaches it as 127.0.0.1 with WSL's mirrored
   networking, step 3, or at the Windows host's address otherwise.) `chmod 600 ~/ration-ai/analytics.env`.
   To check it: `~/ration-ai/venv/bin/python -m ai.analytics.snapshot --any-time`. To stop it at any time:
   the same docker command with `alter role ration_analytics nologin`.
3. **For the bake-off only**: the fine-tuning setup of `finetune/README.md` ("On your PC instead of Colab"),
   and Ollama reachable from Ubuntu: on Windows 11 put `networkingMode=mirrored` under `[wsl2]` in
   `%UserProfile%\.wslconfig` and run `wsl --shutdown` once; or set the Windows user variable
   `OLLAMA_HOST=0.0.0.0` and restart Ollama (the bake-off then finds it at the Windows host's address).

## Every night (CPU; Ollama and the AI features keep running)

`powershell -ExecutionPolicy Bypass -File ai\overnight.ps1` (keeps Windows awake, runs `overnight.sh` in
Ubuntu). It stops starting new work at 06:30 (`-Until 07:00` to change) and carries on the next night:

1. waits for the snapshot window (01:00), takes the snapshot, runs the workshop on the real data;
2. builds the large twin (three years, 16 stores, 60,000 customers: about an hour of CPU, in 10-day
   pieces it resumes from), then runs the workshop on it.

The morning report: `~/ration-ai/reports/<date>/twin/report.md` and `.../real/report.md` (from Windows:
`\\wsl$\Ubuntu-24.04\home\<you>\ration-ai\reports`): each task's champion and every challenger's scores
and the reasons for each decision, drift checks, outcomes of decided suggestions, the service scorecard.
`python -m ai.workshop.nightly --status` lists the champions.

Nothing in the report changes the business. A champion forecast only feeds the suggestions people
already accept or reject; switching production's own forecast to a new method is a code change you
approve, as before.

## The digital twin (`twin/`)

`python -m ai.twin.run --size ci|small|medium|large [--seed N] [--start YYYY-MM-DD] [--days N] [--until HH:MM]`

| Size | Days | Stores | Customers at start | Time |
|---|---:|---:|---:|---|
| ci | 150 (Aug to Dec 2025: salary days, monsoon, Ganesh, Dussehra, Diwali) | 2 | 1,800 | about 15 s |
| small | 365 (every season) | 4 | 6,000 | about 2 min |
| medium | 730 | 8 | 25,000 | about 15 min |
| large | 1,096 | 16 | 60,000 | about an hour, over one or more nights |

The agents: **customers** in Test Set 1's seven segments (taste per department, monthly budget, price
sensitivity, loyalty, churn; a hidden "punctual" share), **packers** (speed, error rate), **riders**
(minutes per km), **suppliers** (lead time, on-time and fill rates, cost trends), **store managers and
agents** deciding AI suggestions. The world: weekdays, salary days, festivals with their departments,
rain spells, heat in April and May, offers that move some prices every 14 days. Products are real
catalogue items (slugs and prices from `supabase/seeds/catalog.sql`).

It writes the **same tables as the analytics store** (the 0091 views' columns: orders, order_items,
order_events, payments, refunds, stock_movements, stock_outages, inventory, purchase orders and receipts,
supplier price history, analytics_events, support_tickets, order_ratings, ai_recommendations in
production's shapes, e.g. the reorder suggestion's `ReorderPlan`), plus `twin_days` (calendar and weather)
and `twin_refunds` (where each help request's refund went). Refunds follow the whole-refund rule (migration
0093): a refund goes back whole to the online payment or to the RATION wallet, as the customer chose
(`world.refund_to_wallet`), and an order paid on delivery only to the wallet; only a refund to the online
payment is a `refunds` row (the analytics views carry no wallet lines, as for the real business).
Beside them, never read by models for training:

- `truths.json`: the **planted truths** and how a model is scored on each (`twin/truths.py`): milk +30 %
  on salary days; atta elasticity -1.6; weekday pattern; Diwali 1.6x orders; rain 1.15x orders and 1.35x
  travel time; heat 3x ice cream; each rider's minutes per km; each packer's speed (items a minute) and
  error rate; the punctual
  segment leaves after two late deliveries (90 %); each segment's churn; each supplier's on-time and fill
  rates; sunflower oil cost +1.5 % a month; each AI feature's acceptance rates.
- `truth/`: the hidden agents (customers' segments and traits, riders, packers, suppliers, products).

`python -m ai.twin.run --check <folder>` recovers every truth with a simple estimator (`twin/estimators.py`);
CI does it on the CI twin, and all 16 pass on the small twin. Same size, seed and start give the same
tables; a stopped run carries on to the same result.

### Feeding the test system

`python -m ai.twin.run --copy <twin folder> <out>` writes the twin like Test Set 1's files: one COPY-text
`<table>.tsv` per table, `tables.json` ([{name, columns, rows}]), `answer-key.json` (the planted truths as
answer-key entries: id, title, what, expect, value, kind, tolerance, the product's slug, whether the
test system measures it (all of them), and for the two customer truths whom they are about: the punctual
customers and each customer's segment, from `truth/`) and `twin.json` (size, seed, window, counts). Copy `<out>` to the PC's Windows side
and load it into the test system (never production):

`node test-system/run.mjs testset load --twin <out> [--stores RC01,HYD02] [--keep-dates]`

ration-test's `testset/twin.mjs` maps it, then loads it like a test set (a backup first; `testset clear`
puts the working data back; pushing is locked while it is loaded, and a push package holding any twin row
is refused): the twin's products to the real catalogue's items by `slug`; its stores to the test system's
dark stores (they stay, with their settings; extra twin stores become `TWnn` stores); made-up people with
made-up numbers (`91599...`, the 5-series no Indian mobile uses), names, homes near their store, profiles,
store staff, riders' bikes, support agents and one operations manager, with logins in `accounts.csv`; the
live tables' remaining columns (`address_snapshot`, item names and tax from the catalogue, Influx IDs,
ticket numbers, the help requests' refunds and wallet lines from `twin_refunds`). Its dates move by whole weeks so its last day is this week (weekdays stay; `calendar.tsv`
beside it has the moved salary days, festivals and rain). The answer key stays beside the loaded data, and
`node test-system/run.mjs testset score --twin` checks every planted truth against what the database says,
each on its own line with a pass or a miss and a plain sentence on how it is measured (the AI scorecard's
and supplier scorecard's definitions, orders by weekday, in the rain and on Diwali, milk on salary days, atta
against its price, ice cream on heat days, riders' and packers' speeds, packers' missing items, customers
leaving, oil's cost), with `truths.py`'s scoring rules; a truth the twin's window cannot show (no Diwali, no
heat) says so. Then it checks the test system's own demand forecast against the same truths (its weekday
pattern, milk on salary days), so a weak forecast shows on the report card.

## The analytics store (`analytics/`)

`python -m ai.analytics.snapshot` (off-peak only; `--any-time` by hand; `--status`). As `ration_analytics`
it reads the `analytics` views (no names, phones, e-mails, addresses, typed notes or AI request texts),
read-only (the role's default), in 30-day slices with pauses, waiting while more than six other queries
run, and after the first night only rows changed since the last watermark (each table's own time column,
an hour of overlap). Files: `~/ration-ai/analytics/current/` (what the models read), `snapshots/<date>/`
(each night's changes, kept 14 nights) with `manifest.json`. `--exclude-orders FILE` leaves out Console 2's
own and pushed orders (one id per line; Console 2's record book can export them), so models learn from
real orders only.

## The model workshop (`workshop/`)

`python -m ai.workshop.nightly --source twin:ci|twin:large|analytics|<folder> [--until HH:MM]`

- **Jobs that resume** (`runner.py`): each step's result is saved when it ends, long steps save their
  progress (the model step after each model); a deadline pauses cleanly; an error stops the job and the
  next run retries that step. New data starts a new run; one runner at a time.
- **Versions** (`registry.py`): `~/ration-ai/models/<twin|real>/<task>/v0001-<method>/` with `meta.json`
  (data, code version, metrics, implied truths) and `model.json` (parameters); twin-trained and real-trained
  models never compete.
- **Tasks today**: demand forecast (`ses_dow_v1` = production's 0059 method ported line by line and checked
  against Postgres; `ses_dow_events_v1` adds salary days and festivals; `naive_mean7`, a weak control) and
  price elasticity (`before_after_v1` as 0059, `loglog_v1`). Batches B to N add their models as methods.
- **Backtests**: rolling origins (8 weekly windows) for demand, a 28-day holdout for elasticity.
- **Champion and challenger** (`champion.py`): a challenger replaces the champion only when it is better on
  **both** the planted-truth score and the backtest score (margins 1 and 0.1 points); real data (no truths)
  is decided on the backtest. Each night the champion's own method is retrained and re-scored first, so
  every challenger meets it on the same data. Every decision and its reasons go to `decisions.jsonl`.
- **Drift** (`drift.py`, information only): PSI of items per order, order value, hour, minutes to deliver
  and store mix (recent 28 days against the 56 before), and the champion's recent error against its backtest.
- **Outcomes** (`outcomes.py`): from `ai_recommendations`, per feature accepted, edited, rejected, failed
  and carried out (`applied`); for purchase-order suggestions, how often an item ran out within 7 days,
  by decision (on the twin: rejected ones about twice as often as accepted ones).

## Measure a model (`measure.py`; Windows or Linux, no setup)

Scores a model in Ollama on the AI features' test cases, the way production asks it (the feature's
prompt and JSON answer shape, temperature 0), with `ai/finetune/score.py`'s rules. Plain Python 3, so it
runs in PowerShell on the PC next to Ollama, with nothing installed but Python:

    cd D:\r
    python -m ai.measure                              the customer app's features on qwen3.5:4b
    python -m ai.measure --model ration-assistant     a fine-tuned model, to compare
    python -m ai.measure --model ration-customer      the customer-only model (finetune/README, -Customer)
    python -m ai.measure --jobs assistant --limit 40  one feature, a quick look
    python -m ai.measure --wrong                      why the English answers failed (nothing asked again)
    python -m ai.measure --rescore                    the saved answers scored again after a rule change

**English decides, for now (the owner's rule of 26 Nov 2026).** The first table is each feature's score on its
English test cases, and its "Overall" line their average; below it come each feature over all languages and
each other language, marked "not counted for now". Then the assistant's score per intent. Every
wrong answer (what was said, what the model answered, why it failed) is saved in
`%USERPROFILE%\ration-ai\measure\<model>.json`; a stopped run carries on when run again (`--fresh` starts over).
Results are kept by test case id: when the data gains test cases (the targeted ones of 26 Nov 2026,
`<feature>-focus-NNNN`, and those from the 26 English mistakes of that measurement, 27 Nov 2026,
`<feature>-mistakes-NNNN`), only those are asked, and a case whose request changed is asked again. The English
cases are then also shown apart: the earlier ones (comparable with earlier measurements), the targeted ones and
those from the mistakes.

## The bake-off (`bakeoff/`; GPU nights)

`powershell -ExecutionPolicy Bypass -File ai\bakeoff\bakeoff.ps1 [-TuneUntil 03:30] [-Until 06:45] [-Limit 60] [-Only qwen3.5-2b]`

Candidates (`bakeoff/candidates.json`, the names of docs/TODO.md A14): Qwen3.5-0.8B, 2B, 4B and 9B and
Gemma 4 E4B (fine-tuned on the PC in turn; each candidate's prompts in its own chat format, picked from its
model by `finetune/chat_format.py`: Qwen's, or Gemma's for Gemma), Qwen3.6-27B (untuned, partly on the
processor: use `-Limit`), and the two mixture-of-experts models listed as "not on the PC". A candidate
whose model the kit has no chat format for is measured plain (the report says so). Each night:

1. stops Ollama and fine-tunes the next candidates with the kit (`finetune/local/run.sh`, the candidate's
   `MODEL_ID`, the PC's 4-bit settings, its own work folder; the notebook carries on from its checkpoints);
2. starts Ollama, pulls each plain model and installs each new file as `bakeoff-<name>`
   (`scripts/ai/install-tuned-model.mjs --base <plain model>`); a candidate whose fine-tune did not beat the
   plain model is measured plain;
3. measures every job (`finetune/data/<job>/test.jsonl`, eval.ts's cases first) through Ollama the way
   production asks (the job's JSON shape, temperature 0, no thinking), scored by `finetune/score.py`, with
   seconds per answer, tokens per second and memory (`/api/ps`) as cost; it saves every 10 answers;
4. writes `~/ration-ai/bakeoff/report.md`: per job the smallest model that reaches its target
   (`bakeoff/jobs.json`: 98 %, 99 % for the packer and rider commands), and the smallest single model that
   reaches them all. **English decides, for now:** a job's score is its English test cases' (the score over
   all languages is shown beside it, not counted); the winner then serves the customer features, and
   `ration-customer` (4B) stays the PC's fallback;
5. stops Ubuntu after the fine-tuning and at the end, and shuts WSL down when Docker Desktop is not running,
   so the memory goes back to Windows for Ollama (`ai\wsl.ps1`; `ai\overnight.ps1` and
   `finetune\local\overnight.ps1` end the same way).

A whole bake-off takes several nights (`python -m ai.bakeoff.run plan` shows the rough hours). The report
recommends; you set the models on the AI feature cards. A new open model: add a line to `candidates.json`.

## Tests

```sh
python3 -m unittest discover -s ai/tests -t .      # about 20 s: twin truths, resume, workshop, snapshots, bake-off with fakes
python3 -m ai.twin.run --size ci && python3 -m ai.twin.run --check ~/ration-ai/twin/ci-seed1
python3 -m ai.service.servicemap --check
```
CI's "AI workshop" job runs these on Python 3.11; the database job runs `supabase/tests/aia.sql`.
