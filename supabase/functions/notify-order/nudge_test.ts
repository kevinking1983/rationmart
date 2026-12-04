import { assertEquals } from "jsr:@std/assert@1.0.14";

import { NEWS_CHANNEL, nudgeData, nudgeMessages, type NudgeSend, sendNudges } from "./nudge.ts";

const send = (over: Partial<NudgeSend> = {}): NudgeSend => ({
  id: "s1",
  user_id: "u1",
  title: "RationMart",
  body: "Good morning. The shelves have fresh milk and curd today.",
  opens: { kind: "search", q: "milk", ready: ["p1", "p2"] },
  ...over,
});

Deno.test("a reminder's data says where a tap opens, as flat strings, with no action buttons", () => {
  assertEquals(nudgeData(send()), { kind: "notifier", send_id: "s1", open: "search", q: "milk", ready: "p1,p2" });
  assertEquals(nudgeData(send({ opens: { kind: "festival", festival_id: "f1" } })), { kind: "notifier", send_id: "s1", open: "festival", festival_id: "f1" });
  assertEquals(nudgeData(send({ opens: null })), { kind: "notifier", send_id: "s1", open: "home" });
  // b2bhome build (0154): a Business reminder says so; nothing else passes as a section.
  assertEquals(nudgeData(send({ opens: { kind: "store_news", section: "b2b" } })), { kind: "notifier", send_id: "s1", open: "store_news", section: "b2b" });
  assertEquals("section" in nudgeData(send({ opens: { kind: "search", q: "rice", section: "ten_min" } })), false);
  // At most 8 items for "Ready for you".
  assertEquals(nudgeData(send({ opens: { kind: "search", q: "rice", ready: Array.from({ length: 12 }, (_, i) => `p${i}`) } })).ready.split(",").length, 8);
  const [m] = nudgeMessages(["ExponentPushToken[a]"], send());
  assertEquals(m.channelId, NEWS_CHANNEL);
  assertEquals(m.priority, "default");
  assertEquals("categoryId" in m, false);
  assertEquals(m.body, "Good morning. The shelves have fresh milk and curd today.");
});

Deno.test("each reminder goes to every phone of its customer; gone phones are forgotten; one failure never stops the rest", async () => {
  const tokens: Record<string, string[]> = { u1: ["t1", "t2"], u2: [], u3: ["t3"], u4: ["t4"] };
  const forgotten: string[] = [];
  const posted: string[] = [];
  const results = await sendNudges(
    [send(), send({ id: "s2", user_id: "u2" }), send({ id: "s3", user_id: "u3" }), send({ id: "s4", user_id: "u4" }), send({ id: "", user_id: "u1" })],
    {
      tokensOf: (u) => Promise.resolve(tokens[u] ?? []),
      post: (messages) => {
        posted.push(...messages.map((m) => m.to));
        if (messages[0].to === "t3") return Promise.reject(new Error("Expo is down"));
        return Promise.resolve(messages.map((m) => (m.to === "t2" ? "DeviceNotRegistered" : m.to === "t4" ? "MessageRateExceeded" : null)));
      },
      forget: (t) => {
        forgotten.push(...t);
        return Promise.resolve();
      },
    },
  );
  assertEquals(results, [
    { id: "s1", devices: 1 },
    { id: "s2", devices: 0, error: "no phone" },
    { id: "s3", devices: 0, error: "Expo is down" },
    { id: "s4", devices: 0, error: "MessageRateExceeded" },
  ]);
  assertEquals(forgotten, ["t2"]);
  assertEquals(posted, ["t1", "t2", "t3", "t4"]);
});

// console build (P3): pg_net waits 5 seconds for a batch; each reminder is confirmed as soon as it is
// sent, so one cut short keeps what already went (the database hands the rest over again).
Deno.test("each reminder is confirmed as it goes, so a batch cut short keeps what was sent", async () => {
  const sends: NudgeSend[] = ["a", "b", "c"].map((id) => ({ id, user_id: `u-${id}`, title: "T", body: "B", opens: {} } as NudgeSend));
  const confirmed: string[] = [];
  let stuck: () => void = () => {};
  const run = sendNudges(sends, {
    tokensOf: (u) => Promise.resolve([`ExponentPushToken[${u}]`]),
    // The third call to Expo never answers (the function is cut short there).
    post: (m) => (m[0].to.includes("u-c") ? new Promise((r) => (stuck = () => r([null]))) : Promise.resolve([null])),
    forget: () => Promise.resolve(),
    confirm: (r) => (confirmed.push(r.id), Promise.resolve()),
  });
  await new Promise((r) => setTimeout(r, 10));
  assertEquals(confirmed, ["a", "b"]);
  stuck();
  assertEquals((await run).map((r) => r.id), ["a", "b", "c"]);
  assertEquals(confirmed, ["a", "b", "c"]);
});
