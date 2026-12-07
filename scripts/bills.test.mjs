// The bill's rows (packages/api/src/bill.ts), shared by the app, the website and the Console: the
// server's numbers (order_bill, 0077) turned into rows, nothing worked out again. The numbers
// themselves are checked in supabase/tests/bills.sql.
// Run: node --test scripts/bills.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      // A relative import without an extension is a .ts file, or a folder's index.ts (@ration/shared's theme).
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const B = await import("../packages/api/src/bill.ts");

const item = (name, extra) => ({
  id: name, name, unit_label: "1 kg", ordered: 1, quantity: 1, unit_price: 10000, mrp: 11000, amount: 10000, state: "ok",
  replaces: null, replaced_by: null, packed_amount: null, packed_unit: null, gst_rate: 0, hsn_code: "1006", taxable_value: 10000, tax: 0, ...extra,
});

// Order A of supabase/tests/bills.sql, as order_bill answers it.
const bill = {
  order_id: "a", order_number: "RT26482910100009", status: "delivered", channel: "ten_min",
  placed_at: "2026-11-15T13:35:00Z", placed_at_ist: "15 Nov 2026, 7:05 PM", delivered_at: "2026-11-15T13:50:00Z", delivered_at_ist: "15 Nov 2026, 7:20 PM",
  bill_date: "2026-11-15", store: { name: "Bills Store", code: "BIL1", kind: "dark_store" }, deliver_to: "7 Bill Lane, Arrah, 802301", buyer: null,
  seller: { kind: "ration", legal_name: "Z Rainbow Pride Private Limited", gstin: null, fssai: "12345678901234", address: null },
  items: [
    item("Bill Dal", { ordered: 3, quantity: 2, unit_price: 12000, amount: 24000, state: "reduced", gst_rate: 5, taxable_value: 22857, tax: 1143 }),
    item("Bill Greens", { unit_label: "1 bunch", quantity: 2, ordered: 2, unit_price: 3000, amount: 6000, gst_rate: null, hsn_code: null }),
    item("Bill Rice", { quantity: 2, ordered: 2, amount: 20000, packed_amount: 1000, packed_unit: "g" }),
    item("Bill Soap", { unit_label: "100 g", quantity: 0, unit_price: 5900, amount: 0, state: "replaced", replaced_by: "Bill Soap Mini", gst_rate: 18 }),
    item("Bill Soap Mini", { unit_label: "75 g", unit_price: 5000, amount: 5000, state: "substitute", replaces: "Bill Soap", gst_rate: 18, taxable_value: 4237, tax: 763 }),
  ],
  item_total: 55000, mrp_savings: 3000,
  fees: [{ kind: "delivery", amount: 2500, gst_rate: 18, taxable_value: 2119, tax: 381 }, { kind: "handling", amount: 500, gst_rate: 18, taxable_value: 424, tax: 76 }],
  discount: 5000, coupon_code: "BILLFIFTY", free_delivery: false, tip: 2000, total: 55000,
  payments: [{ provider: "cashfree", method: "upi", amount: 67900, state: "paid", collected_via: null, at: "2026-11-15T13:36:00Z" }],
  paid: 67900, to_pay: 0,
  after: [
    { kind: "refund", label: "Refund: Bill Dal was out of stock", amount: 12000, to: "original", method: "upi", state: "on_the_way", counts: true, sign: -1, at: "x" },
    { kind: "refund", label: "Refund: Bill Soap was replaced with a cheaper item", amount: 900, to: "original", method: "upi", state: "done", counts: true, sign: -1, at: "2026-11-20T20:00:00Z" },
    { kind: "refund", label: "Refund: help request #BILL-T1", amount: 3000, to: "wallet", method: null, state: "done", counts: true, sign: -1, at: "x" },
    { kind: "coupon", label: "Refund coupon RF12345678: help request #BILL-T1", amount: 1000, to: "coupon", method: null, state: "done", counts: false, sign: -1, at: "x" },
  ],
  refunded: 15900, charged: 0, net_paid: 52000,
  gst: {
    inter_state: false,
    groups: [
      { rate: 0, value: 20000, taxable_value: 20000, tax: 0, cgst: 0, sgst: 0, igst: 0, items_taxable_value: 20000, items_tax: 0, fees_taxable_value: 0, fees_tax: 0 },
      { rate: 5, value: 24000, taxable_value: 22857, tax: 1143, cgst: 571, sgst: 572, igst: 0, items_taxable_value: 22857, items_tax: 1143, fees_taxable_value: 0, fees_tax: 0 },
      { rate: 18, value: 8000, taxable_value: 6780, tax: 1220, cgst: 609, sgst: 611, igst: 0, items_taxable_value: 4237, items_tax: 763, fees_taxable_value: 2543, fees_tax: 457 },
    ],
    total_tax: 2363, not_set: { value: 6000, lines: 1 }, before_discount: true,
  },
  changed_after_placing: false,
};

