// The internet address of one system. A profile's tunnel(settings) picks one kind:
//
//   tailscale-container  its own Tailscale machine in a Docker container (production: "ration-prod",
//                        container <project>-tailscale, its login kept in the volume
//                        <project>-tailscale-state). Funnel serves 443 (website), 8443 (console)
//                        and 10000 (API) from a serve.json in the work folder.
//                        { kind, hostname, image, authKey }
//   tailscale-host       this computer's own Tailscale (its machine name, e.g. "ration-pc"), the
//                        same three Funnel ports. { kind }
//   cloudflare           a Cloudflare Tunnel run by cloudflared, with its own public hostnames.
//                        { kind, token, urls: { web, console, api }, setting, metricsPort }
//   tailscale-private    this computer's own Tailscale, Serve only (never Funnel): the website,
//                        console and API answer only to devices on the owner's Tailscale network,
//                        on PRIVATE_PORTS (production while the preview is on, preview.mjs). { kind }
//   none                 this computer only. { kind }
//
// Each kind gives prepare() (before anything is built: the addresses must be known), open() (after
// the website and console started), close() (only this system's tunnel), urls(), problem(), and for
// the scheduled check healthy() and liveUrls() (the public addresses it has right now, or null).
//
// The website and apps are built for the public address. A Tailscale machine keeps its name, so the
// last name it had is kept in the work folder (tunnel.json): when Tailscale is slow to connect (no
// internet yet after a power cut), the system is still built for that name and works again by
// itself once Tailscale connects. Only a system that never had a public address is built for this
// computer alone; the scheduled check rebuilds it once the address is there.
import fs from "node:fs";
import path from "node:path";

import { PRIVATE_CONSOLE_PORT } from "./cloudflare.mjs";
import { shown } from "./profile.mjs";
import { fail, has, isWindows, run, runStatus, say, sleep, startProcess, stopProcess } from "./procs.mjs";

/**
 * release build (R33): the Tailscale container's image when TAILSCALE_IMAGE is empty. An exact
 * version (what "stable" was on 4 Dec 2026), so a restart never picks up a new release by itself;
 * move it on purpose.
 */
export const TAILSCALE_IMAGE = "tailscale/tailscale:v1.104.7";

/** Funnel allows only these three public ports per Tailscale machine. */
export const FUNNEL_PORTS = { web: 443, console: 8443, api: 10000 };

/**
 * Tailscale Serve's ports when a system is private (kind tailscale-private): Console 1 keeps its
 * private 9443, 9444 is Console 2's (extension.mjs), and the test system's Funnel keeps 443, 8443
 * and 10000, so both can be served by this computer's Tailscale at once.
 */
export const PRIVATE_PORTS = { web: 9445, console: PRIVATE_CONSOLE_PORT, api: 9446 };

/** https://<machine>.<tailnet>.ts.net:<private port> for each part (only devices on the Tailscale network reach them). */
export const privateUrls = (dnsName) => {
  const host = dnsName.replace(/\.$/, "");
  return Object.fromEntries(Object.entries(PRIVATE_PORTS).map(([part, port]) => [part, `https://${host}:${port}`]));
};

export const localUrls = (ports) => ({
  web: `http://localhost:${ports.web}`,
  console: `http://localhost:${ports.console}`,
  api: `http://localhost:${ports.api}`,
});

/** https://<machine>.<tailnet>.ts.net with the Funnel port of each part. */
export const funnelUrls = (dnsName) => {
  const host = dnsName.replace(/\.$/, "");
  return Object.fromEntries(Object.entries(FUNNEL_PORTS).map(([part, port]) => [part, `https://${host}${port === 443 ? "" : `:${port}`}`]));
};

export const isPublic = (urls) => !urls.api.startsWith("http://localhost");

/**
 * Tailscale's serve config (TS_SERVE_CONFIG) for a container machine: HTTPS on the three Funnel
 * ports, each open to the internet (Funnel) and passed on to this computer's port for that part.
 * ${TS_CERT_DOMAIN} is filled in by the container with the machine's own name.
 */
export const serveConfig = (ports, host = "host.docker.internal") => {
  const at = (port) => `\${TS_CERT_DOMAIN}:${port}`;
  const parts = Object.entries(FUNNEL_PORTS);
  return {
    TCP: Object.fromEntries(parts.map(([, port]) => [String(port), { HTTPS: true }])),
    Web: Object.fromEntries(parts.map(([part, port]) => [at(port), { Handlers: { "/": { Proxy: `http://${host}:${ports[part]}` } } }])),
    AllowFunnel: Object.fromEntries(parts.map(([, port]) => [at(port), true])),
  };
};

