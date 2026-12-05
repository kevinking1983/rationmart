// The app's checkout rules (m-checkout build, the Cart and WhoFor mockups): free delivery, the note
// for the delivery partner, the receiver form's order of questions, replacement choices for a
// sold-out line, the "Making sambar?" nudge, the footer's pay line and who the order is for.
// Run: node --test scripts/m-checkout.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.removeAllListeners("warning");
const R = await import("../apps/mobile/src/components/cart/checkoutRules.ts");
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "mobile", "src", "app");

test("free delivery: unlocked, how much more, or no card when the store never charges", () => {
  const fees = { delivery_fee: 2500, free_delivery_above: 19900 };
  assert.deepEqual(R.freeDelivery(20000, fees), { kind: "unlocked", fee: 2500 });
  assert.deepEqual(R.freeDelivery(19900, fees), { kind: "unlocked", fee: 2500 });
  const short = R.freeDelivery(9950, fees);
  assert.equal(short.kind, "short");
  assert.equal(short.more, 9950);
  assert.equal(short.progress, 0.5);
  assert.deepEqual(R.freeDelivery(5000, { delivery_fee: 0, free_delivery_above: 19900 }), { kind: "none" });
  assert.deepEqual(R.freeDelivery(5000, { delivery_fee: 2500, free_delivery_above: 0 }), { kind: "none" });
});

test("the note for the delivery partner: ticked tiles in their order, then the typed note, capped", () => {
  assert.equal(R.composeNote([], "  "), null);
  assert.equal(R.composeNote(["Pet at home", "Avoid calling"], ""), "Avoid calling. Pet at home");
  assert.equal(R.composeNote(["Leave at the door"], " Gate code 1234 "), "Leave at the door. Gate code 1234");
  // Only the known tiles count (nothing else sneaks in as an instruction).
  assert.equal(R.composeNote(["Ring twice"], ""), null);
  assert.equal(R.composeNote([], "x".repeat(400)).length, R.NOTE_MAX);
});

test("the receiver form asks one thing at a time, in the form's order", () => {
  const ok = { name: "Ravi Kumar", phoneOk: true, hasPoint: true, house: "", needsHouse: false };
  assert.equal(R.receiverProblem(ok), null);
  assert.match(R.receiverProblem({ ...ok, name: " " }), /Who receives it/);
  assert.match(R.receiverProblem({ ...ok, phoneOk: false }), /10-digit/);
  assert.match(R.receiverProblem({ ...ok, hasPoint: false }), /Where should it go/);
  assert.match(R.receiverProblem({ ...ok, needsHouse: true }), /house, flat or building/);
  assert.equal(R.receiverProblem({ ...ok, needsHouse: true, house: "Plot 14" }), null);
  // A family address needs a family name or the receiver's name, not both.
  assert.match(R.receiverProblem({ ...ok, name: "", family: true, forName: "" }), /Amma & Nanna/);
  assert.equal(R.receiverProblem({ ...ok, name: "", family: true, forName: "Amma & Nanna" }), null);
});

test("replacements: other sizes first, then similar items, each once, only what can be ordered", () => {
  const p = (id, available = 5, orderable = true) => ({ id, available, orderable });
  const picks = R.replacementPicks("butter-100", [p("butter-100", 0), p("butter-500"), p("butter-200", 0)], [p("salted"), p("butter-500"), p("ghee", 3, false), p("garlic")], 6);
  assert.deepEqual(picks.map((x) => x.id), ["butter-500", "salted", "garlic"]);
  assert.equal(R.replacementPicks("a", [], [p("b"), p("c"), p("d")], 2).length, 2);
  assert.deepEqual(R.replacementPicks("a", [], []), []);
});

