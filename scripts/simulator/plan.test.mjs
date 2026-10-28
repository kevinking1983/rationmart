// node --test scripts/simulator/plan.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildPlan, seededRandom } from "./plan.mjs";

const NOW = Date.parse("2026-10-28T12:30:00Z"); // 18:00 in India
const store = (kind, extra = {}) => ({ kind, lat: 17.385, lng: 78.4867, promised_minutes: 15, order_mode: "review", confirm_minutes: 60, slot_lead_days: 1, ...extra });
const address = { lat: 17.40, lng: 78.50 };
const config = (extra = {}) => ({
  created_by: "admin",
  payment_method: "upi",
  items: [{ product_id: "dal", quantity: 3 }, { product_id: "milk", quantity: 2 }],
  delivery: { by: "ration", rider_id: "rider" },
  speed: { mode: "adjustable", factor: 10 },
  ending: "delivered",
  hiccups: true,
  ...extra,
});
const windows = [{ start_time: "09:00:00", end_time: "13:00:00" }, { start_time: "17:00:00", end_time: "21:00:00" }];
const plan = (kind, cfg = {}, seed = 1, storeExtra = {}) =>
  buildPlan({ config: config(cfg), store: store(kind, storeExtra), address, windows, now: NOW, rng: seededRandom(seed) });
const statuses = (p) => p.steps.filter((s) => s.action === "advance").map((s) => s.args.status);
const t = (iso) => Date.parse(iso);

const checkTimes = (p) => {
  p.steps.forEach((s, i) => {
    assert.equal(s.index, i);
    if (i) assert.ok(t(s.play_at) >= t(p.steps[i - 1].play_at), "played in order");
  });
  const real = p.steps.filter((s) => s.action !== "position");
  for (const s of real) assert.ok(t(s.at) <= t(s.play_at) + 1, `${s.action} recorded after it plays`);
  real.forEach((s, i) => i && assert.ok(t(s.at) >= t(real[i - 1].at), `${s.action} recorded before the step before it`));
  assert.equal(p.steps[p.steps.length - 1].action, "finish");
};

for (const kind of ["dark_store", "godown", "retailer"]) {
  for (const mode of ["instant", "adjustable", "realistic"]) {
    for (const payment of ["upi", "cod"]) {
      test(`${kind} ${mode} ${payment}: times hold for many runs`, () => {
        for (let seed = 1; seed <= 40; seed++) checkTimes(plan(kind, { speed: { mode, factor: 15 }, payment_method: payment }, seed));
      });
    }
  }
}

test("instant plays everything now", () => {
  for (const kind of ["dark_store", "godown", "retailer"]) {
    const p = plan(kind, { speed: { mode: "instant" } });
    assert.ok(p.steps.every((s) => t(s.play_at) === NOW));
    assert.ok(p.steps.filter((s) => s.action !== "position").every((s) => t(s.at) <= NOW));
  }
});

test("realistic 10-minute orders play at their recorded pace and look like 10-minute orders", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const p = plan("dark_store", { speed: { mode: "realistic" } }, seed);
    const real = p.steps.filter((s) => s.action !== "position");
    for (let i = 1; i < real.length; i++) {
      assert.equal(t(real[i].play_at) - t(real[i - 1].play_at), t(real[i].at) - t(real[i - 1].at));
    }
    const mins = (t(real.at(-1).at) - t(real[0].at)) / 60000;
    assert.ok(mins > 6 && mins < 45, `10-minute order took ${mins} min`);
    assert.deepEqual(statuses(p), ["accepted", "packing", "ready", "picked_up", "out_for_delivery"]);
  }
});

test("realistic is only for 10-minute orders", () => {
  const p = plan("retailer", { speed: { mode: "realistic" } });
  assert.equal(p.summary.speed.mode, "adjustable");
});

test("2-day orders: placed days before, delivered inside the slot, all in the past", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const p = plan("godown", {}, seed);
    const create = p.steps.find((s) => s.action === "create");
    const deliver = p.steps.find((s) => s.action === "deliver");
    assert.equal(create.args.slot_start, p.slot.start);
    assert.ok(t(deliver.at) >= t(p.slot.start) && t(deliver.at) <= t(p.slot.end), "delivered outside the slot");
    assert.ok(t(deliver.at) <= NOW);
    assert.ok(t(p.slot.start) - t(create.at) > 12 * 3600_000, "placed too close to the slot");
    assert.ok(t(p.steps.find((s) => s.args.status === "out_for_delivery").at) >= t(p.slot.start));
  }
});

test("B2B: shop changes and customer answers happen, and endings are honoured", () => {
  let proposals = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const p = plan("retailer", {}, seed);
    if (p.steps.some((s) => s.action === "propose")) {
      proposals++;
      assert.ok(p.steps.some((s) => s.action === "respond" && s.args.accept === true));
    } else {
      assert.ok(p.steps.some((s) => s.action === "confirm"));
    }
    assert.ok(p.steps.some((s) => s.action === "deliver"));
  }
  assert.ok(proposals > 10 && proposals < 50, `proposals in ${proposals} of 60 runs`);
  const rejected = plan("retailer", { ending: "rejected_by_customer" });
  assert.ok(rejected.steps.some((s) => s.action === "respond" && s.args.accept === false));
  assert.ok(!rejected.steps.some((s) => s.action === "deliver"));
  const declined = plan("retailer", { ending: "cancelled_by_store" });
  assert.ok(declined.steps.some((s) => s.action === "cancel"));
  assert.ok(!declined.steps.some((s) => s.action === "advance"));
  const auto = plan("retailer", { payment_method: "cod" }, 3, { order_mode: "auto" });
  assert.ok(!auto.steps.some((s) => s.action === "confirm" || s.action === "propose"));
});

test("store cancellations stop before the rider", () => {
  for (const kind of ["dark_store", "godown"]) {
    const p = plan(kind, { ending: "cancelled_by_store" });
    assert.ok(p.steps.some((s) => s.action === "cancel" && s.args.reason));
    assert.ok(!p.steps.some((s) => s.action === "assign" || s.action === "deliver" || s.action === "position"));
  }
});

test("no two runs look the same", () => {
  const sig = (p) => p.steps.filter((s) => s.action !== "position").map((s) => t(s.at) - t(p.steps[0].at)).join(",");
  const seen = new Set(Array.from({ length: 20 }, (_, i) => sig(plan("dark_store", {}, i + 1))));
  assert.equal(seen.size, 20);
});

test("the drive ends at the door and moves along the way", () => {
  const p = plan("dark_store", { speed: { mode: "adjustable", factor: 5 } }, 7);
  const ofd = p.steps.findIndex((s) => s.args.status === "out_for_delivery");
  const positions = p.steps.slice(ofd).filter((s) => s.action === "position");
  assert.ok(positions.length >= 6);
  assert.deepEqual({ lat: positions.at(-1).args.lat, lng: positions.at(-1).args.lng }, address);
  assert.ok(new Set(positions.map((s) => s.args.lat.toFixed(5))).size > 3, "rider did not move");
});
