// cloudflare-setup: the addresses, the config file, the settings, and the whole setup against a
// fake cloudflared (login once, tunnel made once and reused, every address pointed, a key file made
// elsewhere refused, Cloudflare's own refusals explained); the tunnel runs from the config file.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  cleanDomain,
  privateConsoleUrl,
  tunnelIdByName,
  cloudflareSetup,
  createdTunnelId,
  domainRoutes,
  explainFailure,
  setEnvValues,
  tunnelConfig,
} from "./cloudflare.mjs";
import { tmpDir } from "./fixtures.mjs";
import { production } from "../prod.mjs";

const PORTS = { web: 3300, console: 3400, api: 56321 };
const ID = "6ff42ae2-765d-4adf-8112-31c55c1551ef";

test("addresses, domain, config file and settings", () => {
  assert.equal(cleanDomain("https://www.RationMart.in/"), "rationmart.in");
  assert.equal(cleanDomain("not a domain"), null);
  assert.deepEqual(
    domainRoutes("rationmart.in", PORTS).map((r) => `${r.host}:${r.port}`),
    ["rationmart.in:3300", "www.rationmart.in:3300", "api.rationmart.in:56321"],
    "Console 1 is not on the internet by default",
  );
  assert.deepEqual(
    domainRoutes("rationmart.in", PORTS, { publicConsole: true }).map((r) => r.host),
    ["rationmart.in", "www.rationmart.in", "console.rationmart.in", "api.rationmart.in"],
  );
  assert.equal(privateConsoleUrl("ration-pc.tail1234.ts.net."), "https://ration-pc.tail1234.ts.net:9443");
  const yml = tunnelConfig({
    tunnelId: ID,
    credentialsFile: "C:\\Users\\me\\.cloudflared\\x.json",
    routes: domainRoutes("rationmart.in", PORTS),
  });
  assert.match(yml, new RegExp(`^tunnel: ${ID}$`, "m"));
  assert.match(
    yml,
    /^credentials-file: "C:\\\\Users\\\\me\\\\.cloudflared\\\\x.json"$/m,
    "a Windows path is quoted",
  );
  assert.match(
    yml,
    /- hostname: api\.rationmart\.in\n {4}service: http:\/\/127\.0\.0\.1:56321/,
  );
  assert.match(
    yml,
    /- service: http_status:404\n$/,
    "anything else: not found, last",
  );
  const env = setEnvValues(
    "# comment\nTUNNEL=\nPROD_WEB_URL=old\nOTHER=keep\n",
    {
      TUNNEL: "cloudflare",
      PROD_WEB_URL: "https://rationmart.in",
      NEW_ONE: "x",
    },
  );
  assert.equal(
    env,
    "# comment\nTUNNEL=cloudflare\nPROD_WEB_URL=https://rationmart.in\nOTHER=keep\n\n# Set by cloudflare-setup\nNEW_ONE=x\n",
  );
  assert.equal(createdTunnelId(JSON.stringify({ id: ID, name: "n" })), ID);
  assert.equal(createdTunnelId(`Created tunnel n with id ${ID}`), ID);
  assert.match(
    explainFailure(
      "Making the tunnel",
      "error: you need to complete Zero Trust onboarding",
    ),
    /Zero Trust sign-up/,
  );
  assert.match(
    explainFailure(
      "Pointing api",
      "An A, AAAA, or CNAME record with that host already exists",
    ),
    /--replace-dns/,
  );
});

/** A fake cloudflared: records the calls; `existing` tunnels; `refuse` makes one step fail. */
const fakeCloudflared = (
  home,
  { existing = [], refuse = null, makeKey = true } = {},
) => {
  const calls = [];
  const dir = path.join(home, ".cloudflared");
  const exec = (args, { interactive = false } = {}) => {
    calls.push({ args, interactive });
    const cmd = args.slice(0, 2).join(" ");
    if (refuse && args.join(" ").includes(refuse.when))
      return { status: 1, stdout: "", stderr: refuse.say };
    if (cmd === "tunnel login") {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "cert.pem"), "cert");
      return { status: 0, stdout: "", stderr: "" };
    }
    if (cmd === "tunnel list")
      return { status: 0, stdout: JSON.stringify(existing), stderr: "" };
    if (cmd === "tunnel create") {
      if (makeKey) fs.writeFileSync(path.join(dir, `${ID}.json`), "{}");
      return {
        status: 0,
        stdout: JSON.stringify({ id: ID, name: args.at(-1) }),
        stderr: "",
      };
    }
    return { status: 0, stdout: "", stderr: "" };
  };
  return { exec, calls };
};

const fakeProfile = () => {
  const root = tmpDir();
  return {
    name: "production",
    ports: PORTS,
    dirs: { work: path.join(root, ".workdir") },
    settings: path.join(root, "production.env"),
  };
};
const deps = (exec, home, dns = "ration-pc.tail1234.ts.net") => ({
  exec,
  home,
  tailscaleDns: () => dns,
  has: () => true,
  say: () => {},
  fail: (m) => {
    throw new Error(m);
  },
});

