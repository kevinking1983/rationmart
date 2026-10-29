import { assertEquals } from "jsr:@std/assert@1.0.14";

import { LIST_SCHEMA } from "./prompts.ts";
import { hasIndicScript, parseJson, redact, schemaProblem } from "./util.ts";

Deno.test("personal details are removed", () => {
  assertEquals(redact("Call +91 98480 22338 or a.b@example.com, pin 500081"), "Call [number] or [email], pin [pin]");
});

Deno.test("Telugu and Hindi script is spotted", () => {
  assertEquals(hasIndicScript("పాలు రాలేదు"), true);
  assertEquals(hasIndicScript("दूध"), true);
  assertEquals(hasIndicScript("paalu raledu"), false);
});

Deno.test("answers are checked against the schema", () => {
  const good = { lines: [{ as_written: "dal 1kg", quantity: 1, unit: "kg", search_terms: ["toor dal"] }], unreadable: [] };
  assertEquals(schemaProblem(LIST_SCHEMA, good), null);
  assertEquals(schemaProblem(LIST_SCHEMA, { lines: [{ as_written: "dal", quantity: "one", unit: null, search_terms: [] }], unreadable: [] }), "answer.lines[0].quantity has the wrong type");
  assertEquals(schemaProblem(LIST_SCHEMA, { lines: [] }), "answer.unreadable is missing");
});

Deno.test("JSON in code fences is read", () => {
  assertEquals(parseJson('```json\n{"a": 1}\n```'), { a: 1 });
});
