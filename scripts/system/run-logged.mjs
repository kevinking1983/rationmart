// Runs a command in its console window and also appends its output to a log file, so errors can
// be read after the window scrolls or closes. Used by startDetached (procs.mjs) on Windows. Next
// to the log (name.log -> name.pid) it records the window's process, so a later stop can close it
// reliably. The command line is written into the log, so it never carries secrets (they come in
// through the environment).
//   node scripts/system/run-logged.mjs <log file> <command> [args...]
import { spawn } from "node:child_process";
import fs from "node:fs";

import { commandLine, isWindows } from "./procs.mjs";

const [logFile, cmd, ...args] = process.argv.slice(2);
fs.writeFileSync(logFile.replace(/\.log$/, "") + ".pid", String(process.ppid));
const log = fs.createWriteStream(logFile, { flags: "a" });
log.write(`\n--- ${new Date().toISOString()} ${[cmd, ...args].join(" ")}\n`);
// Windows: through cmd.exe (finds npx.cmd), every argument quoted (folders with spaces).
const stdio = ["inherit", "pipe", "pipe"];
const child = isWindows ? spawn(commandLine(cmd, args), { stdio, shell: true }) : spawn(cmd, args, { stdio });
for (const stream of [child.stdout, child.stderr])
  stream.on("data", (chunk) => {
    process.stdout.write(chunk);
    log.write(chunk);
  });
child.on("error", (err) => log.write(`could not start ${cmd}: ${err.message}\n`));
child.on("exit", (code) => {
  const msg = `\n[stopped, exit code ${code}]\n`;
  process.stdout.write(msg);
  log.end(msg);
});
