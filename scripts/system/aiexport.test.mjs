import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { aiExportCommand, exportSql, parseExportFlags, summaryText, toCandidate, writeExport } from "./aiexport.mjs";
import { fakeProfile, fakeTools, tmpDir } from "./fixtures.mjs";
import { Failure, isWindows } from "./procs.mjs";

const noShell = isWindows && "the fake commands are shell scripts";

const triageRow = (status, extra = {}) => ({
  id: `r-${status}`,
  feature: "support_triage",
  status,
  decided_at: "2026-11-01T10:00:00+00:00",
  service_version: "ai-assist 5",
  model: "qwen3.5:4b",
  provider: "local",
  model_input: {
    prompt: "SUPPORT_TRIAGE_SYSTEM",
    params: [],
    user: "<ticket>\n{\"messages\":[{\"text\":\"Customer here, curd missing\"}]}\n</ticket>\n\nTriage this ticket.",
    answer: { category: "missing_item", queue: "customer", urgency: "high", language: "en", reason: "Missing curd." },
  },
  output: { category: "missing_item", queue: "customer", urgency: "high", language: "en", reason: "Missing curd.", category_title: "Missing item" },
  final: null,
  note: null,
  ...extra,
});

test("a decided suggestion becomes a candidate: accepted is the model's answer, edited the person's version, rejected a hard case", () => {
  const a = toCandidate(triageRow("accepted")).candidate;
  assert.equal(a.use, "train");
  assert.deepEqual(a.answer, { category: "missing_item", queue: "customer", urgency: "high", language: "en", reason: "Missing curd." }, "the model's own answer, not RATION's display fields");
  assert.equal(a.reviewed, false, "nothing is used before a person reviewed it");
  assert.equal(a.needs_native_check, false);
  assert.equal(a.native_checked, undefined);

  const e = toCandidate(triageRow("edited", { final: { category: "missing_item", priority: "normal", queue: "customer" } })).candidate;
  assert.deepEqual(e.answer, { category: "missing_item", queue: "customer", urgency: "normal", language: "en", reason: "Missing curd." }, "the edit is the better answer (priority is the urgency)");
  assert.deepEqual(toCandidate(triageRow("edited")), { skip: "edited, but the person's version was not kept" });

  const r = toCandidate(triageRow("rejected", { note: "Wrong category" })).candidate;
  assert.equal(r.use, "negative");
  assert.equal(r.answer, null, "a rejected answer is never a training answer");
  assert.deepEqual(r.model_answer.category, "missing_item");
  assert.deepEqual(toCandidate({ ...triageRow("accepted"), model_input: null }), { skip: "no request kept" });

  // Hindi or Telugu (or another Indian language): a native speaker checks it first.
  const hi = toCandidate(triageRow("accepted", { model_input: { ...triageRow("accepted").model_input, answer: { ...triageRow("accepted").model_input.answer, language: "hi" } } })).candidate;
  assert.equal(hi.needs_native_check, true);
  assert.equal(hi.native_checked, false);
  const script = toCandidate({ ...triageRow("accepted"), model_input: { ...triageRow("accepted").model_input, user: "<ticket>పాలు రాలేదు</ticket>" } }).candidate;
  assert.equal(script.needs_native_check, true);
  const tr = toCandidate({
    id: "t1", feature: "support_translate", status: "edited", decided_at: "x",
    model_input: { prompt: "SUPPORT_TRANSLATE_SYSTEM", params: ["Hindi", true, true], user: "<text>\nHello [[1]]\n</text>", answer: { translation: "Namaste [[1]]", source_language: "en", notes: [] } },
    output: { translation: "Namaste Customer" }, final: { translation: "Namaste ji [[1]]" },
  }).candidate;
  assert.deepEqual(tr.answer, { translation: "Namaste ji [[1]]", source_language: "en", notes: [] });
  assert.equal(tr.language, "Hindi");
  assert.equal(tr.needs_native_check, true, "a translation into Hindi");
});

test("ai-export flags and SQL", () => {
  assert.deepEqual(parseExportFlags([]), { since: null, feature: null, all: false });
  const f = parseExportFlags(["--since", "2026-10-01", "--feature", "support_triage"]);
  assert.equal(f.since.getTime(), new Date(2026, 9, 1).getTime());
  assert.equal(f.feature, "support_triage");
  assert.equal(parseExportFlags(["--all"]).all, true);
  for (const [flags, re] of [[["--since", "yesterday"], /is not a date/], [["--since"], /needs a value/], [["--feature", "DROP TABLE"], /not a feature name/], [["--colour"], /Unknown option/]]) {
    assert.throws(() => parseExportFlags(flags, "npm run prod --"), (e) => e instanceof Failure && re.test(e.message));
  }
  assert.equal(exportSql({ since: null, feature: null }), "select public.ai_training_candidates(null, null);");
  assert.equal(exportSql({ since: new Date("2026-10-01T00:00:00Z"), feature: "x'y" }), "select public.ai_training_candidates('2026-10-01T00:00:00.000Z'::timestamptz, 'x''y');");
});