/**
 * `docker run` arguments for a container machine. The auth key is never on the command line:
 * "-e TS_AUTHKEY" passes it on from this script's environment.
 */
export const containerArgs = ({ name, volume, configDir, hostname, image, system, withAuthKey }) => [
  "run", "-d",
  "--name", name,
  "--restart", "unless-stopped",
  "--label", `com.ration.system=${system}`,
  // Reaches the website, console and API on this computer (built into Docker Desktop; needed on Linux).
  "--add-host", "host.docker.internal:host-gateway",
  ...(withAuthKey ? ["-e", "TS_AUTHKEY"] : []),
  "-e", `TS_HOSTNAME=${hostname}`,
  "-e", "TS_USERSPACE=true",
  // Log in with the key only once: afterwards the machine's own login in the state volume is used.
  "-e", "TS_AUTH_ONCE=true",
  "-e", "TS_STATE_DIR=/var/lib/tailscale",
  "-e", "TS_SERVE_CONFIG=/config/serve.json",
  "-v", `${volume}:/var/lib/tailscale`,
  // The folder, not the file, so Tailscale notices changes to serve.json.
  "-v", `${configDir}:/config`,
  image,
];

/**
 * The last public name of a system's tunnel (<work>/tunnel.json), for one kind of tunnel (and one
 * machine name): read() gives it or null, save(dns) keeps a new one.
 */
export const tunnelMemory = (profile, key) => {
  const file = path.join(profile.dirs.work, "tunnel.json");
  const read = () => {
    try {
      const m = JSON.parse(fs.readFileSync(file, "utf8"));
      return m.kind === key.kind && (m.hostname ?? null) === (key.hostname ?? null) && typeof m.dns === "string" && m.dns ? m.dns : null;
    } catch {
      return null;
    }
  };
  return {
    read,
    save(dns) {
      if (!dns || read() === dns) return;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ...key, dns, at: new Date().toISOString() }, null, 2) + "\n");
    },
  };
};

/**
 * True when this computer's Tailscale serves the three Funnel ports to the system's ports
 * (`tailscale serve status --json`). Output it cannot read counts as serving (nothing to repair).
 */
export const funnelServes = (statusJson, dns, ports) => {
  let st;
  try {
    st = JSON.parse(String(statusJson).slice(String(statusJson).indexOf("{")));
  } catch {
    return true;
  }
  return Object.entries(FUNNEL_PORTS).every(([part, port]) => {
    const at = `${dns}:${port}`;
    const proxy = st?.Web?.[at]?.Handlers?.["/"]?.Proxy ?? "";
    return st?.AllowFunnel?.[at] === true && proxy.replace(/\/$/, "").endsWith(`:${ports[part]}`);
  });
};

/**
 * True when this computer's Tailscale serves the private ports to the system's ports on the
 * Tailscale network only: none of them open to the internet (Funnel). Output it cannot read counts
 * as serving (nothing to repair).
 */
export const privateServes = (statusJson, dns, ports) => {
  let st;
  try {
    st = JSON.parse(String(statusJson).slice(String(statusJson).indexOf("{")));
  } catch {
    return true;
  }
  return Object.entries(PRIVATE_PORTS).every(([part, port]) => {
    const at = `${dns}:${port}`;
    const proxy = st?.Web?.[at]?.Handlers?.["/"]?.Proxy ?? "";
    return st?.AllowFunnel?.[at] !== true && proxy.replace(/\/$/, "").endsWith(`:${ports[part]}`);
  });
};

export const createTunnel = (sys) => {
  const t = sys.profile.tunnel(sys.settings) ?? { kind: "none" };
  if (t.kind === "tailscale-container") return containerTunnel(sys, t);
  if (t.kind === "tailscale-host") return hostTunnel(sys);
  if (t.kind === "tailscale-private") return privateTunnel(sys);
  if (t.kind === "cloudflare") return cloudflareTunnel(sys, t);
  if (t.kind !== "none") fail(`Unknown tunnel kind "${t.kind}" in the ${sys.profile.name} profile.`);
  return {
    kind: "none",
    label: "no tunnel",
    prepare: async () => {},
    open: () => {},
    close: () => {},
    urls: () => localUrls(sys.profile.ports),
    problem: () => `There is no tunnel (TUNNEL=none in ${path.basename(sys.profile.settings)}): everything works on this computer only.`,
    healthy: () => true,
    liveUrls: () => localUrls(sys.profile.ports),
  };
};

