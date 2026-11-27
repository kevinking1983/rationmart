import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.14";

import { areaOpenMessage, photoMessage } from "./messages.ts";

Deno.test("we deliver here now: names the place, or says where you asked", () => {
  assertEquals(areaOpenMessage("dark_store", "Kondapur, Hyderabad").body, "RationMart now delivers to Kondapur, Hyderabad in minutes. Open the app to start shopping.");
  assertStringIncludes(areaOpenMessage("dark_store", null).body, "where you asked in minutes");
  assertStringIncludes(areaOpenMessage("godown", "  ").body, "where you asked, in 2 days");
  assertEquals(areaOpenMessage("godown", "Miyapur").title, "We deliver here now");
});

// photocall build (0121): the store's message about a handwritten list.
Deno.test("the store's message about a list: its words, one line, short", () => {
  assertEquals(photoMessage("  Is toor dal\n1 kg right?  "), { title: "A message about your list", body: "Is toor dal 1 kg right?" });
  assertEquals(photoMessage("x".repeat(200)).body.length, 178);
  assertStringIncludes(photoMessage("   ").body, "Open the app");
});
