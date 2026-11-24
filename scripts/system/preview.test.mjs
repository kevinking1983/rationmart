// The preview switch (preview.mjs) and its gate (previewgate.mjs), against fakes: no real Cloudflare
// account, cloudflared or Tailscale. The config file's round trip (on, then off: byte for byte the
// original), the refusals (nothing changed), the remembered mode (production private while on), the
// scheduled start's part, the status text, and the gate (the test website passed on, "Opening soon"
// while it is down, "not available" for console. and api., noindex on every answer).
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";

import { productionTunnel } from "../prod.mjs";
import { domainRoutes, tunnelConfig } from "./cloudflare.mjs";
import { fakeProfile, fakeTools, tmpDir, write } from "./fixtures.mjs";
import { isWindows } from "./procs.mjs";
import {
  GATE_PORT,
  MODE_LINES,
  PROCESSES,
  keepPreview,
  launchBlocked,
  modeLine,
  parseTunnelConfig,
  previewConfig,
  previewDeps,
  previewFiles,
  previewOff,
  previewOn,
  previewStatus,
  productionConfigAgain,
  productionWork,
  readPreview,
  writePreview,
} from "./preview.mjs";
import { ROBOTS, createGate, fetchAppLink, hostKind, notAvailablePage, openingSoonPage, readAppLink } from "./previewgate.mjs";
import { PRIVATE_PORTS, createTunnel, privateServes, privateUrls } from "./tunnel.mjs";

const ID = "6ff42ae2-765d-4adf-8112-31c55c1551ef";
const PROD_PORTS = { api: 56321, db: 56322, shadow: 56320, inspector: 8283, web: 3300, console: 3400 };
const DNS = "ration-pc.tail1234.ts.net";

/** cloudflare-setup's own config file for production (Console 1 private). */
const setupConfig = (credentials = "C:\\Users\\Ravi Kumar\\.cloudflared\\x.json") =>
  tunnelConfig({ tunnelId: ID, credentialsFile: credentials, routes: domainRoutes("rationmart.in", PROD_PORTS) });

/**
 * A main project in a temporary folder: production's profile (its settings point at the tunnel's
 * config file), the test part attached with its preview.mjs, and fake ways of acting.
 */
const world = ({ settings = null, config = setupConfig(), testPart = "new", validate = 0, has = true, running = false } = {}) => {
  const root = tmpDir();
  const profile = fakeProfile({ name: "production", title: "RATION production", cli: "npm run prod --", ports: PROD_PORTS, project: "ration-prod-unit" }, root);
  const file = path.join(profile.dirs.work, "cloudflared.yml");
  if (config !== null) write(file, config);
  write(
    profile.settings,
    settings ?? `# production\nTUNNEL=cloudflare\nCLOUDFLARE_TUNNEL_CONFIG=${file}\nPROD_WEB_URL=https://rationmart.in\nPROD_CONSOLE_ACCESS=tailscale\nPROD_API_URL=https://api.rationmart.in\n`,
  );
  if (testPart) {
    write(path.join(root, "systems.local.json"), JSON.stringify({ parts: { test: { kind: "system", dir: "test-system", run: "run.mjs" } } }));
    write(path.join(root, "test-system", "run.mjs"), "");
    if (testPart === "new")
      write(
        path.join(root, "test-system", "preview.mjs"),
        `import path from "node:path";\nexport const previewSite = (part) => ({ title: "RATION test system", web: 3100, api: 55321, secrets: path.join(part, "data", ".workdir", "secrets.json") });\n`,
      );
  }
  const calls = [];
  const said = [];
  const d = previewDeps(profile, root, {
    has: () => has,
    cloudflared: (args) => {
      // What cloudflared was asked to check, read while the file is there.
      const at = args.indexOf("--config");
      calls.push(["validate", fs.readFileSync(args[at + 1], "utf8")]);
      return { status: validate, stdout: "", stderr: validate ? "error parsing ingress rules: hostname is not valid" : "" };
    },
    start: (proc, cmd, args) => calls.push(["start", proc.name, cmd, ...args]),
    stop: (proc) => calls.push(["stop", proc.name]),
    productionRunning: () => running,
    restartProduction: () => (calls.push(["restart production"]), 0),
    tailscaleDns: () => DNS,
    serveOff: (ports) => calls.push(["serve off", ...ports]),
    probe: async () => 200,
    waitFor: async () => true,
    busy: () => null,
    log: (s) => said.push(String(s)),
    say: (s) => said.push(String(s)),
    now: () => new Date("2026-11-25T10:00:00Z"),
  });
  return { root, profile, file, d, calls, said, work: profile.dirs.work, text: () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null) };
};

