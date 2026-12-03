import { expect, test } from "@playwright/test";

import { ADMIN_PHONE, CONSOLE_CUSTOMER_PHONE, CONSOLE_URL, RIDER_NAME, RIDER_PHONE, boardCard, boardColumn, consoleCard, consoleLogin, ensurePerson, placeCashOrder } from "./console-helpers";
import { login, mockGeocoders, setDeliveryAddress } from "./helpers";

// The Business Console (Console 1, and so Console 2, which is the same Console): what store staff and
// admins do all day. Each test sets up what it needs (its own customer, orders and admin login), so
// it does not depend on the website's tests or on running order.
test.describe.configure({ mode: "serial" });

test("Console is up", async ({ request }) => {
  expect((await request.get(`${CONSOLE_URL}/login`)).ok()).toBeTruthy();
});

test("admin works the order board: moves an order on, assigns a rider, cancels another", async ({ page, browser }) => {
  const admin = await ensurePerson(ADMIN_PHONE, "admin", "E2E Admin");
  const rider = await ensurePerson(RIDER_PHONE, "rider", RIDER_NAME);

  // Two cash-on-delivery orders from a customer on the website.
  await mockGeocoders(page);
  await login(page, CONSOLE_CUSTOMER_PHONE);
  await setDeliveryAddress(page);
  const moving = await placeCashOrder(page, "Toor Dal");
  // pricing build (0141): 4 × ₹27, over the ₹99 minimum order.
  const cancelling = await placeCashOrder(page, "Toned Milk", 4);

  // The Console in its own browser window: on one computer the website and the Console share the
  // login cookie (same host, other port), so the customer's login would stand in for the admin's.
  const consoleWindow = await browser.newContext();
  const board = await consoleWindow.newPage();
  await consoleLogin(board, admin);
  await board.goto(`${CONSOLE_URL}/orders`);
  await expect(board.getByRole("heading", { name: "Orders board" })).toBeVisible();

  // New orders arrive in New.
  await expect(boardColumn(board, "New").getByRole("link", { name: `#${moving.number}`, exact: true })).toBeVisible();
  await expect(boardColumn(board, "New").getByRole("link", { name: `#${cancelling.number}`, exact: true })).toBeVisible();

  // Moving an order on, one step at a time, as the store does.
  const card = boardCard(board, moving.number);
  await card.getByRole("button", { name: /Store is preparing/ }).click();
  await expect(boardColumn(board, "Preparing").getByRole("link", { name: `#${moving.number}`, exact: true })).toBeVisible();
  await card.getByRole("button", { name: /Packing your items/ }).click();
  await expect(card.getByText("Packing your items", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: /Ready for pickup/ }).click();
  await expect(boardColumn(board, "Ready").getByRole("link", { name: `#${moving.number}`, exact: true })).toBeVisible();

  // Assigning a rider (the list shows riders once the order is ready).
  await card.locator("select").selectOption({ label: RIDER_NAME });
  await expect(card.locator("select")).toHaveValue(rider.id);
  await board.reload();
  await expect(boardCard(board, moving.number).locator("select")).toHaveValue(rider.id);

  // From 0088 a 10-minute order leaves the store only once its items are checked: the order page's
  // Check items card (the CI catalogue has no barcodes, so the item is picked from the list).
  await board.goto(`${CONSOLE_URL}/orders/${moving.id}`);
  const checkCard = consoleCard(board, "Check items");
  await checkCard.locator("select").filter({ hasText: "Choose the item" }).selectOption({ index: 1 });
  await checkCard.getByRole("button", { name: "One unit" }).click();
  await expect(checkCard.getByText("All match")).toBeVisible();
  await board.goto(`${CONSOLE_URL}/orders`);

  await boardCard(board, moving.number).getByRole("button", { name: /Picked up by rider/ }).click();
  await expect(boardCard(board, moving.number).getByText("Picked up by rider", { exact: true })).toBeVisible();
  await boardCard(board, moving.number).getByRole("button", { name: /On the way/ }).click();
  await expect(boardColumn(board, "Out for delivery").getByRole("link", { name: `#${moving.number}`, exact: true })).toBeVisible();

  // Cancelling: the Console asks first (its own dialog), then the order leaves the board.
  await boardCard(board, cancelling.number).getByRole("button", { name: "Cancel", exact: true }).click();
  await board.getByRole("dialog").getByRole("button", { name: "Cancel order" }).click();
  await expect(board.getByRole("link", { name: `#${cancelling.number}`, exact: true })).toHaveCount(0);
  await board.goto(`${CONSOLE_URL}/orders/${cancelling.id}`);
  await expect(board.getByRole("heading", { name: `Order #${cancelling.number}` })).toBeVisible();
  await expect(board.getByText("Cancelled", { exact: true }).first()).toBeVisible();

  // The customer sees the same on the website.
  await page.goto(`/account/orders/${cancelling.id}`);
  await expect(page.getByRole("heading", { name: "Cancelled", exact: true })).toBeVisible();
  await consoleWindow.close();
});

test("admin records goods received and a physical count in the stock register", async ({ page }) => {
  const admin = await ensurePerson(ADMIN_PHONE, "admin", "E2E Admin");
  await consoleLogin(page, admin);
  await page.goto(`${CONSOLE_URL}/stock`);
  await expect(page.getByRole("heading", { name: "Stock register" })).toBeVisible();

  // A Console drop-down's name is its label and the chosen option ("Location RATION Central (Dark store)").
  const location = page.getByRole("combobox", { name: /^Location\b/ });
  const central = await location.locator("option", { hasText: "RATION Central" }).first().getAttribute("value");
  await location.selectOption(central!);
  await page.getByLabel("Product", { exact: true }).fill("Toor Dal");
  await page.getByRole("button", { name: /Toor Dal/ }).first().click();

  const stockLine = page.getByText(/^Stock \d+$/);
  await expect(stockLine).toBeVisible();
  const before = Number((await stockLine.textContent())!.replace(/\D/g, ""));

  // Goods in: +5 with a supplier bill number.
  const record = consoleCard(page, "Record goods in or out");
  await record.getByLabel(/^Quantity/).fill("5");
  await record.getByLabel(/^Reference/).fill("E2E bill 1");
  await record.getByRole("button", { name: "Record" }).click();
  await expect(record.getByText(new RegExp(`^Recorded\\. Stock is now ${before + 5}\\.`))).toBeVisible();
  await expect(page.getByText(`Stock ${before + 5}`, { exact: true })).toBeVisible();

  // A physical count two short of the register corrects it.
  const count = consoleCard(page, "Physical count");
  await count.getByLabel(/^Counted/).fill(String(before + 3));
  await count.getByRole("button", { name: "Save count" }).click();
  await expect(count.getByText(new RegExp(`Register corrected by .2\\. Stock is now ${before + 3}\\.`))).toBeVisible();
  await expect(page.getByText(`Stock ${before + 3}`, { exact: true })).toBeVisible();

  // Both lines are in the register's history.
  await expect(page.getByText("E2E bill 1")).toBeVisible();
});
