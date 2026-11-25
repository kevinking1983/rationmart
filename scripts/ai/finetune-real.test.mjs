// The improvement loop end to end, without a database: decided suggestions as ai-export writes them
// (scripts/system/aiexport.mjs), reviewed by a person, merged by the fine-tuning kit
// (make_data.mjs --real) into real examples kept apart from the made-up data.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { writeExport } from "../system/aiexport.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const KIT = path.join(ROOT, "ai/finetune");
const read = (f) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const triageUser = (text) => `<ticket>\n${JSON.stringify({ kind: "customer", messages: [{ from: "customer", text }] })}\n</ticket>\n\nTriage this ticket.`;
const triage = (id, status, text, answer, extra = {}) => ({
  id, feature: "support_triage", status, decided_at: `2026-11-0${id.length % 9 + 1}T10:00:00+00:00`, service_version: "ai-assist 5", model: "m", provider: "local",
  model_input: { prompt: "SUPPORT_TRIAGE_SYSTEM", params: [], user: triageUser(text), answer }, output: { ...answer, category_title: "x" }, final: null, note: null, ...extra,
});
const A = { category: "missing_item", queue: "customer", urgency: "high", language: "en", reason: "Missing curd." };

test("make_data.mjs --real: reviewed candidates become real training examples apart from data/; rejected ones hard cases; the rest left out with a reason", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ration real "));
  try {
    const testCase = read(path.join(KIT, "data/support_triage/test.jsonl"))[0].messages[1].content;
    const rows = [
      triage("a1", "accepted", "The curd was missing.", A),
      triage("a2", "edited", "Paise do baar kat gaye", { ...A, category: "other", language: "hi" }, { final: { category: "payment", priority: "urgent", queue: "customer" } }),
      triage("a3", "rejected", "Rice packet torn", A, { note: "Wrong category" }),
      triage("a4", "accepted", "Not reviewed yet", A),
      triage("a5", "accepted", "Mere order mein dahi nahi aaya", { ...A, language: "hi" }),
      triage("a6", "accepted", "Same request, decided later", A),
      triage("a66", "accepted", "Same request, decided later", { ...A, urgency: "normal" }),
      triage("a7", "accepted", "x", { ...A, queue: "store" }),
      { ...triage("a8", "accepted", "y", A), feature: "voice_order", model_input: { prompt: "ASSIST_SYSTEM", params: ["English", false], user: "<said>\nhi\n</said>", answer: {} } },
      { ...triage("a9", "accepted", "z", A), model_input: { prompt: "SUPPORT_TRIAGE_SYSTEM", params: [], user: testCase, answer: A } },
      {
        id: "d1", feature: "support_reply_draft", status: "edited", decided_at: "2026-11-01T09:00:00+00:00",
        model_input: { prompt: "SUPPORT_SYSTEM", params: [], user: "<ticket>\n{}\n</ticket>\n\nDraft the agent's next reply to the customer.", answer: { reply: "Sorry.", language: "en", suggested_remedy: "refund", remedy_reason: "x", check_before_sending: [] } },
        output: null, final: { reply: "Sorry, we refunded Rs 45 to your wallet." }, note: null,
      },
      // From before English only (25 Nov 2026): a Hinglish reply, and an agent's reply translated for the customer.
      {
        id: "d2", feature: "support_reply_draft", status: "accepted", decided_at: "2026-11-01T09:30:00+00:00",
        model_input: { prompt: "SUPPORT_SYSTEM", params: [], user: "<ticket>\n{\"a\":1}\n</ticket>\n\nDraft the agent's next reply to the customer.", answer: { reply: "Maaf kijiye, hum check kar rahe hain.", language: "hi", suggested_remedy: "none", remedy_reason: "x", check_before_sending: [] } },
        output: null, final: null, note: null,
      },
      {
        id: "t1", feature: "support_translate", status: "accepted", decided_at: "2026-11-01T09:40:00+00:00",
        model_input: { prompt: "SUPPORT_TRANSLATE_SYSTEM", params: ["Hindi", true, true], user: "<text>\nHello [[1]], your order is on its way.\n</text>", answer: { translation: "Namaste [[1]], aapka order raaste mein hai.", source_language: "en", notes: [] } },
        output: null, final: null, note: null,
      },
    ];
    const exportDir = path.join(tmp, "ai-export", "20261102-1030");
    writeExport(exportDir, rows);
    // The reviewer's marks: everything reviewed but a4; a native speaker checked a2, d2 and t1, not a5.
    for (const f of fs.readdirSync(exportDir).filter((x) => x.endsWith(".jsonl"))) {
      const lines = read(path.join(exportDir, f)).map((c) => ({ ...c, reviewed: c.id !== "a4", ...(["a2", "d2", "t1"].includes(c.id) ? { native_checked: true } : {}) }));
      fs.writeFileSync(path.join(exportDir, f), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    }
    const out = path.join(tmp, "real");
    const dataBefore = fs.readFileSync(path.join(KIT, "data/manifest.json"), "utf8");
    const res = spawnSync(process.execPath, [path.join(KIT, "make_data.mjs"), "--real", path.join(tmp, "ai-export"), "--real-out", out], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr + res.stdout);
    assert.match(res.stdout, /support_triage\s+train\s+3\s+hard cases\s+1/);
    assert.equal(fs.readFileSync(path.join(KIT, "data/manifest.json"), "utf8"), dataBefore, "the made-up data is not touched");

    const m = JSON.parse(fs.readFileSync(path.join(out, "manifest.json"), "utf8"));
    assert.deepEqual(m.features.support_triage.skipped, {
      "not reviewed yet": 1,
      "waiting for a native speaker's check": 1,
      "answer not usable (category and queue do not match)": 1,
      "same request as a test case (never trained on)": 1,
    });
    assert.deepEqual(m.features.support_reply_draft, { train: 0, hard: 0, skipped: {
      "answer not usable (the reply promises an amount)": 1,
      "answer not usable (the reply is not in English (English only until the language upgrade))": 1,
    } });
    assert.deepEqual(m.features.support_translate, { train: 0, hard: 0, skipped: { "answer not usable (a reply translated for the customer (English only until the language upgrade))": 1 } });
    assert.deepEqual(m.features.voice_order.skipped, { "no kit feature for the prompt ASSIST_SYSTEM": 1 });

    const train = read(path.join(out, "support_triage/train.jsonl"));
    assert.deepEqual(train.map((t) => t.real_id), ["a1", "a2", "a66"], "the latest decision on the same request wins");
    assert.ok(train.every((t) => t.source === "real" && t.messages.length === 3 && t.messages[0].content.startsWith("You triage a new support ticket")));
    assert.deepEqual(JSON.parse(train[1].messages[2].content), { category: "payment", queue: "customer", urgency: "urgent", language: "hi", reason: "Missing curd." }, "the person's edit, in the schema's key order");
    assert.equal(train[1].group, "hi_latn");
    assert.deepEqual(Object.keys(JSON.parse(train[0].messages[2].content)), ["category", "queue", "urgency", "language", "reason"], "display fields dropped");
    const hard = read(path.join(out, "support_triage/hard.jsonl"));
    assert.deepEqual(hard.map((h) => [h.id, h.note]), [["a3", "Wrong category"]]);
    assert.equal(m.files["real/support_triage/train.jsonl"].bytes, fs.statSync(path.join(out, "support_triage/train.jsonl")).size);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
