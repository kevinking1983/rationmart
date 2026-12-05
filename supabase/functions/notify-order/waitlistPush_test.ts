import { assertEquals } from "jsr:@std/assert@1.0.14";

import { sendWaitlistPush, WAITLIST_OPEN_PUSH, waitlistPushSends } from "./waitlistPush.ts";

// waitlist build (0175, point 132): "We're now open" as an app notification when a store opens near the spot.
Deno.test("each sign-up's token gets the one message, and every result goes back with its sign-up", async () => {
  const posted: string[] = [];
  const results = await sendWaitlistPush(
    [{ id: "a", token: "ExponentPushToken[a]" }, { id: "b", token: "ExponentPushToken[b]" }, { id: "c", token: "ExponentPushToken[c]" }],
    (messages) => {
      for (const m of messages) posted.push(`${m.to}|${m.title}|${m.body}`);
      return Promise.resolve([null, "DeviceNotRegistered"]);
    },
  );
  assertEquals(posted, ["a", "b", "c"].map((x) => `ExponentPushToken[${x}]|${WAITLIST_OPEN_PUSH.title}|${WAITLIST_OPEN_PUSH.body}`));
  assertEquals(results, [
    { id: "a", result: "sent" },
    { id: "b", result: "not reached: DeviceNotRegistered" },
    { id: "c", result: "not reached: no answer" },
  ]);
});

Deno.test("a push service that is down: every entry is reported not reached (never sent again: it was claimed)", async () => {
  const results = await sendWaitlistPush([{ id: "a", token: "t-1234567890" }], () => Promise.reject(new Error("Expo down")));
  assertEquals(results, [{ id: "a", result: "not reached: Expo down" }]);
});

Deno.test("entries that make no sense are left out; one sign-up once", async () => {
  let calls = 0;
  const post = () => {
    calls++;
    return Promise.resolve([] as (string | null)[]);
  };
  assertEquals(await sendWaitlistPush(null, post), []);
  assertEquals(await sendWaitlistPush([{ id: "", token: "x" }, { id: "a" }, { id: "b", token: "  " }], post), []);
  assertEquals(calls, 0);
  assertEquals(waitlistPushSends([{ id: "a", token: " t " }, { id: "a", token: "u" }]), [{ id: "a", token: "t" }]);
});

Deno.test("the words: no area or name, and no exclamation mark (design system section 8)", () => {
  assertEquals(WAITLIST_OPEN_PUSH.title.includes("!") || WAITLIST_OPEN_PUSH.body.includes("!"), false);
});
