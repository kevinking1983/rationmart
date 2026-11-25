// The customer app's screens: no two screens may answer the same address. Expo Router drops the
// "(group)" folders from an address, so (auth)/index and (tabs)/index were both "/", and a visitor
// who was not logged in opened the app on the login screen with no way to close it instead of on
// the shop (explore without login; found on the first test build, 25 Nov 2026).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "mobile", "src", "app");

const screens = (dir, rel = []) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return screens(path.join(dir, e.name), [...rel, e.name]);
    if (!/\.tsx?$/.test(e.name) || e.name.startsWith("_") || e.name.startsWith("+")) return [];
    return [[...rel, e.name.replace(/\.tsx?$/, "")]];
  });

/** The address Expo Router gives a screen file: groups dropped, index is its folder. */
const address = (parts) => "/" + parts.filter((p) => !/^\(.*\)$/.test(p) && p !== "index").join("/");

test("every screen of the customer app has its own address; the shop's home is the only /", () => {
  const byAddress = new Map();
  for (const parts of screens(appDir)) {
    const a = address(parts);
    byAddress.set(a, [...(byAddress.get(a) ?? []), parts.join("/")]);
  }
  const clashes = [...byAddress].filter(([, files]) => files.length > 1);
  assert.deepEqual(clashes, [], "two screens answer the same address");
  assert.deepEqual(byAddress.get("/"), ["(tabs)/index"], "the app opens on the shop");
  assert.deepEqual(byAddress.get("/login"), ["(auth)/login"], "login has its own address");
});
