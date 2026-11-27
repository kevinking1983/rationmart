// Cloudflare from this computer (npm run prod -- cloudflare-setup): a Cloudflare Tunnel made and
// run by cloudflared on this computer, with no Zero Trust pages and no token to copy.
//
//   1. cloudflared tunnel login        once: a browser opens, you log in and pick the domain
//                                      (saves cert.pem in your .cloudflared folder)
//   2. cloudflared tunnel create NAME  the tunnel; its key file (<id>.json) stays in .cloudflared
//   3. cloudflared tunnel route dns    one address each: the domain, www and api (and console only
//                                      with --public-console: by default Console 1 is on your private
//                                      Tailscale network, https://<this PC>.<tailnet>.ts.net:9443)
//   4. a config file in the work folder: which address goes to which part on this computer
//   5. the settings: TUNNEL=cloudflare, CLOUDFLARE_TUNNEL_CONFIG, the three addresses and
//      PROD_CONSOLE_ACCESS (tailscale, or public with --public-console)
//
// The start then runs `cloudflared tunnel --config <file> run` (tunnel.mjs). Running it again is
// safe: an existing tunnel and existing addresses are kept.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Tailscale Serve's port for Console 1 on the private network (Funnel, which is public, uses 443, 8443 and 10000). */
export const PRIVATE_CONSOLE_PORT = 9443;

/** The addresses for a domain: the website on the domain and www, the API, and Console 1 only when it is public. */
export const domainRoutes = (domain, ports, { publicConsole = false } = {}) => [
  { host: domain, port: ports.web, part: "website" },
  { host: `www.${domain}`, port: ports.web, part: "website (www)" },
  ...(publicConsole ? [{ host: `console.${domain}`, port: ports.console, part: "Console 1" }] : []),
  { host: `api.${domain}`, port: ports.api, part: "API" },
];

/** Console 1's private address on this PC's Tailscale name ("ration-pc.tail1234.ts.net."). */
export const privateConsoleUrl = (dnsName) => `https://${String(dnsName).replace(/\.$/, "")}:${PRIVATE_CONSOLE_PORT}`;

/** A plain domain such as rationmart.in (no scheme, no path, no www), or null. */
export const cleanDomain = (raw) => {
  const d = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "");
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(
    d,
  )
    ? d
    : null;
};

const yamlText = (s) => JSON.stringify(String(s));

/** cloudflared's config file: the tunnel, its key file, and each address to a part on this computer. */
export const tunnelConfig = ({ tunnelId, credentialsFile, routes }) =>
  [
    "# Made by npm run prod -- cloudflare-setup. Which address goes to which part on this computer.",
    `tunnel: ${tunnelId}`,
    `credentials-file: ${yamlText(credentialsFile)}`,
    "ingress:",
    ...routes.flatMap((r) => [
      `  # ${r.part}`,
      `  - hostname: ${r.host}`,
      `    service: http://127.0.0.1:${r.port}`,
    ]),
    "  # Anything else: not found.",
    "  - service: http_status:404",
    "",
  ].join("\n");

/** A settings file's text with these KEY=value lines set (replaced where present, added at the end otherwise); comments kept. */
export const setEnvValues = (text, values) => {
  const lines = text.split(/\r?\n/);
  const left = new Map(Object.entries(values));
  const out = lines.map((line) => {
    const m = /^\s*([A-Z0-9_]+)\s*=/.exec(line);
    if (m && left.has(m[1])) {
      const v = left.get(m[1]);
      left.delete(m[1]);
      return `${m[1]}=${v}`;
    }
    return line;
  });
  while (out.length && out.at(-1) === "") out.pop();
  if (left.size)
    out.push(
      "",
      "# Set by cloudflare-setup",
      ...[...left].map(([k, v]) => `${k}=${v}`),
    );
  return `${out.join("\n")}\n`;
};

/** The tunnel id in cloudflared's answer to `tunnel create` (JSON or text). */
export const createdTunnelId = (stdout) => {
  try {
    const j = JSON.parse(stdout);
    if (j?.id) return j.id;
  } catch {
    // text output
  }
  return (
    /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i.exec(
      stdout ?? "",
    )?.[1] ?? null
  );
};

