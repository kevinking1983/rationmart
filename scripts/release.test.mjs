// release build (5 Dec 2026): release safety. Real phones and store builds get only the production
// branch (R31, R67), the CI and production versions that no longer float (R33), Dependabot keeps the
// platform out of grouped updates (R45).
// node --test scripts/release.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import yaml from "js-yaml";

import { PlanError, RELEASE_BRANCH, releaseCommitProblem, updatePlan } from "./app-update.mjs";
import { leftOutPath } from "./ci-snapshot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// In the CI copy, android-apps.yml and dependabot.yml are kept under .ci-left-out (scripts/ci-snapshot.mjs).
const workflow = (name) => yaml.load(fs.readFileSync(leftOutPath(ROOT, `.github/workflows/${name}`), "utf8"));
const bash = (script, env) => spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

const PROD = "a".repeat(40);
const OTHER = "b".repeat(40);

test("R31: an update for real phones takes only the production branch", () => {
  assert.equal(RELEASE_BRANCH, "production");
  for (const channel of ["production", "play"]) {
    assert.equal(updatePlan({ app: "both", channel, message: "x" }).ref, "production");
    assert.equal(updatePlan({ app: "both", channel, message: "x", ref: "production" }).ref, "production");
    // A commit passes the inputs; it is checked against the branch once fetched.
    assert.equal(updatePlan({ app: "both", channel, message: "x", ref: PROD }).ref, PROD);
    for (const ref of ["main", "wip/release", "claude/x", "v1.0"])
      assert.throws(() => updatePlan({ app: "both", channel, message: "x", ref }), (e) => e instanceof PlanError && /take only the production branch/.test(e.message), `${channel} ${ref}`);
  }
  // The test apps take any branch or commit, as before.
  assert.equal(updatePlan({ app: "customer", channel: "test", message: "x", ref: "wip/release" }).ref, "wip/release");
});

