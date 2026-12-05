import { expect, test, type Page } from "@playwright/test";

import { ensurePerson } from "./console-helpers";
import { login, mockGeocoders, setDeliveryAddress } from "./helpers";
import { VEG_CUSTOMER_PHONE, plant } from "./journey-helpers";
import { resetVegHome } from "./journey-plants";

// journeys build (point 213): the website's flows built since the first journeys, as a customer uses them.
// Each logs in its own customer (journey-helpers.ts), so it runs alone and in any order.

/** The eggs shelf (seeded catalogue: every egg is marked non-veg). Which eggs the store near MG Road lists varies. */
const EGGS_SHELF = "/category/dairy-bread-eggs-eggs";

/** Opens What RationMart remembers. */
const openMemory = async (page: Page) => {
  await page.goto("/account/memory");
  await expect(page.getByRole("heading", { name: "Vegetarian home" })).toBeVisible();
};

/**
 * A change of the choice, waiting until the server has saved it. The boxes show the saved choice, so they change
 * only after the save: a click (not check(), which wants the box changed at once), then expect the new state.
 */
const saved = async (page: Page, change: () => Promise<void>) => {
  const answer = page.waitForResponse((r) => r.url().includes("/rest/v1/customer_preferences") && r.request().method() === "POST");
  await change();
  expect((await answer).ok()).toBeTruthy();
};

test("Vegetarian home: non-veg hidden from a shelf and search, then at the bottom, then off", async ({ page }) => {
  const customer = await ensurePerson(VEG_CUSTOMER_PHONE, "customer", "E2E Veg Home");
  // Off, as every customer starts (a retry starts the same way), and Off again however the journey ends.
  plant(resetVegHome(customer.id));
  try {
    await mockGeocoders(page);
    await login(page, VEG_CUSTOMER_PHONE);
    await setDeliveryAddress(page);
    // The shelf's non-veg items: each card carries the red non-veg mark.
    const nonVeg = page.getByRole("article").filter({ has: page.getByText("Non-vegetarian", { exact: true }) });

    // Off: the eggs are on their shelf; the journey follows the first one listed.
    await page.goto(EGGS_SHELF);
    await expect(nonVeg.first()).toBeVisible();
    const addLabel = await nonVeg.first().getByRole("button", { name: /^Add .+ to cart$/ }).first().getAttribute("aria-label");
    const egg = /^Add (.+) to cart$/.exec(addLabel ?? "")?.[1];
    expect(egg, "a non-veg item on the eggs shelf").toBeTruthy();
    const eggs = page.getByRole("button", { name: `Add ${egg} to cart`, exact: true });

    // "My home is vegetarian", then Hide completely; kept on the server (still there after a reload).
    const homeIsVeg = page.getByRole("checkbox", { name: /My home is vegetarian/ });
    await openMemory(page);
    await saved(page, () => homeIsVeg.click());
    await expect(homeIsVeg).toBeChecked();
    await expect(page.getByRole("radio", { name: "At the bottom" })).toBeChecked();
    await saved(page, () => page.getByRole("radio", { name: "Hide completely" }).click());
    await expect(page.getByRole("radio", { name: "Hide completely" })).toBeChecked();
    await page.reload();
    await expect(page.getByRole("radio", { name: "Hide completely" })).toBeChecked();

    // The shelf says how many it hid, and no non-veg item is on it.
    await page.goto(EGGS_SHELF);
    await expect(page.getByText(/^\d+ non-veg items? hidden\. Your home is set to vegetarian in What RationMart remembers\.$/)).toBeVisible();
    await expect(nonVeg).toHaveCount(0);
    await expect(eggs).toHaveCount(0);
    // Search, once its answer is in (the page settles), leaves the egg out too.
    await page.goto(`/search?q=${encodeURIComponent(egg!)}`);
    await page.waitForLoadState("networkidle");
    await expect(eggs).toHaveCount(0);

    // At the bottom: the egg comes back (after the rest), and nothing is said hidden.
    await openMemory(page);
    await saved(page, () => page.getByRole("radio", { name: "At the bottom" }).click());
    await expect(page.getByRole("radio", { name: "At the bottom" })).toBeChecked();
    await page.reload();
    await expect(page.getByRole("radio", { name: "At the bottom" })).toBeChecked();
    await page.goto(EGGS_SHELF);
    await expect(eggs.first()).toBeVisible();
    await expect(page.getByText(/non-veg items? hidden/)).toHaveCount(0);

    // Off again.
    await openMemory(page);
    await saved(page, () => homeIsVeg.click());
    await expect(homeIsVeg).not.toBeChecked();
    await page.reload();
    await expect(homeIsVeg).not.toBeChecked();
    await expect(page.getByRole("radio", { name: "Hide completely" })).toHaveCount(0);
  } finally {
    plant(resetVegHome(customer.id));
  }
});
