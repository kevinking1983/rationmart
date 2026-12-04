// node --test scripts/system/
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { production } from "../prod.mjs";
import { fakeProfile, tmpDir } from "./fixtures.mjs";
import { isWindows } from "./procs.mjs";
import { FUNNEL_PORTS, TAILSCALE_IMAGE, containerArgs, createTunnel, funnelServes, funnelUrls, isPublic, localUrls, serveConfig, tunnelMemory } from "./tunnel.mjs";

test("serve.json for production's Tailscale machine: Funnel on 443, 8443 and 10000 to the website, Console 1 and API", () => {
  const config = serveConfig(production.ports);
  assert.deepEqual(config, {
    TCP: { 443: { HTTPS: true }, 8443: { HTTPS: true }, 10000: { HTTPS: true } },
    Web: {
      "${TS_CERT_DOMAIN}:443": { Handlers: { "/": { Proxy: "http://host.docker.internal:3300" } } },
      "${TS_CERT_DOMAIN}:8443": { Handlers: { "/": { Proxy: "http://host.docker.internal:3400" } } },
      "${TS_CERT_DOMAIN}:10000": { Handlers: { "/": { Proxy: "http://host.docker.internal:56321" } } },
    },
    AllowFunnel: { "${TS_CERT_DOMAIN}:443": true, "${TS_CERT_DOMAIN}:8443": true, "${TS_CERT_DOMAIN}:10000": true },
  });
  // Written as JSON, the placeholder stays literal for the container to fill in.
  assert.match(JSON.stringify(config), /"\$\{TS_CERT_DOMAIN\}:443"/);
  assert.deepEqual(FUNNEL_PORTS, { web: 443, console: 8443, api: 10000 });
});

test("public addresses from the machine's name; local ones without a tunnel", () => {
  assert.deepEqual(funnelUrls("ration-prod.tail1234.ts.net."), {
    web: "https://ration-prod.tail1234.ts.net",
    console: "https://ration-prod.tail1234.ts.net:8443",
    api: "https://ration-prod.tail1234.ts.net:10000",
  });
  const local = localUrls(production.ports);
  assert.deepEqual(local, { web: "http://localhost:3300", console: "http://localhost:3400", api: "http://localhost:56321" });
  assert.equal(isPublic(local), false);
  assert.equal(isPublic(funnelUrls("ration-prod.tail1234.ts.net")), true);
});

test("docker run for the Tailscale container: own name, state volume, serve config folder; the auth key never on the command line", () => {
  const configDir = path.join("D:", "My Projects", "r", "infra", "production", ".workdir", "tailscale");
  const args = containerArgs({ name: "ration-prod-tailscale", volume: "ration-prod-tailscale-state", configDir, hostname: "ration-prod", image: "tailscale/tailscale:stable", system: "production", withAuthKey: true });
  const pairs = (flag) => args.flatMap((a, i) => (a === flag ? [args[i + 1]] : []));
  assert.deepEqual(args.slice(0, 2), ["run", "-d"]);
  assert.deepEqual(pairs("--name"), ["ration-prod-tailscale"]);
  assert.deepEqual(pairs("--restart"), ["unless-stopped"]);
  assert.deepEqual(pairs("-e"), ["TS_AUTHKEY", "TS_HOSTNAME=ration-prod", "TS_USERSPACE=true", "TS_AUTH_ONCE=true", "TS_STATE_DIR=/var/lib/tailscale", "TS_SERVE_CONFIG=/config/serve.json"]);
  // The folder (one argument even with spaces), not the file, so changes to serve.json are seen.
  assert.deepEqual(pairs("-v"), ["ration-prod-tailscale-state:/var/lib/tailscale", `${configDir}:/config`]);
  assert.ok(pairs("--add-host").includes("host.docker.internal:host-gateway"));
  assert.equal(args.at(-1), "tailscale/tailscale:stable");
  assert.ok(!args.some((a) => /tskey/.test(a)));
  const without = containerArgs({ name: "n", volume: "v", configDir: "/c", hostname: "h", image: "i", system: "s", withAuthKey: false });
  assert.ok(!without.includes("TS_AUTHKEY"));
});

test("production's tunnel: its own Tailscale container by default (ration-prod), none when TUNNEL=none", () => {
  // release build (R33): an exact version, never the moving "stable".
  assert.equal(TAILSCALE_IMAGE, "tailscale/tailscale:v1.104.7");
  assert.deepEqual(production.tunnel({}), { kind: "tailscale-container", hostname: "ration-prod", image: TAILSCALE_IMAGE, authKey: "" });
  assert.deepEqual(production.tunnel({ TS_HOSTNAME: "ration-live", TAILSCALE_IMAGE: "tailscale/tailscale:v1.90", TS_AUTHKEY: "tskey-auth-x" }), {
    kind: "tailscale-container",
    hostname: "ration-live",
    image: "tailscale/tailscale:v1.90",
    authKey: "tskey-auth-x",
  });
  assert.deepEqual(production.tunnel({ TUNNEL: "None" }), { kind: "none" });
});

