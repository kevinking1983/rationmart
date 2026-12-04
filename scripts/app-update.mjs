// Over-the-air updates for the installed Android apps, packed on GitHub's Linux computers (the
// workflow .github/workflows/app-update.yml runs this first, then `eas update`).
//
// Why not on the owner's PC: `eas update` (and `npx expo export --platform android`) stop there while
// packing, in Hermes's compiler (hermesc.exe from the hermes-compiler package React Native 0.88 uses),
// with Windows code 3221226505 (0xC0000409: the program stopped itself on an internal error; the
// "variable was not declared" lines before it are ordinary warnings). The same packing works on Linux,
// where Expo builds the apps every time, so updates are packed there.
//
// An update must carry what the installed build was built with: the EAS environment's values (the API
// address and app key, which app-keys stores) and the build profile's own settings, which `eas update`
// never reads from eas.json. For the test apps those are in the test system's infra/eas.test.json
// (build.test.env); the test system's `app-update` command sends them as build_env, and TEST_BUILD_ENV
// is the same list for a run started by hand (ration-test's tests check that they match).
//
//   node scripts/app-update.mjs     (in the workflow) checks the inputs (APP, CHANNEL, MESSAGE, REF,
//                                   BUILD_ENV), then writes the plan to GITHUB_OUTPUT and the build
//                                   settings to GITHUB_ENV
//   node scripts/app-update.mjs release-commit   (after fetching the code) for the real apps, refuses
//                                   anything but the production branch's newest commit (CHANNEL, COMMIT,
//                                   RELEASE_COMMIT)
import crypto from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

/** The test apps' build settings (ration-test infra/eas.test.json, build.test.env). */
export const TEST_BUILD_ENV = Object.freeze({
  APP_ID_SUFFIX: ".test",
  APP_NAME_SUFFIX: " Test",
  EXPO_PUBLIC_MAPS_PROVIDER: "osm",
  EXPO_PUBLIC_TEST_NUMBERS: "on",
});

/** The Play Store build's own settings (eas.json, profile "play"). */
export const PLAY_BUILD_ENV = Object.freeze({ EXPO_PUBLIC_TEST_NUMBERS: "off" });

/**
 * Each channel's apps: the EAS environment their builds use, the branch they are built from, and
 * their build profile's settings. Production's apps (the APK on the website's download page,
 * profile production-apk) take everything from Expo's production environment. The Play Store's
 * (profile "play") have a channel of their own, so they know they are updated by the Play Store
 * and never offer the website's APK (Google's rules); a fix for the real apps goes to both.
 */
export const CHANNELS = Object.freeze({
  test: { environment: "preview", ref: "main", env: TEST_BUILD_ENV },
  production: { environment: "production", ref: "production", env: {} },
  play: { environment: "production", ref: "production", env: PLAY_BUILD_ENV },
});

/** The branch production runs; the only code the real apps may get. */
export const RELEASE_BRANCH = "production";
const COMMIT = /^[0-9a-f]{7,40}$/;

export const APPS = Object.freeze({ customer: "apps/mobile", delivery: "apps/rider" });

/** Settings an update may carry from the build profile (the app's id and name, and EXPO_PUBLIC_ ones). */
const ALLOWED_NAME = /^(APP_ID_SUFFIX|APP_NAME_SUFFIX|EXPO_PUBLIC_[A-Z0-9_]+)$/;
/** These come only from Expo's environment (app-keys stores them there), never from the inputs. */
const FROM_EXPO = new Set(["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY"]);

export class PlanError extends Error {}
const refuse = (message) => {
  throw new PlanError(message);
};

/** The build settings an update carries: `text` (JSON, or empty for the channel's own), checked. */
export const buildEnvFor = (channel, text) => {
  const raw = String(text ?? "").trim();
  if (!raw) return { ...CHANNELS[channel].env };
  let env;
  try {
    env = JSON.parse(raw);
  } catch {
    refuse(`build_env must be JSON such as {"APP_ID_SUFFIX":".test"} (or empty for the ${channel} apps' own settings).`);
  }
  if (!env || typeof env !== "object" || Array.isArray(env)) refuse("build_env must be a JSON object of names and values.");
  for (const [name, value] of Object.entries(env)) {
    if (!ALLOWED_NAME.test(name)) refuse(`build_env: ${name} is not a build setting an update can carry (APP_ID_SUFFIX, APP_NAME_SUFFIX or EXPO_PUBLIC_...).`);
    if (FROM_EXPO.has(name)) refuse(`build_env: ${name} comes from Expo's environment (app-keys stores it there), not from here.`);
    if (typeof value !== "string" || !/^[\x20-\x7e]*$/.test(value)) refuse(`build_env: ${name} must be plain text (printable ASCII, no line breaks).`);
  }
  if (channel !== "test" && Object.keys(env).length) refuse(`${channel === "play" ? "The Play Store apps" : "Production's apps"} take every setting from Expo's production environment and their build profile: leave build_env empty.`);
  // An update without the test app's id would carry the real app's name and link scheme.
  if (channel === "test" && env.APP_ID_SUFFIX !== CHANNELS.test.env.APP_ID_SUFFIX) refuse(`build_env for the test apps must have APP_ID_SUFFIX "${CHANNELS.test.env.APP_ID_SUFFIX}" (as their build).`);
  return env;
};

