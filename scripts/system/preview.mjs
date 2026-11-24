// The preview switch (decided 24 Nov 2026): before market launch rationmart.in shows the TEST system's
// website, while production is set up privately. npm run prod -- preview on|off|status:
//
//   on      production's Cloudflare tunnel (the config file cloudflare-setup made on this computer) is
//           rewritten so every address of the domain goes to the preview gate on this computer
//           (previewgate.mjs, 127.0.0.1:3900): rationmart.in and www get the test system's website when
//           it answers and a small "Opening soon" page otherwise (test system stopped, or production
//           active on 16 GB); console. and api. answer "not available"; every answer carries
//           X-Robots-Tag: noindex, nofollow. The rewritten file is checked by cloudflared before it is
//           used; production's own file is kept beside it (cloudflared.production.yml). The preview runs
//           the gate and the tunnel itself (processes preview-gate and preview-tunnel, in production's
//           logs folder), whichever system is active. Production, whenever it runs, is private: its
//           website, Console 1 and API only on this PC's Tailscale network (Serve, never Funnel; the
//           tunnel kind tailscale-private, tunnel.mjs), restarted that way when it was running.
//   off     the gate and the preview's tunnel stop, the config file goes back byte for byte as it was,
//           and production (restarted when it runs) takes rationmart.in, www and api again; Console 1
//           stays private on Tailscale. The test system keeps its own Tailscale Funnel addresses all along.
//   status  which mode is on and what each address shows (also part of npm run prod -- status).
//
// The mode is remembered in production's work folder (preview.json), so restarts keep it: the
// scheduled start and the 10-minute check (scripts/systems.mjs start|watch) keep the gate and the
// tunnel running (keepPreview). The switch refuses a half-done state (cloudflared missing, no config
// made by cloudflare-setup, the test system's website port unknown) and then changes nothing.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { cleanDomain, domainRoutes, explainFailure, tunnelConfig } from "./cloudflare.mjs";
import { busyNow, fail, green, has, red, runStatus, say, startProcess, stopProcess, waitFor } from "./procs.mjs";
import { readEnvFile } from "./profile.mjs";
import { dbRunning } from "./stack.mjs";
import { readParts } from "./systems.mjs";
import { PRIVATE_PORTS, privateUrls, tailscaleCli, tailscaleDns } from "./tunnel.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The gate's script (run as its own process). */
export const GATE_SCRIPT = path.join(HERE, "previewgate.mjs");
/** The gate on this computer (the tunnel sends the domain's addresses here), and the preview tunnel's health page. */
export const GATE_PORT = 3900;
export const TUNNEL_METRICS_PORT = 3901;
/** The attached part whose website the preview shows (systems.local.json). */
export const TEST_PART = "test";
/** The first line of a config file the preview wrote; cloudflare-setup's own start with SETUP_MARK. */
export const PREVIEW_MARK = "# The preview (npm run prod -- preview on)";
export const SETUP_MARK = "# Made by npm run prod -- cloudflare-setup";
/** The preview's processes, with their window labels (no label may be the start of another part's). */
export const PROCESSES = { gate: { name: "preview-gate", label: "preview gate" }, tunnel: { name: "preview-tunnel", label: "preview tunnel" } };

export const MODE_LINES = { preview: "rationmart.in: preview (test shop)", production: "rationmart.in: production" };

/** The preview's files in production's work folder. */
export const previewFiles = (work) => ({
  state: path.join(work, "preview.json"),
  saved: path.join(work, "cloudflared.production.yml"),
  appLink: path.join(work, "preview-app.json"),
});

/** The main project's production work folder (the test system reads the mode from there). */
export const productionWork = (root) => path.join(root, "infra", "production", ".workdir");

/** The remembered mode: { on, mode, since, ... } (production when nothing was recorded). */
export const readPreview = (work) => {
  try {
    const s = JSON.parse(fs.readFileSync(previewFiles(work).state, "utf8"));
    if (s?.mode === "preview") return { ...s, on: true };
  } catch {
    // nothing recorded (or unreadable): production
  }
  return { on: false, mode: "production", since: null };
};