test("the dish nudge: the first close dish missing one or two items that are not in the cart", () => {
  const dish = (name, ids) => ({ name, need: ids.map((product_id) => ({ product_id })) });
  const dishes = [dish("Biryani", ["a", "b", "c"]), dish("Sambar", ["drumsticks", "curry"]), dish("Rasam", ["tamarind"])];
  assert.equal(R.dishNudge(dishes, []).dish.name, "Sambar");
  // Already added: the next dish that is still one or two away.
  assert.equal(R.dishNudge(dishes, ["drumsticks", "curry"]).dish.name, "Rasam");
  const partly = R.dishNudge(dishes, ["drumsticks"]);
  assert.equal(partly.dish.name, "Sambar");
  assert.deepEqual(partly.need.map((n) => n.product_id), ["curry"]);
  // The biryani needs three until one is in the cart.
  assert.equal(R.dishNudge([dishes[0]], ["a"]).dish.name, "Biryani");
  assert.equal(R.dishNudge([dishes[0]], []), null);
});

test("the footer's pay line and who the order is for", () => {
  assert.equal(R.payLabel("upi", { covers: false, part: 0 }), "UPI");
  assert.equal(R.payLabel("cod", { covers: false, part: 0 }), "Cash");
  assert.equal(R.payLabel("upi", { covers: false, part: 5000 }), "Wallet + UPI");
  assert.equal(R.payLabel(null, { covers: true, part: 9000 }), "Wallet");
  assert.equal(R.payLabel(null, { covers: false, part: 0 }), "Choose");

  assert.deepEqual(R.whoLine(null, null), { forOther: false, text: "Me" });
  assert.deepEqual(R.whoLine({ kind: "mine" }, null), { forOther: false, text: "Me" });
  assert.deepEqual(R.whoLine({ kind: "family", for_name: "Amma & Nanna" }, null), { forOther: true, text: "For Amma & Nanna" });
  assert.deepEqual(R.whoLine({ kind: "family", for_name: " ", recipient_name: "Sita Devi" }, null), { forOther: true, text: "For Sita" });
  assert.deepEqual(R.whoLine({ kind: "someone_else", recipient_name: "Ravi Kumar" }, null), { forOther: true, text: "For Ravi" });
  assert.deepEqual(R.whoLine({ kind: "mine" }, "Ravi Kumar"), { forOther: true, text: "For Ravi" });
  assert.equal(R.sameSpot({ lat: 17.44, lng: 78.38 }, { lat: 17.440001, lng: 78.380001 }), true);
  assert.equal(R.sameSpot({ lat: 17.44, lng: 78.38 }, { lat: 17.45, lng: 78.38 }), false);
  assert.equal(R.sameSpot(null, { lat: 1, lng: 1 }), false);
});

test("the receiver's screens exist in the app at the paths the shared links open", () => {
  // appPathFor maps https://rationmart.in/track/<token> and /where/<token> to these (forothers build).
  assert.ok(fs.existsSync(path.join(appDir, "track", "[token].tsx")));
  assert.ok(fs.existsSync(path.join(appDir, "where", "[token].tsx")));
});

test("checkout screens use the theme, never the old light-only colours", () => {
  const files = ["cart.tsx", "payment.tsx", "order/[id].tsx", "(tabs)/orders.tsx", "track/[token].tsx", "where/[token].tsx"].map((f) => path.join(appDir, f));
  const comps = path.join(appDir, "..", "components");
  for (const dir of ["cart", "checkout", "orders", "forOthers"]) {
    for (const f of fs.readdirSync(path.join(comps, dir))) if (/\.tsx$/.test(f)) files.push(path.join(comps, dir, f));
  }
  // checkout build (0176, point 135): the "runs out while packing" choice is gone; its card says the store calls.
  files.push(path.join(comps, "preferences", "RunsOut.tsx"));
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(src, /import \{[^}]*\bcolors\b[^}]*\} from "@\/constants\/theme"/, `${path.relative(appDir, f)} imports the old colours`);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${path.relative(appDir, f)} has a hex colour`);
  }
});
