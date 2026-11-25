// The key journeys of the two Expo apps, run against the open-source stack in CI (the e2e job):
// the customer app's browse, cart and checkout, and the delivery app's take an order, Arrived and
// Delivered with the door checks (radius and delivery code, 0073).
//
// These drive the same shared API calls the apps' screens make (packages/api: createStoresApi,
// createCatalogApi, createOrdersApi, createRiderApi, createDoorApi, createTrackingApi), signed in
// with a phone code like the apps, through the real Auth, PostgREST, database and Edge Functions.
// They do not draw the apps' screens: running the native apps needs an Android emulator, and their
// web build cannot show the native maps and payment sheet (see docs/production/go-live.md, "Tests").
//
// Run (after npm run oss:start): node --experimental-transform-types --test tests/apps/journeys.test.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createClient } from "@supabase/supabase-js";

// packages/api and packages/shared are TypeScript imported without extensions, files and folders
// alike (as the apps' bundlers resolve them). Run with --experimental-transform-types (orders.ts has
// constructor parameter properties, which plain type stripping does not take).
register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (!s.startsWith(".") || /\\.[cm]?[jt]s$/.test(s)) throw e; try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } }`,
    ),
);
process.removeAllListeners("warning");
const { createStoresApi } = await import("../../packages/api/src/stores.ts");
const { createCatalogApi } = await import("../../packages/api/src/catalog.ts");
const { createAddressesApi } = await import("../../packages/api/src/addresses.ts");
const { createOrdersApi } = await import("../../packages/api/src/orders.ts");
const { createRiderApi } = await import("../../packages/api/src/rider.ts");
const { createDoorApi } = await import("../../packages/api/src/door.ts");
const { createTrackingApi } = await import("../../packages/api/src/tracking.ts");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = path.join(root, ".oss.env");
if (!fs.existsSync(envFile)) throw new Error(".oss.env missing: run npm run oss:start first");
const env = Object.fromEntries(
  fs.readFileSync(envFile, "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);

const CUSTOMER = "919999900001";
const RIDER = "919999900005";
const CODE = "123456"; // supabase/config.toml, [auth.sms.test_otp]
// MG Road, Bengaluru: inside RATION Central's radius (supabase/seed.sql), as the website's tests use.
const PIN = { lat: 12.975, lng: 77.6 };

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const service = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, options);

/** Signed in with the phone code, as the apps do. */
const signIn = async (phone) => {
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, options);
  const sent = await client.auth.signInWithOtp({ phone });
  assert.equal(sent.error, null, `code for ${phone}: ${sent.error?.message}`);
  const { data, error } = await client.auth.verifyOtp({ phone, token: CODE, type: "sms" });
  assert.equal(error, null, `login ${phone}: ${error?.message}`);
  return { client, userId: data.user.id };
};

/** A delivery partner account: made with the service key, as an admin adds a rider in People. */
const ensureRider = async (phone) => {
  const find = async () => (await service.from("profiles").select("id").eq("phone", phone).maybeSingle()).data;
  let profile = await find();
  if (!profile) {
    const { error } = await service.auth.admin.createUser({ phone, phone_confirm: true });
    assert.equal(error, null, `rider account: ${error?.message}`);
    for (let i = 0; i < 30 && !(profile = await find()); i++) await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(profile, "rider profile");
  const { error } = await service.from("profiles").update({ role: "rider", full_name: "Journey Rider" }).eq("id", profile.id);
  assert.equal(error, null, `rider role: ${error?.message}`);
};

let order; // { id, order_number }
let customer;

test("customer app: browse the nearest store, fill a cart and place a cash order", async () => {
  customer = await signIn(CUSTOMER);
  const stores = createStoresApi(customer.client);
  const catalog = createCatalogApi(customer.client);

  const store = await stores.findServing(PIN.lat, PIN.lng);
  assert.ok(store, "a store serves the pin");
  assert.equal(store.name, "RATION Central");

  const categories = await catalog.categories(store.id);
  assert.ok(categories.length > 0, "categories to browse");
  const [dal] = (await catalog.search(store.id, "Toor Dal")).filter((p) => p.name.startsWith("Toor Dal") && p.orderable && p.available > 0);
  assert.ok(dal, "Toor Dal can be ordered");
  const [milk] = (await catalog.search(store.id, "Toned Milk")).filter((p) => p.name.startsWith("Toned Milk") && p.orderable && p.available > 0);
  assert.ok(milk, "Toned Milk can be ordered");
  // A category page and "Similar items" fetch the products with the store's stock (store_stock): an
  // old filter name there once stopped every category page (PGRST108, 25 Nov 2026).
  const page = await catalog.browse(store.id, [dal.category_id], {}, 0, 40);
  assert.ok(page.products.some((p) => p.id === dal.id), "the category page lists Toor Dal");
  assert.ok(page.products.every((p) => typeof p.available === "number"), "with the store's stock");
  await catalog.similar(store.id, dal.id);

  const address = await createAddressesApi(customer.client).create(customer.userId, {
    label: "other", recipient_name: "Journey Test", recipient_phone: null, line1: "7, Journey Apartments", line2: "MG Road", landmark: null,
    city: "Bengaluru", state: "Karnataka", pincode: "560001", lat: PIN.lat, lng: PIN.lng, is_default: false,
  });

  const placed = await createOrdersApi(customer.client).place(
    { store_id: store.id, address_id: address.id, items: [{ product_id: dal.id, quantity: 7 }, { product_id: milk.id, quantity: 2 }], payment_method: "cod", tip: 0, section: "ten_min" },
    crypto.randomUUID(),
  );
  assert.equal(placed.checkout, null, "cash orders open no payment sheet");
  assert.equal(placed.status, "placed");
  // Over ₹1,000 in cash, so the door rules ask for the delivery code (door_rules.code_cash_above).
  assert.ok(placed.total > 100000, `total ${placed.total} paise is over ₹1,000`);
  order = { id: placed.order_id, order_number: placed.order_number };

  const mine = await createOrdersApi(customer.client).get(order.id);
  assert.equal(mine?.status, "placed");
  assert.equal(mine?.order_items.length, 2);
});

// The API passes the database's refusal on as it came (an object with a message, like "TOO_FAR:696"),
// so the refusal is matched on its message, not on the object's text.
const refused = (pattern) => (error) => {
  assert.match(String(error?.message ?? error), pattern);
  return true;
};

test("delivery app: take the order, pick it up, Arrived at the pin, Delivered with the customer's code", async () => {
  assert.ok(order, "the customer's order from the first journey");
  await ensureRider(RIDER);
  const rider = await signIn(RIDER);
  const riderApi = createRiderApi(rider.client);
  const door = createDoorApi(rider.client);
  const tracking = createTrackingApi(rider.client);

  // The store packs the order (the Console's board, tested in tests/e2e/console.spec.ts).
  for (const status of ["accepted", "packing", "ready"]) {
    const { error } = await service.rpc("advance_order", { p_order_id: order.id, p_status: status, p_actor: null, p_note: "journey test" });
    assert.equal(error, null, `store moves the order to ${status}: ${error?.message}`);
  }
  // The store checks the items before the order can leave (0088; the Console's Check items card is tested
  // in tests/e2e/console.spec.ts): every line counted in full, cold lines in the insulated bag.
  const { data: lines, error: linesError } = await service.from("order_items").select("id, quantity").eq("order_id", order.id).gt("quantity", 0);
  assert.equal(linesError, null, linesError?.message);
  const { error: checkError } = await service.from("order_item_checks")
    .upsert(lines.map((l) => ({ order_item_id: l.id, order_id: order.id, checked: l.quantity, cold_bag: true })));
  assert.equal(checkError, null, `the store checks the items: ${checkError?.message}`);

  // Online at the store; the order is in the pool unless the store's automatic assignment (a fixed
  // rule in Settings) already gave it to this rider.
  const { data: store } = await service.from("orders").select("stores(lat, lng)").eq("id", order.id).single();
  await riderApi.setOnline(true, { lat: store.stores.lat, lng: store.stores.lng });
  const { data: now } = await service.from("orders").select("rider_id").eq("id", order.id).single();
  if (now.rider_id === null) {
    const pool = await riderApi.pool();
    assert.ok(pool.some((o) => o.id === order.id), "the ready order is in the pool");
    await riderApi.claim(order.id);
  } else {
    assert.equal(now.rider_id, rider.userId, "assigned automatically to this rider, not another");
  }
  assert.ok((await riderApi.myActive()).some((o) => o.id === order.id), "the order is on the rider's deliveries");

  await riderApi.advance(order.id, "picked_up");
  await riderApi.advance(order.id, "out_for_delivery");

  // Arrived works only near the customer's pin: first from the store (too far), then at the pin.
  await tracking.publishPosition(store.stores.lat, store.stores.lng);
  await assert.rejects(door.rider.arrived(order.id), refused(/TOO_FAR/));
  await tracking.publishPosition(PIN.lat, PIN.lng);
  const state = await door.rider.arrived(order.id);
  assert.ok(state, "door state after Arrived");

  // Delivered needs the customer's 4-digit code: a wrong one is refused, the right one delivers.
  const code = await createDoorApi(customer.client).customer.code(order.id);
  assert.ok(code?.code, "the customer sees a delivery code");
  assert.equal(code.required, true, "a cash order over ₹1,000 needs the code");
  assert.match(code.code, /^\d{4}$/);
  const wrong = code.code === "0000" ? "1111" : "0000";
  await assert.rejects(riderApi.completeDelivery(order.id, "cash", undefined, { code: wrong }), refused(/WRONG_CODE/));
  const done = await riderApi.completeDelivery(order.id, "cash", undefined, { code: code.code });
  assert.equal(done.delivered, true);

  const delivered = await createOrdersApi(customer.client).get(order.id);
  assert.equal(delivered?.status, "delivered");
  await riderApi.setOnline(false);
});
