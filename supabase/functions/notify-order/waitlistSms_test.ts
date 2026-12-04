import { assertEquals } from "jsr:@std/assert@1.0.14";

import { sendWaitlistSms } from "./waitlistSms.ts";
import { smsValues } from "./sms.ts";

// customer build (0166, R36): "We're now open" by SMS.
Deno.test("each number gets its list's text once, and every result goes back with its sign-ups", async () => {
  const sent: string[] = [];
  const results = await sendWaitlistSms(
    [
      { ids: ["a", "b"], phone: "919876500001", kind: "waitlist_open" },
      { ids: ["c"], phone: "919876500002", kind: "business_open" },
      { ids: ["d"], phone: "919876500003", kind: "waitlist_open" },
    ],
    (kind, phone) => {
      sent.push(`${kind}:${phone}`);
      if (phone.endsWith("3")) throw new Error("network down");
      return Promise.resolve(phone.endsWith("2") ? "not ready: no DLT template ID yet" : "sent");
    },
  );
  assertEquals(sent, ["waitlist_open:919876500001", "business_open:919876500002", "waitlist_open:919876500003"]);
  assertEquals(results, [
    { ids: ["a", "b"], result: "sent" },
    { ids: ["c"], result: "not ready: no DLT template ID yet" },
    { ids: ["d"], result: "failed: network down" },
  ]);
});

Deno.test("entries that make no sense are left out, and no other SMS kind is sent this way", async () => {
  let calls = 0;
  const send = () => {
    calls++;
    return Promise.resolve("sent");
  };
  assertEquals(await sendWaitlistSms(null, send), []);
  assertEquals(await sendWaitlistSms([{ ids: [], phone: "919876500001", kind: "waitlist_open" }, { ids: ["a"], kind: "waitlist_open" }, { ids: ["a"], phone: "919876500001", kind: "login_otp" }], send), []);
  assertEquals(calls, 0);
});

Deno.test("the waitlist texts take no values", () => {
  assertEquals(smsValues("waitlist_open", "", undefined), []);
  assertEquals(smsValues("business_open", "", undefined), []);
});
