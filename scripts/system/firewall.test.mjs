// infra/production/firewall.ps1 blocks other devices from every port the systems on this computer
// listen on: production's (here), the test system's and Console 2's (their own repositories check
// theirs against this file too).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { production } from "../prod.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The ports in firewall.ps1's $ports list. */
export const firewallPorts = (root = ROOT) => {
  const text = fs.readFileSync(path.join(root, "infra", "production", "firewall.ps1"), "utf8");
  const list = /\$ports = @\(([\s\S]*?)\n\)/.exec(text)?.[1] ?? "";
  return new Set(
    list
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join(",")
      .split(",")
      .map((x) => Number(x.trim()))
      .filter(Boolean),
  );
};

test("the firewall covers every port of production, the test system, Console 2 and the developer stack", () => {
  const ports = firewallPorts();
  for (const [part, port] of Object.entries(production.ports)) assert.ok(ports.has(port), `production ${part} port ${port}`);
  for (const port of [55321, 55322, 55320, 8183, 3100, 3200, 3500, 3501, 3601, 54321, 54322]) assert.ok(ports.has(port), `port ${port}`);
  const text = fs.readFileSync(path.join(ROOT, "infra", "production", "firewall.ps1"), "utf8");
  assert.match(text, /-Direction Inbound -Action Block/);
  assert.match(fs.readFileSync(path.join(ROOT, "infra", "production", "server-setup.ps1"), "utf8"), /firewall\.ps1/);
});