const reportProblem = (problem, lastUrl = null) =>
  console.log(
    `\n  ${problem.replace(/\n/g, "\n  ")}\n  ${
      lastUrl
        ? `Meanwhile everything is built for its usual address, ${lastUrl}, which works again by itself once Tailscale connects.`
        : "Until that is fixed everything works on this computer only; then start again."
    }`,
  );

// ---------------------------------------------------------------------------
// Its own Tailscale machine, in a container
// ---------------------------------------------------------------------------
const containerTunnel = (sys, t) => {
  const { profile } = sys;
  const name = `${profile.project}-tailscale`;
  const volume = `${name}-state`;
  const configDir = path.join(profile.dirs.work, "tailscale");
  const settingsFile = shown(profile, profile.settings);
  const hostname = t.hostname || profile.project;
  const memory = tunnelMemory(profile, { kind: "tailscale-container", hostname });
  let known; // { dns } once connected, or { problem, dns: its last name or null }

  const keySteps = () => `To make one (once, about 2 minutes):
  1. Open login.tailscale.com and sign in with the same account as this computer's Tailscale.
  2. Settings > Keys > Generate auth key. Leave "Reusable" off, click Generate and copy the key
     (it starts with tskey-auth-). It is shown only once.
  3. Open ${settingsFile} in Notepad, paste it after TS_AUTHKEY= and save.
  4. Start again: ${profile.cli} start`;
  const authKeyHelp = () => `${profile.title} has no internet address yet: ${settingsFile} has no Tailscale auth key (TS_AUTHKEY).\n${keySteps()}`;

  /** The container's Tailscale state: Running (with its name), NeedsLogin, NeedsMachineAuth, Starting or Stopped. */
  const readStatus = () => {
    if (runStatus("docker", ["inspect", "-f", "{{.State.Running}}", name], { quiet: true }).stdout?.trim() !== "true") return { state: "Stopped" };
    const out = runStatus("docker", ["exec", name, "tailscale", "status", "--json"], { quiet: true }).stdout ?? "";
    try {
      const st = JSON.parse(out.slice(out.indexOf("{")));
      return { state: st.BackendState || "Starting", dns: st.Self?.DNSName?.replace(/\.$/, "") || null, https: (st.CertDomains ?? []).length > 0 };
    } catch {
      return { state: "Starting" };
    }
  };

  const problemFor = (s) => {
    if (s.state === "Running" && !s.dns) return "Tailscale gave no address for this machine: turn on MagicDNS (login.tailscale.com > DNS).";
    if (s.state === "Running" && !s.https)
      return "HTTPS is off for your Tailscale network, so Funnel cannot serve it: login.tailscale.com > DNS > HTTPS Certificates > Enable.";
    if (s.state === "NeedsMachineAuth") return `Tailscale waits for you to approve the new machine: login.tailscale.com > Machines > ${hostname} > Approve.`;
    if (s.state === "NeedsLogin" || s.state === "Stopped") {
      if (t.authKey)
        return `Tailscale did not accept the auth key in ${settingsFile} (TS_AUTHKEY): it may be used up, expired or mistyped.
Make a new one: login.tailscale.com > Settings > Keys > Generate auth key ("Reusable" off),
put it after TS_AUTHKEY= in ${settingsFile}, and start again.`;
      return `${profile.title} lost its Tailscale login (the machine was removed, or its key expired) and ${settingsFile} has no new auth key (TS_AUTHKEY).\n${keySteps()}`;
    }
    return `Tailscale did not connect within 90 seconds (state: ${s.state}). Check this computer's internet connection.`;
  };

  const connected = (s) => s.state === "Running" && s.dns && s.https;
  /** Connected: keeps the name. Otherwise the problem, with the last name it had (or null). */
  const noteStatus = (s) => {
    if (connected(s)) {
      memory.save(s.dns);
      return { dns: s.dns };
    }
    return { problem: s.state === "Stopped" ? `The Tailscale connection (${name}) is not running; it starts with ${profile.cli} start.` : problemFor(s), dns: memory.read() };
  };
  const urls = () => {
    if (!known) known = noteStatus(readStatus());
    return known.dns ? funnelUrls(known.dns) : localUrls(profile.ports);
  };

  return {
    kind: "tailscale-container",
    label: `Tailscale Funnel (${hostname})`,
    async prepare() {
      const hasLogin = runStatus("docker", ["volume", "inspect", volume], { quiet: true }).status === 0;
      if (!t.authKey && !hasLogin) {
        known = { problem: authKeyHelp() };
        return reportProblem(known.problem);
      }
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(path.join(configDir, "serve.json"), JSON.stringify(serveConfig(profile.ports), null, 2) + "\n");
      say(`Connecting ${profile.title} to the internet through Tailscale (${hostname}; the first time downloads it)`);
      // A fresh container every start, so changed settings apply; the login stays in the volume.
      run("docker", ["rm", "-f", name], { quiet: true, check: false });
      try {
        run("docker", containerArgs({ name, volume, configDir, hostname, image: t.image || TAILSCALE_IMAGE, system: profile.name, withAuthKey: !!t.authKey }), {
          quiet: true,
          env: t.authKey ? { TS_AUTHKEY: t.authKey } : {},
        });
      } catch {
        known = { problem: `Could not start the Tailscale container ${name} (see the message above).` };
        return reportProblem(known.problem);
      }
      let s = { state: "Starting" };
      for (let i = 0; i < 45 && !connected(s); i++) {
        await sleep(2000);
        s = readStatus();
        // Give a new login about 20 seconds before deciding it failed.
        if (s.state === "NeedsMachineAuth" || (i >= 10 && (["NeedsLogin", "Stopped"].includes(s.state) || (s.state === "Running" && s.dns && !s.https)))) break;
      }
      if (connected(s)) {
        known = noteStatus(s);
        console.log(`  ${funnelUrls(s.dns).web}`);
        return;
      }
      // The container keeps trying by itself (it is left running): with its last name kept, the
      // system is built for that address and works once Tailscale connects.
      known = { problem: problemFor(s), dns: memory.read() };
      reportProblem(known.problem, known.dns && funnelUrls(known.dns).web);
    },
    // Funnel follows serve.json by itself once the container runs.
    open() {},
    close() {
      // Only this system's machine; its login stays in the volume for the next start.
      run("docker", ["stop", name], { quiet: true, check: false });
    },
    urls,
    problem() {
      urls();
      return known.problem ?? null;
    },
    healthy: () => readStatus().state !== "Stopped",
    liveUrls() {
      const s = readStatus();
      if (!connected(s)) return null;
      memory.save(s.dns);
      return funnelUrls(s.dns);
    },
  };
};

