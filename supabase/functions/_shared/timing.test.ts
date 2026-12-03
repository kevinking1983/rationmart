import { assertEquals, assertMatch } from "jsr:@std/assert@1";

import { serverTimingValue, timed, withServerTiming } from "./timing.ts";

Deno.test("every answer carries its Server-Timing, is logged and recorded with its function's name", async () => {
  const lines: string[] = [];
  const recorded: [string, number, number][] = [];
  let t = 1000;
  const handler = timed("place-order", () => {
    t += 42.25;
    return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { "Content-Type": "application/json" } });
  }, { log: (l) => lines.push(l), record: (fn, ms, status) => void recorded.push([fn, ms, status]), now: () => t });
  const res = await handler(new Request("http://x/place-order", { method: "POST" }));
  assertEquals(res.status, 201);
  assertEquals(res.headers.get("Server-Timing"), "total;dur=42.3");
  assertEquals(res.headers.get("Timing-Allow-Origin"), "*");
  assertMatch(res.headers.get("Access-Control-Expose-Headers") ?? "", /Server-Timing/);
  assertEquals(JSON.parse(lines[0]), { fn: "place-order", ms: 42, status: 201 });
  await new Promise((r) => setTimeout(r, 0));
  assertEquals(recorded, [["place-order", 42.25, 201]]);
  assertEquals(await res.json(), { ok: true });
});

Deno.test("the browser's OPTIONS check is answered as before and not counted", async () => {
  const lines: string[] = [];
  const handler = timed("pay-order", () => new Response("ok"), { log: (l) => lines.push(l), record: () => undefined });
  const res = await handler(new Request("http://x/pay-order", { method: "OPTIONS" }));
  assertEquals(await res.text(), "ok");
  assertEquals(res.headers.get("Server-Timing"), null);
  assertEquals(lines.length, 0);
});

Deno.test("an answer whose headers cannot change is copied with the timing", async () => {
  const fixed = Response.redirect("https://example.com/", 302);
  const out = withServerTiming(fixed, 5);
  assertEquals(out.status, 302);
  assertEquals(out.headers.get("Location"), "https://example.com/");
  assertEquals(out.headers.get("Server-Timing"), serverTimingValue(5));
});

Deno.test("an existing exposed header list keeps its names", () => {
  const out = withServerTiming(new Response("x", { headers: { "Access-Control-Expose-Headers": "X-Request-Id" } }), 1);
  assertEquals(out.headers.get("Access-Control-Expose-Headers"), "X-Request-Id, Server-Timing");
});
