// Shared helpers for the open-source test stack scripts (the developer stack: npm run oss:start).
// Cross-platform: runs from PowerShell, Command Prompt, WSL, macOS and Linux with plain Node. The
// process helpers are the systems runner's (scripts/system/procs.mjs), so both quote paths with
// spaces on Windows the same way.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as procs from "./system/procs.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const { isWindows, say, has, freePort, waitFor, check } = procs;

export const die = (s) => {
  console.error(`\n${procs.red(s)}`);
  process.exit(1);
};

/** Runs a command in the repository, streaming output unless quiet; returns stdout. Throws on non-zero exit. */
export const run = (cmd, args, opts = {}) => procs.run(cmd, args, { cwd: ROOT, ...opts });

/**
 * Starts a long-running process that outlives this script, with its output in a log file. On
 * Windows it also opens its own console window (so it survives this script exiting); the window
 * records its own process id in name.pid next to the log, and this returns null. Elsewhere it
 * returns the process id.
 */
export const startDetached = (cmd, args, logFile, title = "RATION") => procs.startDetached({ cmd, args, log: logFile, title, cwd: ROOT });

/**
 * The address a phone on your Wi-Fi can reach. Skips virtual adapters (VirtualBox, VMware,
 * Hyper-V, WSL, Docker) and prefers home-network ranges. Override with RATION_LAN_IP.
 */
export const lanIp = () => {
  if (process.env.RATION_LAN_IP) return process.env.RATION_LAN_IP;
  const virtual = /virtualbox|vmware|vethernet|hyper-v|wsl|docker|vbox|tailscale|zerotier|loopback/i;
  const candidates = Object.entries(os.networkInterfaces())
    .filter(([name]) => !virtual.test(name))
    .flatMap(([name, list]) => (list ?? []).map((i) => ({ name, ...i })))
    .filter((i) => i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254") && !i.address.startsWith("192.168.56.") && !/^172\.(1[6-9]|2\d|3[01])\./.test(i.address));
  const score = (a) => (/^192\.168\./.test(a) ? 3 : /^10\./.test(a) ? 2 : 1) + (/wi-?fi|wlan|en0|wlp/i.test(a) ? 0 : 0);
  candidates.sort((a, b) => score(b.address) - score(a.address) || (/wi-?fi|wlan|wlp|en0/i.test(b.name) ? 1 : 0) - (/wi-?fi|wlan|wlp|en0/i.test(a.name) ? 1 : 0));
  return candidates[0]?.address ?? "127.0.0.1";
};

/** Upserts KEY=VALUE lines into an env file, keeping unrelated lines. */
export const writeEnv = (file, values) => {
  const full = path.join(ROOT, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const lines = fs.existsSync(full) ? fs.readFileSync(full, "utf8").split(/\r?\n/).filter((l, i, a) => !(i === a.length - 1 && l === "")) : [];
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => l.startsWith(`${k}=`));
    if (i === -1) lines.push(`${k}=${v}`);
    else lines[i] = `${k}=${v}`;
  }
  fs.writeFileSync(full, lines.join("\n") + "\n");
};

export const checkAll = async () => {
  const results = await Promise.all([
    check("Supabase API", "http://127.0.0.1:54321/rest/v1/", [200, 401]),
    check("Supabase Auth", "http://127.0.0.1:54321/auth/v1/health"),
    check("Supabase Studio", "http://127.0.0.1:54323/"),
    check("Mock gateway", "http://127.0.0.1:4010/health"),
    check("ntfy", "http://127.0.0.1:4020/v1/health"),
    // The first request after a (re)start compiles the function, which can take 10-20 s.
    check("Edge functions", "http://127.0.0.1:54321/functions/v1/place-order", [200, 401, 405], 30_000),
  ]);
  const bad = results.filter((r) => !r).length;
  if (bad === 0) console.log(procs.green("All services healthy."));
  else console.log(procs.red(`${bad} service(s) not reachable.`) + " If only edge functions fail, run: npm run functions:serve");
  return bad === 0;
};
