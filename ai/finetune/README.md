# Fine-tuning the local model for every text AI feature

This kit teaches **Qwen 3.5 4B** (the model your PC runs as `qwen3.5:4b` in Ollama) all of RATION's
text AI features in one Google Colab run on a free GPU. If fine-tuning helps, you get one file to
load into Ollama, and you use that one model on every text feature's card.

| What the model learns | Card on the AI features page | Languages |
|---|---|---|
| The shopping assistant: which of its 35 intents a customer means and the details (items and amounts, order number, dish, budget, coupon...). Cancel requests are read as `cancel_order` (the app then says a placed order cannot be cancelled). Shop owners' (B2B) wording, small talk, requests with no items, and attempts to give it orders ("ignore your rules...") | Voice ordering | English, Hindi-English and Telugu-English in Latin letters, Hindi and Telugu script |
| AI search: a request becomes catalogue searches, a price limit, a veg filter and a one-line note | AI search | the same five |
| Typed shopping lists: the lines RATION's fixed rules could not match | Shopping list to cart | the same five, plus a few Tamil and Kannada words |
| Support reply drafts for made-up tickets of every problem type (missing, damaged, wrong, stale, near expiry, late, payment, refund, rider, B2B shop, other) | Support reply drafts | English, Hindi-English, Telugu-English |
| Ask your data, step 1: which reports answer a manager's question, with dates or days | Ask your data | English, some Hindi-English and Telugu-English |
| Ask your data, step 2 (the report digests): the answer from the reports' summaries, using only figures that are in them | Ask your data | English |

**Not trained:** the photo features (supplier bill reader, product photos, photos of shopping lists).
There are no real labelled photos to train them on, and the PC's model does not read photos anyway;
those cards keep Gemini or Claude.

The fine-tuned model still only suggests. Customers confirm what it understood, agents edit or reject
drafts, managers' answers are checked against the reports, exactly as with the model you have now. The
training data has no personal details: every example is made up from RATION's product words and everyday
situations.

## What you need

- Your Google account and the Chrome browser.
- About 4 hours with the Colab tab open (3.5 to 4.5). You can do other things meanwhile. If Colab
  disconnects, it carries on from Google Drive (step 4).
- About 3 GB free in your Google Drive and on the PC.
- On the PC: Ollama with `qwen3.5:4b` (you have it), and Node (you have it).

## Your steps

### 1. Get the notebook onto your PC
In PowerShell, in `D:\r`, run `git pull` (or the update command you normally use). The notebook is then
`D:\r\ai\finetune\ration_assistant_finetune.ipynb`. It is a single file of about 1.3 MB, and RATION's
training data is inside it, so nothing else is needed.

### 2. Open it in Colab
1. Go to **colab.research.google.com** and sign in with your Google account.
2. In the window that opens, choose **Upload** (or the menu **File → Upload notebook**), then **Browse**,
   and pick `D:\r\ai\finetune\ration_assistant_finetune.ipynb`.
3. If Colab says "This notebook was not authored by Google", choose **Run anyway**.

### 3. Choose the free GPU
**Runtime → Change runtime type → T4 GPU → Save.** The notebook asks for it already, but check.

### 4. Run it
**Runtime → Run all.** Near the start it asks to **connect to Google Drive**: choose your account and
**Allow**. Drive keeps the measurements, the training progress and the final file, so a disconnect
does not lose work. Keep the tab open. Roughly:

| Step | Time on a free T4 |
|---|---|
| Install and load the model | 10 to 15 min |
| Measure the plain model (526 test cases over 6 features) | 30 to 50 min |
| Fine-tune (1,000 examples of all features; the estimate shows after a few steps; it stops after 2.5 hours at most) | 1.5 to 2.5 hours |
| Measure the fine-tuned model | 30 to 50 min |
| Make the GGUF file | 15 to 25 min |

### 5. Read the result
The notebook prints a table with each feature's score (and each language within it), and for the
voice-ordering assistant a score per intent. It ends in one of three ways. All three are normal:

- **"NO FINE-TUNING NEEDED"** (every feature scored 95% or more with the plain model): keep `qwen3.5:4b`
  as it is. Done.