/** Every file in a folder (relative name -> text): to show a refusal changed nothing. */
const snapshot = (dir) => {
  const out = {};
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = fs.readFileSync(p, "utf8");
    }
  };
  walk(dir);
  return out;
};

test("the preview's config file: every address of the domain to the gate, the same tunnel and key file", () => {
  const original = setupConfig();
  const yml = previewConfig(original, { domain: "rationmart.in" });
  const c = parseTunnelConfig(yml);
  assert.equal(c.preview, true);
  assert.equal(c.madeBySetup, false);
  assert.equal(c.tunnel, ID);
  assert.equal(c.credentials, parseTunnelConfig(original).credentials, "the key file's line as cloudflare-setup wrote it");
  assert.deepEqual(c.hosts, ["rationmart.in", "www.rationmart.in", "console.rationmart.in", "api.rationmart.in"]);
  assert.equal((yml.match(new RegExp(`service: http://127\\.0\\.0\\.1:${GATE_PORT}`, "g")) ?? []).length, 4);
  assert.doesNotMatch(yml, /:3300|:56321|:3400/, "nothing of production stays reachable");
  assert.match(yml, /- service: http_status:404\n$/, "anything else: not found, last");
  assert.throws(() => previewConfig("tunnel: x\n", { domain: "rationmart.in" }));
  // Lost copy: production's file written again exactly as cloudflare-setup writes it.
  assert.equal(productionConfigAgain(yml, { domain: "rationmart.in", ports: PROD_PORTS, publicConsole: false }), original);
});

test("on, then off: the config file comes back byte for byte; the gate and tunnel start and stop", async () => {
  // A file someone added a comment to (and Windows line ends): kept as it was, not written again.
  const original = `${setupConfig().replace(/\n/g, "\r\n")}# checked 24 Nov\r\n`;
  const w = world({ config: original });
  await previewOn(w.d);
  assert.equal(parseTunnelConfig(w.text()).preview, true);
  assert.equal(fs.readFileSync(previewFiles(w.work).saved, "utf8"), original, "production's own file kept beside it");
  assert.equal(w.calls[0][0], "validate");
  assert.equal(w.calls[0][1], w.text(), "cloudflared checked the file that is now in place");
  assert.ok(!fs.existsSync(`${w.file}.checking.yml`));
  const started = w.calls.filter((c) => c[0] === "start");
  assert.deepEqual(started.map((c) => c[1]), [PROCESSES.gate.name, PROCESSES.tunnel.name]);
  assert.ok(started[1].includes(w.file) && started[1].includes("run"), "the tunnel runs from the rewritten file");
  assert.ok(started[0].includes(previewFiles(w.work).state), "the gate reads the remembered mode");
  assert.ok(w.calls.some((c) => c[0] === "stop" && c[1] === "tunnel"), "production's own tunnel stops");
  assert.ok(!w.calls.some((c) => c[0] === "restart production"), "production was not running");

  // On again: nothing is rewritten, the processes start again.
  w.calls.length = 0;
  await previewOn(w.d);
  assert.equal(fs.readFileSync(previewFiles(w.work).saved, "utf8"), original);
  assert.ok(!w.calls.some((c) => c[0] === "validate"));

  w.calls.length = 0;
  await previewOff(w.d);
  assert.equal(w.text(), original, "byte for byte the original");
  assert.ok(!fs.existsSync(previewFiles(w.work).saved));
  assert.deepEqual(
    w.calls.filter((c) => c[0] === "stop").map((c) => c[1]),
    [PROCESSES.tunnel.name, PROCESSES.gate.name],
  );
  assert.deepEqual(w.calls.find((c) => c[0] === "serve off"), ["serve off", PRIVATE_PORTS.web, PRIVATE_PORTS.api], "Console 1's private port stays");
  assert.equal(readPreview(w.work).on, false);
  assert.match(w.said.join("\n"), /shows a Cloudflare error page until it starts/);

  // Off again: nothing to do.
  w.said.length = 0;
  await previewOff(w.d);
  assert.equal(w.text(), original);
  assert.match(w.said.join("\n"), /already off\. Nothing was changed\./);
});

