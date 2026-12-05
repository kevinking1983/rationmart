// Completeness check 2 (next-level review point 208): every setting has a Console Settings card and a
// settings-log label. A "setting" is what the settings log records (admin_settings_log.setting, 0101):
// every settings table writes its changes there under a name, by the core.log_setting_change trigger
// or by its admin function. For each name:
//   - a label in apps/admin/src/lib/settings-log.ts SETTING_LABEL, so Settings > Log reads in words;
//   - a Console card that shows its changes (<SettingChanges setting="name" />, the footer every
//     settings card has since 0101), so the owner can see and change it where it lives.
// And every table that looks like a setting (…_settings, …_rules, …_targets, …_levels,
// …_assumptions) writes to the log, or is named below with why it is not a setting.
// Run: node --test scripts/completeness/settings.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import { consoleSources, loggedSettings, publicTables, read } from "./lib.mjs";

/** Tables named like settings that are not settings the owner sets. */
const NOT_SETTINGS = {
  stock_levels: "each item's worked-out low-stock level per location (the levels page); its rules are stock_level_settings",
};
/** Settings tables whose admin function writes the log itself (not a trigger): the table and its name in the log. */
const LOGGED_BY_FUNCTION = {
  app_download_settings: "app_download",
};

/**
 * Found on 5 Dec 2026 when this check was first run (testsets build), left for the owner (report):
 * the setting -> what is missing. Fixing one makes this test fail until it is taken off the list.
 */
const KNOWN_GAPS = {
  sms_sender: "card: the SMS sender ID is changed on the SMS messages card, which shows only sms_messages' changes",
  what_if_assumptions: "card: the What-if assumptions are changed on Reports > What-if, with no Settings card and no change history shown",
};

const logged = loggedSettings();
const labelsFile = read("apps/admin/src/lib/settings-log.ts");
const labels = new Set(
  [...labelsFile.slice(labelsFile.indexOf("export const SETTING_LABEL"), labelsFile.indexOf("export const settingLabel")).matchAll(/^\s+([a-z0-9_]+):\s*"/gm)].map((x) => x[1]),
);
const cards = new Set(consoleSources().flatMap((s) => [...s.text.matchAll(/<SettingChanges\s+setting="([a-z0-9_]+)"/g)].map((x) => x[1])));

const gapsOf = (name) => [!labels.has(name) && "label", !cards.has(name) && "card"].filter(Boolean);

test("the settings log's names are read from the migrations", () => {
  assert.ok(logged.size >= 55, `${logged.size} settings`);
  for (const n of ["payment_options", "cash_rules", "standing_orders", "b2b_auto_prices", "pricing_margins", "reviewer_logins", "app_download"]) {
    assert.ok(logged.has(n), n);
  }
});

test("every setting has a settings-log label and a Console card that shows its changes", () => {
  const found = {};
  for (const name of logged.keys()) {
    const gaps = gapsOf(name);
    if (gaps.length && !KNOWN_GAPS[name]) found[name] = `no ${gaps.join(", no ")} (tables: ${[...logged.get(name)].join(", ")})`;
  }
  assert.deepEqual(found, {}, 'a setting without a label (add it to SETTING_LABEL in apps/admin/src/lib/settings-log.ts) or without a Console card that shows its changes (<SettingChanges setting="…" /> on its card)');
});

test("the known gaps are still gaps (take a fixed one off the list)", () => {
  for (const name of Object.keys(KNOWN_GAPS)) {
    assert.ok(logged.has(name), `${name}: no such setting any more`);
    assert.ok(gapsOf(name).length > 0, `${name} is fixed: take it off KNOWN_GAPS in scripts/completeness/settings.test.mjs`);
  }
});

test("every table named like a setting writes its changes to the settings log", () => {
  const tables = new Set([...logged.values()].flatMap((t) => [...t]));
  for (const [t, name] of Object.entries(LOGGED_BY_FUNCTION)) {
    assert.ok(logged.get(name)?.has("function"), `${t}: no function logs "${name}"`);
    tables.add(t);
  }
  const unlogged = [...publicTables().keys()].filter((t) => /_(settings|rules|targets|levels|assumptions)$/.test(t) && !tables.has(t) && !NOT_SETTINGS[t]);
  assert.deepEqual(unlogged, [], "a settings table whose changes are not logged: add a log_setting_change trigger (0101), a label and a card");
  for (const t of Object.keys(NOT_SETTINGS)) assert.ok(publicTables().has(t), `${t}: no such table any more`);
});
