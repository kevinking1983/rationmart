import { expect, test, type Page } from "@playwright/test";

import { CONSOLE_URL, consoleCard, ensurePerson } from "./console-helpers";
import { login, mockGeocoders, setDeliveryAddress } from "./helpers";
import { BUSINESS_PHONE, PARTNER_PHONE, adminConsole, gstinFor, partnerLogin, plant, runTag } from "./journey-helpers";
import { plantB2bHeldMove, plantPartnerOfRt01, resetB2bAutoPrices } from "./journey-plants";

// journeys build (point 213): the B2B flows, from the "Built, waiting for you" card and Settings to the
// automatic prices a person accepts, and a business's standing order from the website to Ops > Standing orders
// and the shop's own Standing orders. Console 1 (and so Console 2) and the partner Console.

/** A settings card by its place on Settings (each card has its anchor: /settings#b2b-auto-prices). */
const settingsCard = (page: Page, anchor: string) => page.locator(`#${anchor}`);

// Automatic B2B prices back to Off after each journey here, passed or failed (the journey switches them off on
// screen too; this is for one that stopped half way).
test.afterEach(() => {
  plant(resetB2bAutoPrices());
});

test("Built, waiting for you leads to Automatic B2B prices; switched on, a big move waits and the admin accepts it", async ({ browser }) => {
  const tag = runTag();
  // Automatic B2B prices start Off, as on a new system (a retry starts the same way).
  plant(resetB2bAutoPrices());
  const { context, page } = await adminConsole(browser);

  // The Console's home: the card lists what is built and still switched off, each with where it is turned on.
  await page.goto(`${CONSOLE_URL}/`);
  const built = consoleCard(page, "Built, waiting for you").last();
  await expect(built).toBeVisible();
  const off = built.getByRole("region", { name: "Switched off" });
  const line = off.getByRole("listitem").filter({ hasText: "Automatic B2B prices" });
  await expect(line.getByText("Off", { exact: true })).toBeVisible();
  await line.getByRole("link", { name: /Turn it on/ }).click();

  // Settings > Automatic B2B prices: switched on after the question.
  await page.waitForURL(/\/settings/);
  const card = settingsCard(page, "b2b-auto-prices");
  await expect(card.getByText("Prices are frozen: only a person changes them.")).toBeVisible();
  await card.getByRole("button", { name: "Switch on" }).click();
  const ask = page.getByRole("dialog");
  await expect(ask.getByText("Switch automatic B2B prices on?")).toBeVisible();
  await ask.getByRole("button", { name: "Switch on" }).click();
  await expect(card.getByRole("button", { name: "Switch off" })).toBeVisible();
  // (money build: read once a day at 4 pm India time by default; "every N hours from" when the owner picks fewer hours.)
  await expect(card.getByText(/Reading the sources (once a day at|every)/)).toBeVisible();

  // The next reading of the government's mandi price (as the b2b-prices function sends it): the tomato at a
  // wholesale shop of this run (alone in its own price area) would go from ₹30 to ₹50, more than the 30% a
  // reading may move it alone.
  const held = plant<{ store_code: string }>(plantB2bHeldMove(tag));

  // The morning page says a move is held, and opens B2B prices.
  await page.goto(`${CONSOLE_URL}/morning`);
  const money = consoleCard(page, "Needs you today").last().getByRole("region", { name: "Money" });
  await expect(money.getByText(/\d+ B2B price moves? held by the 30% check/)).toBeVisible();
  await money.getByRole("link", { name: "Open B2B prices" }).click();
  await page.waitForURL(`${CONSOLE_URL}/inventory/b2b-prices`);
  await expect(page.getByRole("heading", { name: "B2B prices", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /^Waiting for you \(\d+\)$/ })).toHaveAttribute("aria-selected", "true");

  // The move waits for a person: accepted at the new price, logged under the admin.
  const move = consoleCard(page, "Moves waiting for you").locator("div.rounded-card").filter({ hasText: held.store_code }).filter({ hasText: "Tomato (Loose)" });
  await expect(move).toHaveCount(1);
  await expect(move.getByText(/₹30 → ₹50/)).toBeVisible();
  await move.getByRole("button", { name: "Accept ₹50" }).click();
  await expect(move).toHaveCount(0);
  const decided = consoleCard(page, "Decided lately").getByRole("row").filter({ hasText: held.store_code }).filter({ hasText: "Tomato (Loose)" });
  await expect(decided.getByRole("cell", { name: "Accepted", exact: true })).toBeVisible();
  await expect(decided.getByText(/E2E Admin/)).toBeVisible();

  // Switched off again from Settings: every B2B price stays as it is.
  await page.goto(`${CONSOLE_URL}/settings#b2b-auto-prices`);
  await settingsCard(page, "b2b-auto-prices").getByRole("button", { name: "Switch off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Switch off" }).click();
  await expect(settingsCard(page, "b2b-auto-prices").getByText("Prices are frozen: only a person changes them.")).toBeVisible();
  await context.close();
});