test("production's tunnel: TUNNEL=cloudflare serves the PROD_*_URL addresses with the tunnel's token", () => {
  const S = { TUNNEL: "Cloudflare", CLOUDFLARE_TUNNEL_TOKEN: "t", PROD_WEB_URL: "https://rationmart.in", PROD_CONSOLE_URL: "https://console.rationmart.in", PROD_API_URL: "https://api.rationmart.in/" };
  assert.deepEqual(production.tunnel(S), { kind: "cloudflare", config: null, token: "t", privateConsole: false, urls: { web: "https://rationmart.in", console: "https://console.rationmart.in", api: "https://api.rationmart.in/" }, metricsPort: 3902 });
  const t = createTunnel({ profile: production, settings: S });
  assert.equal(t.kind, "cloudflare");
  assert.equal(t.problem(), null);
  assert.deepEqual(t.urls(), { web: "https://rationmart.in", console: "https://console.rationmart.in", api: "https://api.rationmart.in" });
});

test("tunnel kinds: none stays on this computer; Cloudflare takes its addresses from the settings", () => {
  const p = fakeProfile({ tunnel: (S) => (S.TUNNEL === "cloudflare" ? { kind: "cloudflare", token: S.TOKEN, urls: { web: S.WEB, console: S.CONSOLE, api: S.API } } : { kind: "none" }) });
  const none = createTunnel({ profile: p, settings: {} });
  assert.equal(none.kind, "none");
  assert.deepEqual(none.urls(), localUrls(p.ports));
  assert.deepEqual(none.liveUrls(), localUrls(p.ports));
  assert.match(none.problem(), /this computer only/);
  const cf = createTunnel({ profile: p, settings: { TUNNEL: "cloudflare", TOKEN: "t", WEB: "https://shop.example/", CONSOLE: "https://console.example", API: "https://api.example/" } });
  assert.equal(cf.kind, "cloudflare");
  assert.deepEqual(cf.urls(), { web: "https://shop.example", console: "https://console.example", api: "https://api.example" });
  assert.deepEqual(cf.liveUrls(), cf.urls());
  assert.equal(cf.problem(), null);
  const odd = fakeProfile({ tunnel: { kind: "carrier-pigeon" } });
  assert.throws(() => createTunnel({ profile: odd, settings: {} }), /Unknown tunnel kind/);
});

test("the last public name of a tunnel is kept per kind and machine name", () => {
  const p = fakeProfile();
  const memory = tunnelMemory(p, { kind: "tailscale-container", hostname: "ration-prod" });
  assert.equal(memory.read(), null);
  memory.save("ration-prod.tail1234.ts.net");
  assert.equal(memory.read(), "ration-prod.tail1234.ts.net");
  assert.equal(tunnelMemory(p, { kind: "tailscale-container", hostname: "ration-live" }).read(), null, "another machine name: not the same address");
  assert.equal(tunnelMemory(p, { kind: "tailscale-host" }).read(), null, "another kind of tunnel");
  fs.writeFileSync(path.join(p.dirs.work, "tunnel.json"), "{ damaged");
  assert.equal(memory.read(), null);
});

test("Funnel check: this computer's Tailscale serves the three ports to the system's own ports", () => {
  const dns = "ration-pc.tail1234.ts.net";
  const ports = { web: 3100, console: 3200, api: 55321 };
  const status = (p = ports, funnel = true) =>
    JSON.stringify({
      TCP: { 443: { HTTPS: true }, 8443: { HTTPS: true }, 10000: { HTTPS: true } },
      Web: Object.fromEntries(Object.entries(FUNNEL_PORTS).map(([part, port]) => [`${dns}:${port}`, { Handlers: { "/": { Proxy: `http://127.0.0.1:${p[part]}` } } }])),
      AllowFunnel: Object.fromEntries(Object.values(FUNNEL_PORTS).map((port) => [`${dns}:${port}`, funnel])),
    });
  assert.equal(funnelServes(status(), dns, ports), true);
  assert.equal(funnelServes(status(ports, false), dns, ports), false, "served on the tailnet only");
  assert.equal(funnelServes(status({ ...ports, web: 3300 }), dns, ports), false, "another system's port");
  assert.equal(funnelServes("{}", dns, ports), false, "nothing served (Funnel was never opened)");
  assert.equal(funnelServes("not json", dns, ports), true, "output it cannot read is left alone");
});

/** A folder with fake docker and tailscale commands answering from files in it (for the tunnel tests). */
const fakeTailscale = () => {
  const dir = tmpDir();
  const tool = (name, body) => {
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`);
    fs.chmodSync(path.join(dir, name), 0o755);
  };
  // docker inspect: is the container running; docker exec ... tailscale status --json: the machine's state.
  tool("docker", `case "$1" in
  inspect) cat "${dir}/running" 2>/dev/null || echo false ;;
  exec) cat "${dir}/status.json" ;;
  *) exit 0 ;;
esac`);
  tool("tailscale", `case "$1" in
  status) cat "${dir}/status.json" ;;
  serve) cat "${dir}/serve.json" 2>/dev/null || echo "{}" ;;
  *) exit 0 ;;
