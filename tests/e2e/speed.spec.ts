import fs from "node:fs";
import path from "node:path";

import { devices, expect, test, type Page } from "@playwright/test";

import { addToCart, login, mockGeocoders, useSavedAddress } from "./helpers";

/**
 * speed build (0152; next-level review point 19): a timing pass on a slowed phone. Chrome on a phone
 * screen with the CPU 4 times slower and a 4G network (150 ms there and back, 1.6 Mbit/s down, 750
 * kbit/s up): how long Home, a search, a product page and the checkout take to show. The times go to
 * speed-timings/timings.json (CI keeps it as the "speed-timings" artifact). It never fails the build:
 * CI runs it on its own (E2E_SPEED=1) with continue-on-error, after the other tests, and a step that
 * cannot finish records why instead of a time. Compare with Settings > Speed targets.
 */
test.skip(!process.env.E2E_SPEED, "The timing pass runs on its own: E2E_SPEED=1 npx playwright test tests/e2e/speed.spec.ts");
test.describe.configure({ mode: "serial" });
const { defaultBrowserType: _browser, ...phone } = devices["Pixel 5"];
test.use(phone);

const OUT = path.resolve(__dirname, "../..", "speed-timings");
const results: { step: string; ms: number | null; note?: string }[] = [];
const save = () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "timings.json"), `${JSON.stringify({ at: new Date().toISOString(), cpu: "4x slower", network: "4G (150 ms, 1.6 Mbit/s down, 750 kbit/s up)", results }, null, 2)}\n`);
};
test.afterAll(save);

/** The slowed phone: CPU 4x slower, 4G. */
const slowDown = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
};

/** Times `run` (ms); a step that does not finish is recorded with why, and the pass goes on. */
const time = async (step: string, run: () => Promise<void>) => {
  const t0 = Date.now();
  try {
    await run();
    results.push({ step, ms: Date.now() - t0 });
  } catch (e) {
    results.push({ step, ms: null, note: (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 200) });
  }
};

/** The page's largest picture or text (what the website's own first-page timing reports). */
const largestPaint = (page: Page) =>
  page.evaluate(() => new Promise<number | null>((resolve) => {
    setTimeout(() => resolve(null), 3000);
    new PerformanceObserver((l) => {
      const all = l.getEntries();
      resolve(all.length ? Math.round(all[all.length - 1].startTime) : null);
    }).observe({ type: "largest-contentful-paint", buffered: true });
  })).catch(() => null);

let productPath: string | null = null;

test("Home on a slowed phone", async ({ page }) => {
  await mockGeocoders(page);
  await slowDown(page);
  await time("home: first product ready to add", async () => {
    await page.goto("/");
    // The Home is ready when its first product or, before a delivery location is set, its categories are shown.
    await expect(page.getByRole("button", { name: /^Add .+ to cart$/ }).first().or(page.getByRole("navigation", { name: "Shop by category" }).first())).toBeVisible({ timeout: 60_000 });
  });
  results.push({ step: "home: largest picture or text (first page)", ms: await largestPaint(page) });
  // journeys build (point 213): only when the Home shows a product. Before a delivery location is set it shows
  // the categories and the dark stores' default list, empty on the test stack: getAttribute would then wait for
  // a link until the test's time ran out (it timed out at 2 minutes in the CI runs of 5 Dec, before the journeys too).
  const firstProduct = page.locator('a[href^="/product/"]').first();
  productPath = (await firstProduct.count()) ? await firstProduct.getAttribute("href").catch(() => null) : null;
});

test("Search on a slowed phone", async ({ page }) => {
  await mockGeocoders(page);
  await page.goto("/");
  await slowDown(page);
  const box = page.getByPlaceholder(/Search/).first();
  await time("search: results for \"dal\" after Enter", async () => {
    await box.fill("dal");
    await box.press("Enter");
    await page.waitForURL(/\/search\?q=dal/, { timeout: 60_000 });
    await expect(page.getByRole("button", { name: /^Add .+ to cart$/ }).first()).toBeVisible({ timeout: 60_000 });
  });
});

test("Product page on a slowed phone", async ({ page }) => {
  await mockGeocoders(page);
  await slowDown(page);
  const target = productPath ?? "/product/toor-dal-1kg";
  const t0 = Date.now();
  // journeys build (point 213): logged out with no location, a product outside the dark stores' default list
  // (empty on the test stack) shows "Not available right now" and never a price: noted and skipped, instead of
  // waiting a minute for each until the test's time runs out.
  const missing = page.getByRole("heading", { name: "Not available right now" });
  await time("product page: name and photo (the saved description)", async () => {
    await page.goto(target);
    await expect(page.getByRole("heading", { level: 1 }).first().or(missing)).toBeVisible({ timeout: 60_000 });
  });
  if (await missing.isVisible()) {
    results.push({ step: "product page: price and Add to cart (read live), from opening", ms: null, note: `${target}: not available without a location on this stack` });
    test.skip(true, `${target} is not available without a location on this stack`);
  }
  try {
    await expect(page.getByText("Inclusive of all taxes").first()).toBeVisible({ timeout: 60_000 });
    results.push({ step: "product page: price and Add to cart (read live), from opening", ms: Date.now() - t0 });
  } catch (e) {
    results.push({ step: "product page: price and Add to cart (read live), from opening", ms: null, note: (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 200) });
  }
  results.push({ step: "product page: largest picture or text", ms: await largestPaint(page) });
});

test("Checkout on a slowed phone", async ({ page }) => {
  await mockGeocoders(page);
  // Signing in and the saved address (the storefront tests saved it) at full speed: only the
  // checkout itself is timed, and no order is placed.
  await time("checkout: sign in and saved address (not slowed)", async () => {
    await login(page);
    await useSavedAddress(page);
    await addToCart(page, "Toor Dal", 1);
  });
  await slowDown(page);
  await time("checkout: page ready to pay", async () => {
    await page.goto("/checkout");
    await expect(page.getByRole("button", { name: /Pay and place order|^Place order/ }).first()).toBeEnabled({ timeout: 60_000 });
  });
  // Leave the cart as it was.
  await page.evaluate(() => localStorage.removeItem("ration.cart")).catch(() => undefined);
});
