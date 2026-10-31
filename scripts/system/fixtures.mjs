// Shared pieces for the runner's tests (node --test scripts/system/). Not a test file itself.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { defineProfile } from "./profile.mjs";

const made = [];
process.on("exit", () => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/** A new empty folder for one test, with a space in its name (as on many Windows computers). Removed when the tests end. */
export const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ration system "));
  made.push(dir);
  return dir;
};

/** A valid profile in a temporary folder, changed by `extra`. */
export const fakeProfile = (extra = {}, root = tmpDir()) =>
  defineProfile({
    name: "unit",
    title: "RATION unit test",
    project: "ration-unit-test",
    root,
    dirs: { work: path.join(root, "data", ".workdir"), logs: path.join(root, "data", ".logs"), backups: path.join(root, "data", "backups"), apps: path.join(root, "data", "apps") },
    settings: path.join(root, "data", "unit.env"),
    example: path.join(root, "unit.example.env"),
    ports: { api: 57321, db: 57322, shadow: 57320, inspector: 8383, web: 3700, console: 3800 },
    backupPrefix: "ration-unit",
    cli: "node run.mjs",
    ...extra,
  });

/** Writes a file (making its folders) and returns its path. */
export const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};

/** Runs fn with console.log and process.stdout.write muted (the runner's messages), returning what fn returns. */
export const quietly = async (fn) => {
  const log = console.log;
  const out = process.stdout.write;
  console.log = () => {};
  process.stdout.write = () => true;
  try {
    return await fn();
  } finally {
    console.log = log;
    process.stdout.write = out;
  }
};

// A console extension part as a real one answers the runner (extension.mjs): console-env prints its
// configured answer for the system asked about (copying its console folder into the code folder for
// "inline", as the real part does), and service start|stop|status and backup exit as configured. Every call
// is recorded in calls.jsonl beside it: its arguments, folder and the RATION_* settings it got, and
// in FAKE_LOG (when set) as one line, so a test can see the order of everything.
const FAKE_PART = String.raw`
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args[args.indexOf(name) + 1];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("RATION_")));
fs.appendFileSync(path.join(here, "calls.jsonl"), JSON.stringify({ args, cwd: process.cwd(), env }) + "\n");
const name = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] ?? "").startsWith("--")).join(" ");
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, "part " + name + "\n");
const config = JSON.parse(fs.readFileSync(path.join(here, "config.json"), "utf8"));
if (args[0] === "console-env") {
  console.error("asked about " + flag("--system"));
  if (config.failConsoleEnv) process.exit(3);
  const answer = config.answers[flag("--system")] ?? config.answers.default;
  if (answer.mode === "inline") {
    const to = path.join(flag("--code-root"), ...answer.folder.split("/"));
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(path.join(here, "console"), to, { recursive: true });
  }
  console.log(JSON.stringify(answer));
  process.exit(0);
}
if (args[0] === "service") {
  console.error("service " + args[1] + " for " + flag("--system"));
  if (args[1] === "status") console.log("the service runs (" + flag("--system") + ")");
  process.exit((config.failService ?? []).includes(args[1]) ? 4 : 0);
}
if (args[0] === "backup") {
  console.error("backup for " + flag("--system"));
  process.exit(config.failBackup ? 5 : 0);
}
process.exit(1);
`;

/**
 * A console extension part in `main` (its folder `dir`, with a space by default), registered in
 * systems.local.json. `answers` maps a system's name (or "default") to its console-env answer.
 * Returns { part (absolute folder), calls(), configure(changes) }.
 */
export const fakeExtensionPart = ({ main = tmpDir(), dir = "panel ext", name = "panel", answers = {}, failConsoleEnv = false, failService = [], failBackup = false, register = true } = {}) => {
  const part = path.join(main, dir);
  write(path.join(part, "run.mjs"), FAKE_PART);
  write(path.join(part, "console", "src", "index.tsx"), "export default {};\n");
  let config = { answers, failConsoleEnv, failService, failBackup };
  const save = () => fs.writeFileSync(path.join(part, "config.json"), JSON.stringify(config));
  save();
  if (register) write(path.join(main, "systems.local.json"), JSON.stringify({ parts: { [name]: { kind: "console-extension", dir, run: "run.mjs", log: "data/logs/run.log" } } }));
  return {
    main,
    part,
    calls: () => (fs.existsSync(path.join(part, "calls.jsonl")) ? fs.readFileSync(path.join(part, "calls.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []),
    configure: (changes) => {
      config = { ...config, ...changes };
      save();
    },
  };
};

/**
 * Fake commands first on PATH (shell scripts: not on Windows), each given as its script body. Every
 * call is appended to FAKE_LOG as "<tool> <arguments>". Returns { dir, log, lines(), restore() }.
 */
export const fakeTools = (tools) => {
  const dir = tmpDir();
  const log = path.join(dir, "calls.log");
  fs.writeFileSync(log, "");
  for (const [tool, body] of Object.entries(tools)) {
    fs.writeFileSync(path.join(dir, tool), `#!/bin/sh\necho "${tool} $*" >> "$FAKE_LOG"\n${body}\n`);
    fs.chmodSync(path.join(dir, tool), 0o755);
  }
  const before = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG };
  process.env.PATH = `${dir}${path.delimiter}${before.PATH}`;
  process.env.FAKE_LOG = log;
  return {
    dir,
    log,
    lines: () => fs.readFileSync(log, "utf8").split("\n").filter(Boolean),
    restore: () => {
      process.env.PATH = before.PATH;
      if (before.FAKE_LOG === undefined) delete process.env.FAKE_LOG;
      else process.env.FAKE_LOG = before.FAKE_LOG;
    },
  };
};

/**
 * How a Windows program splits its command line into arguments (the rules of the C runtime and
 * CommandLineToArgvW): spaces and tabs separate, double quotes group, backslashes are plain unless
 * they come before a double quote.
 */
export const parseWindowsArgs = (line) => {
  const out = [];
  let cur = "";
  let quoted = false;
  let any = false;
  for (let i = 0; i < line.length; ) {
    const c = line[i];
    if (c === "\\") {
      let n = 0;
      while (line[i] === "\\") {
        n++;
        i++;
      }
      if (line[i] === '"') {
        cur += "\\".repeat(Math.floor(n / 2));
        if (n % 2) {
          cur += '"';
          i++;
        }
      } else cur += "\\".repeat(n);
      any = true;
      continue;
    }
    if (c === '"') {
      quoted = !quoted;
      any = true;
      i++;
      continue;
    }
    if (!quoted && (c === " " || c === "\t")) {
      if (any) out.push(cur);
      cur = "";
      any = false;
      i++;
      continue;
    }
    cur += c;
    any = true;
    i++;
  }
  if (any) out.push(cur);
  return out;
};

/** The characters cmd.exe acts on when they are outside double quotes, found in a command line. */
export const cmdSpecialsOutsideQuotes = (line) => {
  let quoted = false;
  const found = [];
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && "&|<>^()".includes(c)) found.push(c);
  }
  return found;
};