test("running production starts again: privately when the preview goes on, on the domain when it goes off", async () => {
  const w = world({ running: true });
  await previewOn(w.d);
  assert.ok(w.calls.some((c) => c[0] === "restart production"));
  w.calls.length = 0;
  await previewOff(w.d);
  assert.ok(w.calls.some((c) => c[0] === "restart production"));
  assert.equal(w.text(), setupConfig());
});

test("off when the kept copy was lost: production's file written again as cloudflare-setup writes it", async () => {
  const w = world();
  await previewOn(w.d);
  fs.rmSync(previewFiles(w.work).saved);
  await previewOff(w.d);
  assert.equal(w.text(), setupConfig());
  assert.match(w.said.join("\n"), /was missing, so it was written again/);
});

test("the switch refuses a half-done state and changes nothing", async () => {
  const cases = [
    [{ has: false }, /cloudflared is not installed/],
    [{ settings: "TUNNEL=\n" }, /not set up on this computer yet.*cloudflare-setup first/s],
    [{ settings: "TUNNEL=cloudflare\nCLOUDFLARE_TUNNEL_TOKEN=abc\n" }, /token made in Cloudflare's Zero Trust pages/],
    [{ config: null }, /config file .* is missing/],
    [{ config: `tunnel: ${ID}\ncredentials-file: x.json\ningress:\n  - service: http_status:404\n` }, /was not made by npm run prod -- cloudflare-setup/],
    [{ testPart: null }, /test system is not attached/],
    [{ testPart: "old" }, /tools do not say which port its website uses.*node test-system\/run\.mjs update/s],
    [{ validate: 1 }, /cloudflared's check of the new config file did not work.*hostname is not valid/s],
  ];
  for (const [opts, why] of cases) {
    const w = world(opts);
    const before = snapshot(w.root);
    await assert.rejects(previewOn(w.d), (e) => why.test(e.message) && /Nothing was changed\./.test(e.message), `on: ${why}`);
    assert.deepEqual(snapshot(w.root), before, `on changed nothing: ${why}`);
    assert.ok(!w.calls.some((c) => c[0] === "start" || c[0] === "stop"), `no process touched: ${why}`);
  }
  // Off needs no test system, but refuses the rest the same way.
  const w = world({ testPart: null });
  writePreview(w.work, { mode: "preview", since: "2026-11-24T10:00:00Z" });
  fs.writeFileSync(w.file, previewConfig(setupConfig(), { domain: "rationmart.in" }));
  w.d.has = () => false;
  const before = snapshot(w.root);
  await assert.rejects(previewOff(w.d), /cloudflared is not installed.*Nothing was changed/s);
  assert.deepEqual(snapshot(w.root), before);
  // Busy (an update or a start holds production's mark): refused.
  const b = world();
  b.d.busy = () => ({ what: "update", pid: 4242 });
  await assert.rejects(previewOn(b.d), /busy: update/);
});

test("the mode is remembered: production private while it is on, launch refused, status lines", async () => {
  const w = world();
  assert.equal(modeLine(w.work), MODE_LINES.production);
  await previewOn(w.d);
  const state = readPreview(w.work);
  assert.equal(state.on, true);
  assert.equal(state.domain, "rationmart.in");
  assert.equal(state.test.web, 3100);
  assert.equal(state.test.api, 55321);
  assert.equal(modeLine(w.work), "rationmart.in: preview (test shop)");
  // Production's start reads it: private on Tailscale, never the domain.
  const S = { TUNNEL: "cloudflare", CLOUDFLARE_TUNNEL_CONFIG: w.file, PROD_WEB_URL: "https://rationmart.in" };
  assert.deepEqual(productionTunnel(S, { preview: true }), { kind: "tailscale-private" });
  assert.equal(productionTunnel(S, { preview: false }).kind, "cloudflare");
  // The go-live check (and the test system's go-live) refuse while it is on.
  const main = tmpDir();
  assert.equal(launchBlocked(main), null);
  writePreview(productionWork(main), state);
  assert.match(launchBlocked(main), /preview is on.*npm run prod -- preview off/s);
  await previewOff(w.d);
  assert.equal(modeLine(w.work), "rationmart.in: production");
});

test("status: the mode, what each address shows, and production's private addresses", async () => {
  const w = world();
  w.said.length = 0;
  assert.deepEqual(await previewStatus(w.d), { on: false });
  assert.equal(w.said.join("\n").trim(), "rationmart.in: production");

  await previewOn(w.d);
  w.said.length = 0;
  const up = await previewStatus(w.d);
  const text = w.said.join("\n");
  assert.deepEqual(up, { on: true, webUp: true, gateUp: true, tunnelUp: true });
  assert.match(text, /^rationmart\.in: preview \(test shop\), since 2026-11-25 10:00/m);
  assert.match(text, /rationmart\.in and www: the test system's website \(port 3100\)/);
  assert.match(text, /console\. and api\.rationmart\.in: "not available"/);
  assert.match(text, new RegExp(`Website +https://${DNS.replace(/\./g, "\\.")}:9445`));
  assert.match(text, new RegExp(`Console 1 +https://${DNS.replace(/\./g, "\\.")}:9443`));
  assert.match(text, new RegExp(`API +https://${DNS.replace(/\./g, "\\.")}:9446`));
  assert.match(text, /Before launch: npm run prod -- preview off/);

  // The test system stopped: "Opening soon"; the gate down: said so.
  w.d.probe = async (url) => (url.includes(":3100/") || url.includes(`:${GATE_PORT}/`) ? 0 : 200);
  w.said.length = 0;
  await previewStatus(w.d);
  assert.match(w.said.join("\n"), /"Opening soon" \(the test system's website is not running\)/);
  assert.match(w.said.join("\n"), /Preview gate .*not answering/);
  // A switch that did not finish is pointed out.
  fs.writeFileSync(w.file, setupConfig());
  w.said.length = 0;
  await previewStatus(w.d);
  assert.match(w.said.join("\n"), /config file is production's \(a switch did not finish\)/);
});

test("the scheduled start and the 10-minute check keep the gate and the tunnel running while it is on", async () => {
  const w = world();
  assert.deepEqual(await keepPreview(w.d, { command: "start" }), [], "off: nothing");
  await previewOn(w.d);
  w.calls.length = 0;
  const started = await keepPreview(w.d, { command: "start" });
  assert.deepEqual(started, ["preview: gate started", "preview: tunnel started"]);
  w.calls.length = 0;
  assert.deepEqual(await keepPreview(w.d, { command: "watch" }), ["preview: gate and tunnel up"]);
  assert.equal(w.calls.length, 0);
  w.d.probe = async (url) => (url.endsWith("/ready") ? 503 : 200);
  assert.deepEqual(await keepPreview(w.d, { command: "watch" }), ["preview: tunnel was down; started again"]);
  // The config file put back by a half-finished switch: the preview's again.
  fs.writeFileSync(w.file, setupConfig());
  const lines = await keepPreview(w.d, { command: "watch" });
  assert.match(lines[0], /preview's is in place again/);
  assert.equal(parseTunnelConfig(w.text()).preview, true);
  // A problem is a line in the log, never a thrown error.
  w.d.has = () => false;
  assert.match((await keepPreview(w.d, { command: "start" }))[0], /^preview: cloudflared is not installed/);
});

// ---------------------------------------------------------------------------
// The gate
// ---------------------------------------------------------------------------
const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const close = (server) => new Promise((resolve) => server.close(resolve));
const get = (port, { host = "rationmart.in", pathname = "/", method = "GET" } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: pathname, method, headers: { host } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });

test("the gate: the test website passed on with noindex; Opening soon while it is down; console. and api. not available", async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html", "X-Robots-Tag": "all", "Set-Cookie": ["a=1", "b=2"] });
    res.end(`test shop for ${req.headers.host} ${req.url}`);
  });
  const testPort = await listen(upstream);
  let link = "https://ration-pc.tail1234.ts.net/download";
  const gate = createGate({ target: testPort, logo: Buffer.from("PNG"), appLink: () => link });
  const port = await listen(gate);
  try {
    const shop = await get(port, { pathname: "/product/atta?x=1" });
    assert.equal(shop.status, 200);
    assert.equal(shop.body, "test shop for rationmart.in /product/atta?x=1", "the visitor's own address goes on");
    assert.equal(shop.headers["x-robots-tag"], ROBOTS, "the test website's own tag is replaced");
    assert.deepEqual(shop.headers["set-cookie"], ["a=1", "b=2"]);

    for (const host of ["console.rationmart.in", "api.rationmart.in"]) {
      const closed = await get(port, { host });
      assert.equal(closed.status, 404);
      assert.equal(closed.headers["x-robots-tag"], ROBOTS);
      assert.match(closed.body, /not available right now/);
    }
    const health = await get(port, { pathname: "/__preview/health" });
    assert.equal(health.status, 200);
    assert.equal(health.headers["x-robots-tag"], ROBOTS);
    const logo = await get(port, { pathname: "/__preview/logo.png", host: "www.rationmart.in" });
    assert.equal(logo.headers["content-type"], "image/png");
    assert.equal(logo.headers["x-robots-tag"], ROBOTS);

    // The test system stops: never an error, the small page instead.
    await close(upstream);
    const soon = await get(port, { host: "www.rationmart.in" });
    assert.equal(soon.status, 200);
    assert.equal(soon.headers["x-robots-tag"], ROBOTS);
    assert.equal(soon.headers["cache-control"], "no-store", "Cloudflare does not keep it");
    assert.match(soon.body, /RationMart is opening soon\./);
    assert.match(soon.body, /<img src="\/__preview\/logo\.png" alt="RationMart">/);
    assert.match(soon.body, /<a href="https:\/\/ration-pc\.tail1234\.ts\.net\/download">Get the app<\/a>/);
    link = null;
    const noLink = await get(port);
    assert.doesNotMatch(noLink.body, /Get the app|<a /);
    const head = await get(port, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.body, "");
  } finally {
    await close(gate);
  }
});

test("the gate: a test website that does not answer in time gets the page; pages and hosts", async () => {
  const slow = http.createServer(() => {}); // never answers
  const testPort = await listen(slow);
  const gate = createGate({ target: testPort, waitMs: 200 });
  const port = await listen(gate);
  try {
    const r = await get(port);
    assert.match(r.body, /opening soon/);
    assert.equal(r.headers["x-robots-tag"], ROBOTS);
  } finally {
    await close(gate);
    slow.closeAllConnections();
    await close(slow);
  }
  assert.equal(hostKind("rationmart.in"), "website");
  assert.equal(hostKind("www.rationmart.in"), "website");
  assert.equal(hostKind("API.rationmart.in"), "closed");
  assert.equal(hostKind("console.rationmart.in:443"), "closed");
  assert.match(openingSoonPage(), /<meta name="robots" content="noindex, nofollow">/);
  assert.match(openingSoonPage({ link: 'https://x.example/"><script>' }), /href="https:\/\/x\.example\/&quot;&gt;&lt;script&gt;"/, "the link is escaped");
  assert.match(notAvailablePage(), /not available/);
});

test("the gate's download link: asked of the test API, kept for while the test system is stopped", async () => {
  const asked = [];
  const answer = (v, ok = true) => async (url, init) => {
    asked.push([url, init.headers.apikey, init.method]);
    return { ok, json: async () => v };
  };
  assert.deepEqual(await fetchAppLink({ apiPort: 55321, key: "anon", fetchFn: answer({ on: true, link: "https://x.example/download" }) }), { on: true, link: "https://x.example/download" });
  assert.deepEqual(asked[0], ["http://127.0.0.1:55321/rest/v1/rpc/app_download_link", "anon", "POST"]);
  assert.deepEqual(await fetchAppLink({ apiPort: 55321, key: "anon", fetchFn: answer({ on: false, link: null }) }), { on: false, link: null });
  assert.equal(await fetchAppLink({ apiPort: 55321, key: "anon", fetchFn: answer({}, false) }), null, "not running: the kept link stays");
  assert.equal(await fetchAppLink({ apiPort: 55321, key: null }), null);
  const dir = tmpDir();
  assert.equal(readAppLink(path.join(dir, "none.json")), null);
  const file = write(path.join(dir, "preview-app.json"), JSON.stringify({ on: true, link: "https://x.example/download" }));
  assert.equal(readAppLink(file), "https://x.example/download");
});

// ---------------------------------------------------------------------------
// Production private: Tailscale Serve, never Funnel
// ---------------------------------------------------------------------------
test("private addresses: Serve on 9445, 9443 and 9446; Funnel on any of them is not private", () => {
  assert.deepEqual(privateUrls(`${DNS}.`), { web: `https://${DNS}:9445`, console: `https://${DNS}:9443`, api: `https://${DNS}:9446` });
  const status = (funnel = false) =>
    JSON.stringify({
      Web: Object.fromEntries(Object.entries(PRIVATE_PORTS).map(([part, port]) => [`${DNS}:${port}`, { Handlers: { "/": { Proxy: `http://127.0.0.1:${PROD_PORTS[part]}` } } }])),
      ...(funnel ? { AllowFunnel: { [`${DNS}:9445`]: true } } : {}),
    });
  assert.equal(privateServes(status(), DNS, PROD_PORTS), true);
  assert.equal(privateServes(status(true), DNS, PROD_PORTS), false, "open to the internet");
  assert.equal(privateServes("{}", DNS, PROD_PORTS), false);
});

test("the private tunnel serves the three parts with tailscale serve (never funnel) and takes them away", { skip: isWindows && "the fake commands are shell scripts" }, () => {
  const dir = tmpDir();
  write(path.join(dir, "status.json"), JSON.stringify({ BackendState: "Running", Self: { DNSName: `${DNS}.` } }));
  const fake = fakeTools({ tailscale: `case "$1" in status) cat "${dir}/status.json" ;; serve) [ "$2" = status ] && echo "{}" ;; esac\nexit 0` });
  try {
    const p = fakeProfile({ tunnel: { kind: "tailscale-private" }, ports: PROD_PORTS });
    const t = createTunnel({ profile: p, settings: {} });
    assert.equal(t.kind, "tailscale-private");
    assert.deepEqual(t.urls(), privateUrls(DNS));
    const log = console.log;
    console.log = () => {};
    try {
      t.open();
    } finally {
      console.log = log;
    }
    t.close();
    const lines = fake.lines();
    assert.ok(!lines.some((l) => l.includes("funnel")), "never Funnel");
    for (const [part, port] of Object.entries(PRIVATE_PORTS)) {
      assert.ok(lines.includes(`tailscale serve --bg --https=${port} http://127.0.0.1:${PROD_PORTS[part]}`), `serves the ${part}`);
      assert.ok(lines.includes(`tailscale serve --https=${port} off`), `takes the ${part} away`);
    }
    assert.equal(t.healthy(), false, "nothing served");
  } finally {
    fake.restore();
  }
});