/** A file written whole or not at all (through a temporary file beside it). */
const writeWhole = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.new`;
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
};

export const writePreview = (work, state) => writeWhole(previewFiles(work).state, `${JSON.stringify(state, null, 2)}\n`);

/** "rationmart.in: preview (test shop)" or "rationmart.in: production". */
export const modeLine = (work) => (readPreview(work).on ? MODE_LINES.preview : MODE_LINES.production);

// ---------------------------------------------------------------------------
// The tunnel's config file
// ---------------------------------------------------------------------------

/** What a cloudflared config file holds: tunnel id, its credentials-file line as written, the hostnames, who made it. */
export const parseTunnelConfig = (text) => {
  const t = String(text ?? "");
  return {
    tunnel: /^tunnel:[ \t]*(\S+)[ \t]*$/m.exec(t)?.[1] ?? null,
    credentials: /^credentials-file:.*\S.*$/m.exec(t)?.[0].replace(/\s+$/, "") ?? null,
    hosts: [...t.matchAll(/^[ \t]*-[ \t]*hostname:[ \t]*(\S+)[ \t]*$/gm)].map((m) => m[1].toLowerCase()),
    madeBySetup: t.startsWith(SETUP_MARK),
    preview: t.startsWith(PREVIEW_MARK),
  };
};

/** The credentials file a credentials-file line names (cloudflare-setup writes it as a JSON string). */
const credentialsPath = (line) => {
  const raw = line.slice(line.indexOf(":") + 1).trim();
  try {
    return JSON.parse(raw);
  } catch {
    return raw.replace(/^'(.*)'$/, "$1");
  }
};

/** The domain's four addresses, then any other address production's file had: all go to the gate. */
export const previewHosts = (domain, hosts = []) => [...new Set([domain, `www.${domain}`, `console.${domain}`, `api.${domain}`, ...hosts])];

/**
 * The preview's config file, made from production's (cloudflare-setup's): the same tunnel and key
 * file, every address of the domain to the gate on this computer, anything else not found.
 */
export const previewConfig = (original, { domain, gatePort = GATE_PORT }) => {
  const c = parseTunnelConfig(original);
  if (!c.tunnel || !c.credentials) throw new Error("not a tunnel config file");
  return [
    `${PREVIEW_MARK}: ${domain} shows the test system's website. npm run prod -- preview off puts production's own file back (kept beside it as cloudflared.production.yml until then).`,
    `tunnel: ${c.tunnel}`,
    c.credentials,
    "ingress:",
    "  # The preview gate on this computer: the test website (or Opening soon); console. and api. not available; noindex on everything.",
    ...previewHosts(domain, c.hosts).flatMap((host) => [`  - hostname: ${host}`, `    service: http://127.0.0.1:${gatePort}`]),
    "  # Anything else: not found.",
    "  - service: http_status:404",
    "",
  ].join("\n");
};

/**
 * Production's own config file when the copy kept by preview on was lost: written again from the
 * preview's file exactly as cloudflare-setup writes it (the same tunnel, key file and addresses).
 */
export const productionConfigAgain = (previewText, { domain, ports, publicConsole }) => {
  const c = parseTunnelConfig(previewText);
  return tunnelConfig({ tunnelId: c.tunnel, credentialsFile: credentialsPath(c.credentials), routes: domainRoutes(domain, ports, { publicConsole }) });
};

// ---------------------------------------------------------------------------
// The test system's website
// ---------------------------------------------------------------------------
const validPort = (p) => Number.isInteger(p) && p > 0 && p < 65536;

/**
 * The test system as the preview needs it ({ site: { web, api, secrets, title, cli } }), from its
 * part's preview.mjs (previewSite), or { problem } in plain words.
 */
