// The preview gate (preview.mjs): a tiny web server on this computer (127.0.0.1:3900) that the
// Cloudflare tunnel sends every address of the domain to while the preview is on.
//
//   rationmart.in, www     passed on to the test system's website when it answers; while it does not
//                          (stopped, or production active on 16 GB), a small "Opening soon" page: the
//                          RationMart logo, one sentence, and the app download link when the test
//                          system's "App download on the website" setting is on. Never an error page.
//   console., api.         a plain "not available" page.
//   every answer           X-Robots-Tag: noindex, nofollow (search engines do not list the test shop).
//
// The download setting is asked of the test system's API every 5 minutes while it runs
// (app_download_link, as the website asks it) and kept in production's work folder, so the page
// still offers the app while the test system is stopped.
//
//   node scripts/system/previewgate.mjs <preview.json>      (started by the preview, not by hand)
import fs from "node:fs";
import http from "node:http";

import { isMain } from "./procs.mjs";

export const ROBOTS = "noindex, nofollow";
/** The gate's own paths (nothing of the test website lives under them). */
export const OWN = "/__preview/";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const page = (body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${ROBOTS}">
<title>RationMart</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; box-sizing: border-box;
         padding: 24px; background: #fffcf6; color: #202820; text-align: center;
         font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  img { width: 160px; height: 160px; }
  p { font-size: 20px; margin: 20px 0 28px; }
  a { display: inline-block; padding: 12px 28px; border-radius: 10px; background: #20543b; color: #fff;
      font-weight: 600; text-decoration: none; }
</style>
</head>
<body><main>
${body}
</main></body>
</html>
`;

/** "Opening soon": the logo, one sentence, and the app link when the download setting is on. */
export const openingSoonPage = ({ link = null } = {}) =>
  page(`<img src="${OWN}logo.png" alt="RationMart">
<p>RationMart is opening soon.</p>${link ? `\n<a href="${esc(link)}">Get the app</a>` : ""}`);

export const notAvailablePage = () => page(`<p>This address is not available right now.</p>`);

/** "closed" for console. and api. of the domain (not available while the preview is on); "website" for anything else. */
export const hostKind = (host) => (/^(console|api)\./i.test(String(host ?? "").trim()) ? "closed" : "website");

/** The download setting from the test system's API ({ on, link }), or null when it cannot be read. */
export const fetchAppLink = async ({ apiPort, key, fetchFn = fetch }) => {
  if (!apiPort || !key) return null;
  try {
    const res = await fetchFn(`http://127.0.0.1:${apiPort}/rest/v1/rpc/app_download_link`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const v = await res.json();
    const link = v?.on && typeof v.link === "string" && /^https:\/\/[^\s<>"]+$/.test(v.link) ? v.link : null;
    return { on: !!link, link };
  } catch {
    return null;
  }
};

/** The link kept from the last time the test system answered, or null. */
export const readAppLink = (file) => {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    return v?.on && typeof v.link === "string" ? v.link : null;
  } catch {
    return null;
  }
};

const HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade"]);

/**
 * The gate: { target: test website port, logo: PNG bytes or null, appLink(): the link or null,
 * waitMs: how long the test website may take to start answering before "Opening soon" }.
 */
export const createGate = ({ target, logo = null, appLink = () => null, waitMs = 30_000 }) =>
  http.createServer((req, res) => {
    const send = (status, type, body, extra = {}) => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Robots-Tag": ROBOTS, ...extra });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    const url = req.url ?? "/";
    if (url === `${OWN}health`) return send(200, "text/plain; charset=utf-8", "ok\n");
    if (url === `${OWN}logo.png`)
      return logo ? send(200, "image/png", logo, { "Cache-Control": "public, max-age=86400" }) : send(404, "text/plain; charset=utf-8", "not found\n");
    if (hostKind(req.headers.host) === "closed") return send(404, "text/html; charset=utf-8", notAvailablePage());

    // The test website, with the visitor's own Host (its links and checks see rationmart.in).
    const up = http.request({ host: "127.0.0.1", port: target, method: req.method, path: url, headers: req.headers });
    let settled = false;
    const soon = () => {
      // Broken off half way through an answer: the visitor's connection ends too.
      if (settled) return res.headersSent && !res.writableFinished && res.destroy();
      settled = true;
      clearTimeout(timer);
      up.destroy();
      if (res.headersSent) return res.destroy();
      send(200, "text/html; charset=utf-8", openingSoonPage({ link: appLink() }));
    };
    const timer = setTimeout(soon, waitMs);
    up.on("response", (r) => {
      if (settled) return r.resume();
      settled = true;
      clearTimeout(timer);
      const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => !HOP.has(k) && k !== "x-robots-tag"));
      res.writeHead(r.statusCode ?? 502, { ...headers, "X-Robots-Tag": ROBOTS });
      r.pipe(res);
    });
    up.on("error", soon);
    res.on("close", () => {
      if (!res.writableFinished) up.destroy();
    });
    req.pipe(up);
  });

/** Runs the gate as the preview's process: reads preview.json, keeps the download setting fresh. */
const run = async (stateFile) => {
  const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
  const test = state.test ?? {};
  if (!Number.isInteger(test.web)) throw new Error(`${stateFile} names no test website port.`);
  let logo = null;
  try {
    logo = fs.readFileSync(state.logo);
  } catch {
    console.log(`The logo ${state.logo} could not be read; the page shows without it.`);
  }
  let link = readAppLink(state.appLinkFile);
  const refresh = async () => {
    let key = null;
    try {
      key = JSON.parse(fs.readFileSync(test.secrets, "utf8")).anonKey ?? null;
    } catch {
      // the test system was never started: no key yet
    }
    const v = await fetchAppLink({ apiPort: test.api, key });
    if (!v) return; // not running: the kept link stays
    link = v.link;
    try {
      fs.writeFileSync(state.appLinkFile, `${JSON.stringify({ ...v, at: new Date().toISOString() }, null, 2)}\n`);
    } catch {
      // kept in memory at least
    }
  };
  await refresh();
  setInterval(refresh, 5 * 60_000);
  const server = createGate({ target: test.web, logo, appLink: () => link });
  server.listen(state.gatePort, "127.0.0.1", () => console.log(`${new Date().toISOString()} The preview gate answers on 127.0.0.1:${state.gatePort} for ${state.domain} (the test website: port ${test.web}).`));
};

if (isMain(import.meta.url)) {
  run(process.argv[2]).catch((e) => {
    console.error(`The preview gate stopped: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