esac`);
  const set = (file, value) => fs.writeFileSync(path.join(dir, file), typeof value === "string" ? value : JSON.stringify(value));
  const before = process.env.PATH;
  process.env.PATH = `${dir}${path.delimiter}${before}`;
  return { set, restore: () => (process.env.PATH = before) };
};

const running = (dns) => ({ BackendState: "Running", Self: { DNSName: `${dns}.` }, CertDomains: [dns] });

test("production's Tailscale container: once connected its name is kept, so a slow connection never builds for localhost", { skip: isWindows && "the fake commands are shell scripts" }, () => {
  const fake = fakeTailscale();
  try {
    const p = fakeProfile({ tunnel: { kind: "tailscale-container", hostname: "ration-prod", authKey: "" } });
    const sys = () => ({ profile: p, settings: {} });
    const prod = funnelUrls("ration-prod.tail1234.ts.net");
    // Never connected yet: this computer only.
    fake.set("running", "false");
    const first = createTunnel(sys());
    assert.deepEqual(first.urls(), localUrls(p.ports));
    assert.equal(first.liveUrls(), null);
    assert.equal(first.healthy(), false);
    // Connected: its name is the address, and it is kept.
    fake.set("running", "true");
    fake.set("status.json", running("ration-prod.tail1234.ts.net"));
    const connected = createTunnel(sys());
    assert.deepEqual(connected.urls(), prod);
    assert.deepEqual(connected.liveUrls(), prod);
    assert.equal(connected.problem(), null);
    // After a power cut, Tailscale still connecting: still built for its address (it comes back by itself).
    fake.set("status.json", { BackendState: "Starting" });
    const slow = createTunnel(sys());
    assert.deepEqual(slow.urls(), prod);
    assert.equal(slow.liveUrls(), null, "the scheduled check sees it is not connected yet");
    assert.equal(slow.healthy(), true, "the container runs and keeps trying");
    assert.match(slow.problem(), /did not connect/);
  } finally {
    fake.restore();
  }
});

test("this computer's Tailscale: the kept name while it is down; healthy only while Funnel serves the system", { skip: isWindows && "the fake commands are shell scripts" }, () => {
  const fake = fakeTailscale();
  try {
    const p = fakeProfile({ tunnel: { kind: "tailscale-host" }, ports: { api: 55321, db: 55322, shadow: 55320, inspector: 8183, web: 3100, console: 3200 } });
    const dns = "ration-pc.tail1234.ts.net";
    fake.set("status.json", running(dns));
    const up = createTunnel({ profile: p, settings: {} });
    assert.deepEqual(up.urls(), funnelUrls(dns));
    assert.equal(up.healthy(), false, "Funnel is not open yet");
    fake.set("serve.json", {
      Web: Object.fromEntries(Object.entries(FUNNEL_PORTS).map(([part, port]) => [`${dns}:${port}`, { Handlers: { "/": { Proxy: `http://127.0.0.1:${p.ports[part]}` } } }])),
      AllowFunnel: Object.fromEntries(Object.values(FUNNEL_PORTS).map((port) => [`${dns}:${port}`, true])),
    });
    assert.equal(up.healthy(), true);
    // Tailscale stopped: the kept name, not localhost; the scheduled check sees it is down.
    fake.set("status.json", { BackendState: "Stopped" });
    const down = createTunnel({ profile: p, settings: {} });
    assert.deepEqual(down.urls(), funnelUrls(dns));
    assert.equal(down.liveUrls(), null);
    assert.equal(down.healthy(), false);
    assert.match(down.problem(), /Tailscale is Stopped/);
  } finally {
    fake.restore();
  }
});

// runner build (R52): a stopped cloudflared was never noticed (healthy always said yes).
test("Cloudflare tunnel: healthy only while cloudflared says it is connected (its /ready); not set up or without a metrics port, nothing to start", async () => {
  const asked = [];
  const probe = (status) => async (url) => (asked.push(url), status);
  const S = { TUNNEL: "cloudflare", CLOUDFLARE_TUNNEL_TOKEN: "t", PROD_WEB_URL: "https://rationmart.in", PROD_CONSOLE_URL: "https://console.rationmart.in", PROD_API_URL: "https://api.rationmart.in" };
  assert.equal(await createTunnel({ profile: production, settings: S, probe: probe(0) }).healthy(), false, "cloudflared not running");
  assert.equal(await createTunnel({ profile: production, settings: S, probe: probe(503) }).healthy(), false, "running, not connected");
  assert.equal(await createTunnel({ profile: production, settings: S, probe: probe(200) }).healthy(), true);
  assert.deepEqual([...new Set(asked)], ["http://127.0.0.1:3902/ready"]);
  assert.equal(await createTunnel({ profile: production, settings: { ...S, CLOUDFLARE_TUNNEL_TOKEN: "" }, probe: probe(0) }).healthy(), true, "not set up: problem() says so");
  const p = fakeProfile({ tunnel: { kind: "cloudflare", token: "t", urls: {} } });
  assert.equal(await createTunnel({ profile: p, settings: {}, probe: probe(0) }).healthy(), true, "no metrics port: cannot tell, as before");
});