/** A tunnel in cloudflared's list that is not deleted (an active one has deleted_at "0001-01-01T00:00:00Z"). */
export const liveTunnel = (t) => !t?.deleted_at || /^0001-/.test(String(t.deleted_at));

/** The id of the tunnel called `name` in cloudflared's `tunnel list --output json` answer, or null. */
export const tunnelIdByName = (stdout, name) => {
  try {
    return JSON.parse(stdout || "[]").find((t) => t.name === name && liveTunnel(t))?.id ?? null;
  } catch {
    return null;
  }
};

/** Why a cloudflared answer failed, in words for the person at the computer. */
export const explainFailure = (step, text) => {
  const t = String(text ?? "");
  if (/zero trust|onboard|payment|subscription|plan/i.test(t))
    return `${step}: Cloudflare wants its Zero Trust sign-up finished first. Open dash.cloudflare.com > Zero Trust, choose a team name and the Free plan (it may ask for a card; the Free plan costs nothing), then run cloudflare-setup again.`;
  if (/already exists|record with that host/i.test(t))
    return `${step}: that address already has a DNS record in Cloudflare. Delete it in dash.cloudflare.com > your domain > DNS > Records (or run cloudflare-setup again with --replace-dns), then run it again.`;
  if (/cert\.pem|login/i.test(t))
    return `${step}: cloudflared is not logged in to Cloudflare. Run cloudflare-setup again; it opens the browser login.`;
  return `${step} did not work:\n  ${t.trim().split(/\r?\n/).slice(-6).join("\n  ")}`;
};

/**
 * The setup. deps: { exec(args, { interactive }) → { status, stdout, stderr }, say, fail, has,
 * home (the folder holding .cloudflared), read/write of the settings file }.
 */
