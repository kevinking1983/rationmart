// RATION systems on this computer: production (this folder, scripts/prod.mjs) and the plug-in
// parts registered in systems.local.json (npm run switch lists them). Until market launch the PC
// runs one system at a time: a switch saves the running system's data (backup), stops it, starts
// the other one and remembers which is active (.active-system). The Windows scheduled tasks
// (infra/production/server-run.ps1) start, watch and back up only what should be running; a part's
// output then goes to the part's own log.
//
//   npm run switch -- <production|name>      save and stop the running system, start this one
//   npm run switch -- <name> --keep          production stays on, from now on, beside whichever system
//                                            is active (from market launch: npm run switch -- production --keep)
//   npm run switch -- <name> --no-keep       back to one system at a time (stops production if it is not the one chosen)
//   npm run switch                           show the active system and the attached parts
//   node scripts/systems.mjs active          which system is active (and whether production stays on)
//   node scripts/systems.mjs list            production and the attached parts
//   node scripts/systems.mjs start|watch|backup   that command on every system that should be running
//                                            (production via scripts/prod.mjs, a part via node <dir>/<run>);
//                                            start and watch also keep the preview's gate and tunnel
//                                            running while the preview is on (npm run prod -- preview)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fail, main } from "./system/procs.mjs";
import { activeText, forRunning, listText, switchSystems, systemRunner } from "./system/systems.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * While the preview is on (npm run prod -- preview), its gate and tunnel kept running: the lines to
 * log. Production's modules load only when the preview was ever switched (its mode file exists).
 */
const keepPreview = async (command) => {
  if (!fs.existsSync(path.join(ROOT, "infra", "production", ".workdir", "preview.json"))) return [];
  const [{ production }, P] = await Promise.all([import("./prod.mjs"), import("./system/preview.mjs")]);
  return P.keepPreview(P.previewDeps(production, ROOT), { command });
};
const USAGE = `Use: npm run switch -- <production|name> [--keep|--no-keep]
     node scripts/systems.mjs active | list | start | watch | backup`;

await main(async () => {
  const [command, ...rest] = process.argv.slice(2);
  const flags = rest.filter((a) => a.startsWith("--"));
  const args = rest.filter((a) => !a.startsWith("--"));
  switch (command) {
    case "switch": {
      const target = args[0];
      // "npm run switch" alone (or "npm run switch -- list") shows where things stand.
      if (!target || target === "list" || target === "active") {
        console.log(`${activeText(ROOT)}\n\n${listText(ROOT)}${target ? "" : `\n\n${USAGE}`}`);
        return;
      }
      const unknown = flags.filter((f) => !["--keep", "--no-keep"].includes(f));
      if (unknown.length) fail(`Unknown option ${unknown.join(" ")}.\n${USAGE}`);
      switchSystems({ root: ROOT, target, keep: flags.includes("--keep"), noKeep: flags.includes("--no-keep"), exec: systemRunner(ROOT) });
      return;
    }
    case "active":
      console.log(activeText(ROOT));
      return;
    case "list":
      console.log(`${listText(ROOT)}\n\n${activeText(ROOT)}`);
      return;
    case "start":
    case "watch":
    case "backup": {
      // rationmart.in first: while the preview is on, its gate answers ("Opening soon") even before a system is up.
      if (command !== "backup") for (const line of await keepPreview(command)) console.log(line);
      const failed = forRunning({ root: ROOT, command, exec: systemRunner(ROOT) });
      if (failed) fail(`${command} failed for ${failed} system(s) (see above).`);
      return;
    }
    default:
      fail(command ? `Unknown command "${command}".\n${USAGE}` : USAGE);
  }
});
