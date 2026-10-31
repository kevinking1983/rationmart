import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";

import { DEFAULT_SEATS, STATUS_SQL, eventCodeCommand, eventCodeHash, normaliseEventCode, parseEventFlags, parseWhen, setEventCodeSql, showWhen, statusText } from "./event.mjs";
import { fakeProfile, fakeTools } from "./fixtures.mjs";
import { Failure, isWindows } from "./procs.mjs";

const noShell = isWindows && "the fake commands are shell scripts";

test("the event code is kept as the database checks it: a salted sha256 of the code in capitals without spaces", () => {
  assert.equal(normaliseEventCode(" launch 2026\t"), "LAUNCH2026");
  const want = crypto.createHash("sha256").update("salt1LAUNCH2026").digest("hex");
  assert.equal(eventCodeHash("Launch 2026", "salt1"), want);
  assert.notEqual(eventCodeHash("LAUNCH2026", "salt2"), want, "another salt, another hash");
});

test("event-code <CODE>: seats, a time window, and plain-words failures that never repeat the code", () => {
  assert.deepEqual(parseEventFlags(["Launch-2026"]), { code: "Launch-2026", seats: DEFAULT_SEATS, from: null, until: null });
  const ask = parseEventFlags(["LAUNCH2026", "--seats", "120", "--from", "2026-11-15 10:00", "--until", "2026-11-15T18:30"]);
  assert.equal(ask.seats, 120);
  assert.equal(ask.from.getTime(), new Date(2026, 10, 15, 10, 0).getTime(), "this computer's local time");
  assert.equal(ask.until.getTime(), new Date(2026, 10, 15, 18, 30).getTime());
  assert.equal(parseWhen("2026-11-15").getTime(), new Date(2026, 10, 15).getTime());
  assert.equal(parseWhen("2026-11-15T04:30:00Z").toISOString(), "2026-11-15T04:30:00.000Z");
  assert.equal(parseWhen("2026-11-15T10:00+05:30").toISOString(), "2026-11-15T04:30:00.000Z");
  for (const bad of ["tomorrow", "2026-02-30", "2026-11-15 25:00", "15/11/2026"]) assert.equal(parseWhen(bad), null, bad);
  assert.equal(showWhen(new Date(2026, 10, 5, 9, 7)), "5 Nov 2026, 09:07");

  const fails = (flags, re) =>
    assert.throws(() => parseEventFlags(flags, "npm run prod --"), (e) => {
      assert.ok(e instanceof Failure);
      assert.match(e.message, re);
      assert.doesNotMatch(e.message, /SECRET9/, "the code is never repeated");
      return true;
    });
  fails([], /^Use: npm run prod -- event-code <CODE>/);
  fails(["SECRET9", "--seats", "0"], /--seats must be a whole number/);
  fails(["SECRET9", "--seats"], /--seats needs a value/);
  fails(["SECRET9", "--from", "soon"], /--from "soon" is not a time/);
  fails(["SECRET9", "--from", "2026-11-15 18:00", "--until", "2026-11-15 10:00"], /--until must be after --from/);
  fails(["SECRET9", "--colour", "red"], /Unknown option --colour/);
  fails(["SECRET9", "MORE"], /one word/);
  fails(["ab_c!"], /6 to 40 letters, digits or dashes/);
  fails(["ABC12"], /6 to 40/);
});

test("the SQL that sets a code holds its hash and never the code, and replaces the code before in one go", () => {
  const ask = parseEventFlags(["Launch2026", "--seats", "80", "--until", "2026-11-15T12:30:00Z"]);
  const sql = setEventCodeSql(ask, "abcd");
  assert.doesNotMatch(sql, /launch2026/i);
  assert.ok(sql.includes(`'abcd', '${eventCodeHash("LAUNCH2026", "abcd")}', 80, null, '2026-11-15T12:30:00.000Z'::timestamptz`), sql);
  assert.match(sql, /^begin;\nupdate public\.event_codes set active = false, closed_at = now\(\) where active;\ninsert into public\.event_codes/);
  assert.match(sql, /commit;$/);
  // A new salt every time.
  assert.notEqual(setEventCodeSql(ask), setEventCodeSql(ask));
});

