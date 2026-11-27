// AI through the owner's laptop (production on the cloud server, 0115). The server's AI service
// reaches the laptop's Ollama over Tailscale (OLLAMA_URL in production.env, e.g.
// http://100.101.102.103:11434). A fixed rule, not AI: every few minutes (a timer on the server,
// infra/production/linux) this asks the laptop whether it answers and records it in the database
// (core.server_local_ai). While it does not answer (two failed checks in a row), the customers' AI
// buttons of the features listed in Console > Settings > Cloud server are hidden; at the first answer
// they show again. Only changes are written to .logs/ai-check.log, so the log stays short.
//
//   npm run prod -- ai-check            one check (what the timer runs)
import fs from "node:fs";
import path from "node:path";

import { features } from "./profile.mjs";
import { dbRunning, psql, sqlText } from "./stack.mjs";

/** The providers set up on the server that are not the laptop (a card that routes to one still works). */
export const otherProviders = (settings) => [settings.GEMINI_API_KEY && "gemini", settings.ANTHROPIC_API_KEY && "anthropic"].filter(Boolean);

/**
 * Whether Ollama at `url` answers: its list of models (/api/tags) within `timeoutMs`. Returns
 * { up, why } with a plain reason when it does not.
 */
export const probeOllama = async (url, { fetchFn = fetch, timeoutMs = 8000 } = {}) => {
  if (!url) return { up: false, why: "no local model is set up (OLLAMA_URL or LOCAL_AI in production.env)" };
  // The edge functions reach this computer as host.docker.internal; the runner runs on it.
  const base = String(url).replace(/\/+$/, "").replace("//host.docker.internal", "//127.0.0.1");
  try {
    const res = await fetchFn(`${base}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.status !== 200) return { up: false, why: `${base} answered ${res.status}` };
    const body = await res.json().catch(() => null);
    if (!Array.isArray(body?.models)) return { up: false, why: `${base} did not answer like Ollama` };
    return { up: true, why: null, models: body.models.length };
  } catch (e) {
    const name = e?.name === "TimeoutError" || e?.name === "AbortError" ? `no answer within ${Math.round(timeoutMs / 1000)} seconds` : "unreachable";
    return { up: false, why: `${base} ${name} (is the laptop on, with Tailscale and Ollama running?)` };
  }
};

/** The SQL that records one check; its output is t or f (whether the laptop now counts as answering). */
export const recordSql = (up, others) => `select core.server_local_ai(${up ? "true" : "false"}, array[${others.map(sqlText).join(", ")}]::text[]);`;

/** True when the database has the laptop rule (0115); older databases have nothing to record. */
const hasRule = (profile, psqlFn) => psqlFn(profile, "select to_regprocedure('core.server_local_ai(boolean, text[])') is not null;", { rows: true }).trim() === "t";

/**
 * One check, as the timer runs it. Returns { up (answering now), counted (as recorded, after the
 * two-in-a-row rule), changed, why } or { skipped } when the system is not running.
 */
export const aiCheck = async (sys, { fetchFn = fetch, psqlFn = psql, running = () => dbRunning(sys.profile), now = new Date() } = {}) => {
  const { profile, settings } = sys;
  const log = (line) => {
    fs.mkdirSync(profile.dirs.logs, { recursive: true });
    fs.appendFileSync(path.join(profile.dirs.logs, "ai-check.log"), `${now.toISOString()} ${line}\n`);
  };
  if (!running()) return { skipped: `${profile.title} is not running` };
  if (!hasRule(profile, psqlFn)) return { skipped: "this database has no laptop rule yet (it comes with an update)" };
  const before = psqlFn(profile, "select local_ai_up from public.server_status where id;", { rows: true }).trim() === "t";
  const probe = await probeOllama(features(settings).ollamaUrl, { fetchFn });
  const counted = psqlFn(profile, recordSql(probe.up, otherProviders(settings)), { rows: true }).trim() === "t";
  const changed = counted !== before;
  if (changed) log(counted ? "the laptop's AI answers again: the customers' AI buttons show" : `the laptop's AI does not answer (${probe.why}): the customers' AI buttons are hidden`);
  else if (!probe.up && counted) log(`one check without an answer (${probe.why}); hidden after a second one`);
  return { up: probe.up, counted, changed, why: probe.why };
};

/** npm run prod -- ai-check */
export const aiCheckCommand = async (sys, deps) => {
  const r = await aiCheck(sys, deps);
  if (r.skipped) return console.log(`Not checked: ${r.skipped}.`);
  console.log(
    r.up
      ? "The laptop's AI answers: the customers' AI buttons show."
      : r.counted
        ? `The laptop's AI did not answer (${r.why}). One more check without an answer hides the customers' AI buttons.`
        : `The laptop's AI does not answer (${r.why}): the customers' AI buttons are hidden until it does.`,
  );
};
