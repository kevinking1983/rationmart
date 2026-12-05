import { expect, test } from "@playwright/test";

import { CONSOLE_URL, consoleCard } from "./console-helpers";
import { adminConsole, callFunction, cardTitled, istDay, locationLabel, plant, runTag } from "./journey-helpers";
import { plantPackingOrder, plantRiderWeek, plantStoreLastWeek, plantTransferPlaces, plantTwoDayPlan, resetSwitches } from "./journey-plants";

// journeys build (point 213): the stores' and the reports' flows on the Console (Console 1, and so Console 2,
// which is the same Console), each from what a person does on the screen. Each journey plants its own stores
// and orders with the run's tag (journey-plants.ts), so it runs alone, in any order, and again after a retry.

// What-if and the reminders back to Off after each journey here, passed or failed (the journeys switch them off
// on screen too; this is for one that stopped half way).
test.afterEach(() => {
  plant(resetSwitches());
});

test("stock transfer: the admin sends a sheet, the store confirms one line short, the admin settles the gap", async ({ browser }) => {
  const tag = runTag();
  const at = plant<{ godown: string; store: string; product: string }>(plantTransferPlaces(tag));
  const { context, page } = await adminConsole(browser);

  await page.goto(`${CONSOLE_URL}/stock/transfers`);
  await expect(page.getByRole("heading", { name: "Transfers", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Send a sheet" }).click();
  const sheet = consoleCard(page, "Send a transfer sheet");
  await sheet.getByLabel(/^From/).selectOption({ label: locationLabel(at.godown, "godown") });
  await sheet.getByLabel(/^To/).selectOption({ label: locationLabel(at.store, "dark_store") });
  // The product from the godown's stock: 20 there, 10 go on the trip.
  await sheet.getByLabel("Add a product").fill(at.product);
  await sheet.getByRole("button", { name: new RegExp(`${at.product} · 5 kg · 20 here`) }).click();
  await sheet.getByLabel(`Quantity of ${at.product}`).fill("10");
  await sheet.getByRole("button", { name: "Send sheet (1 product)" }).click();
  await expect(page.getByText(`Sent. The stock is on the way to ${at.store}`)).toBeVisible();

  // The receiving store's count (an admin may confirm too): 8 of the 10 arrived.
  await page.getByLabel(/^Place/).selectOption({ label: at.store });
  const card = cardTitled(page, new RegExp(`${at.godown} → ${at.store}`));
  await expect(card.getByText(/On the way/)).toBeVisible();
  await card.getByLabel(`Received of ${at.product}`).fill("8");
  await expect(card.getByText("2 short")).toBeVisible();
  await card.getByRole("button", { name: "Confirm 1 line" }).click();
  await expect(page.getByText("Confirmed. One line was short: an admin has been told and settles the gap.")).toBeVisible();

  // With gaps: the admin settles the 2 bags with a reason.
  await page.getByRole("tab", { name: /^With gaps/ }).click();
  const gap = cardTitled(page, new RegExp(`${at.godown} → ${at.store}`));
  await expect(gap.getByText("2 short")).toBeVisible();
  await gap.getByLabel("Settle the gap of 2").selectOption({ index: 0 });
  await gap.getByLabel("Reason", { exact: true }).fill("Two bags torn on the way");
  await gap.getByRole("button", { name: "Settle" }).click();
  await expect(page.getByText(`Gap on ${at.product} settled.`)).toBeVisible();
  await page.getByRole("tab", { name: /^All/ }).click();
  const done = cardTitled(page, new RegExp(`${at.godown} → ${at.store}`));
  await expect(done.getByText("Received", { exact: true })).toBeVisible();
  await done.getByRole("button", { name: "Show" }).click();
  await expect(done.getByText(/2 · settled/)).toBeVisible();
  await context.close();
});

test("packing: an item is out of stock, the call is recorded, and the item waits for a recount at Stock checks", async ({ browser }) => {
  const tag = runTag();
  const order = plant<{ store_id: string; order_id: string; order_number: string; out_of_stock: string; kept: string }>(plantPackingOrder(tag));
  const { context, page } = await adminConsole(browser);

  // The order page while it is packed: each item has "Out of stock?".
  await page.goto(`${CONSOLE_URL}/orders/${order.order_id}`);
  await expect(page.getByRole("heading", { name: `Order #${order.order_number}` })).toBeVisible();
  const line = page.getByRole("listitem").filter({ hasText: order.out_of_stock }).filter({ has: page.getByRole("button", { name: "Out of stock?" }) });
  await line.getByRole("button", { name: "Out of stock?" }).click();

  // The packer calls the customer, who does not answer: the item is left out and refunded.
  await expect(page.getByText("The customer said")).toBeVisible();
  await page.getByRole("button", { name: "No answer", exact: true }).click();
  const record = page.getByRole("dialog", { name: "Record the call" });
  await expect(record.getByText(/No answer: leave it out and refund/)).toBeVisible();
  await record.getByRole("button", { name: "Record it" }).click();
  await expect(page.getByText("Recorded. The order is updated; the item is on the recount list.")).toBeVisible();

  // Stock checks, the out-of-stock reports of the store: the item is waiting for a recount.
  await page.goto(`${CONSOLE_URL}/stock/checks?store=${order.store_id}&view=out_of_stock`);
  const recount = cardTitled(page, /^To recount from packing \(\d+\)$/);
  const report = recount.getByRole("listitem").filter({ hasText: order.out_of_stock });
  await expect(report.getByText("Out of stock while packing", { exact: true })).toBeVisible();
  await report.getByRole("button", { name: "Checked" }).click();
  await expect(recount.getByText(order.out_of_stock)).toHaveCount(0);
  await context.close();
});

test("2-day sheets: the pick list, the bag labels and the load sheets of a slot's plan", async ({ browser }) => {
  const tag = runTag();
  const plan = plant<{ store_id: string; slot: string; rider_a: string; rider_b: string; orders: string[]; rice: string; dal: string }>(plantTwoDayPlan(tag));
  const { context, page } = await adminConsole(browser);

  // As the 2-day plan's Print links open them, for the godown and slot of this run.
  const query = new URLSearchParams({ store: plan.store_id, slot: plan.slot, sheet: "pick" }).toString();
  await page.goto(`${CONSOLE_URL}/ops/two-day/print?${query}`);
  await expect(page.getByRole("tab", { name: "Pick list" })).toHaveAttribute("aria-selected", "true");
  const pick = consoleCard(page, "Pick list · 6 items for 3 orders");
  await expect(pick).toBeVisible();
  // Shelf order: the dal (A-01) before the rice (B-02); 3 of each.
  await expect(pick.getByRole("row").nth(1)).toContainText(plan.dal);
  await expect(pick.getByRole("row").nth(1)).toContainText("A-01");
  await expect(pick.getByRole("row").nth(2)).toContainText(plan.rice);

  // Bag labels: one per bag; the first order is 10.5 kg, two bags.
  await page.getByRole("tab", { name: "Bag labels" }).click();
  await expect(page.getByText("4 labels for 3 orders", { exact: false })).toBeVisible();
  const first = page.locator(".label-box").filter({ hasText: `#${plan.orders[0]}` });
  await expect(first).toHaveCount(2);
  await expect(first.first()).toContainText("Route 1");
  await expect(first.first()).toContainText("Bag 1 of 2");
  await expect(first.last()).toContainText("Bag 2 of 2");
  // Only the order number, route, rider, stop and bag: no phone number or address.
  await expect(page.getByText("1 Journey Lane")).toHaveCount(0);

  // Load sheets: one per route, the last stop loaded first.
  await page.getByRole("tab", { name: "Load sheets" }).click();
  const route1 = cardTitled(page, /^Route 1 · /);
  await expect(route1.getByRole("row").nth(1)).toContainText(`#${plan.orders[1]}`);
  await expect(route1.getByRole("row").nth(2)).toContainText(`#${plan.orders[0]}`);
  await expect(cardTitled(page, /^Route 2 · .* · /).getByText(`#${plan.orders[2]}`)).toBeVisible();
  await context.close();
});

test("rider scorecard: this week's deliveries, on time and waiting, and the order picked up without the rider's tap", async ({ browser }) => {
  const tag = runTag();
  const week = plant<{ rider_id: string; rider: string; late_order: string }>(plantRiderWeek(tag));
  const { context, page } = await adminConsole(browser);

  await page.goto(`${CONSOLE_URL}/reports/riders`);
  await expect(page.getByRole("heading", { name: "Rider scorecard" })).toBeVisible();
  const perRider = consoleCard(page, "Per rider");
  await expect(perRider.getByLabel(/^Week/)).toHaveValue(/\d{4}-\d{2}-\d{2}/);
  const row = perRider.getByRole("row").filter({ has: page.getByRole("link", { name: week.rider, exact: true }) });
  await expect(row.getByText("1 of 2")).toBeVisible();
  await expect(row.getByText("6 min on average")).toBeVisible();
  await expect(perRider.getByText(/Picked up without the rider's tap \(\d+\)/)).toBeVisible();
  await expect(perRider.getByRole("link", { name: `#${week.late_order}`, exact: true })).toBeVisible();

  // The rider's name opens their page.
  await row.getByRole("link", { name: week.rider, exact: true }).click();
  await page.waitForURL(new RegExp(`/people/${week.rider_id}`));
  await expect(page.getByRole("heading", { name: week.rider })).toBeVisible();
  await context.close();
});

test("store scorecard: last week's packing time, on-time and fill rate for one store", async ({ browser }) => {
  const tag = runTag();
  const store = plant<{ store_id: string; store: string; code: string }>(plantStoreLastWeek(tag));
  const { context, page } = await adminConsole(browser);

  await page.goto(`${CONSOLE_URL}/reports/scorecard`);
  await expect(page.getByRole("heading", { name: "Store scorecard" })).toBeVisible();
  await page.getByLabel(/^Weeks/).selectOption("4");
  await page.getByLabel(/^Stores/).selectOption({ label: `${store.store} (${store.code})` });
  const card = consoleCard(page, store.store);
  const measure = (label: string) => card.getByRole("listitem").filter({ has: page.getByText(label, { exact: true }) });
  await expect(measure("Packing time")).toContainText("6 min");
  await expect(measure("On-time rate")).toContainText("100 %");
  await expect(measure("Fill rate")).toContainText("100 %");
  await context.close();
});

test("What-if: switched on for admins in AI features, a carry-bag price tried, the result saved, and switched off", async ({ browser }) => {
  plant(resetSwitches());
  const { context, page } = await adminConsole(browser);

  // Admin > AI features: What-if for admins only, while it is tried.
  await page.goto(`${CONSOLE_URL}/ai`);
  const feature = consoleCard(page, "What-if estimates");
  await feature.getByLabel(/^Mode/).selectOption({ label: "Admins only (testing)" });
  await expect(feature.getByLabel(/^Mode/)).toHaveValue("admins_only");

  // Reports > What-if: carry bags at ₹5 an order.
  await page.goto(`${CONSOLE_URL}/reports/what-if`);
  await expect(page.getByRole("heading", { name: "What-if", exact: true })).toBeVisible();
  await expect(page.getByText("What-if is switched off in AI features.")).toHaveCount(0);
  await page.getByRole("tab", { name: "Carry-bag price" }).click();
  await page.getByLabel(/^Carry bags, price an order/).fill("5");
  // The fewest simulated weeks (10, not the 500 it starts at): the test stack's Edge Functions stop a longer run
  // (WORKER_LIMIT), and the journey checks the screens, not the model.
  await page.getByLabel(/^Simulated weeks/).fill("10");
  await page.getByRole("button", { name: "Try it" }).click();

  // The likely results, marked as AI: an estimate, nothing changed for customers.
  const result = cardTitled(page, /Likely results:/);
  await expect(result).toBeVisible({ timeout: 60_000 });
  await expect(result.getByTitle("Suggested by AI").first()).toBeVisible();
  await expect(result.getByText("An estimate from the practice copy. Nothing has changed for real customers.")).toBeVisible();
  await result.getByRole("button", { name: "Save this result" }).click();
  await expect(result.getByRole("button", { name: "Saved" })).toBeDisabled();

  // Back to Off.
  await page.goto(`${CONSOLE_URL}/ai`);
  await consoleCard(page, "What-if estimates").getByLabel(/^Mode/).selectOption({ label: "Off" });
  await expect(consoleCard(page, "What-if estimates").getByLabel(/^Mode/)).toHaveValue("off");
  await context.close();
});

test("notifications: the reminders switched on and off from the Built card's link, and an admin message scheduled and cancelled", async ({ browser }) => {
  const tag = runTag();
  plant(resetSwitches());
  const { context, page } = await adminConsole(browser);

  // The Console's home: "Reminders to customers" is built and switched off.
  await page.goto(`${CONSOLE_URL}/`);
  const line = consoleCard(page, "Built, waiting for you").last().getByRole("region", { name: "Switched off" })
    .getByRole("listitem").filter({ hasText: "Reminders to customers" });
  await line.getByRole("link", { name: /Turn it on/ }).click();
  await page.waitForURL(`${CONSOLE_URL}/notifications`);
  // The page's own tag: Paused (its hint says where it is switched on).
  const paused = page.getByTitle("Switch it on in Rules");
  await expect(paused).toBeVisible();

  // Rules: on, after the question; then off again.
  await page.getByRole("tab", { name: "Rules" }).click();
  await page.getByLabel("Send the reminders (the estimate keeps learning when this is off)").check();
  await page.getByRole("button", { name: "Save rules" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start sending" }).click();
  await expect(paused).toHaveCount(0);
  await page.getByLabel("Send the reminders (the estimate keeps learning when this is off)").uncheck();
  await page.getByRole("button", { name: "Save rules" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Stop sending" }).click();
  await expect(paused).toBeVisible();

  // Admin messages: one for tomorrow at 10:00, under the admin's name, then cancelled.
  const body = `Our stores open an hour early tomorrow, note ${tag.toLowerCase()}.`;
  await page.getByRole("tab", { name: "Admin messages" }).click();
  const draft = consoleCard(page, "New admin message");
  await draft.getByLabel("Message (one short sentence)").fill(body);
  await expect(draft.getByText(/Passes the section 8 check/)).toBeVisible();
  await draft.getByRole("tab", { name: "Later" }).click();
  await draft.getByLabel("Date").fill(istDay(1));
  await draft.getByLabel("Time").fill("10:00");
  await draft.getByRole("button", { name: "Review and send" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Yes, schedule it" }).click();
  await expect(draft.getByText("Scheduled, under your name.")).toBeVisible();

  const sent = consoleCard(page, "Admin messages, sent and scheduled").getByRole("row").filter({ hasText: body });
  await expect(sent.getByText("Scheduled", { exact: true })).toBeVisible();
  await expect(sent.getByText("E2E Admin")).toBeVisible();
  await sent.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel it" }).click();
  await expect(sent.getByText("Cancelled by E2E Admin")).toBeVisible();
  await context.close();
});

test("area waitlist: someone joins from the website's form, the admin finds the area and deletes a sign-up that is not real", async ({ browser }) => {
  const tag = runTag();
  const name = `E2E Waitlist ${tag}`;
  const area = `Journeynagar ${tag}`;
  // The website's "Join the list" (no login): the waitlist-join function, as the form calls it.
  const phone = `98${String(Date.now()).slice(-8)}`;
  const joined = await callFunction("waitlist-join", { name, phone, area, consent: true, from: "web", device: `e2e-${tag.toLowerCase()}-device` });
  expect(joined.status, JSON.stringify(joined.json)).toBe(200);
  expect(joined.json.status).toBe("joined");

  const { context, page } = await adminConsole(browser);
  await page.goto(`${CONSOLE_URL}/waitlist`);
  await expect(page.getByRole("heading", { name: "Area waitlist" })).toBeVisible();
  // By area: found by part of its name.
  const byArea = consoleCard(page, "By area");
  await byArea.getByLabel("Find an area or pincode").fill(tag.toLowerCase());
  await expect(byArea.getByRole("row").filter({ hasText: new RegExp(`Journeynagar ${tag}`, "i") })).toBeVisible();

  // Joined today: deleted as not real, after the question.
  const today = consoleCard(page, "Joined today").getByRole("row").filter({ hasText: name });
  await today.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(new RegExp(`Deleted ${name} \\(${area}\\)\\.`, "i"))).toBeVisible();
  await expect(consoleCard(page, "Joined today").getByRole("row").filter({ hasText: name })).toHaveCount(0);
  await context.close();
});