// ---------------------------------------------------------------------------
// This computer's own Tailscale (the CLI on the computer)
// ---------------------------------------------------------------------------
/** This computer's Tailscale command: on PATH after installing; on Windows also the default install folder. */
const WIN_TAILSCALE = "C:\\Program Files\\Tailscale\\tailscale.exe";
export const tailscaleCli = () => (has("tailscale") ? "tailscale" : isWindows && fs.existsSync(WIN_TAILSCALE) ? WIN_TAILSCALE : null);

/** This computer's Tailscale name ("ration-pc.tail1234.ts.net"), or null when Tailscale does not run. */
export const tailscaleDns = () => {
  const cli = tailscaleCli();
  if (!cli) return null;
  try {
    const out = runStatus(cli, ["status", "--json"], { quiet: true }).stdout ?? "";
    const st = JSON.parse(out.slice(out.indexOf("{")));
    return st.BackendState === "Running" ? (st.Self?.DNSName?.replace(/\.$/, "") ?? null) : null;
  } catch {
    return null;
  }
};

/** This computer's Tailscale right now: { dns } when it runs (the name is kept in `memory`), or { problem }. */
const hostLive = (cli, profile, memory) => {
  if (!cli) return { problem: `Tailscale is not installed (${profile.readme}, step 1).` };
  let out = "";
  try {
    out = run(cli, ["status", "--json"], { quiet: true, check: false });
    const st = JSON.parse(out.slice(out.indexOf("{")));
    if (st.BackendState !== "Running") return { problem: `Tailscale is ${st.BackendState || "not connected"}: open Tailscale and log in.` };
    const dns = st.Self?.DNSName?.replace(/\.$/, "");
    if (!dns) return { problem: "Tailscale gave no address for this computer: turn on MagicDNS at login.tailscale.com > DNS." };
    memory.save(dns);
    return { dns };
  } catch {
    return { problem: `Could not read \`tailscale status --json\`: ${out.trim().split(/\r?\n/)[0] || "no output"}` };
  }
};