const txt = (r) => `${r.label} | ${r.value}${r.sub ? ` | ${r.sub}` : ""}`;

test("the server's numbers add up", () => {
  assert.equal(B.billAddsUp(bill), true);
  assert.equal(B.billAddsUp({ ...bill, net_paid: 55000 }), false, "net paid must follow paid, charges and refunds");
  assert.equal(B.billAddsUp({ ...bill, tip: 0 }), false, "the parts must add up to the total");
});

test("items: name with size, ordered vs what came, replacements, loose weight", () => {
  const v = B.billView(bill);
  assert.deepEqual(v.items.map(txt), [
    "Bill Dal (1 kg) | ₹240 | Ordered 3, only 2 found · 2 × ₹120",
    "Bill Greens (1 bunch) | ₹60 | 2 × ₹30",
    "Bill Rice (1 kg) | ₹200 | 2 × ₹100 · 1 kg packed",
    "Bill Soap (100 g) | ₹0 | Ordered 1 · not available, replaced with Bill Soap Mini",
    "Bill Soap Mini (75 g) | ₹50 | 1 × ₹50 · instead of Bill Soap",
  ]);
  assert.equal(v.items[3].struck, true);
  assert.equal(B.itemName({ name: "Onion 1 kg", unit_label: "1 kg" }), "Onion 1 kg", "a size already in the name is not repeated");
  assert.equal(B.billItemRow(item("X", { quantity: 0, state: "removed", amount: 0 })).sub, "Ordered 1 · not available, not charged");
  assert.equal(B.billItemRow({ ...item("Items on the shop's bill"), unit_label: null, quantity: null, unit_price: null, state: "unitemised", amount: 45000 }).label, "Items on the shop's bill");
});

test("packed weights read as people say them", () => {
  assert.equal(B.packedText(250, "g"), "250 g");
  assert.equal(B.packedText(1000, "g"), "1 kg");
  assert.equal(B.packedText(1500, "g"), "1.5 kg");
  assert.equal(B.packedText(2000, "ml"), "2 L");
  assert.equal(B.packedText(1, "bunch"), "1 bunch");
  assert.equal(B.packedText(6, "piece"), "6 pieces");
});

test("fees, coupon, tip and total", () => {
  const v = B.billView(bill);
  assert.deepEqual(v.charges.map(txt), [
    "Item total | ₹550",
    "Delivery fee | ₹25",
    "Handling fee | ₹5",
    "Discount (coupon BILLFIFTY) | -₹50",
    "Tip for your rider | ₹20 | Goes to the rider in full, no GST",
  ]);
  assert.equal(txt(v.total), "Total | ₹550");
  assert.equal(v.savings, "You saved ₹30 on MRP");
  // A free-delivery coupon: delivery shows as free.
  const free = B.billView({ ...bill, fees: bill.fees.filter((f) => f.kind !== "delivery"), free_delivery: true, coupon_code: "FREEDEL", discount: 0 });
  assert.equal(txt(free.charges[1]), "Delivery fee | Free | Coupon FREEDEL");
});