test("the setup: login once, the tunnel, four addresses, the config file checked, the settings filled", async () => {
  const home = tmpDir();
  const profile = fakeProfile();
  fs.writeFileSync(
    profile.settings,
    "# production\nTUNNEL=\nCLOUDFLARE_TUNNEL_TOKEN=old-token\nFIXED_LOGIN_CODES=919876543210:483920\n",
  );
  const cf = fakeCloudflared(home);
  const res = await cloudflareSetup({
    profile,
    flags: [],
    deps: deps(cf.exec, home),
  });
  assert.equal(res.domain, "rationmart.in");
  assert.equal(res.name, "rationmart-prod");
  assert.deepEqual(
    cf.calls[0],
    { args: ["tunnel", "login"], interactive: true },
    "the browser login first",
  );
  assert.deepEqual(cf.calls.find((c) => c.args[1] === "create").args, [
    "tunnel",
    "create",
    "--output",
    "json",
    "rationmart-prod",
  ]);
  assert.deepEqual(
    cf.calls.filter((c) => c.args[1] === "route").map((c) => c.args.at(-1)),
    ["rationmart.in", "www.rationmart.in", "api.rationmart.in"],
    "no public address for Console 1",
  );
  assert.ok(!fs.readFileSync(res.configFile, "utf8").includes("3400"), "the tunnel never reaches Console 1");
  assert.ok(
    cf.calls.some(
      (c) =>
        c.args.join(" ") ===
        `tunnel --config ${res.configFile} ingress validate`,
    ),
    "cloudflared checks the file",
  );
  const yml = fs.readFileSync(res.configFile, "utf8");
  assert.match(yml, new RegExp(`tunnel: ${ID}`));
  assert.ok(
    yml.includes(JSON.stringify(path.join(home, ".cloudflared", `${ID}.json`))),
  );
  const env = fs.readFileSync(profile.settings, "utf8");
  assert.match(env, /^TUNNEL=cloudflare$/m);
  assert.match(
    env,
    new RegExp(
      `^CLOUDFLARE_TUNNEL_CONFIG=${res.configFile.replace(/[\\.]/g, "\\$&")}$`,
      "m",
    ),
  );
  assert.match(
    env,
    /^CLOUDFLARE_TUNNEL_TOKEN=$/m,
    "an old token no longer used",
  );
  assert.match(env, /^PROD_API_URL=https:\/\/api\.rationmart\.in$/m);
  assert.match(env, /^PROD_CONSOLE_URL=https:\/\/ration-pc\.tail1234\.ts\.net:9443$/m, "Console 1 on the private network");
  assert.match(env, /^PROD_CONSOLE_ACCESS=tailscale$/m);
  assert.equal(res.consoleUrl, "https://ration-pc.tail1234.ts.net:9443");
  assert.match(
    env,
    /^FIXED_LOGIN_CODES=919876543210:483920$/m,
    "other settings kept",
  );

  // Again: no second login, the tunnel reused, nothing new made.
  const again = fakeCloudflared(home, {
    existing: [{ id: ID, name: "rationmart-prod" }],
  });
  await cloudflareSetup({
    profile,
    flags: ["--replace-dns"],
    deps: deps(again.exec, home),
  });
  assert.ok(
    !again.calls.some((c) => c.args[1] === "login" || c.args[1] === "create"),
  );
  assert.ok(
    again.calls
      .filter((c) => c.args[1] === "route")
      .every((c) => c.args.includes("--overwrite-dns")),
  );
});

test("the setup refuses clearly: a tunnel whose key file is elsewhere, Zero Trust first, a taken address, no cloudflared", async () => {
  const home = tmpDir();
  fs.mkdirSync(path.join(home, ".cloudflared"), { recursive: true });
  fs.writeFileSync(path.join(home, ".cloudflared", "cert.pem"), "cert");
  const elsewhere = fakeCloudflared(home, {
    existing: [{ id: ID, name: "rationmart-prod" }],
  });
  await assert.rejects(
    cloudflareSetup({
      profile: fakeProfile(),
      flags: [],
      deps: deps(elsewhere.exec, home),
    }),
    /key file .* is not on this computer/,
  );
  const zt = fakeCloudflared(home, {
    refuse: {
      when: "tunnel create",
      say: "Please complete your Zero Trust onboarding",
    },
  });
  await assert.rejects(
    cloudflareSetup({
      profile: fakeProfile(),
      flags: [],
      deps: deps(zt.exec, home),
    }),
    /Zero Trust sign-up/,
  );
  const taken = fakeCloudflared(home, {
    refuse: {
      when: "www.rationmart.in",
      say: "An A, AAAA, or CNAME record with that host already exists",
    },
  });
  await assert.rejects(
    cloudflareSetup({
      profile: fakeProfile(),
      flags: [],
      deps: deps(taken.exec, home),
    }),
    /already has a DNS record/,
  );
  await assert.rejects(
    cloudflareSetup({
      profile: fakeProfile(),
      flags: [],
      deps: { ...deps(taken.exec, home), has: () => false },
    }),
    /winget install|server-setup.sh installs it/,
  );
  await assert.rejects(
    cloudflareSetup({
      profile: fakeProfile(),
      flags: ["--domain", "nope"],
      deps: deps(taken.exec, home),
    }),
    /--domain/,
  );
});