const hostTunnel = (sys) => {
  const { profile } = sys;
  const cli = tailscaleCli();
  const memory = tunnelMemory(profile, { kind: "tailscale-host" });
  const readLive = () => hostLive(cli, profile, memory);
  let known; // { dns } (live, or its last name while Tailscale is down, with the problem)
  const read = () => {
    if (known) return known;
    const live = readLive();
    return (known = live.dns ? live : { problem: live.problem, dns: memory.read() });
  };
  return {
    kind: "tailscale-host",
    label: "Tailscale Funnel",
    prepare: async () => {},
    open() {
      // Asked afresh: the scheduled check opens Funnel again once Tailscale is back.
      const live = readLive();
      if (!live.dns) return reportProblem(live.problem, memory.read() && funnelUrls(memory.read()).web);
      say("Opening Tailscale Funnel (the first time it may print a link: open it, approve, and it carries on)");
      for (const [part, port] of Object.entries(FUNNEL_PORTS)) {
        try {
          run(cli, ["funnel", "--bg", `--https=${port}`, `http://127.0.0.1:${profile.ports[part]}`]);
        } catch {
          console.log(`  Could not open Funnel for the ${part} (port ${port}). See ${profile.readme}, step 1, then start again.`);
          return;
        }
      }
    },
    close() {
      if (cli) for (const port of Object.values(FUNNEL_PORTS)) run(cli, ["funnel", `--https=${port}`, "off"], { quiet: true, check: false });
    },
    urls: () => (read().dns ? funnelUrls(read().dns) : localUrls(profile.ports)),
    problem: () => read().problem ?? null,
    // Tailscale runs and Funnel serves this system's three ports.
    healthy() {
      const live = readLive();
      return !!live.dns && funnelServes(run(cli, ["serve", "status", "--json"], { quiet: true, check: false }), live.dns, profile.ports);
    },
    liveUrls() {
      const live = readLive();
      return live.dns ? funnelUrls(live.dns) : null;
    },
  };
};

// ---------------------------------------------------------------------------
// Private: this computer's own Tailscale, Serve only (never Funnel)
// ---------------------------------------------------------------------------
const privateTunnel = (sys) => {
  const { profile } = sys;
  const cli = tailscaleCli();
  const memory = tunnelMemory(profile, { kind: "tailscale-private" });
  const readLive = () => hostLive(cli, profile, memory);
  let known;
  const read = () => {
    if (known) return known;
    const live = readLive();
    return (known = live.dns ? live : { problem: live.problem, dns: memory.read() });
  };
  return {
    kind: "tailscale-private",
    label: "Tailscale Serve (private: your Tailscale devices only)",
    prepare: async () => {},
    open() {
      const live = readLive();
      if (!live.dns) return reportProblem(live.problem, memory.read() && privateUrls(memory.read()).web);
      say(`Putting ${profile.title} on your private Tailscale network only (Tailscale Serve, not Funnel: nothing on the internet)`);
      for (const [part, port] of Object.entries(PRIVATE_PORTS)) {
        const res = runStatus(cli, ["serve", "--bg", `--https=${port}`, `http://127.0.0.1:${profile.ports[part]}`], { quiet: true });
        if (res.status !== 0) console.log(`  Could not put the ${part} on Tailscale (port ${port}): ${(res.stderr || res.stdout || "").trim().split(/\r?\n/)[0]}. Open Tailscale and log in, then start again.`);
      }
    },
    close() {
      if (cli) for (const port of Object.values(PRIVATE_PORTS)) runStatus(cli, ["serve", `--https=${port}`, "off"], { quiet: true });
    },
    urls: () => (read().dns ? privateUrls(read().dns) : localUrls(profile.ports)),
    problem: () => read().problem ?? null,
    // Tailscale runs and Serve answers this system's three ports, none of them through Funnel.
    healthy() {
      const live = readLive();
      return !!live.dns && privateServes(run(cli, ["serve", "status", "--json"], { quiet: true, check: false }), live.dns, profile.ports);
    },
    liveUrls() {
      const live = readLive();
      return live.dns ? privateUrls(live.dns) : null;
    },
  };
};

