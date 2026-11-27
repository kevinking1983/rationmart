// Run by SSH on the cloud server, never by hand: the only thing the owner's PC's backup key may do
// (a forced command in ~/.ssh/authorized_keys, set up by infra/production/linux/server-setup.sh
// --pc-key). The request is in SSH_ORIGINAL_COMMAND: list, get, or done (scripts/system/backupserve.mjs).
import { production } from "./prod.mjs";
import { serveRequest } from "./system/backupserve.mjs";

try {
  process.exitCode = await serveRequest(production, process.env.SSH_ORIGINAL_COMMAND ?? process.argv.slice(2).join(" "));
} catch (e) {
  process.stderr.write(`The backup copy stopped on the server: ${e instanceof Error ? e.message.split("\n")[0] : e}\n`);
  process.exitCode = 1;
}
