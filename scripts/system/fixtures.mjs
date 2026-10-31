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