test("the export writes one file per feature and a summary with the counts", () => {
  const dir = path.join(tmpDir(), "out");
  const summary = writeExport(dir, [triageRow("accepted"), triageRow("edited", { final: { priority: "urgent" } }), triageRow("edited"), triageRow("rejected")], { at: new Date("2026-11-02T10:00:00Z") });
  assert.deepEqual(summary.features.support_triage, { accepted: 1, edited: 2, rejected: 1, train: 2, negative: 1, needs_native_check: 0, skipped: { "edited, but the person's version was not kept": 1 } });
  const lines = fs.readFileSync(path.join(dir, "support_triage.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.use), ["train", "train", "negative"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "summary.json"), "utf8")).exported_at, "2026-11-02T10:00:00.000Z");
  assert.match(summaryText(summary, dir), /support_triage\s+accepted\s+1\s+edited\s+2\s+rejected\s+1\s+-> train 2, negative 1 \(skipped: 1 edited, but the person's version was not kept\)/);
  assert.match(summaryText(summary, dir), /make_data\.mjs --real/);
  assert.match(summaryText({ since: null, features: {} }, dir), /^No decided suggestions/);
});

test("ai-export runs as the database owner with the SQL on stdin, writes into the system's data folder, and remembers the last export", { skip: noShell }, () => {
  const rows = [triageRow("accepted"), triageRow("rejected")].map((r) => JSON.stringify(r)).join("\n");
  const fakeRows = path.join(tmpDir(), "rows.jsonl");
  fs.writeFileSync(fakeRows, `${rows}\n`);
  const docker = String.raw`case "$1" in
  inspect) if [ -n "$FAKE_DB_RUNNING" ]; then echo "$FAKE_DB_RUNNING"; else echo true; fi ;;
  exec) sql=$(cat); echo "sql: $sql" >> "$FAKE_LOG"; echo "args: $*" >> "$FAKE_LOG"
        case "$sql" in
          *to_regprocedure*) if [ -n "$FAKE_READY" ]; then echo "$FAKE_READY"; else echo t; fi ;;
          *ai_training_candidates*) cat "$FAKE_ROWS" ;;
          *owner_set_ai_training*) echo "" ;;
          *keep_for_training*) printf 'support_summary|false|off\nsupport_triage|true|admins_only\n' ;;
        esac ;;
esac`;
  const tools = fakeTools({ docker });
  process.env.FAKE_ROWS = fakeRows;
  const sys = { profile: fakeProfile() };
  const said = [];
  const log = console.log;
  console.log = (l) => said.push(l);
  try {
    const first = aiExportCommand(sys, ["--feature", "support_triage"], { now: new Date("2026-11-02T10:30:00Z") });
    assert.equal(first.dir, path.join(sys.profile.dirs.data, "ai-export", "20261102-1030"));
    assert.equal(fs.readFileSync(path.join(first.dir, "support_triage.jsonl"), "utf8").trim().split("\n").length, 2);
    assert.match(said.join("\n"), /support_triage\s+accepted\s+1\s+edited\s+0\s+rejected\s+1\s+-> train 1, negative 1/);
    const all = tools.lines().join("\n");
    assert.match(all, /sql: select public\.ai_training_candidates\(null, 'support_triage'\);/, "the first export takes everything kept");
    for (const l of tools.lines().filter((x) => x.startsWith("args:"))) assert.match(l, /psql -U postgres/, "as the database owner");
    for (const l of tools.lines().filter((x) => x.startsWith("docker exec"))) assert.doesNotMatch(l, /select/, "SQL never on the command line");

    // The next export starts where the last one ended.
    aiExportCommand(sys, ["--feature", "support_triage"], { now: new Date("2026-12-02T10:30:00Z") });
    assert.match(tools.lines().join("\n"), /ai_training_candidates\('2026-11-02T10:30:00\.000Z'::timestamptz, 'support_triage'\)/);

    said.length = 0;
    aiExportCommand(sys, ["keep"]);
    assert.match(said[0], /support_summary\s+not kept \(feature off\)\n  support_triage\s+kept/);
    said.length = 0;
    aiExportCommand(sys, ["keep", "support_triage", "on"]);
    assert.match(said[0], /^support_triage: real usage is now kept as training data/);
    assert.match(tools.lines().join("\n"), /owner_set_ai_training\('support_triage', true\)/);
    assert.throws(() => aiExportCommand(sys, ["keep", "support_triage", "maybe"]), (e) => e instanceof Failure && /keep <feature> on\|off/.test(e.message));

    process.env.FAKE_READY = "f";
    said.length = 0;
    assert.equal(aiExportCommand(sys, []), null);
    assert.deepEqual(said, ["The AI training export is available after the next update."]);
    process.env.FAKE_DB_RUNNING = "false";
    assert.throws(() => aiExportCommand(sys, []), (e) => e instanceof Failure && e.message === "RATION unit test is not running. Start it first: node run.mjs start");
  } finally {
    console.log = log;
    for (const k of ["FAKE_DB_RUNNING", "FAKE_READY", "FAKE_ROWS"]) delete process.env[k];
    tools.restore();
  }
});