// ---------------------------------------------------------------------------
// Cloudflare Tunnel (cloudflared), with the public hostnames set in the settings
// ---------------------------------------------------------------------------
/** The status of a GET to `url` (0 when nothing answers): cloudflared's readiness. */
export const probeStatus = async (url, ms = 3000) => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(ms) })).status;
  } catch {
    return 0;
  }
};

/** cloudflared's own readiness address (--metrics): 200 while it has a live connection to Cloudflare. */
export const tunnelReadyUrl = (port) => `http://127.0.0.1:${port}/ready`;

const cloudflareTunnel = (sys, t) => {
  const { profile } = sys;
  const file = path.basename(profile.settings);
  const local = localUrls(profile.ports);
  // runner build (R52): cloudflared reports whether it is connected on its metrics port, so the
  // 10-minute check can start a tunnel that stopped (before, healthy() always said yes). Without a
  // port (a system that does not give one) the check cannot tell, as before.
  const metrics = Number.isInteger(t.metricsPort) ? ["--metrics", `127.0.0.1:${t.metricsPort}`] : [];
  const probe = sys.probe ?? probeStatus;
  return {
    kind: "cloudflare",
    label: "the Cloudflare Tunnel",
    prepare: async () => {},
    open() {
      if (!t.config && !t.token) fail(`The Cloudflare tunnel needs CLOUDFLARE_TUNNEL_CONFIG (made by cloudflare-setup) or CLOUDFLARE_TUNNEL_TOKEN in ${file}.`);
      if (!has("cloudflared")) fail("cloudflared is not installed: winget install --id Cloudflare.cloudflared");
      say("Connecting the Cloudflare Tunnel");
      if (t.privateConsole) {
        // Console 1 only on the private Tailscale network (Serve, not Funnel: nothing on the internet).
        const cli = tailscaleCli();
        if (!cli) console.log("  Tailscale is not installed or not on PATH, so Console 1 is on this computer only for now.");
        else {
          const res = runStatus(cli, ["serve", "--bg", `--https=${PRIVATE_CONSOLE_PORT}`, `http://127.0.0.1:${profile.ports.console}`], { quiet: true });
          if (res.status !== 0) console.log(`  Could not put Console 1 on Tailscale (port ${PRIVATE_CONSOLE_PORT}): ${(res.stderr || res.stdout || "").trim().split(/\r?\n/)[0]}. Open Tailscale and log in, then start again.`);
        }
      }
      if (t.config) {
        // Made on this computer (cloudflare-setup): the config file names the tunnel and its key file.
        if (!fs.existsSync(t.config)) fail(`The tunnel's config file ${t.config} is missing. Run cloudflare-setup again.`);
        startProcess(profile, "tunnel", "cloudflared", ["tunnel", "--no-autoupdate", ...metrics, "--config", t.config, "run"]);
        return;
      }
      // The token goes in through the environment (cloudflared reads TUNNEL_TOKEN), never into the log.
      startProcess(profile, "tunnel", "cloudflared", ["tunnel", "--no-autoupdate", ...metrics, "run"], { TUNNEL_TOKEN: t.token });
    },
    close: () => {
      stopProcess(profile, "tunnel");
      const cli = t.privateConsole && tailscaleCli();
      if (cli) runStatus(cli, ["serve", `--https=${PRIVATE_CONSOLE_PORT}`, "off"], { quiet: true });
    },
    urls: () => Object.fromEntries(Object.keys(local).map((part) => [part, (t.urls?.[part] || local[part]).replace(/\/$/, "")])),
    problem: () =>
      !t.urls?.api ? `The public addresses for the Cloudflare tunnel are not set in ${file}.` : !t.config && !t.token ? `The Cloudflare tunnel is not set up yet: run cloudflare-setup (or set CLOUDFLARE_TUNNEL_TOKEN in ${file}).` : null,
    // Connected: cloudflared answers 200 on /ready. Not set up yet: nothing to start (problem() says why).
    healthy: async () => (!metrics.length || (!t.config && !t.token) ? true : (await probe(tunnelReadyUrl(t.metricsPort))) === 200),
    liveUrls: () => Object.fromEntries(Object.keys(local).map((part) => [part, (t.urls?.[part] || local[part]).replace(/\/$/, "")])),
  };
};