test("a business sets up a standing order on the website; Ops > Standing orders and the shop's partner see it", async ({ page, browser }) => {
  // The website, then two Console logins (the admin with two-step login, the partner).
  test.setTimeout(240_000);
  const tag = runTag();
  // The partner who owns the seeded wholesale shop RT01 (standing orders on, as they start).
  const partner = await ensurePerson(PARTNER_PHONE, "partner", "E2E Shop Owner");
  const shop = plant<{ store_name: string }>(plantPartnerOfRt01(partner.id));

  // The business on the website: Business, its details once, then the wholesale shop.
  await mockGeocoders(page);
  await login(page, BUSINESS_PHONE);
  await setDeliveryAddress(page);
  await page.getByRole("button", { name: /^Business/ }).click();
  const nameField = page.getByLabel("Business name", { exact: true });
  const shops = page.getByRole("heading", { name: "Wholesale shops near you" });
  await expect(nameField.or(shops)).toBeVisible();
  if (await nameField.isVisible()) {
    // First time (a retry finds the details already saved).
    await nameField.fill("E2E Standing Cafe");
    await page.getByLabel("GSTIN", { exact: true }).fill(gstinFor("29", tag));
    await page.getByRole("radio", { name: "Tea stall or cafe" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
  }
  await expect(shops).toBeVisible();
  await page.getByRole("button", { name: "Shop here" }).first().click();
  // The Business Home of the shop.
  await expect(page.getByText(/Shopping at/)).toBeVisible();

  // Account > Standing orders > a new one: Toor Dal every week, the first time and date as offered.
  await page.goto("/account/standing/setup");
  await expect(page.getByRole("heading", { name: "Standing order", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "+ Add items" }).click();
  await page.getByLabel("Find an item at this shop").fill("Toor Dal");
  await page.getByRole("button", { name: /^Add Toor Dal/ }).first().click();
  await expect(page.getByRole("button", { name: /^One more Toor Dal/ })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Delivery time" }).getByRole("radio", { checked: true })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "First order" }).getByRole("radio", { checked: true })).toBeVisible();
  await page.getByRole("button", { name: "Start the standing order" }).click();
  await page.waitForURL(/\/account\/standing$/);
  await expect(page.getByRole("heading", { name: "Standing orders", exact: true })).toBeVisible();
  await expect(page.getByText(shop.store_name).first()).toBeVisible();

  // Ops > Standing orders: the business's standing order, running.
  const { context, page: ops } = await adminConsole(browser);
  await ops.goto(`${CONSOLE_URL}/ops/standing`);
  await expect(ops.getByRole("heading", { name: "Standing orders", exact: true })).toBeVisible();
  await expect(ops.getByRole("tab", { name: /^Standing orders \(\d+\)$/ })).toHaveAttribute("aria-selected", "true");
  const row = ops.getByRole("row").filter({ hasText: "E2E Standing Cafe" }).first();
  await expect(row.getByText("Running", { exact: true })).toBeVisible();
  // The coming days: the order is on the board of the next 8 weeks.
  await ops.getByRole("tab", { name: /^Coming days \(8 weeks\)/ }).click();
  await expect(ops.getByRole("row").filter({ hasText: "E2E Standing Cafe" }).first()).toBeVisible();

  // Settings > Business Home: the business starts on an estimate from its type's profile.
  await ops.goto(`${CONSOLE_URL}/settings/business-home`);
  await expect(ops.getByRole("heading", { name: "Business Home: starting profiles" })).toBeVisible();
  await expect(ops.getByText("Businesses on an estimate")).toBeVisible();
  await context.close();

  // The shop's partner, on the partner Console: the same standing order on the shop's own board.
  const partnerWindow = await browser.newContext();
  const shopPage = await partnerWindow.newPage();
  await partnerLogin(shopPage, PARTNER_PHONE);
  await shopPage.goto(`${CONSOLE_URL}/partner/dashboard`);
  await expect(shopPage.getByRole("heading", { name: shop.store_name })).toBeVisible();
  await shopPage.goto(`${CONSOLE_URL}/partner/standing`);
  await expect(shopPage.getByRole("heading", { name: "Standing orders", exact: true })).toBeVisible();
  const own = shopPage.getByRole("row").filter({ hasText: "E2E Standing Cafe" }).first();
  await expect(own.getByText("Running", { exact: true })).toBeVisible();
  await partnerWindow.close();
});
