import { expect, test } from "@playwright/test";

import { CONSOLE_URL, consoleCard, ensurePerson } from "./console-helpers";
import { CASH_RIDER_PHONE, adminConsole, appSignIn, cardTitled, locationLabel, plant, runTag } from "./journey-helpers";
import { plantFailedRefund, plantRiderCash } from "./journey-plants";

// journeys build (point 213): the money flows as an admin works them on the Console (Console 1, and so
// Console 2, which is the same Console). Each journey plants its own data with the run's tag
// (journey-plants.ts), so it runs alone, in any order, and again after a retry.

test("a failed refund: Needs you today leads to Failed refunds, and the admin records it paid by transfer", async ({ browser }) => {
  const tag = runTag();
  // A prepaid order whose ₹50 refund the gateway gave up on after six tries.
  const refund = plant<{ order_id: string; order_number: string }>(plantFailedRefund(tag));
  const { context, page } = await adminConsole(browser);

  // The morning page: "Needs you today" has the failed refund under Money, with a way straight to the list.
  await page.goto(`${CONSOLE_URL}/morning`);
  await expect(page.getByRole("heading", { name: "Good morning" })).toBeVisible();
  const needs = consoleCard(page, "Needs you today");
  const money = needs.getByRole("region", { name: "Money" });
  await expect(money.getByText(/\d+ refunds? failed: the gateway could not pay (it|them) back/)).toBeVisible();
  await money.getByRole("link", { name: "Open Failed refunds" }).click();

  // Support > Failed refunds: the order is waiting for a person.
  await page.waitForURL(/\/support\/refunds/);
  await expect(page.getByRole("heading", { name: "Failed refunds" })).toBeVisible();
  const row = cardTitled(page, /^Waiting for you \(\d+\)$/).getByRole("row").filter({ has: page.getByRole("link", { name: `#${refund.order_number}`, exact: true }) });
  await expect(row).toBeVisible();
  await expect(row.getByText("₹50")).toBeVisible();

  // Paid by bank transfer: the reference, then an optional note.
  await row.getByRole("button", { name: "Paid by transfer" }).click();
  const ask = page.getByRole("dialog");
  await expect(ask.getByText("₹50 paid by bank or UPI transfer?")).toBeVisible();
  await ask.getByLabel("Transfer reference (UTR or UPI reference)").fill(`UTR ${tag}`);
  await ask.getByRole("button", { name: "OK" }).click();
  await expect(ask.getByText("Anything to note?")).toBeVisible();
  await ask.getByRole("textbox").fill("Sent to the customer's UPI");
  await ask.getByRole("button", { name: "OK" }).click();
  await expect(page.getByText("Recorded as paid by transfer. The customer's bill shows it as refunded.")).toBeVisible();

  // It leaves the waiting list and shows as settled, under the admin, with its reference.
  await expect(page.getByRole("link", { name: `#${refund.order_number}`, exact: true })).toHaveCount(1);
  const settled = consoleCard(page, "Settled in the last 30 days").getByRole("row").filter({ has: page.getByRole("link", { name: `#${refund.order_number}`, exact: true }) });
  await expect(settled.getByText(`Paid by transfer · ref UTR ${tag}`)).toBeVisible();
  await expect(settled.getByText("E2E Admin")).toBeVisible();
  await context.close();
});

test("rider cash: the admin records a handover at Ops > Cash and the rider confirms it in the delivery app", async ({ browser }) => {
  const tag = runTag();
  const rider = await ensurePerson(CASH_RIDER_PHONE, "rider", `E2E Cash Rider ${tag}`);
  // ₹240 the rider collected in cash today, on a delivered order at a store of this run.
  const cash = plant<{ store_id: string; store_name: string }>(plantRiderCash(tag, rider.id));
  const { context, page } = await adminConsole(browser);

  // Ops > Cash, the store's sheet for today: the rider still holds the ₹240.
  await page.goto(`${CONSOLE_URL}/ops/cash`);
  await expect(page.getByRole("heading", { name: "Cash and UPI" })).toBeVisible();
  await page.getByLabel(/^Location/).selectOption({ label: locationLabel(cash.store_name, "dark_store") });
  // The rider's line on the day's sheet (the one with Record handover; "Cash with riders" below has a line too).
  const sheetRow = () => page.getByRole("row").filter({ hasText: rider.name }).filter({ has: page.getByRole("button", { name: "Record handover" }) });
  const riderRow = sheetRow();
  await expect(riderRow).toBeVisible();
  await expect(riderRow.getByRole("cell", { name: "₹240" }).first()).toBeVisible();

  // The rider hands it over: the form starts at what is still due.
  await riderRow.getByRole("button", { name: "Record handover" }).click();
  // The rider's form (the store's "Record handed to the admin" form below has a Note too).
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Record handover", exact: true }) });
  await expect(form.getByLabel("Amount (₹)")).toHaveValue("240.00");
  await form.getByLabel("Note", { exact: true }).fill("Evening handover");
  await form.getByRole("button", { name: "Record handover", exact: true }).click();
  await expect(page.getByText(`Handover from ${rider.name} recorded.`)).toBeVisible();

  // The handover waits for the rider's confirmation.
  await riderRow.getByRole("button", { name: "Handovers" }).click();
  const recorded = page.getByRole("listitem").filter({ hasText: "Evening handover" });
  await expect(recorded.getByText("Waiting", { exact: true })).toBeVisible();
  await expect(recorded.getByText("the rider has not confirmed it yet")).toBeVisible();

  // In the delivery app the rider sees it to confirm and confirms the amount (the app's own calls).
  const app = await appSignIn(CASH_RIDER_PHONE);
  const status = await app.rpc("rider_cash_status");
  expect(status.error).toBeNull();
  const toConfirm = (status.data as { to_confirm: { id: string; amount: number }[] }).to_confirm;
  const handover = toConfirm.find((h) => h.amount === 24_000);
  expect(handover, "the handover the store recorded, waiting for the rider").toBeTruthy();
  const answer = await app.rpc("rider_confirm_handover", { p_id: handover!.id, p_amount: 24_000, p_store_ok: true, p_note: null });
  expect(answer.error).toBeNull();
  await app.auth.signOut();

  // Back on the Console: confirmed by the rider, and nothing still due.
  await page.reload();
  await page.getByLabel(/^Location/).selectOption({ label: locationLabel(cash.store_name, "dark_store") });
  await sheetRow().getByRole("button", { name: "Handovers" }).click();
  await expect(recorded.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(recorded.getByText("by the rider")).toBeVisible();
  await context.close();
});
