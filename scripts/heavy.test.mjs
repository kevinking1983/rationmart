// Heavy items to the door and the Console menu (heavy build): the floor and lift words, the rider's
// line with the order's weight, the address forms' checks (packages/api/src/floors.ts), and the
// Console's left menu: folded groups as "Show N ›", "Show less", the page's group, Console 2's
// groups and what the browser remembers (apps/admin/src/lib/menu.ts).
// Run: node --test scripts/heavy.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

process.removeAllListeners("warning");
const F = await import("../packages/api/src/floors.ts");
const M = await import("../apps/admin/src/lib/menu.ts");

test("floors offered: Ground, 1st ... 30th", () => {
  assert.equal(F.FLOORS.length, 31);
  assert.deepEqual([0, 1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 30].map(F.floorOption), ["Ground", "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "30th"]);
  assert.equal(F.floorName(0), "Ground floor");
  assert.equal(F.floorName(3), "3rd floor");
});

test("the saved address line", () => {
  assert.equal(F.floorLiftLine({ floor: 3, lift: false }), "3rd floor, no lift");
  assert.equal(F.floorLiftLine({ floor: 3, lift: true }), "3rd floor, lift");
  assert.equal(F.floorLiftLine({ floor: 0, lift: null }), "Ground floor");
  // A lift answer on the ground floor is not shown (the server clears it too).
  assert.equal(F.floorLiftLine({ floor: 0, lift: true }), "Ground floor");
  // Saved before the floor was asked: nothing.
  assert.equal(F.floorLiftLine({ floor: null, lift: null }), null);
  assert.equal(F.floorLiftLine({}), null);
  assert.equal(F.floorLiftLine(null), null);
});

test("the order's weight and the rider's line", () => {
  assert.equal(F.weightText(32), "32 kg");
  assert.equal(F.weightText(32.4, true), "about 32 kg");
  assert.equal(F.weightText(6.6), "7 kg");
  assert.equal(F.weightText(0.4), "under 1 kg");
  assert.equal(F.weightText(0, true), null);
  assert.equal(F.weightText(null), null);
  assert.equal(F.riderLoadLine({ floor: 3, lift: false }, { kg: 32, about: false }), "3rd floor, no lift, 32 kg");
  assert.equal(F.riderLoadLine({ floor: 3, lift: true }, { kg: 7, about: false }), "3rd floor, lift, 7 kg");
  assert.equal(F.riderLoadLine({ floor: 0 }, { kg: 7, about: false }), "Ground floor, 7 kg");
  // An address saved before: the weight only.
  assert.equal(F.riderLoadLine({}, { kg: 32, about: true }), "about 32 kg");
  assert.equal(F.riderLoadLine({}, null), null);
});

test("the address forms' checks", () => {
  assert.equal(F.floorFormError(null, null), "Choose the floor (Ground if it is a house).");
  assert.equal(F.floorFormError(31, true), "Choose the floor (Ground if it is a house).");
  assert.equal(F.floorFormError(3, null), "Choose Yes or No for the lift.");
  assert.equal(F.floorFormError(3, false), null);
  assert.equal(F.floorFormError(0, null), null);
  assert.deepEqual(F.floorFields(0, true), { floor: 0, lift: null });
  assert.deepEqual(F.floorFields(5, true), { floor: 5, lift: true });
  assert.deepEqual(F.floorFields(null, true), { floor: null, lift: null });
});

// A long menu like Console 1's (Main 37, Ops 8, Buying 5, Reports 14, Admin 9, Support 4).
const group = (title, n, prefix) => ({ title, items: Array.from({ length: n }, (_, i) => [`/${prefix}/${i}`, `${title} ${i}`]) });
const MAIN = group("Main", 37, "main");
const OPS = group("Ops", 8, "ops");
const BUYING = group("Buying", 5, "buying");
const REPORTS = group("Reports", 14, "reports");
const ADMIN = group("Admin", 9, "admin");
const SUPPORT = group("Support", 4, "support");
const CONSOLE1 = [MAIN, OPS, BUYING, REPORTS, ADMIN, SUPPORT];
const OWNER = { ...group("Owner", 8, "x/owner"), stayOpen: true };
const BOOKS = { ...group("Books", 8, "x/books"), stayOpen: true };
const CONSOLE2 = [MAIN, OPS, BUYING, REPORTS, OWNER, BOOKS, ADMIN, SUPPORT];
const views = (states) => Object.fromEntries(states.map((s) => [s.key, s.view]));

test("the page's group is open; the others fold as Show N ›", () => {
  const s = M.menuState(CONSOLE1, "/reports/1", new Set());
  assert.deepEqual(views(s), { Main: "folded", Ops: "folded", Buying: "folded", Reports: "list", Admin: "folded", Support: "folded" });
  assert.deepEqual(s.map((g) => M.foldLabel(g.view, g.count)), ["Show 37 ›", "Show 8 ›", "Show 5 ›", null, "Show 9 ›", "Show 4 ›"]);
  // A page under a link (an order under Orders) opens that link's group.
  assert.equal(views(M.menuState(CONSOLE1, "/ops/3/detail", new Set())).Ops, "list");
});

test("a tap opens a group until closed; Show less folds it", () => {
  let opened = M.toggleOpened(new Set(), "Buying");
  let s = M.menuState(CONSOLE1, "/reports/1", opened);
  assert.equal(views(s).Buying, "opened");
  assert.equal(M.foldLabel("opened", 5), "Show less");
  // Still open on another page, and after a reload (read back from this browser's storage).
  const kept = M.readOpened(M.writeOpened(opened));
  assert.equal(views(M.menuState(CONSOLE1, "/admin/2", kept)).Buying, "opened");
  // The page's own group has no Show less even when it was opened by a tap.
  assert.equal(views(M.menuState(CONSOLE1, "/buying/0", kept)).Buying, "list");
  opened = M.toggleOpened(kept, "Buying");
  assert.equal(views(M.menuState(CONSOLE1, "/reports/1", opened)).Buying, "folded");
});

test("Console 2's Owner and Books stay open; the rest folds the same way", () => {
  const v = views(M.menuState(CONSOLE2, "/x/owner/3", new Set()));
  assert.deepEqual(v, { Main: "folded", Ops: "folded", Buying: "folded", Reports: "folded", Owner: "list", Books: "list", Admin: "folded", Support: "folded" });
  // Pinned by the shell without the flag (an older Console 2): open too.
  const plain = [MAIN, OPS, { title: "Owner", items: OWNER.items }];
  assert.equal(views(M.menuState(plain, "/main/0", new Set(), [plain[2]])).Owner, "list");
});

test("short menus never fold", () => {
  const staff = [group("Orders", 10, "o"), group("Stock", 10, "s")];
  assert.ok(!M.menuFolds(staff));
  assert.deepEqual(views(M.menuState(staff, "/o/1", new Set())), { Orders: "list", Stock: "list" });
});

test("what the browser remembers is only titles, and bad storage reads as none", () => {
  assert.deepEqual([...M.readOpened('["Ops","Buying"]')].sort(), ["Buying", "Ops"]);
  assert.equal(M.writeOpened(new Set(["Ops", "Buying"])), '["Buying","Ops"]');
  assert.equal(M.readOpened("not json").size, 0);
  assert.equal(M.readOpened('{"a":1}').size, 0);
  assert.equal(M.readOpened('[1, null, "Ops"]').size, 1);
  assert.equal(M.readOpened(null).size, 0);
});
