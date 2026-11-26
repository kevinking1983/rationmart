// The runner starts Next.js from the app's own node_modules when npm put a copy there, else the code folder's.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { nextBinFor } from "./apps.mjs";

test("nextBinFor: the app's own copy first, then the shared one", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "nextbin-"));
  const bin = (...p) => path.join(root, ...p, "node_modules", "next", "dist", "bin", "next");
  assert.equal(nextBinFor({ root }, "apps/web"), bin(), "no copy inside the app: the code folder's");
  fs.mkdirSync(path.dirname(bin("apps", "web")), { recursive: true });
  fs.writeFileSync(bin("apps", "web"), "");
  assert.equal(nextBinFor({ root }, "apps/web"), bin("apps", "web"));
  assert.equal(nextBinFor({ root }, "apps/admin"), bin(), "only the app that has its own copy uses it");
  fs.rmSync(root, { recursive: true, force: true });
});