- **"The fine-tuned model is WORSE on ..."** or **"NOT better overall"**: keep `qwen3.5:4b`. Nothing to
  install. The file is made only when no feature got worse and the average over the features got better,
  so one feature never improves at the cost of another.
- **"Better overall by N points and not worse on any feature: making the GGUF file"**: the last cells give
  you `ration-assistant-q4_k_m.gguf` (about 2.7 GB).

A score is the share of a feature's test cases the model got completely right, with the rules of
RATION's own check (`supabase/functions/ai-assist/eval.ts`; see "How it is scored" below). The test
cases include every eval.ts case the local model is asked (136 for the assistant, 5 for AI search, 7 for
lists, 2 English support tickets) and generated ones written differently from anything in the training
data.

If Colab disconnects, reconnect and choose **Run all** again. It reuses each feature's saved measurement
and carries on training from the last save, which happens every 25 steps.

### 6. Download the file
Your browser asks where to save `ration-assistant-q4_k_m.gguf`. Save it **outside** `D:\r`, for example
in `D:\ollama-models\`, so git does not see it. If the download stops or never starts, use the copy
in Google Drive instead: drive.google.com → My Drive → `ration_finetune` → right-click the file →
Download. Next to it, `ration-assistant-q4_k_m.gguf.sha256` holds its checksum.

### 7. Install it in Ollama
In PowerShell, in `D:\r`:

```powershell
node scripts\ai\install-tuned-model.mjs D:\ollama-models\ration-assistant-q4_k_m.gguf --name ration-assistant
```

The script does the following:
1. Reads `qwen3.5:4b`'s prompt format and settings (`ollama show qwen3.5:4b --modelfile`).
2. Writes a `Modelfile` next to the .gguf file, the same as qwen3.5:4b's but pointing at the new file.
3. Runs `ollama create ration-assistant`, which takes a minute or two.
4. Sends one request per text feature exactly as RATION's server does (the voice-order one is "add 1
   tomato and 1 aloo") and prints each answer.
5. Lists the cards to set (step 8).

It ends with "Test passed" when every feature answered in RATION's format. Every failure says what to
do. The most likely one is "update Ollama", if your Ollama is too old to load Qwen 3.5 files made outside
Ollama. To run the test again later:
`node scripts\ai\install-tuned-model.mjs --test-only --name ration-assistant`.

### 8. Use it on every text feature (test system first)
In the Test Console go to **AI features**. The same model serves all text features, but each card has its
own "Local model (Ollama name)" field. On each of these five cards type `ration-assistant` in **Local model
(Ollama name)** and click **Save**:

1. **Voice ordering**
2. **AI search**
3. **Shopping list to cart**
4. **Support reply drafts**
5. **Ask your data**

Leave **Supplier bill reader** and **Find a product from a photo** as they are (photos). Keep each feature on
**Admins only** and try it: some orders and searches on a phone and on the website, a typed list with
Telugu or Hindi words, a reply draft on an English and a Hinglish ticket, a question in Ask your data.
You can also switch one card at a time and compare with the old model.

- **Indian languages:** voice ordering and AI search skip the local model for non-English requests
  whenever Gemini or Claude is also on that card's route, and support drafts skip it for tickets in
  Telugu or Hindi script (RUNBOOK section 18). To let `ration-assistant` answer those too, the card's
  route must have only RATION's computer. If no model answers, the fixed rules still read simple orders.
- **Checking it on the server PC with RATION's own check:**
  `cd supabase\functions` then
  `$env:OLLAMA_URL="http://localhost:11434"; $env:OLLAMA_MODEL="ration-assistant"; $env:ONLY="local"; deno run --allow-env --allow-net --allow-read ai-assist/eval.ts`
  (add `$env:FEATURE="assistant"` or `voice_order`, `smart_search`, `list_to_cart`, `support_reply_draft` for one feature).
- **Going back:** set the card's local model to `qwen3.5:4b` again (card by card, or all five). To delete the
  new model, run `ollama rm ration-assistant`.

## Native speaker check
`data/samples_for_review.csv` holds 100 phrases: 30 Hindi-English, 30 Telugu-English, 20 Hindi script and
20 Telugu script, about half for the voice-ordering assistant and the rest for AI search, typed lists,
support replies and Ask your data. Each row shows what the customer says or writes, what RATION should
understand, and, where the AI writes a sentence (an AI search note, a support reply in Hinglish or
Tenglish), that sentence. Open the file in Excel or Google Sheets. The reviewer marks each row **yes** or
**no** and writes a correction where something is wrong, such as a word nobody says, a wrong amount or an
unnatural reply. Send the file back. The corrections go into `lexicon.mjs` or the feature's phrases in
`features/`, then the data and the notebook are made again (see below). The few Tamil and Kannada list
words (`OTHER_SCRIPTS` in `lexicon.mjs`) deserve a check by a Tamil and a Kannada speaker too.

## For the developer: files and how to remake them

| File | What it is |
|---|---|
| `make_data.mjs` | Makes the data for every feature in `features/index.mjs` (Node 22, no packages, seeded so the output is always the same). |
| `features/index.mjs` | The list of features the kit trains and measures. |
| `features/assistant.mjs` | The shopping assistant (card Voice ordering): all 35 intents, spoken orders, B2B, small talk, cancel, instructions to the AI. |
| `features/smart_search.mjs`, `list_to_cart.mjs`, `support_reply_draft.mjs`, `ask_data.mjs`, `report_digest.mjs` | The other features, one module each. |
| `lib/production.mjs` | Everything taken from production: prompts and schemas, how each feature frames its request (checked line by line), catalogue, customer words, support playbooks, report summaries. |
| `lib/words.mjs`, `lexicon.mjs` | Item words in English, Hindi and Telugu (and a few Tamil and Kannada), brands, quantity and unit words; how items and amounts are said. |
| `lib/reports.mjs`, `lib/questions.mjs` | Made-up report data in the exact shapes of the four report functions; managers' questions with their plans and answers. |
| `lib/rand.mjs` | Seeded random numbers, one stream per feature. |
| `data/<feature>/train.jsonl`, `test.jsonl` | Training chats and test cases in the exact production format. |
| `data/manifest.json` | Per feature: counts, language mix, answer schema, production settings; checksums. |
| `data/samples_for_review.csv` | The 100 phrases for the native speaker. |
| `score.py` | eval.ts's rules for every feature in Python (and the production figures check). The notebook uses this file as it is. |
| `crosscheck_eval.mjs` | Runs the real eval.ts against a stand-in Ollama with thousands of answers and checks that score.py agrees. |
| `build_notebook.py` | Makes the notebook from `data/` and `score.py`, and checks it. |
| `ration_assistant_finetune.ipynb` | The Colab notebook, with the data inside it. |
| `../../scripts/ai/install-tuned-model.mjs` | The install script for the PC, with tests in `install-tuned-model.test.mjs`. |

Data in this version (seed 20261101):

| Feature | Training | Test (from eval.ts) | Training by language |
|---|---|---|---|
| assistant | 2,400 | 306 (136) | English 765, Hindi-English 555, Telugu-English 605, Hindi script 226, Telugu script 249 |
| smart_search | 500 | 50 (5) | English 168, Hindi-English 107, Telugu-English 112, Hindi script 53, Telugu script 60 |
| list_to_cart | 450 | 50 (7) | English 95, Hindi-English 78, Telugu-English 92, Hindi script 55, Telugu script 57, Tamil 37, Kannada 36 |
| support_reply_draft | 400 | 40 (2) | English 191, Hindi-English 118, Telugu-English 91 |
| ask_data | 350 | 40 | English 255, Hindi-English 44, Telugu-English 51 |
| report_digest | 350 | 40 | English 350 |

The assistant's 2,400 cover every intent (spoken orders about 42%, every other intent 20 to 70 examples),
B2B shop owners 6%, instructions to the AI 1% (plus some among the support tickets and lists). Its 170 generated test cases have every intent at least once besides eval.ts's 117
assistant and 19 voice-order cases.

To remake everything after `prompts.ts`, the framing in `shopping.ts` or `index.ts`, the catalogue, the
support playbooks, `digests.ts` or `lexicon.mjs` changes:

```sh
node ai/finetune/make_data.mjs                 # data/ (Node 22.18+; older Node 22: add --experimental-strip-types)
python3 ai/finetune/build_notebook.py          # the notebook
```

Checks (no GPU needed):

```sh
node ai/finetune/make_data.mjs --check         # data/ matches prompts.ts, the framing, the catalogue, the seed
python3 ai/finetune/score.py --self-test       # scoring rules; the data's own answers all pass
node ai/finetune/crosscheck_eval.mjs           # score.py agrees with eval.ts, figures.ts and index.ts (needs Deno)
python3 ai/finetune/build_notebook.py --check  # notebook JSON, every cell compiles, embedded data, no-GPU cells run
node --test scripts/ai/install-tuned-model.test.mjs
```

With `pip install lm-format-enforcer==0.11.3` (any Python), `build_notebook.py --check` also checks that
the notebook's JSON-shape enforcer accepts every right answer, Hindi, Telugu and ₹ included.

### Adding a feature (for example the admin assistant's intents)
1. Write `features/<name>.mjs` with `name`, `card` (its card on the AI features page), `production` (its
   `ai_features` key), `schema`, `maxTokens` (production's answer limit), `scorer`, `counts`, and `make(r,
   { split })`, which returns one example: `{ group, kind, system, user, answer, case }` with `system` and
   `user` built exactly as production builds the request. Optionally `evalCases()` (its eval.ts cases,
   never trained on), `check(example)`, `testProblem(testCase)` and `review(example)`. Add its framing
   lines to the checks in `lib/production.mjs`. `assistant.mjs` is the model for an intent-and-slots
   feature: an admin assistant with intents and slots can use the `assistant` scorer as it is.
2. Add one line to `features/index.mjs`.
3. Only if its answers need rules no scorer has: add a scorer to `RULES` in `score.py`, and to
   `crosscheck_eval.mjs` if eval.ts checks it.
4. Optionally give it a share in the notebook's `TRAIN_MIX` (a feature not listed gets 0.1).
5. Run `make_data.mjs`, the checks above and `build_notebook.py`. The other features' data does not change
   (each feature has its own random stream).

### How the data stays tied to production
- Every system prompt and answer schema is imported from `supabase/functions/ai-assist/prompts.ts`;
  `make_data.mjs --check` fails when any of them changed after the data was made.
- Each feature's request is built as production builds it, and `lib/production.mjs` stops with an error
  if one of those lines changed in `shopping.ts`, `index.ts`, `providers.ts` or `eval.ts`:
  - the assistant: wake phrase removed with shopping.ts's own expression, personal details removed, `<said>…</said>`,
    `ASSIST_SYSTEM(language, wholesale)`; the old `ORDER_SCHEMA` format is gone everywhere;
  - AI search: `<request>…</request>`; lists: the unmatched lines inside `<list>…</list>`;
  - support: `ai_ticket_context`'s JSON in PostgreSQL's key order (shorter keys first), with the real
    playbooks of migrations 0017 and 0041 and messages redacted as `ai_redact` does;
  - Ask your data: the question with `ASK_PLAN_SYSTEM(today)`; then each report as `fetchReport` returns
    it (the "meaning" summary from `digests.ts`, data in the report functions' shapes), cut to the local
    model's share of 12,000 characters, then `<question>…</question>`.
- Every gold answer fits its schema, keys in the schema's order (Ollama's `format` forces that order);
  assistant answers are unchanged by production's `cleanRead`; every `as_said` is in what was said;
  support drafts never promise an amount; AI search notes are in the customer's language; every figure
  of an Ask-your-data answer passes production's figures check and is in a report summary, and the answer
  text has no other number.
- Every English item word and every search is in `supabase/seeds/catalog.sql`, every brand is a catalogue
  brand, and all customer words of migration 0041 are included.
- No test case is in the training data (after framing), and eval.ts's cases are never trained on. For the
  assistant, AI search and Ask your data, some phrasings are kept for the test set only, so the test asks
  for wordings the model never saw.

### How it is scored (`score.py`)
A case passes only when the answer is JSON in the feature's shape (production rejects anything else) and:
- **Voice orders** (`voice_order` cases): intent `add_items`, exactly the expected items, each found by its
  first search term, with the right quantity and unit; nothing forbidden in the answer.
- **Assistant** (`assistant` cases): after production's `cleanRead`, the expected intent (or an allowed
  one), the expected slots, an item for each expected group, no amount in the items, nothing forbidden.
- **AI search, lists, support drafts:** eval.ts's rules for them, unchanged.
- **Ask your data, plan** (eval.ts has no cases for it): the reports production would then fetch include
  every expected one, with the dates (within a day) or days the question gave.
- **Ask your data, answer** (the digests): production's own check (every figure must be in the reports,
  `figures.ts`), plus: no number in the answer text that is not in the reports, and the figures that
  answer the question are there.

The notebook prints each feature's score, overall (the average of the features) and per language; for
the assistant also per intent.

The notebook trains on the prompt exactly as Ollama writes it for `qwen3.5:4b` with `think: false`:
Qwen's chat format plus an empty `<think></think>` block. It also checks that this matches the model's own
chat template. When measuring, it forces answers into each feature's JSON shape, keys in order, with
lm-format-enforcer, as Ollama's `format` does on the server, and decodes greedily (temperature 0).
lm-format-enforcer allows only plain ASCII inside strings unless told otherwise; the notebook allows
Latin, the Indian scripts, Urdu, punctuation and ₹, so Hindi and Telugu answers can be written (Ollama
allows any character).

## What has been checked, and what only Colab can show

Checked here, without a GPU:
- The data is deterministic: two runs give byte-identical files.
- Every answer fits its schema with keys in order; the assistant's are unchanged by `cleanRead`.
- No test case is in the training data.
- `score.py` gives the same results and the same messages as eval.ts on about 12,000 varied answers
  (`crosscheck_eval.mjs` runs the real eval.ts against a stand-in Ollama), and the same figures check as
  `figures.ts`.
- The notebook is valid, every code cell compiles, and the cells that need no GPU run, with the embedded
  data identical to `data/`; the training mix and the export decision work as described.
- The JSON-shape enforcer (lm-format-enforcer 0.11.3) accepts all 376 right test answers and refuses
  missing keys, extra keys and keys out of order.
- The install script was tested end to end against a stand-in Ollama (all six requests).

Only a real run in Colab shows the following:
- That Unsloth loads and trains Qwen 3.5 4B with the pinned versions. Unsloth's own Qwen 3.5 notebooks
  use the same versions and the same model id, `unsloth/Qwen3.5-4B`.
- The actual scores, and whether training on all features together lifts the weak ones without hurting
  the others.
- How long measuring and training take on a T4. A T4 has no bfloat16, so Unsloth trains Qwen 3.5 in
  float32 there, which is slower; prompts are long (the assistant's instructions alone are about 1,200
  tokens), so training stops at `MAX_TRAINING_MINUTES` if needed.
- That the exported GGUF loads in your Ollama.

## If something goes wrong

- **Loading the model fails:** choose Runtime → Disconnect and delete runtime, then Run all. If it
  still fails, Unsloth may have changed. In the install cell, replace `2026.10.11` with the newest
  version from pypi.org/project/unsloth, and `transformers==5.2.0` with the version Unsloth's current
  Qwen 3.5 notebook uses (github.com/unslothai/notebooks, `nb/Qwen3_5_(4B)_Vision.ipynb`).
- **"CUDA out of memory":** in Settings, set `LOAD_IN_4BIT = True`. Unsloth advises 16-bit for
  Qwen 3.5, so compare the scores carefully. You can also set `EVAL_BATCH = 4` and `MAX_LENGTH = 2048`.
- **Training is too slow, or Colab stops giving a GPU:** set `TRAIN_EXAMPLES = 600` and run again. It
  continues from Drive. A paid Colab GPU (L4 or A100) trains on all 4,450 examples much faster.
- **One feature matters most:** raise its share in `TRAIN_MIX` (the shares are made to add up to 1).
  Keep some of every feature, or the model may get worse at the others and nothing is exported.
- **A quick trial first:** set `TEST_LIMIT = 15` (per feature) and `FINE_TUNE_ANYWAY = True`.
- **"Answers changed when several cases were answered together":** the notebook then measures one case
  at a time. That is slower, but the scores are right.
- **The install script says Ollama cannot load the file:** update Ollama from ollama.com/download and
  run the script again. Ollama gained support for Qwen 3.5 files made outside Ollama during 2026,
  so older versions refuse them.
- **The browser download fails:** use the copy in Google Drive (step 6).
