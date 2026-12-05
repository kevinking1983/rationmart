import { assert, assertEquals } from "jsr:@std/assert@1.0.14";

import AGMARKNET from "../ai-assist/samples/agmarknet.json" with { type: "json" };
import DCA_HTML from "../ai-assist/samples/dca-retail.html" with { type: "text" };
import { MARKET_SOURCES } from "../ai-assist/market_prices.ts";
import { type B2bPricesDeps, handleB2bPrices } from "./run.ts";

// Practice sources only: the saved sample responses (the hosts cannot be reached from CI) and a made-up key.
const KEY = "practice-key-not-real";
const HYD = { code: "hyderabad", name: "Hyderabad", state: "Telangana", dca_centre: "Hyderabad", mandi_district: "Hyderabad" };
const COMMODITIES = [
  { key: "tur_dal", label: "Tur / arhar dal", per: "kg", dca_names: ["Tur/Arhar Dal"], mandi_names: ["Arhar Dal(Tur Dal)"], words: ["toor", "tur"], exclude_words: [] },
  { key: "onion", label: "Onion", per: "kg", dca_names: ["Onion"], mandi_names: ["Onion"], words: ["onion"], exclude_words: ["spring"] },
  { key: "tomato", label: "Tomato", per: "kg", dca_names: ["Tomato"], mandi_names: ["Tomato"], words: ["tomato"], exclude_words: ["ketchup"] },
];

type Call = { fn: string; args: Record<string, unknown> };
const setup = (o: { areas?: unknown[]; apiKey?: string | null; dcaDown?: boolean; runIds?: number[] } = {}) => {
  const calls: Call[] = [];
  const fetched: string[] = [];
  const ids = [...(o.runIds ?? [])];
  const deps: B2bPricesDeps = {
    serviceKey: "svc",
    apiKey: o.apiKey === undefined ? KEY : o.apiKey,
    fetcher: (url) => {
      fetched.push(String(url));
      if (String(url).startsWith(MARKET_SOURCES.dca.url)) {
        return o.dcaDown ? Promise.reject(new Error("connection refused")) : Promise.resolve(new Response(DCA_HTML as unknown as string));
      }
      return Promise.resolve(Response.json(AGMARKNET));
    },
    rpc: <T>(fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === "b2b_auto_prices_context") return Promise.resolve({ enabled: true, areas: o.areas ?? [HYD], commodities: COMMODITIES } as T);
      return Promise.resolve({ id: ids.shift() ?? args.p_run_id, finished_at: "now" } as T);
    },
  };
  return { deps, calls, fetched };
};
const post = (auth?: string, body: unknown = { run_id: 12 }) =>
  new Request("http://x/b2b-prices", { method: "POST", headers: auth ? { Authorization: auth } : {}, body: JSON.stringify(body) });

Deno.test("only the database's service key starts a run; GET refused, OPTIONS answered", async () => {
  const { deps, calls } = setup();
  assertEquals((await handleB2bPrices(post("Bearer other"), deps)).status, 401);
  assertEquals((await handleB2bPrices(post(), deps)).status, 401);
  assertEquals((await handleB2bPrices(post("Bearer undefined"), { ...deps, serviceKey: undefined })).status, 401);
  assertEquals((await handleB2bPrices(new Request("http://x/b2b-prices"), deps)).status, 405);
  assertEquals((await handleB2bPrices(new Request("http://x/b2b-prices", { method: "OPTIONS" }), deps)).status, 200);
  assertEquals(calls.length, 0, "a refused call reads nothing");
});

Deno.test("one run: both sources read for the area, the rates handed to the database with the run, the key never passed on", async () => {
  const { deps, calls, fetched } = setup();
  const res = await handleB2bPrices(post("Bearer svc"), deps);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).run_id, 12);
  assertEquals(calls.map((c) => c.fn), ["b2b_auto_prices_context", "b2b_auto_prices_ingest"]);
  const ingest = calls[1].args;
  assertEquals([ingest.p_run_id, ingest.p_area, ingest.p_key_present], [12, "hyderabad", true]);
  const quotes = ingest.p_quotes as { source: string; commodity: string; price: number; date: string }[];
  assert(quotes.some((q) => q.source === "dca" && q.commodity === "tur_dal" && q.price === 15500), "the DCA retail price in paise a kg");
  assert(quotes.some((q) => q.source === "agmarknet" && q.commodity === "onion" && q.date === "2026-11-15"), "the mandi prices");
  assertEquals(fetched.length, 2);
  assert(fetched.some((u) => u.includes(`api-key=${KEY}`)), "the key goes only to data.gov.in");
  assert(!JSON.stringify(ingest).includes(KEY), "never to the database");
  assert((ingest.p_sources as { url: string }[]).every((s) => !s.url.includes("api-key")));
});

Deno.test("no data.gov.in key: only the DCA report is read, and the database is told the key is missing", async () => {
  const { deps, calls, fetched } = setup({ apiKey: null });
  await handleB2bPrices(post("Bearer svc"), deps);
  assertEquals(fetched, [MARKET_SOURCES.dca.url]);
  const ingest = calls[1].args;
  assertEquals(ingest.p_key_present, false);
  const ag = (ingest.p_sources as { name: string; ok: boolean; error: string }[]).find((s) => s.name === MARKET_SOURCES.agmarknet.name)!;
  assertEquals(ag.ok, false);
  assert(/No data.gov.in key/.test(ag.error));
});

Deno.test("a source that cannot be reached: the run still hands over the other's rates and says what went wrong", async () => {
  const { deps, calls } = setup({ dcaDown: true });
  const res = await handleB2bPrices(post("Bearer svc"), deps);
  assertEquals(res.status, 200);
  const ingest = calls[1].args;
  const dca = (ingest.p_sources as { name: string; ok: boolean; error: string }[]).find((s) => s.name === MARKET_SOURCES.dca.name)!;
  assertEquals([dca.ok, dca.error], [false, "connection refused"]);
  assert((ingest.p_quotes as { source: string }[]).every((q) => q.source === "agmarknet"));
});

Deno.test("no wholesale shop has an automatic item: the run is only recorded; several areas share the run the first one made", async () => {
  const none = setup({ areas: [] });
  await handleB2bPrices(post("Bearer svc", {}), none.deps);
  assertEquals(none.calls[1].args.p_area, null);
  assertEquals(none.fetched.length, 0, "nothing read");
  const two = setup({ areas: [HYD, { ...HYD, code: "vizag", dca_centre: "Vijayawada" }], runIds: [7, 7] });
  const res = await handleB2bPrices(post("Bearer svc", {}), two.deps);
  assertEquals(two.calls.filter((c) => c.fn === "b2b_auto_prices_ingest").map((c) => [c.args.p_run_id, c.args.p_area]), [[null, "hyderabad"], [7, "vizag"]]);
  assertEquals((await res.json()).run_id, 7);
});

Deno.test("a database error is an error answer", async () => {
  const { deps } = setup();
  const res = await handleB2bPrices(post("Bearer svc"), { ...deps, rpc: () => Promise.reject(new Error("connection lost")) });
  assertEquals(res.status, 500);
});