test("how it was paid, refunds and credits, net paid", () => {
  const v = B.billView(bill);
  assert.deepEqual(v.payments.map(txt), ["Paid by UPI | ₹679"]);
  assert.deepEqual(B.billView(bill, { staff: true }).payments.map(txt), ["Paid by UPI | ₹679 | Cashfree"], "the Console names the gateway");
  assert.deepEqual(v.after.map(txt), [
    "Refund: Bill Dal was out of stock | -₹120 | To your UPI · on its way, usually 5 to 7 working days",
    // Confirmed at 1:30 am India time on the 21st: the day is India's, not UTC's.
    "Refund: Bill Soap was replaced with a cheaper item | -₹9 | To your UPI · done on 21 Nov 2026",
    "Refund: help request #BILL-T1 | -₹30 | To your RationMart wallet",
    "Refund coupon RF12345678: help request #BILL-T1 | -₹10 | Use it on a later order (not taken off net paid)",
  ]);
  assert.equal(v.after[3].tone, "muted");
  assert.equal(txt(v.net), "Net paid | ₹520");
  // Cash on delivery, before and after; wallet + UPI.
  const cod = (state, via) => B.billView({ ...bill, after: [], payments: [{ provider: "cod", method: "cod", amount: 13000, state, collected_via: via, at: "x" }] });
  assert.deepEqual(cod("to_pay", null).payments.map(txt), ["To pay at the door (cash or UPI) | ₹130"]);
  assert.deepEqual(cod("paid", "cash").payments.map(txt), ["Paid at the door by cash | ₹130"]);
  assert.equal(cod("paid", "upi").net, null, "no refunds: no net paid line");
  const split = B.billView({ ...bill, payments: [
    { provider: "wallet", method: "ration_wallet", amount: 5000, state: "paid", collected_via: null, at: "x" },
    { provider: "razorpay", method: "upi", amount: 10000, state: "paid", collected_via: null, at: "x" }] });
  assert.deepEqual(split.payments.map(txt), ["Paid by RationMart wallet | ₹50", "Paid by UPI | ₹100"]);
  // A failed delivery's charge kept from the refund is shown, not counted again.
  const kept = B.billView({ ...bill, after: [{ kind: "charge", label: "Failed delivery charge, kept from the refund", amount: 4500, to: null, method: null, state: "done", counts: false, sign: 1, at: "x" }] });
  assert.equal(txt(kept.after[0]), "Failed delivery charge, kept from the refund | +₹45 | Already taken from the refund");
});

test("a refund that went back two ways is one line, only when it really splits (0093)", () => {
  const line = (extra) => ({ kind: "refund", label: "Refund: Order cancelled", amount: 30000, to: "original", method: "upi", state: "on_the_way", counts: true, sign: -1, at: "x", ...extra });
  const v = B.billView({ ...bill, after: [line({ wallet_part: 10000 }), line({ wallet_part: 10000, state: "done", at: "2026-11-20T20:00:00Z", method: "card" }), line({ wallet_part: 0 }), line({})] });
  assert.deepEqual(v.after.map(txt), [
    "Refund: Order cancelled | -₹300 | ₹200 back to your UPI · ₹100 back to your wallet (it came from your wallet) · UPI part on its way, usually 5 to 7 working days",
    "Refund: Order cancelled | -₹300 | ₹200 back to your card · ₹100 back to your wallet (it came from your wallet) · card part done on 21 Nov 2026",
    "Refund: Order cancelled | -₹300 | To your UPI · on its way, usually 5 to 7 working days",
    "Refund: Order cancelled | -₹300 | To your UPI · on its way, usually 5 to 7 working days",
  ]);
  assert.equal(B.refundSplitText(20000, "netbanking", 10050), "₹200 back to your bank account · ₹100.50 back to your wallet (it came from your wallet)");
  assert.equal(B.refundSplitText(0, "upi", 5000), "₹50 back to your wallet (it came from your wallet)", "nothing back to UPI: no ₹0 part");
});

