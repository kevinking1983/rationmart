# Fine-tuning the local model for voice ordering

This kit teaches **Qwen 3.5 4B** (the model your PC runs as `qwen3.5:4b` in Ollama) to read
spoken grocery orders the way RATION's voice ordering (`voice_order`) asks. That covers English,
Hindi-English and Telugu-English in Latin letters ("ek kilo tamatar aur do aloo", "rendu kg
ullipaya, oka packet milk"), and Hindi and Telugu in their own scripts. It runs in one Google Colab
notebook on a free GPU. If fine-tuning helps, you get one file to load into Ollama.

The fine-tuned model still only suggests. Customers see what it understood, with RATION's own
products and prices, and confirm it themselves, exactly as with the model you have now. The
training data has no personal details: every order in it is made up from RATION's product words.

## What you need

- Your Google account and the Chrome browser.
- About 3 to 4 hours with the Colab tab open. You can do other things meanwhile.
- About 3 GB free in your Google Drive and on the PC.
- On the PC: Ollama with `qwen3.5:4b` (you have it), and Node (you have it).

## Your steps

### 1. Get the notebook onto your PC
In PowerShell, in `D:\r`, run `git pull` (or the update command you normally use). The notebook is then
`D:\r\ai\finetune\ration_assistant_finetune.ipynb`. It is a single file of about 0.6 MB, and RATION's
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
| Measure the plain model (300 test orders) | 10 to 20 min |
| Fine-tune (1,500 orders; the estimate shows after a few steps) | 1 to 2 hours |
| Measure the fine-tuned model | 10 to 20 min |
| Make the GGUF file | 15 to 25 min |

### 5. Read the result
The notebook ends in one of three ways. All three are normal:

- **"NO FINE-TUNING NEEDED"** (the plain model scored 95% or more): keep `qwen3.5:4b` as it is. Done.
- **"The fine-tuned model is NOT better"**: keep `qwen3.5:4b`. Nothing to install.
- **"Better by N points: making the GGUF file"**: the last cells give you
  `ration-assistant-q4_k_m.gguf` (about 2.7 GB). The summary shows the plain and fine-tuned scores,
  overall and for each language.

A score is the share of the 300 test orders that the model read completely right, with the rules
of RATION's own check (`supabase/functions/ai-assist/eval.ts`). An order counts only if every item
is found by its English catalogue word, every quantity and unit is right, and nothing extra was
added. The 300 orders include all 19 voice-order cases from `eval.ts`, among them Tamil, Kannada and
the other languages, and 281 new orders that are not in the training data.

If Colab disconnects, reconnect and choose **Run all** again. It reuses the saved measurement and
carries on training from the last save, which happens every 25 steps.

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
4. Sends one test order exactly as RATION's server does and prints the answer.

It ends with "Test passed" when all of that worked. Every failure says what to do. The most
likely one is "update Ollama", if your Ollama is too old to load Qwen 3.5 files made outside Ollama.
To run the test again later:
`node scripts\ai\install-tuned-model.mjs --test-only --name ration-assistant`.

### 8. Use it (test system first)
In the Test Console go to **AI features → Voice ordering → Local model**, type `ration-assistant`
and click **Save**. Keep the feature on **Admins only** and try some orders on a phone and on the
website.

- **Indian-language orders:** voice ordering skips the local model for non-English orders whenever
  Gemini or Claude is also on the route (RUNBOOK section 18). To let `ration-assistant` read Hindi
  and Telugu orders, the voice-ordering route must have only RATION's computer. If no model
  answers, the fixed rules still read simple orders.
- **Checking it on the server PC with RATION's own check:**
  `cd supabase\functions` then
  `$env:OLLAMA_URL="http://localhost:11434"; $env:OLLAMA_MODEL="ration-assistant"; $env:ONLY="local"; $env:FEATURE="voice_order"; deno run --allow-env --allow-net --allow-read ai-assist/eval.ts`
- **Going back:** set the local model to `qwen3.5:4b` again. To delete the new model, run
  `ollama rm ration-assistant`.

## Native speaker check
`data/samples_for_review.csv` holds 100 orders: 30 Hindi-English, 30 Telugu-English, 20 Hindi
script and 20 Telugu script. Each one shows what RATION should understand. Open the file in
Excel or Google Sheets. The reviewer marks each row **yes** or **no** and writes a correction
where something is wrong, such as a word nobody says or a wrong amount. Send the file back. The
corrections go into `lexicon.mjs`, then the data and the notebook are made again (see below).

## For the developer: files and how to remake them

| File | What it is |
|---|---|
| `make_data.mjs` | Makes the data (Node 22, no packages, seeded so the output is always the same). |
| `lexicon.mjs` | RATION's item words in English, Hindi and Telugu, plus brands, quantity words and unit words. |
| `data/train.jsonl` | 4,000 training chats, each in the exact production format. |
| `data/test.jsonl` | 300 test orders: the 19 `eval.ts` cases plus 281 new ones, none of which are in training. |
| `data/manifest.json` | Counts, the language mix, the answer schema, and checksums. |
| `data/samples_for_review.csv` | The 100 orders for the native speaker. |
| `score.py` | The `eval.ts` voice-order rules in Python. The notebook uses this file as it is. |
| `build_notebook.py` | Makes the notebook from `data/` and `score.py`, and checks it. |
| `ration_assistant_finetune.ipynb` | The Colab notebook, with the data inside it. |
| `../../scripts/ai/install-tuned-model.mjs` | The install script for the PC, with tests in `install-tuned-model.test.mjs`. |

To remake everything after `prompts.ts`, the catalogue, migration 0041 or `lexicon.mjs` changes:

```sh
node ai/finetune/make_data.mjs                 # data/ (Node 22.18+; older Node 22: add --experimental-strip-types)
python3 ai/finetune/build_notebook.py          # the notebook
```

Checks (no GPU needed):

```sh
node ai/finetune/make_data.mjs --check         # data/ matches prompts.ts, shopping.ts framing, catalogue, seed
python3 ai/finetune/score.py --self-test       # scoring rules; the data's own answers score 100%
python3 ai/finetune/build_notebook.py --check  # notebook JSON, every cell compiles, embedded data, no-GPU cells run
node --test scripts/ai/install-tuned-model.test.mjs
```

How the data stays tied to production:
- The system prompt and answer schema are imported from `supabase/functions/ai-assist/prompts.ts`.
- The customer's words are framed as `voiceOrder` in `shopping.ts` frames them: the wake phrase is
  removed with its own regular expression, personal details are removed, and the text goes inside
  `<said>…</said>`.
- `make_data.mjs` stops with an error if `shopping.ts` or `eval.ts` frame orders differently.
- `make_data.mjs --check` fails if `prompts.ts` changed after the data was made.
- Every English item word must exist in `supabase/seeds/catalog.sql` and every brand must be a
  catalogue brand. All customer words from migration 0041 are included.
- About 8% of orders start with "Hey RATION". The server removes that phrase, so the model sees
  those orders without it, just as it will in use. About 1.5% have the phrase in the middle
  ("um hey ration add milk"), where the server does not remove it.

The notebook trains on the prompt exactly as Ollama writes it for `qwen3.5:4b` with `think: false`:
Qwen's chat format plus an empty `<think></think>` block. It also checks that this matches the
model's own chat template. When measuring, it forces answers into RATION's JSON shape with
lm-format-enforcer, as Ollama's `format` does on the server, and decodes greedily (temperature 0).

## What has been checked, and what only Colab can show

Checked here, without a GPU:
- The data is deterministic: two runs give byte-identical files.
- Every answer fits `ORDER_SCHEMA`.
- Every `as_said` appears in what the customer said.
- No test order appears in the training data.
- `score.py` gives the same results and messages as `eval.ts` and `util.ts` on 3,600 varied answers.
- The notebook is valid, every code cell compiles, and the cells that need no GPU run, with the
  embedded data identical to `data/`.
- The JSON-shape enforcer accepts all 281 correct test answers and rejects wrong shapes.
- The install script was tested end to end against a stand-in Ollama.

Only a real run in Colab shows the following:
- That Unsloth loads and trains Qwen 3.5 4B with the pinned versions. Unsloth's own Qwen 3.5
  notebooks use the same versions and the same model id, `unsloth/Qwen3.5-4B`.
- The actual scores.
- How long training takes on a T4. A T4 has no bfloat16, so Unsloth trains Qwen 3.5 in float32
  there, which is slower.
- That the exported GGUF loads in your Ollama.

## If something goes wrong

- **Loading the model fails:** choose Runtime → Disconnect and delete runtime, then Run all. If it
  still fails, Unsloth may have changed. In the install cell, replace `2026.10.11` with the newest
  version from pypi.org/project/unsloth, and `transformers==5.2.0` with the version Unsloth's current
  Qwen 3.5 notebook uses (github.com/unslothai/notebooks, `nb/Qwen3_5_(4B)_Vision.ipynb`).
- **"CUDA out of memory":** in Settings, set `LOAD_IN_4BIT = True`. Unsloth advises 16-bit for
  Qwen 3.5, so compare the scores carefully. You can also set `EVAL_BATCH = 4`.
- **Training is too slow, or Colab stops giving a GPU:** set `TRAIN_EXAMPLES = 800` and run again. It
  continues from Drive. A paid Colab GPU (L4 or A100) trains on all 4,000 orders much faster.
- **"Answers changed when several orders were answered together":** the notebook then measures one
  order at a time. That is slower, but the scores are right.
- **The install script says Ollama cannot load the file:** update Ollama from ollama.com/download and
  run the script again. Ollama gained support for Qwen 3.5 files made outside Ollama during 2026,
  so older versions refuse them.
- **The browser download fails:** use the copy in Google Drive (step 6).
