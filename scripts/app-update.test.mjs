// Over-the-air updates of the installed apps (scripts/app-update.mjs and the "App update" workflow).
// node --test scripts/app-update.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { APPS, CHANNELS, PLAY_BUILD_ENV, PlanError, TEST_BUILD_ENV, buildEnvFor, githubEnvText, updatePlan } from "./app-update.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOW = path.join(ROOT, ".github", "workflows", "app-update.yml");

test("the test apps: their channel, the EAS preview environment, main, and the test build's settings", () => {
  const plan = updatePlan({ app: "customer", channel: "test", message: "Fixed the cart total", ref: "", buildEnv: "" });
  assert.deepEqual(plan, { apps: ["customer"], channel: "test", environment: "preview", ref: "main", message: "Fixed the cart total", env: { ...TEST_BUILD_ENV } });
  assert.deepEqual(TEST_BUILD_ENV, { APP_ID_SUFFIX: ".test", APP_NAME_SUFFIX: " Test", EXPO_PUBLIC_MAPS_PROVIDER: "osm", EXPO_PUBLIC_TEST_NUMBERS: "on" });
  assert.deepEqual(updatePlan({ app: "both", channel: "test", message: "x", ref: "0123abc", buildEnv: JSON.stringify(TEST_BUILD_ENV) }).apps, ["customer", "delivery"]);
  assert.equal(updatePlan({ app: "delivery", channel: "test", message: "x", ref: "0123abc" }).ref, "0123abc");
  assert.deepEqual(APPS, { customer: "apps/mobile", delivery: "apps/rider" });
  // Production: its own environment and branch, nothing from the inputs.
  const prod = updatePlan({ app: "both", channel: "production", message: "x" });
  assert.equal(prod.environment, "production");
  assert.equal(prod.ref, "production");
  assert.deepEqual(prod.env, {});
  assert.deepEqual(CHANNELS.production.env, {});
  // The Play Store's apps: production's code and environment, their own channel and the play profile's settings.
  const play = updatePlan({ app: "both", channel: "play", message: "x" });
  assert.deepEqual([play.channel, play.environment, play.ref], ["play", "production", "production"]);
  assert.deepEqual(play.env, { EXPO_PUBLIC_TEST_NUMBERS: "off" });
  for (const dir of Object.values(APPS)) {
    const profile = JSON.parse(fs.readFileSync(path.join(ROOT, dir, "eas.json"), "utf8")).build.play;
    assert.equal(profile.channel, "play", dir);
    assert.equal(profile.environment, CHANNELS.play.environment, dir);
    assert.deepEqual(profile.env, PLAY_BUILD_ENV, `${dir}: an update carries what the build was built with`);
  }
  assert.throws(() => buildEnvFor("play", JSON.stringify(TEST_BUILD_ENV)), /The Play Store apps .* leave build_env empty/);
});

