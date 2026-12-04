import { expect, test } from "@playwright/test";

import { MOCK_GATEWAY, addToCart, login, mockGeocoders, pushTitles, setDeliveryAddress, simulateRider, useSavedAddress } from "./helpers";

test.describe.configure({ mode: "serial" });

test("services are up", async ({ request }) => {
  expect((await request.get(`${MOCK_GATEWAY}/health`)).ok()).toBeTruthy();
  const site = await request.get("/terms");
  expect(site.ok()).toBeTruthy();
});

test("customer orders, pays through the mock gateway, and the rider delivers", async ({ page }) => {
  await mockGeocoders(page);
  await login(page);
  await setDeliveryAddress(page);

  // Catalog from the seeded store: the home's category strip, then the everyday shelves near the end.
  await expect(page.getByRole("navigation", { name: "Shop by category" })).toBeVisible();
  await addToCart(page, "Toor Dal", 1);
  await addToCart(page, "Toned Milk", 2);

  // Cart drawer -> checkout
  await page.getByRole("button", { name: /^Cart, 3 items/ }).click();
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await expect(page).toHaveURL(/\/checkout/);
  await page.getByRole("button", { name: /WELCOME50/ }).click();
  await page.getByRole("button", { name: "₹10", exact: true }).click();
  // pricing build (0141): items 16500 + 2 × 2700 = 21900; coupon -5000; delivery ₹30 (free from ₹349);
  // carry bags ₹5 (ticked by default); tip 1000 => 21400
  await expect(page.getByRole("checkbox", { name: /Carry bags · ₹5/ })).toBeChecked();
  await expect(page.getByText("Carry bags", { exact: true })).toBeVisible();
  await expect(page.getByText("₹214", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: /Pay and place order/ }).click();

  // Mock gateway hosted checkout
  await page.waitForURL(/4010\/checkout/, { timeout: 60_000 });
  await expect(page.getByText("MOCK GATEWAY")).toBeVisible();
  await page.getByRole("button", { name: "Pay with mock UPI" }).click();

  // Back on the order page, verified and placed
  await page.waitForURL(/\/account\/orders\//, { timeout: 60_000 });
  await expect(page.getByText("Order placed.")).toBeVisible();
  const heading = await page.getByRole("heading", { name: /Order #RT\d{14}/ }).textContent();
  const orderNumber = heading?.match(/RT\d{14}/)?.[0];
  expect(orderNumber).toBeTruthy();
  // The bill (0077) names how it was paid: "Paid by UPI" for the mock gateway's UPI.
  await expect(page.getByText(/^Paid by /).first()).toBeVisible();

  // Rider simulator drives it to delivered; the page updates over realtime
  const log = simulateRider(orderNumber!);
  expect(log).toContain("delivered");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible({ timeout: 30_000 });

  // The database pushed each status change to notify-order, which delivered it through ntfy.
  await expect.poll(() => pushTitles(), { timeout: 30_000, message: "customer push notifications in ntfy" }).toEqual(expect.arrayContaining(["Order confirmed", "Delivered"]));
});

test("a placed order cannot be cancelled by the customer; help is offered instead", async ({ page }) => {
  await mockGeocoders(page);
  await login(page);
  await useSavedAddress(page);
  // pricing build (0141): the minimum order is ₹99 (3 × ₹45 = ₹135, below ₹149: the small cart fee).
  await addToCart(page, "Brown Bread", 3);
  await page.getByRole("button", { name: /^Cart, 3 items/ }).click();
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await expect(page.getByText("Small cart fee", { exact: true })).toBeVisible();
  // Carry bags are easy to untick: the rider hands the items over from the box.
  await page.getByRole("checkbox", { name: /Carry bags/ }).uncheck();
  await expect(page.getByText(/No bags: the rider hands your items over from the delivery box/)).toBeVisible();
  await page.getByLabel("Cash on delivery").check();
  await page.getByRole("button", { name: /^Place order/ }).click();
  await page.waitForURL(/\/account\/orders\//, { timeout: 60_000 });
  await expect(page.getByText("Order placed.")).toBeVisible();
  // Once ordered is ordered: no cancel button, only help with the order.
  await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
  await expect(page.getByText("Placed orders cannot be cancelled.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Get help with this order" })).toBeVisible();
});

test("customer switches to 2-day delivery and books a slot from the godown", async ({ page }) => {
  await mockGeocoders(page);
  await login(page);
  await useSavedAddress(page);
  await page.getByRole("button", { name: /^2 day/ }).click();
  await expect(page.getByText(/Delivery in 2 days/).first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Shop by category" })).toBeVisible();
  // pricing build (0141): the 2-day minimum order is ₹499 (4 × ₹165).
  await addToCart(page, "Toor Dal", 4);
  await page.getByRole("button", { name: /^Cart, 4 items/ }).click();
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Delivery slot" })).toBeVisible();
  await page.getByRole("button", { name: /Available/ }).first().click();
  await page.getByLabel("Cash on delivery").check();
  await page.getByRole("button", { name: /^Place order/ }).click();
  await page.waitForURL(/\/account\/orders\//, { timeout: 60_000 });
  await expect(page.getByText(/Delivery slot:/)).toBeVisible();

  // The 10-minute cart is separate and still empty.
  await page.getByRole("button", { name: /^10 min/ }).click();
  await expect(page.getByRole("button", { name: /^Cart, 0 items/ })).toBeVisible();
});

test("business customer orders from a B2B shop and waits for it to confirm stock", async ({ page }) => {
  await mockGeocoders(page);
  await login(page);
  await useSavedAddress(page);
  await page.getByRole("button", { name: /^Business/ }).click();
  // B2B shows nothing before the business name and a GSTIN that passes its check character (0099).
  await expect(page.getByRole("heading", { name: "B2B for your business" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Shop here" })).toHaveCount(0);
  // b2border (0151): the business form; the type of business is a must-fill.
  await page.getByLabel("Business name", { exact: true }).fill("E2E Cafe");
  await page.getByLabel("GSTIN", { exact: true }).fill("29ABCDE1234F1Z5");
  await page.getByRole("radio", { name: "Tea stall or cafe" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/That GSTIN does not look right/)).toBeVisible();
  await page.getByLabel("GSTIN", { exact: true }).fill("29ABCDE1234F1ZW");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Wholesale shops near you" })).toBeVisible();
  await page.getByRole("button", { name: "Shop here" }).first().click();
  await expect(page.getByText(/Shopping at/)).toBeVisible();
  // b2bhome build (0154): the Business Home shows the rows of the business's type (a tea stall's are not dals),
  // so the dal comes from Search at the same shop.
  await page.getByLabel("Search products").fill("Toor Dal");
  await page.getByLabel("Search products").press("Enter");
  await addToCart(page, "Toor Dal", 1);
  await page.getByRole("button", { name: /^Cart, 1 item/ }).click();
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await expect(page.getByText(/E2E Cafe · GSTIN 29ABCDE1234F1ZW/)).toBeVisible();
  // b2border (0151): a delivery time inside the receiving hours.
  await page.getByRole("radiogroup", { name: "Delivery time" }).getByRole("radio").first().click();
  await page.getByLabel(/Pay on delivery/).check();
  await page.getByRole("button", { name: /^Send order to the shop/ }).click();
  await page.waitForURL(/\/account\/orders\//, { timeout: 60_000 });
  await expect(page.getByText(/The shop is checking stock/)).toBeVisible();
  // B2B buyers cannot cancel either; the shop confirms or declines (or the time rule closes it).
  await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
});

test("customer sends a photo of a handwritten list", async ({ page }) => {
  await mockGeocoders(page);
  await login(page);
  await useSavedAddress(page);
  // The home's Order your way: the handwritten list is the featured tile.
  await page.getByRole("link", { name: "Snap your list" }).click();
  await expect(page.getByRole("heading", { name: "Snap your list" })).toBeVisible();
  // A 1x1 PNG stands in for the photo; it goes to the private order-photos bucket.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles("#photos", { name: "list.png", mimeType: "image/png", buffer: png });
  // Reading list photos is off here, so the list goes straight to the store (it always calls first).
  await page.getByRole("button", { name: "Send to my store" }).click();
  await expect(page.getByRole("heading", { name: "Your list is with the store" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Store is reading it")).toBeVisible();
  await page.getByRole("link", { name: "Your orders and lists" }).click();
  await expect(page.getByText(/we are building your bill/)).toBeVisible();
});

test("customer gets help with a delivered order and sees the ticket", async ({ page }) => {
  await mockGeocoders(page);
  await login(page);
  // The first test's order was delivered by the rider simulator.
  await page.goto("/account/orders");
  await page.getByRole("link").filter({ hasText: "Delivered" }).first().click();
  await page.getByRole("link", { name: "Get help with this order" }).click();
  await expect(page.getByRole("heading", { name: "Get help" })).toBeVisible();
  await page.getByLabel("An item is missing").check();
  await page.getByRole("checkbox").first().check();
  await page.getByPlaceholder(/For example/).fill("One packet was not in the bag.");
  // Every problem with items needs a photo (0070), a missing item too: a 1x1 PNG stands in for it.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles("#photos", { name: "what-arrived.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Send to RationMart support" }).click();
  await page.waitForURL(/\/help\/[0-9a-f-]{36}/, { timeout: 60_000 });
  await expect(page.getByText(/#RTT\d{9}/)).toBeVisible();
  await expect(page.getByText("One packet was not in the bag.")).toBeVisible();
});