test("production with the config file: the tunnel runs from it, a token is not needed", () => {
  const t = production.tunnel({
    TUNNEL: "cloudflare",
    CLOUDFLARE_TUNNEL_CONFIG: "C:\\r\\cloudflared.yml",
    CLOUDFLARE_TUNNEL_TOKEN: "old",
    PROD_WEB_URL: "https://rationmart.in",
    PROD_CONSOLE_URL: "https://console.rationmart.in",
    PROD_API_URL: "https://api.rationmart.in",
  });
  assert.equal(t.config, "C:\\r\\cloudflared.yml");
  assert.equal(t.token, null, "the config file wins over an old token");
});

test("--public-console puts Console 1 on the domain; without Tailscale the private setup says what to do", async () => {
  const home = tmpDir();
  const profile = fakeProfile();
  const cf = fakeCloudflared(home);
  const res = await cloudflareSetup({ profile, flags: ["--public-console"], deps: deps(cf.exec, home, null) });
  assert.ok(cf.calls.some((c) => c.args[1] === "route" && c.args.at(-1) === "console.rationmart.in"));
  const env = fs.readFileSync(profile.settings, "utf8");
  assert.match(env, /^PROD_CONSOLE_URL=https:\/\/console\.rationmart\.in$/m);
  assert.match(env, /^PROD_CONSOLE_ACCESS=public$/m);
  assert.equal(res.publicConsole, true);
  await assert.rejects(cloudflareSetup({ profile: fakeProfile(), flags: [], deps: deps(fakeCloudflared(home).exec, home, null) }), /Tailscale is not running/);
});

test("production: PROD_CONSOLE_ACCESS=tailscale keeps Console 1 off the tunnel", () => {
  const t = production.tunnel({ TUNNEL: "cloudflare", CLOUDFLARE_TUNNEL_CONFIG: "x.yml", PROD_CONSOLE_ACCESS: "tailscale", PROD_WEB_URL: "https://rationmart.in", PROD_CONSOLE_URL: "https://ration-pc.tail1234.ts.net:9443", PROD_API_URL: "https://api.rationmart.in" });
  assert.equal(t.privateConsole, true);
  assert.equal(t.urls.console, "https://ration-pc.tail1234.ts.net:9443");
  assert.equal(production.tunnel({ TUNNEL: "cloudflare", CLOUDFLARE_TUNNEL_CONFIG: "x.yml", PROD_CONSOLE_ACCESS: "public" }).privateConsole, false);
});

test("a second run: the tunnel cloudflared lists as active (deleted_at 0001-01-01) is used, and one it does not list but Cloudflare knows is found again", async () => {
  const home = tmpDir();
  const live = [{ id: ID, name: "rationmart-prod", deleted_at: "0001-01-01T00:00:00Z" }];
  assert.equal(tunnelIdByName(JSON.stringify(live), "rationmart-prod"), ID);
  assert.equal(tunnelIdByName(JSON.stringify([{ id: ID, name: "rationmart-prod", deleted_at: "2026-11-01T10:00:00Z" }]), "rationmart-prod"), null, "a really deleted one is not used");
  const first = fakeCloudflared(home);
  await cloudflareSetup({ profile: fakeProfile(), flags: [], deps: deps(first.exec, home) });
  const again = fakeCloudflared(home, { existing: live });
  await cloudflareSetup({ profile: fakeProfile(), flags: [], deps: deps(again.exec, home) });
  assert.ok(!again.calls.some((c) => c.args[1] === "create"), "no second tunnel");
  // cloudflared's list missed it the first time, create says it exists: listed on the second ask.
  let asked = 0;
  const flaky = (args, o) => {
    if (args[1] === "list") return { status: 0, stdout: JSON.stringify(asked++ ? live : []), stderr: "" };
    if (args[1] === "create") return { status: 1, stdout: "", stderr: "failed to create tunnel: Create Tunnel API call failed: tunnel with name already exists" };
    if (args[1] === "route") return { status: 1, stdout: "", stderr: "rationmart.in is already configured to route to your tunnel" };
    return { status: 0, stdout: "", stderr: "" };
  };
  const res = await cloudflareSetup({ profile: fakeProfile(), flags: [], deps: deps(flaky, home) });
  assert.equal(res.tunnelId, ID);
});