// recall build (0195, point 216): "in minutes" only for a refund sent at the instant speed; Off (no speed) as before.
test("a small refund sent at the instant speed says minutes; standard and Off say 5 to 7 working days", () => {
  const line = (extra) => ({ kind: "refund", label: "Refund: help request #BILL-T2", amount: 30000, to: "original", method: "upi", state: "on_the_way", counts: true, sign: -1, at: "x", ...extra });
  const v = B.billView({ ...bill, after: [line({ speed: "instant" }), line({ speed: "standard" }), line({ speed: null }), line({}), line({ speed: "instant", state: "done", at: "2026-11-20T20:00:00Z" })] });
  assert.deepEqual(v.after.map(txt), [
    "Refund: help request #BILL-T2 | -₹300 | To your UPI · on its way, should reach you in minutes",
    "Refund: help request #BILL-T2 | -₹300 | To your UPI · on its way, usually 5 to 7 working days",
    "Refund: help request #BILL-T2 | -₹300 | To your UPI · on its way, usually 5 to 7 working days",
    "Refund: help request #BILL-T2 | -₹300 | To your UPI · on its way, usually 5 to 7 working days",
    "Refund: help request #BILL-T2 | -₹300 | To your UPI · done on 21 Nov 2026",
  ]);
});

test("GST by rate, CGST + SGST, IGST, rate not set", () => {
  const v = B.billView(bill);
  assert.deepEqual(v.gst.map(txt), [
    "No GST (0%) on ₹200 | ₹0",
    "GST 5% on ₹228.57 | ₹11.43 | CGST ₹5.71 + SGST ₹5.72",
    "GST 18% on ₹67.80 | ₹12.20 | CGST ₹6.09 + SGST ₹6.11",
    "GST rate not set on ₹60 | – | The GST for these items is being set up",
    "Total GST | ₹23.63",
  ]);
  assert.equal(v.gstNote, "Prices and fees include GST. GST is shown on prices before the discount.");
  const igst = B.gstGroupRow({ rate: 5, value: 12000, taxable_value: 11429, tax: 571, cgst: 0, sgst: 0, igst: 571 });
  assert.equal(txt(igst), "GST 5% on ₹114.29 | ₹5.71 | IGST ₹5.71");
});

test("header and seller: no empty GSTIN line, the buyer business, a shop as seller", () => {
  const v = B.billView(bill);
  assert.deepEqual(v.header, ["Order #RT26482910100009", "Placed 15 Nov 2026, 7:05 PM", "Delivered 15 Nov 2026, 7:20 PM", "From Bills Store", "To 7 Bill Lane, Arrah, 802301"]);
  assert.deepEqual(v.seller, ["Z Rainbow Pride Private Limited", "Brand: RationMart™", "FSSAI licence 12345678901234"]);
  const b2b = B.billView({ ...bill, buyer: { business_name: "Bill Traders", gstin: "29AAACB1234C1Z5" },
    seller: { kind: "shop", legal_name: "Smoke Wholesale", gstin: "36AAACS1234C1Z5", fssai: null, address: "Shop 4, Market Road" } });
  assert.equal(b2b.header.at(-1), "Bill to Bill Traders · GSTIN 29AAACB1234C1Z5");
  assert.deepEqual(b2b.seller, ["Sold by Smoke Wholesale", "GSTIN 36AAACS1234C1Z5", "Shop 4, Market Road", "Sold through RationMart™"]);
  // Once the trademark is registered (Console > Company), the bill says ®.
  assert.ok(B.billView(bill, { company: { brand: "RationMart", trademark: "registered" } }).seller.includes("Brand: RationMart®"));
});