export const findTestSite = async (root, { importer = (file) => import(pathToFileURL(file).href) } = {}) => {
  let parts;
  try {
    parts = readParts(root);
  } catch (e) {
    return { problem: `${e instanceof Error ? e.message : e} So the test system's website port is unknown.` };
  }
  const part = parts[TEST_PART];
  if (!part || part.kind !== "system")
    return { problem: "The test system is not attached to this folder (npm run switch lists the systems), so the preview does not know which port its website uses." };
  const cli = `node ${path.relative(root, path.join(part.dir, part.run)).split(path.sep).join("/")}`;
  const tooOld = `The test system's tools do not say which port its website uses (they are older than the preview). Update them first: ${cli} update`;
  const file = path.join(part.dir, "preview.mjs");
  if (!fs.existsSync(file)) return { problem: tooOld };
  let site;
  try {
    site = (await importer(file)).previewSite?.(part.dir);
  } catch (e) {
    return { problem: `${tooOld}\n(Reading ${file} failed: ${e instanceof Error ? e.message : e})` };
  }
  if (!site || !validPort(site.web)) return { problem: tooOld };
  return { site: { title: site.title ?? "the test system", web: site.web, api: validPort(site.api) ? site.api : null, secrets: site.secrets ?? null, cli: site.cli ?? cli } };
};

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

/** The ways the preview acts on this computer; tests replace them with fakes. */
export const previewDeps = (profile, root, over = {}) => ({
  profile,
  root,
  settings: () => readEnvFile(profile.settings),
  has,
  cloudflared: (args) => runStatus("cloudflared", args, { quiet: true }),
  start: (proc, cmd, args) => startProcess(profile, proc.name, cmd, args, {}, { label: proc.label }),
  stop: (proc) => stopProcess(profile, proc.name, { label: proc.label }),
  productionRunning: () => dbRunning(profile),
  // A fresh node, so the start reads the new mode (private while on, the domain while off).
  restartProduction: () => spawnSync(process.execPath, [path.join(root, "scripts", "prod.mjs"), "start"], { cwd: root, stdio: "inherit" }).status ?? 1,
  tailscaleDns,
  serveOff: (ports) => {
    const cli = tailscaleCli();
    if (cli) for (const port of ports) runStatus(cli, ["serve", `--https=${port}`, "off"], { quiet: true });
  },
  probe: async (url, ms = 3000) => {
    try {
      return (await fetch(url, { signal: AbortSignal.timeout(ms) })).status;
    } catch {
      return 0;
    }
  },
  waitFor,
  importer: (file) => import(pathToFileURL(file).href),
  busy: () => busyNow(profile.files.busy),
  log: console.log,
  say,
  now: () => new Date(),
  ...over,
});

const NOTHING = "Nothing was changed.";

/**
 * Production's tunnel config as the preview needs it, or a plain refusal (fail): cloudflared on this
 * computer, and the config file cloudflare-setup made (or the preview's own).
 */
export const tunnelSetup = (d) => {
  const { profile } = d;
  const S = d.settings();
  const setup = `${profile.cli} cloudflare-setup`;
  if (!d.has("cloudflared"))
    fail(`cloudflared is not installed on this computer, so the preview cannot use production's Cloudflare tunnel. Install it (winget install --id Cloudflare.cloudflared), open a new window and try again. ${NOTHING}`);
  const file = S.CLOUDFLARE_TUNNEL_CONFIG || "";
  if ((S.TUNNEL || "").toLowerCase() !== "cloudflare" || !file) {
    if (S.CLOUDFLARE_TUNNEL_TOKEN)
      fail(`Production's tunnel runs from a token made in Cloudflare's Zero Trust pages; the preview needs the config file that ${setup} makes on this computer. Run it first (${profile.readme}, "Or: the company domain through Cloudflare"), then try again. ${NOTHING}`);
    fail(`Production's Cloudflare tunnel is not set up on this computer yet. Run ${setup} first (${profile.readme}, "Or: the company domain through Cloudflare"), then try again. ${NOTHING}`);
  }
  if (!fs.existsSync(file)) fail(`The tunnel's config file ${file} is missing. Run ${setup} again, then try again. ${NOTHING}`);
  const text = fs.readFileSync(file, "utf8");
  const c = parseTunnelConfig(text);
  if (!(c.madeBySetup || c.preview) || !c.tunnel || !c.credentials)
    fail(`The tunnel's config file ${file} was not made by ${setup} (or was changed by hand), so the preview will not rewrite it. Run ${setup} again, then try again. ${NOTHING}`);
  const domain = cleanDomain(S.PROD_WEB_URL) ?? cleanDomain(c.hosts[0]);
  if (!domain) fail(`PROD_WEB_URL in ${path.basename(profile.settings)} names no domain. Run ${setup} again, then try again. ${NOTHING}`);
  return { file, text, config: c, domain, settings: S };
};