test("event-code status: seats, the window and the ordering switch in plain words", () => {
  const now = new Date(2026, 10, 15, 12, 0);
  const set = new Date(2026, 10, 1, 9, 0).toISOString();
  const text = statusText({ code: { seats: 100, used: 37, from: new Date(2026, 10, 15, 10, 0).toISOString(), until: null, set }, ordering: false }, now);
  assert.equal(
    text,
    "Event code: active since 1 Nov 2026, 09:00; sign-up is open.\n  Seats: 37 used, 63 left (of 100)\n  Time: from 15 Nov 2026, 10:00 with no end\n" +
      "Customer ordering: closed. Every store shows offline and nobody but the owner can order (Console 1 > Settings to open it).",
  );
  assert.match(statusText({ code: { seats: 2, used: 2, from: null, until: null, set }, ordering: true }, now), /sign-up is full\.\n  Seats: 2 used, 0 left \(of 2\)\n  Time: from now with no end\nCustomer ordering: open/);
  assert.match(statusText({ code: { seats: 9, used: 0, from: new Date(2026, 10, 16).toISOString(), until: null, set }, ordering: true }, now), /sign-up is not open yet/);
  assert.match(statusText({ code: { seats: 9, used: 0, from: null, until: new Date(2026, 10, 15, 11, 0).toISOString(), set }, ordering: true }, now), /sign-up is ended/);
  assert.match(statusText({ code: null, last: { used: 64, closed: new Date(2026, 10, 15, 18, 0).toISOString() }, ordering: true }, now), /^Event code: none active \(the last one was closed on 15 Nov 2026, 18:00; 64 signed up with it\)\./);
  assert.match(statusText({ code: null, last: null, ordering: true }, now), /^Event code: none active\.\n/);
  assert.match(STATUS_SQL, /from public\.event_codes where active/);
});

test("event-code runs as the database owner, with the SQL on stdin: the code never on a command line or in SQL", { skip: noShell }, () => {
  const docker = String.raw`case "$1" in
  inspect) if [ -n "$FAKE_DB_RUNNING" ]; then echo "$FAKE_DB_RUNNING"; else echo true; fi ;;
  exec) sql=$(cat); echo "sql: $sql" >> "$FAKE_LOG"
        case "$sql" in
          *to_regclass*) if [ -n "$FAKE_READY" ]; then echo "$FAKE_READY"; else echo t; fi ;;
          *"returning seats_used"*) echo "$FAKE_CLOSED" ;;
          *json_build_object*) echo '{"code" : null, "last" : null, "ordering" : false}' ;;
        esac ;;
esac`;
  const tools = fakeTools({ docker });
  const sys = { profile: fakeProfile() };
  const said = [];
  const log = console.log;
  console.log = (l) => said.push(l);
  try {
    eventCodeCommand(sys, ["Launch2026", "--seats", "50"]);
    assert.match(said[0], /^Set the event code \(50 seats\)\. Guests use it on the sign-in screen/);
    const all = tools.lines().join("\n");
    assert.doesNotMatch(all, /launch2026/i, "the code is not in the SQL or on a command line");
    assert.doesNotMatch(said.join("\n"), /launch2026/i, "nor printed");
    assert.match(all, /insert into public\.event_codes \(code_salt, code_hash, seats, starts_at, ends_at\)/);
    for (const l of tools.lines().filter((x) => x.startsWith("docker exec"))) assert.doesNotMatch(l, /select|insert|update/, "SQL never on the command line");

    said.length = 0;
    eventCodeCommand(sys, ["status"]);
    assert.match(said[0], /^Event code: none active\.\nCustomer ordering: closed/);
    process.env.FAKE_CLOSED = "64";
    said.length = 0;
    eventCodeCommand(sys, ["close"]);
    assert.deepEqual(said, ["Closed the event code: nobody else can sign up with it (64 did)."]);
    process.env.FAKE_CLOSED = "";
    said.length = 0;
    eventCodeCommand(sys, ["close"]);
    assert.deepEqual(said, ["No event code is active."]);

    process.env.FAKE_READY = "f";
    said.length = 0;
    eventCodeCommand(sys, ["status"]);
    assert.deepEqual(said, ["The event code is available after the next update."]);
    process.env.FAKE_DB_RUNNING = "false";
    assert.throws(() => eventCodeCommand(sys, ["status"]), (e) => e instanceof Failure && e.message === "RATION unit test is not running. Start it first: node run.mjs start");
  } finally {
    console.log = log;
    for (const k of ["FAKE_DB_RUNNING", "FAKE_READY", "FAKE_CLOSED"]) delete process.env[k];
    tools.restore();
  }
});