test("wrong inputs are refused with a plain message", () => {
  const refused = (input, re) => assert.throws(() => updatePlan({ app: "customer", channel: "test", message: "x", ...input }), (e) => e instanceof PlanError && re.test(e.message));
  refused({ app: "web" }, /customer, delivery or both/);
  refused({ channel: "preview" }, /test or production/);
  refused({ message: "  " }, /what the update changes/);
  refused({ message: "line one\nline two" }, /one line/);
  refused({ ref: "--upload-pack=x" }, /branch name or a commit/);
  refused({ ref: "main/../x" }, /branch name or a commit/);
  refused({ buildEnv: "APP_ID_SUFFIX=.test" }, /must be JSON/);
  refused({ buildEnv: "[1]" }, /JSON object/);
  refused({ buildEnv: JSON.stringify({ ...TEST_BUILD_ENV, PATH: "/tmp" }) }, /PATH is not a build setting/);
  refused({ buildEnv: JSON.stringify({ ...TEST_BUILD_ENV, EXPO_PUBLIC_SUPABASE_ANON_KEY: "x" }) }, /comes from Expo's environment/);
  refused({ buildEnv: JSON.stringify({ ...TEST_BUILD_ENV, EXPO_PUBLIC_X: "a\nb" }) }, /plain text/);
  refused({ buildEnv: JSON.stringify({ ...TEST_BUILD_ENV, EXPO_PUBLIC_X: "eyJhbGci••••" }) }, /plain text/);
  refused({ buildEnv: JSON.stringify({ APP_NAME_SUFFIX: " Test" }) }, /APP_ID_SUFFIX ".test"/);
  assert.throws(() => buildEnvFor("production", JSON.stringify(TEST_BUILD_ENV)), /leave build_env empty/);
});

test("the settings reach the update's steps exactly, a leading space included", () => {
  const text = githubEnvText({ APP_NAME_SUFFIX: " Test", APP_ID_SUFFIX: ".test" });
  const m = /^APP_NAME_SUFFIX<<(RATION_[0-9a-f]{16})\n Test\n\1\nAPP_ID_SUFFIX<<(RATION_[0-9a-f]{16})\n\.test\n\2\n$/.exec(text);
  assert.ok(m, text);
});

test("as the workflow runs it: the plan in GITHUB_OUTPUT, the settings in GITHUB_ENV; a wrong input stops it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ration app update "));
  try {
    const out = path.join(dir, "output");
    const env = path.join(dir, "env");
    const run = (vars) => spawnSync(process.execPath, [path.join(ROOT, "scripts", "app-update.mjs")], { encoding: "utf8", env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, GITHUB_ENV: env, ...vars } });
    const ok = run({ APP: "delivery", CHANNEL: "test", MESSAGE: "New button text", REF: "abc1234", BUILD_ENV: "" });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(fs.readFileSync(out, "utf8"), "ref=abc1234\nenvironment=preview\napps=delivery\n");
    assert.match(fs.readFileSync(env, "utf8"), /APP_ID_SUFFIX<<RATION_\w+\n\.test\n/);
    assert.match(ok.stdout, /Update for the test apps \(delivery\): code abc1234, Expo environment "preview"/);
    const bad = run({ APP: "delivery", CHANNEL: "production", MESSAGE: "x", BUILD_ENV: JSON.stringify(TEST_BUILD_ENV) });
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /::error::Production's apps take every setting/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the workflow: started by hand, inputs only through the environment, Linux, eas update with the channel and environment", async (t) => {
  const text = fs.readFileSync(WORKFLOW, "utf8");
  let yaml;
  try {
    yaml = (await import("js-yaml")).default;
  } catch {
    t.skip("js-yaml is not installed");
    return;
  }
  const wf = yaml.load(text);
  assert.deepEqual(Object.keys(wf.on), ["workflow_dispatch"]);
  const inputs = wf.on.workflow_dispatch.inputs;
  assert.deepEqual(inputs.app.options, ["both", ...Object.keys(APPS)]);
  assert.deepEqual(inputs.channel.options, Object.keys(CHANNELS));
  assert.equal(inputs.channel.default, "test");
  assert.equal(inputs.message.required, true);
  const job = wf.jobs.update;
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.deepEqual(job.strategy.matrix.include.map((m) => [m.name, m.dir]), Object.entries(APPS));
  const send = job.steps.find((s) => s.name === "Send the update");
  assert.match(send.run, /eas-cli@[\d.]+ update --channel "\$CHANNEL" --environment "\$EAS_ENVIRONMENT" --platform android --message "\$MESSAGE" --non-interactive/);
  assert.equal(send.env.EXPO_TOKEN, "${{ secrets.EXPO_TOKEN }}");
  // No input is pasted into a script: every run line reads them from the environment.
  for (const step of job.steps) if (step.run) assert.doesNotMatch(step.run, /\$\{\{\s*inputs\./, step.name);
  const plan = job.steps.find((s) => s.id === "plan");
  assert.equal(plan.run, "node tools/scripts/app-update.mjs");
});