/** Writes `text` beside `file`, has cloudflared check it, and returns the checked file (or refuses, removing it). */
const checkedConfig = (d, file, text) => {
  // A .yml name of its own, so cloudflared reads it as the config file it will be.
  const temp = `${file}.checking.yml`;
  fs.writeFileSync(temp, text);
  const res = d.cloudflared(["tunnel", "--config", temp, "ingress", "validate"]);
  if (res.status !== 0) {
    fs.rmSync(temp, { force: true });
    fail(`${explainFailure("cloudflared's check of the new config file", `${res.stderr ?? ""}${res.stdout ?? ""}`)}\n${NOTHING}`);
  }
  return temp;
};

/**
 * The preview's config in place of production's (production's own kept beside it). Returns true
 * when the file changed. Refuses (fail) before changing anything when cloudflared rejects it.
 */
const applyPreviewConfig = (d, t, work) => {
  if (t.config.preview) return false;
  const temp = checkedConfig(d, t.file, previewConfig(t.text, { domain: t.domain }));
  writeWhole(previewFiles(work).saved, t.text);
  fs.renameSync(temp, t.file);
  return true;
};

const startGate = (d, work) => d.start(PROCESSES.gate, process.execPath, [GATE_SCRIPT, previewFiles(work).state]);
const startTunnel = (d, t) =>
  d.start(PROCESSES.tunnel, "cloudflared", ["tunnel", "--no-autoupdate", "--metrics", `127.0.0.1:${TUNNEL_METRICS_PORT}`, "--config", t.file, "run"]);
const gateUrl = (part = "health") => `http://127.0.0.1:${GATE_PORT}/__preview/${part}`;
const tunnelReadyUrl = () => `http://127.0.0.1:${TUNNEL_METRICS_PORT}/ready`;

const refuseWhileBusy = (d) => {
  const other = d.busy();
  if (other) fail(`${d.profile.title} is busy: ${other.what} (process ${other.pid}) is still running. Try again when it has finished. ${NOTHING}`);
};

/** npm run prod -- preview on */
export const previewOn = async (d) => {
  const { profile, log } = d;
  const work = profile.dirs.work;
  refuseWhileBusy(d);
  const t = tunnelSetup(d);
  const found = await findTestSite(d.root, { importer: d.importer });
  if (found.problem) fail(`${found.problem}\n${NOTHING}`);
  const before = readPreview(work);
  const state = {
    mode: "preview",
    since: before.on && before.since ? before.since : d.now().toISOString(),
    domain: t.domain,
    gatePort: GATE_PORT,
    test: found.site,
    logo: path.join(d.root, "apps", "web", "public", "logo.png"),
    appLinkFile: previewFiles(work).appLink,
  };
  // 1. The new config file, checked by cloudflared: a refusal here changes nothing.
  const temp = t.config.preview ? null : checkedConfig(d, t.file, previewConfig(t.text, { domain: t.domain }));
  // 2. The mode first: whatever happens next, starts from now on keep production private.
  writePreview(work, state);
  if (temp) {
    writeWhole(previewFiles(work).saved, t.text);
    fs.renameSync(temp, t.file);
  }
  // 3. Production's own tunnel (when it runs) stops; the preview's gate and tunnel start.
  d.say(`${t.domain} now shows the test system's website`);
  d.stop({ name: "tunnel" });
  startGate(d, work);
  startTunnel(d, t);
  // 4. Production, when it runs, starts again privately (built for its Tailscale addresses).
  if (d.productionRunning()) {
    d.say("Production is running: starting it again, privately on your Tailscale network");
    if (d.restartProduction() !== 0) log(`  Production did not start again (see above). Run ${profile.cli} start once the problem is fixed; it starts privately.`);
  }
  const gateUp = await d.waitFor(gateUrl(), [200], 15);
  const tunnelUp = await d.waitFor(tunnelReadyUrl(), [200], 30);
  log(`
${MODE_LINES.preview}. ${before.on ? "(It was on already; the gate and the tunnel were started again.)" : ""}
  ${t.domain} and www       the test system's website, or "Opening soon" while it is stopped
  console. and api.         "not available"
  Search engines            told not to list any of it (X-Robots-Tag: noindex, nofollow)
  Preview gate              ${gateUp ? "running" : `not answering yet (see ${path.join(profile.dirs.logs, `${PROCESSES.gate.name}.log`)})`}
  Cloudflare tunnel         ${tunnelUp ? "connected" : `not connected yet (see ${path.join(profile.dirs.logs, `${PROCESSES.tunnel.name}.log`)}); the 10-minute check tries again`}
${privateText(d)}
Before launch: ${profile.cli} preview off  (TODO, prime to-do).`);
};