test("R31: once fetched, the code must be the production branch's newest commit", () => {
  assert.equal(releaseCommitProblem({ channel: "production", commit: PROD, releaseCommit: PROD }), null);
  assert.equal(releaseCommitProblem({ channel: "play", commit: PROD, releaseCommit: `${PROD}\n` }), null);
  assert.match(releaseCommitProblem({ channel: "production", commit: OTHER, releaseCommit: PROD }), /is not the production branch's newest commit \(aaaaaaa\).*Nothing was sent/);
  assert.match(releaseCommitProblem({ channel: "play", commit: OTHER, releaseCommit: PROD }), /not the production branch's newest commit/);
  // No production branch (or it could not be read): nothing goes to real phones.
  assert.match(releaseCommitProblem({ channel: "production", commit: PROD, releaseCommit: "" }), /Could not read the production branch/);
  assert.equal(releaseCommitProblem({ channel: "test", commit: OTHER, releaseCommit: "" }), null);

  const run = (env) => spawnSync(process.execPath, [path.join(ROOT, "scripts", "app-update.mjs"), "release-commit"], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  const ok = run({ CHANNEL: "play", COMMIT: PROD, RELEASE_COMMIT: PROD });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const bad = run({ CHANNEL: "production", COMMIT: OTHER, RELEASE_COMMIT: PROD });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /::error::The code to send \(bbbbbbb\) is not the production branch's newest commit/);
  assert.equal(run({ CHANNEL: "test", COMMIT: OTHER, RELEASE_COMMIT: "" }).status, 0);
});

test("R31: the App update workflow checks the commit after fetching it and before anything is sent", () => {
  const steps = workflow("app-update.yml").jobs.update.steps;
  const names = steps.map((s) => s.name);
  const at = (n) => names.indexOf(n);
  assert.ok(at("Get the code") >= 0 && at("Get the code") < at("Only production's commit"));
  assert.ok(at("Only production's commit") < at("Install") && at("Install") < at("Send the update"));
  const check = steps[at("Only production's commit")];
  assert.equal(check.if, "steps.chosen.outputs.run == 'true'");
  assert.equal(check["working-directory"], "code");
  assert.match(check.run, /git rev-parse HEAD/);
  assert.match(check.run, /git ls-remote origin refs\/heads\/production/);
  assert.match(check.run, /node \.\.\/tools\/scripts\/app-update\.mjs release-commit/);
  assert.doesNotMatch(check.run, /\$\{\{/);
});

test("R67: the Android apps workflow builds only from the production branch", () => {
  const steps = workflow("android-apps.yml").jobs.build.steps;
  const guard = steps[0];
  assert.equal(guard.name, "Only the production branch");
  assert.equal(guard.if, undefined, "it runs for every app");
  assert.equal(guard.env.REF, "${{ github.ref }}");
  assert.equal(bash(guard.run, { REF: "refs/heads/production" }).status, 0);
  for (const ref of ["refs/heads/main", "refs/heads/wip/x", "refs/tags/production", "refs/heads/production-old"]) {
    const res = bash(guard.run, { REF: ref });
    assert.equal(res.status, 1, ref);
    assert.match(res.stdout, /::error::Store builds use production's address and key.*Nothing was built/);
  }
  // Both profiles it offers build with production's settings, which is why the guard is there.
  const profiles = workflow("android-apps.yml").on.workflow_dispatch.inputs.profile.options;
  for (const dir of ["apps/mobile", "apps/rider"]) {
    const eas = JSON.parse(fs.readFileSync(path.join(ROOT, dir, "eas.json"), "utf8")).build;
    for (const p of profiles) assert.equal(eas[p].environment, "production", `${dir} ${p}`);
  }
});

test("R33: CI and production name exact versions (runner image, Deno, the CI database image, Tailscale)", async () => {
  for (const file of fs.readdirSync(path.join(ROOT, ".github", "workflows")).filter((f) => f.endsWith(".yml"))) {
    const wf = workflow(file);
    for (const [id, job] of Object.entries(wf.jobs)) assert.match(String(job["runs-on"]), /^ubuntu-\d\d\.\d\d$/, `${file} ${id}`);
  }
  const ci = workflow("ci.yml");
  const deno = ci.jobs.functions.steps.find((s) => String(s.uses).startsWith("denoland/setup-deno"));
  assert.match(deno.with["deno-version"], /^v\d+\.\d+\.\d+$/);
  assert.match(ci.jobs.database.services.postgres.image, /^postgis\/postgis:17-[\d.]+@sha256:[0-9a-f]{64}$/);
  const { TAILSCALE_IMAGE } = await import("./system/tunnel.mjs");
  assert.match(TAILSCALE_IMAGE, /^tailscale\/tailscale:v\d+\.\d+\.\d+$/);
  for (const f of ["scripts/prod.mjs", "scripts/system/tunnel.mjs"]) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), "utf8"), /tailscale\/tailscale:(stable|latest)/, f);
});

test("R45: Dependabot never puts the Supabase CLI (production's platform) in a grouped update", () => {
  const dep = yaml.load(fs.readFileSync(leftOutPath(ROOT, ".github/dependabot.yml"), "utf8"));
  const npm = dep.updates.find((u) => u["package-ecosystem"] === "npm");
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.devDependencies?.supabase || pkg.dependencies?.supabase, "the CLI is pinned in package.json");
  for (const [name, group] of Object.entries(npm.groups)) {
    assert.ok(group.patterns.includes("*"), name);
    assert.ok((group["exclude-patterns"] ?? []).includes("supabase"), `group ${name} leaves the Supabase CLI out`);
  }
});

test("R66: Please update compares each build's own number, not the version text every build shares", async () => {
  const { register } = await import("node:module");
  register(
    "data:text/javascript," +
      encodeURIComponent(`export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`),
  );
  const L = await import("../packages/api/src/launch.ts");
  const status = { app: "customer", min_version: "12", latest_version: "14", update_url: "https://rationmart.in/download", message: null, updated_at: "" };
  assert.equal(L.updateNeed(status, 11), "required");
  assert.equal(L.updateNeed(status, 12), "available");
  assert.equal(L.updateNeed(status, "13"), "available");
  assert.equal(L.updateNeed(status, 14), null);
  assert.equal(L.updateNeed(status, null), null, "a build that cannot tell its number is never stopped");
  assert.equal(L.isBuildNumber("12"), true);
  assert.equal(L.isBuildNumber(""), true);
  assert.equal(L.isBuildNumber("1.2.0"), false);
  assert.match(L.describeOwnerSettingsError(new Error("BAD_VERSION")), /whole number, for example 12/);
  // Both apps pass their build number (the Android version code), never app.json's "0.1.0".
  for (const app of ["mobile", "rider"]) {
    const src = fs.readFileSync(path.join(ROOT, "apps", app, "src", "components", "AppUpdate.tsx"), "utf8");
    assert.match(src, /export const APP_BUILD = INSTALLED\.versionCode;/, app);
    assert.match(src, /updateNeed\(status, APP_BUILD\)/, app);
    assert.doesNotMatch(src, /updateNeed\(status, APP_VERSION\)/, app);
    assert.ok(src.indexOf("const INSTALLED") < src.indexOf("export const APP_BUILD"), app);
  }
  const consoleCard = fs.readFileSync(path.join(ROOT, "apps", "admin", "src", "components", "owner-settings.tsx"), "utf8");
  assert.match(consoleCard, /label="Lowest build that may be used"/);
  assert.match(consoleCard, /isBuildNumber\(f\.min_version\)/);
});

test("R47, R72, R73: the developer docs say what is true", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const readme = read("README.md");
  assert.doesNotMatch(readme, /groceries in minutes|Cloudflare Pages|RazorpayX|^- `app`:|^- `web`:/m);
  assert.match(readme, /monthly ration/);
  assert.match(readme, /^- `production`: what production runs/m);
  assert.match(readme, /Cashfree \(main/);
  assert.match(readme, /Never set roles with SQL on production or the test\s+system/);
  // The server set-up waits for the deploy key only with a terminal (server-setup.sh: [ -t 0 ]).
  const guide = read("infra/production/README.md");
  assert.doesNotMatch(guide, /ssh root@[^\n"]*"bash server-setup\.sh/);
  assert.match(guide, /ssh -t root@<server's IP> "bash server-setup\.sh --repo/);
  assert.match(read("infra/production/linux/server-setup.sh"), /if \[ -t 0 \]; then/);
  // The PC is dead: a new tunnel by name (the old one's key file is on the dead PC).
  const playbook = read("docs/production/go-live.md");
  assert.match(playbook, /cloudflare-setup --name rationmart-prod-2 --replace-dns/);
  assert.doesNotMatch(playbook, /`npm run prod -- cloudflare-setup --replace-dns`/);
});
