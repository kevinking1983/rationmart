// The launch event's code (migration 0051), shared by every system: as the database owner on this
// computer, like owner <phone>.
//
//   event-code <CODE> [--seats N] [--from <time>] [--until <time>]   make <CODE> the event code (in
//                     place of the one before): 100 seats unless --seats, any time unless --from/--until
//   event-code status   seats used and left, the time window, and whether customers can order
//   event-code close    nobody else signs up with the code
//
// Only a salted hash of the code reaches the database (worked out here, never in SQL that could be
// logged), and the code is never printed back. A time is this computer's local time
// ("2026-11-15 10:00", "2026-11-15T10:00" or a date alone for its midnight) or a time with its zone.
import crypto from "node:crypto";

import { fail } from "./procs.mjs";
import { dbRunning, psql, sqlText } from "./stack.mjs";

export const DEFAULT_SEATS = 100;

/** The code as people may type it: capitals, no spaces (the database's sign-up check does the same). */
export const normaliseEventCode = (raw) => String(raw ?? "").replace(/\s/g, "").toUpperCase();

/** What the database keeps: sha256 (hex) of the salt followed by the normalised code. */
export const eventCodeHash = (code, salt) => crypto.createHash("sha256").update(salt + normaliseEventCode(code), "utf8").digest("hex");

/** A time from the command line, or null when it is not one. */
export const parseWhen = (text) => {
  const s = String(text ?? "").trim();
  const local = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(s);
  if (local) {
    const [, y, mo, d, h = "0", mi = "0"] = local;
    const t = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
    // 2026-02-30 rolls over into March: not a real date.
    return t.getFullYear() === Number(y) && t.getMonth() === Number(mo) - 1 && t.getDate() === Number(d) && t.getHours() === Number(h) && t.getMinutes() === Number(mi) ? t : null;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const t = new Date(s);
    return Number.isNaN(t.getTime()) ? null : t;
  }
  return null;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "15 Nov 2026, 10:00" in this computer's local time. */
export const showWhen = (t) => `${t.getDate()} ${MONTHS[t.getMonth()]} ${t.getFullYear()}, ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;

/**
 * event-code <CODE> [--seats N] [--from <time>] [--until <time>]: the code and its settings, or a
 * failure in plain words (that never repeats the code).
 */
export const parseEventFlags = (flags, cli = "") => {
  const use = `Use: ${cli} event-code <CODE> [--seats N] [--from <time>] [--until <time>], ${cli} event-code status, or ${cli} event-code close.`;
  const out = { code: null, seats: DEFAULT_SEATS, from: null, until: null };
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i];
    if (f === "--seats" || f === "--from" || f === "--until") {
      const value = flags[++i];
      if (value === undefined || value.startsWith("--")) fail(`${f} needs a value.\n${use}`);
      if (f === "--seats") {
        if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 100000) fail(`--seats must be a whole number from 1 to 100000.\n${use}`);
        out.seats = Number(value);
      } else {
        const t = parseWhen(value);
        if (!t) fail(`${f} "${value}" is not a time. Write it as 2026-11-15 10:00 (this computer's time), in quotes when it has a space.`);
        out[f === "--from" ? "from" : "until"] = t;
      }
    } else if (f.startsWith("--")) {
      fail(`Unknown option ${f}.\n${use}`);
    } else if (out.code === null) {
      out.code = f;
    } else {
      fail(`The event code is one word (letters, digits and dashes).\n${use}`);
    }
  }
  if (out.code === null) fail(use);
  if (!/^[A-Z0-9-]{6,40}$/.test(normaliseEventCode(out.code)))
    fail("The event code must have 6 to 40 letters, digits or dashes (capitals and small letters count the same).");
  if (out.from && out.until && out.until <= out.from) fail("--until must be after --from.");
  return out;
};

/** The SQL that makes a code the active one (in place of the one before), with a new salt. Never holds the code. */
export const setEventCodeSql = ({ code, seats, from, until }, salt = crypto.randomBytes(16).toString("hex")) => `begin;
update public.event_codes set active = false, closed_at = now() where active;
insert into public.event_codes (code_salt, code_hash, seats, starts_at, ends_at)
values (${sqlText(salt)}, ${sqlText(eventCodeHash(code, salt))}, ${Number(seats)}, ${from ? `${sqlText(from.toISOString())}::timestamptz` : "null"}, ${until ? `${sqlText(until.toISOString())}::timestamptz` : "null"});
commit;`;

export const STATUS_SQL = `select json_build_object(
  'code', (select json_build_object('seats', seats, 'used', seats_used, 'from', starts_at, 'until', ends_at, 'set', created_at) from public.event_codes where active),
  'last', (select json_build_object('used', seats_used, 'closed', closed_at) from public.event_codes where not active order by closed_at desc nulls last limit 1),
  'ordering', (select customer_ordering_open from public.ordering_settings where id));`;

/** What event-code status prints, from STATUS_SQL's answer. */
export const statusText = (st, now = new Date()) => {
  const lines = [];
  const c = st.code;
  if (!c) {
    lines.push(`Event code: none active${st.last ? ` (the last one was closed${st.last.closed ? ` on ${showWhen(new Date(st.last.closed))}` : ""}; ${st.last.used} signed up with it)` : ""}.`);
  } else {
    const from = c.from ? new Date(c.from) : null;
    const until = c.until ? new Date(c.until) : null;
    const left = Math.max(0, c.seats - c.used);
    const state = from && now < from ? "not open yet" : until && now >= until ? "ended" : left === 0 ? "full" : "open";
    lines.push(`Event code: active since ${showWhen(new Date(c.set))}; sign-up is ${state}.`);
    lines.push(`  Seats: ${c.used} used, ${left} left (of ${c.seats})`);
    lines.push(`  Time: ${from ? `from ${showWhen(from)}` : "from now"} ${until ? `until ${showWhen(until)}` : "with no end"}`);
  }
  lines.push(
    st.ordering === false
      ? "Customer ordering: closed. Every store shows offline and nobody but the owner can order (Console 1 > Settings to open it)."
      : "Customer ordering: open (Console 1 > Settings to close it).",
  );
  return lines.join("\n");
};

/** event-code <CODE> [...] | status | close. */
export const eventCodeCommand = (sys, flags = []) => {
  const { profile } = sys;
  if (!dbRunning(profile)) fail(`${profile.title} is not running. Start it first: ${profile.cli} start`);
  if (psql(profile, "select to_regclass('public.event_codes') is not null;", { rows: true }).trim() !== "t") {
    console.log("The event code is available after the next update.");
    return;
  }
  const [first, ...rest] = flags;
  if (first === "status" && !rest.length) {
    console.log(statusText(JSON.parse(psql(profile, STATUS_SQL, { rows: true }).trim())));
    return;
  }
  if (first === "close" && !rest.length) {
    const used = psql(profile, "update public.event_codes set active = false, closed_at = now() where active returning seats_used;", { rows: true }).trim();
    console.log(used ? `Closed the event code: nobody else can sign up with it (${used} did).` : "No event code is active.");
    return;
  }
  const ask = parseEventFlags(flags, profile.cli);
  // The SQL holds the hash: a failure does not show it.
  psql(profile, setEventCodeSql(ask), { secret: true });
  console.log(
    `Set the event code (${ask.seats} seats${ask.from ? `, from ${showWhen(ask.from)}` : ""}${ask.until ? `, until ${showWhen(ask.until)}` : ""}). ` +
      `Guests use it on the sign-in screen ("Have an event code?"). Check it with: ${profile.cli} event-code status`,
  );
};