export const cloudflareSetup = async ({ profile, flags, deps }) => {
  const { exec, say, fail, has, home = os.homedir() } = deps;
  const flag = (name) => {
    const i = flags.indexOf(name);
    return i >= 0 && flags[i + 1] && !flags[i + 1].startsWith("--")
      ? flags[i + 1]
      : (flags.find((f) => f.startsWith(`${name}=`))?.slice(name.length + 1) ??
          null);
  };
  const domain = cleanDomain(flag("--domain") ?? "rationmart.in");
  if (!domain) fail("--domain takes a domain such as rationmart.in.");
  const name =
    flag("--name") ??
    `${domain.split(".")[0]}-${profile.name === "production" ? "prod" : profile.name}`;
  const replace = flags.includes("--replace-dns");
  const publicConsole = flags.includes("--public-console");

  if (!has("cloudflared"))
    fail(
      process.platform === "win32"
        ? "cloudflared is not installed. Install it with: winget install --id Cloudflare.cloudflared\nThen open a new window and run cloudflare-setup again."
        : "cloudflared is not installed. On the cloud server, infra/production/linux/server-setup.sh installs it; run that first, then cloudflare-setup again.",
    );
  const dir = path.join(home, ".cloudflared");
  // Console 1 on the private network: this PC's Tailscale name (Tailscale already serves the test system).
  let consoleUrl = `https://console.${domain}`;
  if (!publicConsole) {
    const dns = deps.tailscaleDns?.();
    if (!dns)
      fail("Console 1 goes on your private Tailscale network, but Tailscale is not running on this PC (or has no name). Open Tailscale and log in, then run cloudflare-setup again. (To put Console 1 on the internet instead: --public-console.)");
    consoleUrl = privateConsoleUrl(dns);
  }

  // 1. The login (once).
  if (!fs.existsSync(path.join(dir, "cert.pem"))) {
    say(
      "Logging cloudflared in to Cloudflare: a browser opens. Log in with the company Gmail and click your domain",
    );
    const res = exec(["tunnel", "login"], { interactive: true });
    if (res.status !== 0 || !fs.existsSync(path.join(dir, "cert.pem")))
      fail(
        explainFailure(
          "The Cloudflare login",
          `${res.stderr ?? ""}${res.stdout ?? ""}`,
        ),
      );
  }

  // 2. The tunnel (kept when it is there already).
  const findTunnel = () => {
    const list = exec(["tunnel", "list", "--output", "json"]);
    return list.status === 0 ? tunnelIdByName(list.stdout, name) : null;
  };
  let tunnelId = findTunnel();
  if (tunnelId) {
    say(`Using the tunnel ${name} made before`);
  } else {
    say(`Making the tunnel ${name}`);
    const res = exec(["tunnel", "create", "--output", "json", name]);
    const said = `${res.stderr ?? ""}${res.stdout ?? ""}`;
    // Made by an earlier run that the list did not show: use it.
    if (res.status !== 0 && /already exists/i.test(said) && !/record/i.test(said)) {
      tunnelId = findTunnel();
      if (!tunnelId)
        fail(
          `A tunnel called ${name} already exists in Cloudflare, but cloudflared does not list it. Run \`cloudflared tunnel list\` and send what it prints.`,
        );
      say(`Using the tunnel ${name} made before`);
    } else if (res.status !== 0)
      fail(
        explainFailure(
          "Making the tunnel",
          `${res.stderr ?? ""}${res.stdout ?? ""}`,
        ),
      );
    if (!tunnelId) tunnelId = createdTunnelId(res.stdout);
    if (!tunnelId)
      fail(
        `cloudflared made the tunnel but its id was not in the answer:\n${res.stdout}`,
      );
  }
  const credentialsFile = path.join(dir, `${tunnelId}.json`);
  if (!fs.existsSync(credentialsFile))
    fail(
      `The tunnel ${name} exists in Cloudflare, but its key file ${credentialsFile} is not on this computer (it was made elsewhere). Delete it (cloudflared tunnel delete ${name}) and run cloudflare-setup again.`,
    );

  // 3. The addresses.
  const routes = domainRoutes(domain, profile.ports, { publicConsole });
  for (const r of routes) {
    say(`Pointing ${r.host} at the tunnel (${r.part})`);
    const res = exec([
      "tunnel",
      "route",
      "dns",
      ...(replace ? ["--overwrite-dns"] : []),
      tunnelId,
      r.host,
    ]);
    // An address that already points at this tunnel (a second run) is fine.
    if (res.status !== 0 && !/already configured to route to your tunnel/i.test(`${res.stderr ?? ""}${res.stdout ?? ""}`))
      fail(
        explainFailure(
          `Pointing ${r.host} at the tunnel`,
          `${res.stderr ?? ""}${res.stdout ?? ""}`,
        ),
      );
  }

  // 4. The config file, checked by cloudflared itself.
  const configFile = path.join(profile.dirs.work, "cloudflared.yml");
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(
    configFile,
    tunnelConfig({ tunnelId, credentialsFile, routes }),
  );
  const check = exec(["tunnel", "--config", configFile, "ingress", "validate"]);
  if (check.status !== 0)
    fail(
      explainFailure(
        "Checking the tunnel's config file",
        `${check.stderr ?? ""}${check.stdout ?? ""}`,
      ),
    );

  // 5. The settings.
  const settings = fs.existsSync(profile.settings)
    ? fs.readFileSync(profile.settings, "utf8")
    : "";
  fs.writeFileSync(
    profile.settings,
    setEnvValues(settings, {
      TUNNEL: "cloudflare",
      CLOUDFLARE_TUNNEL_CONFIG: configFile,
      CLOUDFLARE_TUNNEL_TOKEN: "",
      PROD_WEB_URL: `https://${domain}`,
      PROD_CONSOLE_URL: consoleUrl,
      PROD_CONSOLE_ACCESS: publicConsole ? "public" : "tailscale",
      PROD_API_URL: `https://api.${domain}`,
    }),
  );
  return { domain, name, tunnelId, configFile, routes, consoleUrl, publicConsole };
};