/** The checked plan of one run: { apps, channel, environment, ref, message, env }. */
export const updatePlan = ({ app, channel, message, ref, buildEnv }) => {
  const which = String(app ?? "").trim();
  if (which !== "both" && !APPS[which]) refuse(`app must be customer, delivery or both (got "${which}").`);
  const ch = String(channel ?? "").trim();
  if (!CHANNELS[ch]) refuse(`channel must be ${Object.keys(CHANNELS).join(" or ")} (got "${ch}").`);
  const text = String(message ?? "").trim();
  if (!text) refuse("Say in a few words what the update changes (message).");
  if (text.length > 200 || /[\x00-\x1f\x7f]/.test(text)) refuse("The message must be one line of at most 200 characters.");
  const r = String(ref ?? "").trim() || CHANNELS[ch].ref;
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(r) || r.includes("..")) refuse(`ref must be a branch name or a commit (got "${r}").`);
  // release build (R31): real phones run only what production runs, the production branch. Another
  // branch is refused here; a commit is checked against the branch once the code is fetched
  // (releaseCommitProblem, the workflow's "Only production's commit" step).
  if (CHANNELS[ch].ref === RELEASE_BRANCH && r !== RELEASE_BRANCH && !COMMIT.test(r))
    refuse(`${ch === "play" ? "The Play Store apps" : "Production's apps"} take only the ${RELEASE_BRANCH} branch (production runs it): leave ref empty, or give the ${RELEASE_BRANCH} branch's newest commit (got "${r}").`);
  return { apps: which === "both" ? Object.keys(APPS) : [which], channel: ch, environment: CHANNELS[ch].environment, ref: r, message: text, env: buildEnvFor(ch, buildEnv) };
};

/**
 * release build (R31): why the fetched code may not go to this channel's phones, or null. For the
 * real apps (production and play) it must be exactly the production branch's newest commit, so an
 * update never carries code production does not run (a branch, an older or an unreleased commit).
 */
export const releaseCommitProblem = ({ channel, commit, releaseCommit }) => {
  if (CHANNELS[channel]?.ref !== RELEASE_BRANCH) return null;
  const c = String(commit ?? "").trim();
  const p = String(releaseCommit ?? "").trim();
  if (!/^[0-9a-f]{40}$/.test(p)) return `Could not read the ${RELEASE_BRANCH} branch's newest commit, so nothing was sent to real phones.`;
  if (c !== p) return `The code to send (${c.slice(0, 7) || "unknown"}) is not the ${RELEASE_BRANCH} branch's newest commit (${p.slice(0, 7)}). Real phones get only what production runs: leave ref empty to send the ${RELEASE_BRANCH} branch. Nothing was sent.`;
  return null;
};

/** GITHUB_ENV lines for the build settings (multi-line form, so a leading space such as " Test" stays). */
export const githubEnvText = (env) =>
  Object.entries(env)
    .map(([name, value]) => {
      const mark = `RATION_${crypto.randomBytes(8).toString("hex")}`;
      return `${name}<<${mark}\n${value}\n${mark}\n`;
    })
    .join("");

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  try {
    const e = process.env;
    // The workflow's second call, after fetching the code: node app-update.mjs release-commit.
    if (process.argv[2] === "release-commit") {
      const why = releaseCommitProblem({ channel: e.CHANNEL, commit: e.COMMIT, releaseCommit: e.RELEASE_COMMIT });
      if (why) throw new PlanError(why);
      console.log(CHANNELS[e.CHANNEL]?.ref === RELEASE_BRANCH ? `The code is the ${RELEASE_BRANCH} branch's newest commit (${String(e.COMMIT).slice(0, 7)}).` : "The test apps: any branch or commit.");
      process.exit(0);
    }
    const plan = updatePlan({ app: e.APP, channel: e.CHANNEL, message: e.MESSAGE, ref: e.REF, buildEnv: e.BUILD_ENV });
    if (e.GITHUB_OUTPUT) fs.appendFileSync(e.GITHUB_OUTPUT, `ref=${plan.ref}\nenvironment=${plan.environment}\napps=${plan.apps.join(",")}\n`);
    if (e.GITHUB_ENV) fs.appendFileSync(e.GITHUB_ENV, githubEnvText(plan.env));
    console.log(`Update for the ${plan.channel} apps (${plan.apps.join(" and ")}): code ${plan.ref}, Expo environment "${plan.environment}".`);
    console.log(`Build settings: ${Object.keys(plan.env).length ? Object.entries(plan.env).map(([k, v]) => `${k}="${v}"`).join(", ") : "none (all from Expo's environment)"}`);
  } catch (err) {
    console.log(`::error::${err instanceof PlanError ? err.message : err}`);
    process.exit(1);
  }
}