/** npm run prod -- preview off */
export const previewOff = async (d) => {
  const { profile, log } = d;
  const work = profile.dirs.work;
  const files = previewFiles(work);
  refuseWhileBusy(d);
  const t = tunnelSetup(d);
  const before = readPreview(work);
  if (!before.on && !t.config.preview) {
    // Nothing of the preview should be running; stopping them again is harmless.
    d.stop(PROCESSES.tunnel);
    d.stop(PROCESSES.gate);
    log(`${MODE_LINES.production}: the preview is already off. ${NOTHING}`);
    return;
  }
  // 1. Production's own config file (kept by preview on), checked by cloudflared: a refusal changes nothing.
  let original = t.text;
  let again = false;
  if (t.config.preview) {
    if (fs.existsSync(files.saved)) original = fs.readFileSync(files.saved, "utf8");
    else {
      original = productionConfigAgain(t.text, { domain: t.domain, ports: profile.ports, publicConsole: (t.settings.PROD_CONSOLE_ACCESS || "").toLowerCase() === "public" });
      again = true;
    }
  }
  const temp = t.config.preview ? checkedConfig(d, t.file, original) : null;
  // 2. The gate and the preview's tunnel stop.
  d.stop(PROCESSES.tunnel);
  d.stop(PROCESSES.gate);
  // 3. Production's file back, byte for byte; then the mode.
  if (temp) fs.renameSync(temp, t.file);
  fs.rmSync(files.saved, { force: true });
  writePreview(work, { mode: "production", since: d.now().toISOString() });
  // 4. Production's private website and API addresses end (Console 1 stays private on its own port).
  d.serveOff([PRIVATE_PORTS.web, PRIVATE_PORTS.api]);
  d.say(`${t.domain} is production's again`);
  if (again) log(`  (The copy of production's config file kept by preview on was missing, so it was written again as ${profile.cli} cloudflare-setup writes it.)`);
  if (d.productionRunning()) {
    d.say(`Production is running: starting it again on https://${t.domain}`);
    if (d.restartProduction() !== 0) log(`  Production did not start again (see above). Run ${profile.cli} start once the problem is fixed.`);
  } else
    log(`  Production is not running, so ${t.domain} shows a Cloudflare error page until it starts: npm run switch -- production (or ${profile.cli} start).`);
  log(`
${MODE_LINES.production}.
  https://${t.domain}, www and api.${t.domain}   production (once it runs)
  Console 1                                       private on your Tailscale network, as before
  The test system                                 keeps its own Tailscale Funnel addresses
Next (TODO, prime to-do): Console > Settings > App download on the website: the production app's link; then check rationmart.in from a phone.`);
};

/** Production's private addresses while the preview is on (this PC's Tailscale name), as lines. */
const privateText = (d) => {
  const dns = d.tailscaleDns();
  if (!dns) return "Production, when it runs: private on your Tailscale network (Tailscale is not running on this PC now, so its addresses are not known).";
  const u = privateUrls(dns);
  return `Production, when it runs: private, only on your Tailscale network (Tailscale Serve, not Funnel):
  Website     ${u.web}
  Console 1   ${u.console}
  API         ${u.api}`;
};

/** What the preview's status shows (npm run prod -- preview status, and the end of npm run prod -- status). */
export const previewStatus = async (d) => {
  const { profile, log } = d;
  const work = profile.dirs.work;
  const state = readPreview(work);
  let config = null;
  try {
    const file = d.settings().CLOUDFLARE_TUNNEL_CONFIG;
    if (file && fs.existsSync(file)) config = parseTunnelConfig(fs.readFileSync(file, "utf8"));
  } catch {
    // no config: nothing to compare
  }
  const ok = (good, text) => `  ${good ? green("✓") : red("✗")} ${text}`;
  if (!state.on) {
    log(`\n${MODE_LINES.production}`);
    if (config?.preview) log(`  The tunnel's config file is still the preview's (a switch did not finish): run ${profile.cli} preview off again.`);
    return { on: false };
  }
  const site = state.test ?? {};
  const webUp = site.web ? (await d.probe(`http://127.0.0.1:${site.web}/terms`)) === 200 : false;
  const gateUp = (await d.probe(gateUrl())) === 200;
  const tunnelUp = (await d.probe(tunnelReadyUrl())) === 200;
  const domain = state.domain ?? "the domain";
  log(`
${MODE_LINES.preview}, since ${String(state.since ?? "").slice(0, 16).replace("T", " ")}
${ok(webUp, `${domain} and www: ${webUp ? `the test system's website (port ${site.web})` : `"Opening soon" (the test system's website is not running)`}`)}
  ${green("✓")} console. and api.${domain}: "not available"; search engines told not to list anything
${ok(gateUp, `Preview gate (127.0.0.1:${GATE_PORT})${gateUp ? "" : `: not answering; the 10-minute check starts it again, or ${profile.cli} preview on`}`)}
${ok(tunnelUp, `Cloudflare tunnel${tunnelUp ? ": connected" : `: not connected; the 10-minute check starts it again, or ${profile.cli} preview on`}`)}`);
  if (config && !config.preview) log(`  The tunnel's config file is production's (a switch did not finish): run ${profile.cli} preview on again, or preview off.`);
  log(`${privateText(d)}\nBefore launch: ${profile.cli} preview off`);
  return { on: true, webUp, gateUp, tunnelUp };
};

/**
 * The scheduled start and the 10-minute check (scripts/systems.mjs): while the preview is on, its
 * config file in place and its gate and tunnel running (start: started again; watch: only what does
 * not answer). Returns the lines it would log; never throws.
 */
export const keepPreview = async (d, { command }) => {
  const { profile } = d;
  const work = profile.dirs.work;
  if (!readPreview(work).on) return [];
  const said = [];
  const other = d.busy();
  if (other) return [`preview: ${other.what} is running; not checking`];
  try {
    const t = tunnelSetup(d);
    if (applyPreviewConfig(d, t, work)) said.push("preview: the tunnel's config file was production's (a switch did not finish); the preview's is in place again");
    // The rewritten file: what the tunnel runs.
    t.text = fs.readFileSync(t.file, "utf8");
    t.config = parseTunnelConfig(t.text);
    const gateDown = command === "start" || (await d.probe(gateUrl())) !== 200;
    const tunnelDown = command === "start" || (await d.probe(tunnelReadyUrl())) !== 200;
    if (gateDown) {
      startGate(d, work);
      said.push(`preview: gate ${command === "start" ? "started" : "was down; started again"}`);
    }
    if (tunnelDown) {
      startTunnel(d, t);
      said.push(`preview: tunnel ${command === "start" ? "started" : "was down; started again"}`);
    }
    if (!said.length) said.push("preview: gate and tunnel up");
  } catch (e) {
    said.push(`preview: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  }
  return said;
};

/** npm run prod -- preview on|off|status */
export const previewCommand = async (d, flags) => {
  const what = flags.find((f) => !f.startsWith("--"));
  if (what === "on") return previewOn(d);
  if (what === "off") return previewOff(d);
  if (what === "status" || what === undefined) return previewStatus(d);
  fail(`Use: ${d.profile.cli} preview on | off | status`);
};

/**
 * Why market launch must wait (the preview is on), or null: the go-live check and the test system's
 * go-live command ask this. `root` is the main project folder.
 */
export const launchBlocked = (root) =>
  readPreview(productionWork(root)).on
    ? "rationmart.in still shows the test shop (the preview is on). Before launch, in the main project: npm run prod -- preview off (TODO, prime to-do), then try again. Nothing was changed."
    : null;
