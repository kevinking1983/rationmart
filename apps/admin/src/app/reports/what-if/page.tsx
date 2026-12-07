"use client";

import {
  ASSUMPTIONS, ASSUMPTION_SOURCE, FEE_FIELDS, MORNING_FIELDS, assumptionFieldValue, assumptionWithFields, describeAssumption, describePricingError, describeReportsError,
  describeSure, formatNow, formatRange, levelInputText, parseLevelInput, parsePricingInput, parseWhatIfText, readSure, sureUnit, whatIfLabel, whatIfProposal,
  type AssumptionKey, type FeeField, type MorningField, type WhatIfChange, type WhatIfInputs, type WhatIfRange, type WhatIfResults, type WhatIfRun, type WhatIfSection,
  type WhatIfSure,
} from "@ration/api";
import { formatIndiaDay, formatInr, indiaDay } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead, Tabs, Tag } from "@/components/page-head";
import { AiBadge, Button, Card, Field, Select, Spinner, Table } from "@/components/ui";
// signals build (0181, point 215): marks an estimate still in use.
import { GuessMark } from "@/components/real-figures";
import { pricing, reportsNext } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

/**
 * Reports > What-if (reports build, 0142; review point 9): try a change on the simulation of the test
 * set's customers (the Edge Function what-if) and see the likely results as ranges, labelled AI, with
 * the Assumptions panel beside it (visible and editable) and saved ideas side by side. Nothing changes
 * for real customers: "Use this value…" sends a tried delivery value to Pricing and margins only after
 * the confirmation box, through Pricing and margins' own function, logged under the admin.
 * Admins; Console 2 has the same page for the owner.
 *
 * b2bbill build (0155): the B2B tab tries our own deliveries' minimum and fee for the B2B shops (a shop
 * that delivers itself keeps its own), a price change on a group and standing orders' share, on the same
 * assumptions panel (its "B2B shops" rows). No profit for B2B (the margin is the shop's): sales instead.
 *
 * whatif build (0177; review points 131 and 212): every price on Pricing and margins can be tried: the 2-day van
 * minimum (with the 2-day values), the morning delivery prices and the carry-bag price (their own tabs). These
 * three are information only: "Use this value…" still sends only the delivery values and minimums. Each
 * assumption can carry "how sure: from … to …" (saved with the assumptions); the try draws it within its range,
 * so the likely results include it, and "What moves this answer most" ranks them under the result.
 */
type Kind = "fees" | "riders" | "new_store" | "prices" | "b2b" | "morning" | "bags";
const KINDS: { value: Kind; label: string }[] = [
  { value: "fees", label: "Delivery values and minimums" },
  { value: "riders", label: "Extra riders at certain hours" },
  { value: "new_store", label: "A new store's area" },
  { value: "prices", label: "A price change on a group of items" },
  // b2bbill build (0155)
  { value: "b2b", label: "B2B: minimum, delivery, prices, standing orders" },
  // whatif build (0177)
  { value: "morning", label: "Morning delivery prices" },
  { value: "bags", label: "Carry-bag price" },
];
const INPUTS_KEY = ["what-if-inputs"] as const;
const SAVED_KEY = ["what-if-saved"] as const;
const HOURS = Array.from({ length: 25 }, (_, h) => h);
const hourName = (h: number) => (h === 0 || h === 24 ? "12 am" : h === 12 ? "12 pm" : h < 12 ? `${h} am` : `${h - 12} pm`);

// aiwait build (To-discuss #318): a try the server stopped says so, never "check your internet connection"
// (that sentence stays only when the browser itself is offline).
const tryError = (e: unknown): string => {
  const m = describeReportsError(e);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return m.startsWith("Could not load") && !offline ? describeReportsError(new Error("TOO_BIG")) : m;
};

export default function WhatIfPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const qc = useQueryClient();
  const ask = useDialog();
  const inputs = useQuery({ queryKey: INPUTS_KEY, queryFn: reportsNext.whatIf.inputs, enabled: adminUser });
  const saved = useQuery({ queryKey: SAVED_KEY, queryFn: reportsNext.whatIf.saved, enabled: adminUser });

  // The form.
  const [kind, setKind] = useState<Kind>("fees");
  const [section, setSection] = useState<WhatIfSection>("ten_min");
  const [storeId, setStoreId] = useState("");
  const [fees, setFees] = useState<Partial<Record<FeeField, string>>>({});
  const [riders, setRiders] = useState({ from: 19, to: 21, extra: "1" });
  const [area, setArea] = useState({ name: "", households: "1000", riders: "6" });
  const [group, setGroup] = useState({ id: "", pct: "" });
  // b2bbill build (0155): the B2B tab's fields.
  const [b2b, setB2b] = useState({ min: "", fee: "", groupId: "", pct: "", standing: "" });
  // whatif build (0177): the 2-day van minimum, the morning prices and the carry-bag price.
  const [vanMin, setVanMin] = useState("");
  const [morning, setMorning] = useState<Partial<Record<MorningField, string>>>({});
  const [bagFee, setBagFee] = useState("");
  const [typed, setTyped] = useState("");
  const [readLine, setReadLine] = useState<string | null>(null);
  const [weeks, setWeeks] = useState("500");
  const [formError, setFormError] = useState<string | null>(null);
  const [run, setRun] = useState<WhatIfRun | null>(null);
  // aiwait build (To-discuss #317): the try goes in pieces of 100 weeks; how far it is.
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [usedNote, setUsedNote] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const data = inputs.data;
  const sectionStores = (data?.stores ?? []).filter((s) => s.section === section);
  const darkStores = (data?.stores ?? []).filter((s) => s.kind === "dark_store");
  const nowFees = (storeId ? sectionStores.find((s) => s.id === storeId)?.fees : null) ?? data?.real.fees[section];
  const shops = data?.b2b_shops ?? [];
  const nowB2bFees = currentB2bFees(data, storeId || null);
  const standingNow = data?.assumptions.find((a) => a.key === "standing_share")?.value;
  // whatif build (0177): today's values for the new fields (the store's own, else city-wide).
  const morningStores = darkStores.filter((s) => s.morning?.on);
  const nowMorning = (storeId ? morningStores.find((s) => s.id === storeId)?.morning : null) ?? data?.real.morning;
  const nowVanMin = (storeId ? sectionStores.find((s) => s.id === storeId)?.fees.van_min_order : null) ?? data?.real.fees.two_day.van_min_order ?? null;
  const allStores = data?.stores ?? [];
  const nowBag = (storeId ? allStores.find((s) => s.id === storeId)?.bag_fee : null) ?? data?.real.bag_fee ?? null;

  const buildChange = (): WhatIfChange | string => {
    if (kind === "fees") {
      const values: Partial<Record<FeeField, number>> = {};
      for (const f of FEE_FIELDS) {
        const t = fees[f.key];
        if (t === undefined || t.trim() === "") continue;
        const v = parsePricingInput("paise", t);
        if (v === null) return `${f.label}: type an amount in rupees.`;
        values[f.key] = v;
      }
      // whatif build (0177): the 2-day van minimum (information only).
      let van: number | undefined;
      if (section === "two_day" && vanMin.trim()) {
        const v = parsePricingInput("paise", vanMin);
        if (v === null) return "Minimum when a van passes nearby: type an amount in rupees.";
        van = v;
      }
      if (!Object.keys(values).length && van === undefined) return "Type at least one value to try.";
      return { type: "fees", section, store_id: storeId || null, values: van === undefined ? values : { ...values, van_min_order: van } };
    }
    if (kind === "morning") {
      // whatif build (0177): any of the morning delivery prices.
      const values: Partial<Record<MorningField, number>> = {};
      for (const f of MORNING_FIELDS) {
        const t = morning[f.key];
        if (t === undefined || t.trim() === "") continue;
        const v = f.unit === "paise" ? parsePricingInput("paise", t) : parseLevelInput("number", t);
        if (v === null || v < 0) return `${f.label}: type ${f.unit === "paise" ? "an amount in rupees" : "a number"}.`;
        if (f.key === "free_from_deliveries" && (!Number.isInteger(v) || v > 60)) return "Free delivery from: 0 to 60 deliveries.";
        if (f.key === "margin_pct" && v > 500) return "Small margin: up to 500 %.";
        values[f.key] = v;
      }
      if (!Object.keys(values).length) return "Type at least one value to try.";
      return { type: "morning", store_id: storeId || null, values };
    }
    if (kind === "bags") {
      const v = parsePricingInput("paise", bagFee);
      if (v === null || v > 10000) return "Carry bags: type a price in rupees (up to ₹100).";
      return { type: "bags", store_id: storeId || null, bag_fee: v };
    }
    if (kind === "riders") {
      const extra = Number(riders.extra);
      if (!Number.isInteger(extra) || extra < 1 || extra > 50) return "How many more riders: 1 to 50.";
      if (riders.to <= riders.from) return "The hours must end after they start.";
      return { type: "riders", store_id: storeId || null, from_hour: riders.from, to_hour: riders.to, extra };
    }
    if (kind === "new_store") {
      const households = Number(area.households.replace(/,/g, ""));
      const r = Number(area.riders);
      if (!area.name.trim()) return "Name the area.";
      if (!Number.isInteger(households) || households < 1) return "Households: a whole number.";
      if (!Number.isInteger(r) || r < 1) return "Riders on shift: a whole number.";
      return { type: "new_store", name: area.name.trim(), households, riders: r };
    }
    if (kind === "b2b") {
      const values: { min_order?: number; delivery_fee?: number } = {};
      for (const [k, t, label] of [["min_order", b2b.min, "Minimum order"], ["delivery_fee", b2b.fee, "Delivery fee"]] as const) {
        if (!t.trim()) continue;
        const v = parsePricingInput("paise", t);
        if (v === null) return `${label}: type an amount in rupees.`;
        values[k] = v;
      }
      const gcat = b2b.groupId ? data?.categories.find((c) => c.id === b2b.groupId) : null;
      const gpct = Number(b2b.pct.replace(/[%\s]/g, ""));
      if (b2b.groupId && (!b2b.pct.trim() || !Number.isFinite(gpct) || gpct === 0 || gpct < -50 || gpct > 50)) return "Price change: −50 to 50 % (minus for cheaper).";
      const standing = b2b.standing.trim() ? Number(b2b.standing.replace(/[%\s]/g, "")) : null;
      if (standing !== null && (!Number.isFinite(standing) || standing < 0 || standing > 100)) return "Standing orders' share: 0 to 100 %.";
      if (!Object.keys(values).length && !gcat && standing === null) return "Type at least one value to try.";
      return {
        type: "b2b", store_id: storeId || null, values,
        group: gcat ? { category_id: gcat.id, category_name: gcat.name, pct: gpct, share: gcat.b2b_share ?? gcat.share } : null,
        standing_share: standing,
      };
    }
    const cat = data?.categories.find((c) => c.id === group.id);
    const pct = Number(group.pct.replace(/[%\s]/g, ""));
    if (!cat) return "Pick a group of items.";
    if (!Number.isFinite(pct) || pct === 0 || pct < -50 || pct > 50) return "Change: −50 to 50 % (minus for cheaper).";
    return { type: "prices", category_id: cat.id, category_name: cat.name, pct, share: cat.share };
  };

  const tryIt = useMutation({
    mutationFn: async () => {
      const c = buildChange();
      if (typeof c === "string") throw new Error(`FORM:${c}`);
      const w = Number(weeks);
      if (!Number.isInteger(w) || w < 10 || w > 1000) throw new Error("FORM:Simulated weeks: 10 to 1,000.");
      return reportsNext.whatIf.run(c, w, whatIfLabel(c, c.type === "b2b" ? shops : data?.stores ?? []), (done, of) => setProgress({ done, of }));
    },
    onMutate: () => {
      setFormError(null);
      setUsedNote(null);
      setProgress(null);
    },
    onSuccess: (r) => setRun(r),
    onSettled: () => setProgress(null),
    onError: (e) => setFormError(e instanceof Error && e.message.startsWith("FORM:") ? e.message.slice(5) : tryError(e)),
  });

  const saveRun = useMutation({
    mutationFn: (id: string) => reportsNext.whatIf.save(id),
    onSuccess: (r) => {
      setRun(r);
      void qc.invalidateQueries({ queryKey: SAVED_KEY });
    },
  });

  const proposal = useMemo(() => (run
    ? whatIfProposal(run.change, run.change.type === "fees" ? currentFees(data, run.change.section, run.change.store_id) : run.change.type === "b2b" ? currentB2bFees(data, run.change.store_id) : undefined)
    : []), [run, data]);

  const useValue = async () => {
    if (!run || (run.change.type !== "fees" && run.change.type !== "b2b") || !proposal.length) return;
    const c = run.change;
    // b2bbill build (0155): a B2B minimum or fee goes to Pricing and margins' B2B values (our own deliveries).
    const today = c.type === "fees" ? currentFees(data, c.section, c.store_id) : currentB2bFees(data, c.store_id);
    const sectionName = c.type === "b2b" ? "B2B (our deliveries)" : c.section === "ten_min" ? "10-minute" : "2-day";
    const where = c.type === "b2b"
      ? c.store_id ? `${shops.find((s) => s.id === c.store_id)?.name ?? "one shop"} (its own value)` : "All B2B shops we deliver for (city-wide)"
      : c.store_id ? `${data?.stores.find((s) => s.id === c.store_id)?.name ?? "one store"} (its own value)` : "All stores (city-wide)";
    const ok = await ask.confirm({
      title: "Use these values for real customers?",
      body: (
        <div className="space-y-2 text-sm">
          <ul className="space-y-0.5">
            {proposal.map((p) => {
              const f = FEE_FIELDS.find((x) => p.key.endsWith(`.${x.key}`));
              const before = f && today ? today[f.key] : null;
              return <li key={p.key}>{sectionName} {f?.label.toLowerCase()}: {before === null || before === undefined ? "not set" : formatInr(before)} → <b>{formatInr(p.value)}</b></li>;
            })}
          </ul>
          <p>Where: {where}</p>
          <p className="text-muted">Pricing and margins changes from the next order placed, logged under you with &ldquo;from: What-if page&rdquo;. These values were tried on assumptions, not real orders; they stay marked &ldquo;to review&rdquo;.</p>
        </div>
      ),
      confirmLabel: "Yes, change them",
      cancelLabel: "Go back",
    });
    if (!ok) return;
    try {
      await pricing.useThisValue({ values: proposal, confirmed: true });
      const r = await reportsNext.whatIf.markUsed(run.id);
      setRun(r);
      setUsedNote("Changed in Pricing and margins.");
      void qc.invalidateQueries({ queryKey: ["pricing-margins"] });
      void qc.invalidateQueries({ queryKey: INPUTS_KEY });
      void qc.invalidateQueries({ queryKey: SAVED_KEY });
    } catch (e) {
      setUsedNote(describePricingError(e));
    }
  };

  const readTyped = () => {
    if (!data) return;
    const p = parseWhatIfText(typed, { stores: data.stores, categories: data.categories, shops });
    if (!p.change) {
      setReadLine("Not understood. Try “free delivery from ₹299, fee ₹25”, “one more rider 7 to 9 pm at Kondapur”, “new store at Kukatpally with 1,500 households”, “dals 3 % cheaper”, “carry bags ₹7” or “mornings free from 14 deliveries”.");
      return;
    }
    const c = p.change;
    setKind(c.type);
    if (c.type === "fees") {
      setSection(c.section);
      setStoreId(c.store_id ?? "");
      setFees(Object.fromEntries(Object.entries(c.values).filter(([k]) => k !== "van_min_order").map(([k, v]) => [k, levelInputText("paise", v as number)])));
      setVanMin(c.values.van_min_order !== undefined ? levelInputText("paise", c.values.van_min_order) : "");
    } else if (c.type === "morning") {
      setStoreId(c.store_id ?? "");
      setMorning(Object.fromEntries(MORNING_FIELDS.filter((f) => c.values[f.key] !== undefined).map((f) => [f.key, levelInputText(f.unit, c.values[f.key] as number)])));
    } else if (c.type === "bags") {
      setStoreId(c.store_id ?? "");
      setBagFee(levelInputText("paise", c.bag_fee));
    } else if (c.type === "riders") {
      setStoreId(c.store_id ?? "");
      setRiders({ from: c.from_hour, to: c.to_hour, extra: String(c.extra) });
    } else if (c.type === "new_store") {
      setArea({ name: c.name, households: String(c.households), riders: String(c.riders) });
    } else if (c.type === "b2b") {
      setStoreId(c.store_id ?? "");
      setB2b({
        min: c.values.min_order !== undefined ? levelInputText("paise", c.values.min_order) : "",
        fee: c.values.delivery_fee !== undefined ? levelInputText("paise", c.values.delivery_fee) : "",
        groupId: c.group?.category_id ?? "", pct: c.group ? String(c.group.pct) : "", standing: c.standing_share !== null ? String(c.standing_share) : "",
      });
    } else {
      setGroup({ id: c.category_id, pct: String(c.pct) });
    }
    setReadLine(`Read: ${p.read.join("; ")}. Check the fields above before you try.`);
  };

  if (!adminUser) return <NotForRole crumbs={["Reports"]} title="What-if" />;
  if (inputs.error) return <div className="space-y-4"><PageHead crumbs={["Reports"]} title="What-if" /><p className="text-sm text-danger-ink">{describeReportsError(inputs.error)}</p></div>;
  if (!data) return <Spinner />;

  return (
    <div className="space-y-5">
      <PageHead crumbs={["Reports"]} title="What-if" sub="Try a change on the practice copy and see the likely results as ranges. Built for the price review: nothing here changes anything for real customers." />
      {!data.open ? (
        <EmptyState title="What-if is switched off in AI features." hint="Switch it on for admins in Admin › AI features to try changes. The assumptions below can still be read and edited." action={<Link href="/ai" className="text-sm font-bold text-primary-ink hover:underline">AI features ›</Link>} />
      ) : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <div ref={formRef}>
            <Card title="Try a change">
              <div className="space-y-4">
                <Tabs label="What to change" value={kind} onChange={(k) => { setKind(k); setStoreId(""); }} tabs={KINDS} />
                {kind === "fees" ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-3">
                      <div className="w-40"><Select label="Section" value={section} onChange={(e) => { setSection(e.target.value as WhatIfSection); setStoreId(""); }}><option value="ten_min">10-minute</option><option value="two_day">2-day</option></Select></div>
                      <div className="w-60"><Select label="Stores" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">All stores</option>{sectionStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {FEE_FIELDS.map((f) => (
                        <Field key={f.key} label={`${f.label} (now ${nowFees ? formatInr(nowFees[f.key]) : "—"})`} inputMode="decimal" placeholder="as now"
                          value={fees[f.key] ?? ""} onChange={(e) => setFees({ ...fees, [f.key]: e.target.value })} />
                      ))}
                      {section === "two_day" ? (
                        <Field label={`Minimum when a van passes nearby (now ${nowVanMin === null ? "—" : formatInr(nowVanMin)})`} inputMode="decimal" placeholder="as now"
                          value={vanMin} onChange={(e) => setVanMin(e.target.value)} />
                      ) : null}
                    </div>
                    {section === "two_day" ? <p className="text-xs text-muted">The van minimum is tried for information only: change it in Pricing and margins.</p> : null}
                  </div>
                ) : kind === "riders" ? (
                  <div className="flex flex-wrap gap-3">
                    <div className="w-60"><Select label="Store" value={storeId} onChange={(e) => setStoreId(e.target.value)}><option value="">Every dark store</option>{darkStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>
                    <div className="w-28"><Select label="From" value={riders.from} onChange={(e) => setRiders({ ...riders, from: Number(e.target.value) })}>{HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{hourName(h)}</option>)}</Select></div>
                    <div className="w-28"><Select label="To" value={riders.to} onChange={(e) => setRiders({ ...riders, to: Number(e.target.value) })}>{HOURS.slice(1).map((h) => <option key={h} value={h}>{hourName(h)}</option>)}</Select></div>
                    <Field className="w-36" label="More riders" inputMode="numeric" value={riders.extra} onChange={(e) => setRiders({ ...riders, extra: e.target.value.replace(/\D/g, "") })} />
                  </div>
                ) : kind === "new_store" ? (
                  <div className="flex flex-wrap gap-3">
                    <Field className="w-56" label="Area" placeholder="Kukatpally" value={area.name} onChange={(e) => setArea({ ...area, name: e.target.value })} />
                    <Field className="w-48" label="Households that order" inputMode="numeric" value={area.households} onChange={(e) => setArea({ ...area, households: e.target.value })} />
                    <Field className="w-40" label="Riders on shift" inputMode="numeric" value={area.riders} onChange={(e) => setArea({ ...area, riders: e.target.value.replace(/\D/g, "") })} />
                  </div>
                ) : kind === "b2b" ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-3">
                      <div className="w-64"><Select label="Shops" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                        <option value="">All B2B shops</option>
                        {shops.map((s) => <option key={s.id} value={s.id}>{s.name}{s.self_delivery ? " (delivers itself)" : ""}</option>)}
                      </Select></div>
                    </div>
                    {!shops.length ? <p className="text-xs text-muted">No B2B shops yet: add one in Stores to try B2B changes.</p> : null}
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <Field label={`Minimum order, our deliveries (now ${nowB2bFees ? formatInr(nowB2bFees.min_order) : "—"})`} inputMode="decimal" placeholder="as now"
                        value={b2b.min} onChange={(e) => setB2b({ ...b2b, min: e.target.value })} />
                      <Field label={`Delivery fee, our deliveries (now ${nowB2bFees ? formatInr(nowB2bFees.delivery_fee) : "—"})`} inputMode="decimal" placeholder="as now"
                        value={b2b.fee} onChange={(e) => setB2b({ ...b2b, fee: e.target.value })} />
                      <Field label={`Standing orders' share, % (now ${standingNow ?? "—"} %)`} inputMode="decimal" placeholder="as now"
                        value={b2b.standing} onChange={(e) => setB2b({ ...b2b, standing: e.target.value })} />
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <div className="w-72">
                        <Select label="Prices of a group of items (optional)" value={b2b.groupId} onChange={(e) => setB2b({ ...b2b, groupId: e.target.value })}>
                          <option value="">No price change</option>
                          {data.categories.map((c) => <option key={c.id} value={c.id}>{c.parent_name ? `${c.parent_name} › ` : ""}{c.name}{c.b2b_share !== null && c.b2b_share !== undefined ? ` (${c.b2b_share} % of B2B sales)` : ""}</option>)}
                        </Select>
                      </div>
                      <Field className="w-44" label="Change (%; minus is cheaper)" inputMode="decimal" placeholder="-3" disabled={!b2b.groupId} value={b2b.pct} onChange={(e) => setB2b({ ...b2b, pct: e.target.value })} />
                    </div>
                    <p className="text-xs text-muted">A minimum or fee changes only the shops we deliver for; a shop that delivers itself keeps its own. Standing orders are made up to the minimum; one-off orders react to it.</p>
                  </div>
                ) : kind === "morning" ? (
                  <div className="space-y-3">
                    <div className="w-64"><Select label="Stores" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                      <option value="">Every store taking bookings</option>
                      {morningStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </Select></div>
                    {!morningStores.length ? <p className="text-xs text-muted">No dark store takes morning bookings: tick them in Settings › Morning deliveries.</p> : null}
                    <div className="grid gap-3 sm:grid-cols-2">
                      {MORNING_FIELDS.map((f) => {
                        const now = nowMorning?.[f.key];
                        const nowText = now === null || now === undefined ? (f.key === "break_even_override" ? "from costs" : "—")
                          : f.unit === "paise" ? (f.key === "break_even_override" && now === 0 ? "from costs" : formatInr(now)) : String(now);
                        return (
                          <Field key={f.key} label={`${f.label} (now ${nowText})`} inputMode="decimal" placeholder="as now"
                            value={morning[f.key] ?? ""} onChange={(e) => setMorning({ ...morning, [f.key]: e.target.value })} />
                        );
                      })}
                    </div>
                    <p className="text-xs text-muted">The fee a morning is worked out from these as at checkout. Tried for information only: change them in Pricing and margins.</p>
                  </div>
                ) : kind === "bags" ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-3">
                      <div className="w-60"><Select label="Stores" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                        <option value="">All stores</option>
                        {allStores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </Select></div>
                      <Field className="w-56" label={`Carry bags, price an order (now ${nowBag === null ? "—" : formatInr(nowBag)})`} inputMode="decimal" placeholder="7"
                        value={bagFee} onChange={(e) => setBagFee(e.target.value)} />
                    </div>
                    <p className="text-xs text-muted">Carry bags stay ticked by default; the price changes how many keep them, not how many order. Tried for information only: change it in Pricing and margins.</p>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    <div className="w-72">
                      <Select label="Group of items" value={group.id} onChange={(e) => setGroup({ ...group, id: e.target.value })}>
                        <option value="">Pick a group</option>
                        {data.categories.map((c) => <option key={c.id} value={c.id}>{c.parent_name ? `${c.parent_name} › ` : ""}{c.name}{c.share !== null ? ` (${c.share} % of sales)` : ""}</option>)}
                      </Select>
                    </div>
                    <Field className="w-44" label="Change (%; minus is cheaper)" inputMode="decimal" placeholder="-3" value={group.pct} onChange={(e) => setGroup({ ...group, pct: e.target.value })} />
                  </div>
                )}
                <div>
                  <div className="flex flex-wrap items-end gap-2">
                    <Field className="min-w-0 flex-1" label="Or type it" placeholder="free delivery from ₹299 at Kondapur, fee ₹25" value={typed} onChange={(e) => setTyped(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") readTyped(); }} />
                    <Button variant="secondary" disabled={!typed.trim()} onClick={readTyped}>Read it</Button>
                  </div>
                  <p className="mt-1 text-xs text-muted">{readLine ?? "Read into the fields above by fixed rules; check them before you try."}</p>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <Field className="w-36" label="Simulated weeks" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value.replace(/\D/g, ""))} />
                  <Button disabled={!data.open} loading={tryIt.isPending} onClick={() => tryIt.mutate()}>Try it</Button>
                  <span className="pb-2 text-xs text-muted" role="status">{tryIt.isPending && progress
                    ? `Working: ${Math.min(progress.done, progress.of)} of ${progress.of} parts done…`
                    : "Sent in parts of 100 weeks, then added together: 500 weeks take a few seconds."}</span>
                </div>
                {formError ? <p className="text-sm text-danger-ink">{formError}</p> : null}
              </div>
            </Card>
          </div>

          {run ? <Results run={run} canUse={proposal.length > 0 && !run.used_at} hasProposal={proposal.length > 0} onSave={() => saveRun.mutate(run.id)} saving={saveRun.isPending}
            onUse={useValue} onAnother={() => { setRun(null); setUsedNote(null); formRef.current?.scrollIntoView({ behavior: "smooth" }); }} usedNote={usedNote} /> : null}

          <SavedIdeas runs={saved.data ?? []} />
        </div>
        <Assumptions data={data} />
      </div>
    </div>
  );
}

/** Today's delivery values where a change applies: the store's (with its overrides) or city-wide. */
const currentFees = (data: WhatIfInputs | undefined, section: WhatIfSection, storeId: string | null) =>
  (storeId ? data?.stores.find((s) => s.id === storeId)?.fees : null) ?? data?.real.fees[section];
/** b2bbill build (0155): today's B2B minimum and fee for our deliveries: the shop's, or city-wide. */
const currentB2bFees = (data: WhatIfInputs | undefined, storeId: string | null) =>
  (storeId ? data?.b2b_shops?.find((s) => s.id === storeId)?.fees : null) ?? data?.real.fees.b2b;

type RowKey = "orders" | "basket" | "profit" | "on_time" | "sales" | "fee";
const ROWS: { key: RowKey; label: string }[] = [
  { key: "orders", label: "Orders a week" },
  { key: "basket", label: "Average basket" },
  { key: "profit", label: "Profit a week" },
  { key: "on_time", label: "On-time deliveries" },
];
// b2bbill build (0155): B2B results have sales in place of profit (the margin is the shop's).
const B2B_ROWS: { key: RowKey; label: string }[] = [
  { key: "orders", label: "Orders a week" },
  { key: "basket", label: "Average order" },
  { key: "sales", label: "Shops' sales a week" },
  { key: "on_time", label: "On time in receiving hours" },
];
// whatif build (0177): morning deliveries: mornings, the average morning, profit and the fee a morning (no on time).
const MORNING_ROWS: { key: RowKey; label: string }[] = [
  { key: "orders", label: "Mornings a week" },
  { key: "basket", label: "Average morning" },
  { key: "profit", label: "Profit a week" },
  { key: "fee", label: "Fee a morning, on average" },
];
const rowRange = (res: WhatIfResults, key: RowKey): WhatIfRange | null => (key === "sales" ? res.sales ?? null : key === "fee" ? res.fee ?? null : res[key]);
const rowsFor = (res: WhatIfResults) => (res.section === "b2b" ? B2B_ROWS : res.section === "morning" ? MORNING_ROWS : ROWS);
// The fee a morning is in paise, not whole rupees: shown as money.
const rangeText = (key: RowKey, r: WhatIfRange) => formatRange(key === "fee" ? "basket" : key, r);
const nowText = (key: RowKey, v: number) => formatNow(key === "fee" ? "basket" : key, v);
const NO_PROFIT = "not yet (marketplace)";

/** Where 8 in 10 weeks landed (the bar) and today's values (the gold mark), on one scale per row. */
function RangeBar({ r }: { r: WhatIfRange }) {
  const lo = Math.min(r.low, r.now);
  const hi = Math.max(r.high, r.now);
  const pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.05 || 1;
  const at = (v: number) => `${((v - (lo - pad)) * 100) / (hi - lo + 2 * pad)}%`;
  return (
    <div className="relative h-3 w-full rounded-full bg-sunken" aria-hidden>
      <div className="absolute inset-y-0 rounded-full bg-primary" style={{ left: at(r.low), width: `calc(${at(r.high)} - ${at(r.low)} + 3px)` }} />
      <div className="absolute -inset-y-1 w-1 rounded-full bg-gold" style={{ left: at(r.now) }} />
    </div>
  );
}

function Results({ run, canUse, hasProposal, onSave, saving, onUse, onAnother, usedNote }: { run: WhatIfRun; canUse: boolean; hasProposal: boolean; onSave: () => void; saving: boolean; onUse: () => void; onAnother: () => void; usedNote: string | null }) {
  const res = run.results;
  const isB2b = res.section === "b2b";
  const isMorning = res.section === "morning";
  // whatif build (0177): a 2-day try of the van minimum alone has nothing "Use this value" sends.
  const pricingChange = (run.change.type === "fees" && (hasProposal || !!run.used_at || run.change.values.van_min_order === undefined))
    || (run.change.type === "b2b" && (run.change.values.min_order !== undefined || run.change.values.delivery_fee !== undefined));
  const infoOnly = run.change.type === "morning" || run.change.type === "bags" || (run.change.type === "fees" && run.change.values.van_min_order !== undefined);
  return (
    <Card title={<span className="flex flex-wrap items-center gap-2"><AiBadge />Likely results: {run.label}</span>} tone="outline">
      <div className="space-y-3">
        <p className="text-sm font-bold"><AiBadge note="An estimate from the practice copy. Nothing has changed for real customers." /></p>
        {run.on_assumptions ? <p className="text-xs font-bold text-gold-ink">Based on assumptions; not yet on real orders.</p> : null}
        <p className="text-xs text-muted">
          {res.weeks} simulated weeks of {isB2b ? "the B2B shops' business customers" : isMorning ? "the morning bookings at the stores taking them" : "the stores' customers"} on the test set&apos;s patterns; the green bar is where 8 in 10 weeks landed, the gold mark is today&apos;s values on the same simulation.
          {isB2b ? " Profit: not yet (marketplace): the margin on a B2B order is the shop's, so the shops' sales are shown."
            : isMorning ? ` Margin on the morning items from ${res.margin_source === "real" ? "real cost prices" : "the setting for unknown costs (no cost known yet)"}; no on-time figure (planned rounds).`
            : ` Item margin from ${res.margin_source === "real" ? "real cost prices" : "the assumption (not enough real cost prices yet)"}.`} Service {run.service}, version {run.version}.
          {res.unsure?.length ? ` The ranges include how sure you are of ${res.unsure.length === 1 ? "1 assumption" : `${res.unsure.length} assumptions`}.` : ""}
        </p>
        <ul className="space-y-3">
          {rowsFor(res).map((row) => {
            const r = rowRange(res, row.key);
            if (!r) return null;
            return (
              <li key={row.key} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[150px_minmax(0,1fr)_200px]">
                <span className="text-sm font-bold">{row.label}</span>
                <RangeBar r={r} />
                <span className="text-sm">{rangeText(row.key, r)} <span className="text-muted">· now {nowText(row.key, r.now)}</span></span>
              </li>
            );
          })}
          {isB2b ? (
            <li className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[150px_minmax(0,1fr)_200px]">
              <span className="text-sm font-bold">Profit a week</span>
              <span className="text-xs text-muted">The margin on a B2B order is the shop&apos;s.</span>
              <span className="text-sm text-muted">{NO_PROFIT}</span>
            </li>
          ) : null}
        </ul>
        {res.lost_orders.mid !== res.lost_orders.now ? <p className="text-xs text-muted">Orders lost below the minimum: about {res.lost_orders.mid} a week (now {res.lost_orders.now}).</p> : null}
        <Movers res={res} />
        {infoOnly ? <p className="text-xs text-muted">The van minimum, the morning prices and the carry-bag price are tried for information only: change them in <Link href="/pricing" className="font-bold text-primary-ink">Pricing and margins ›</Link></p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={run.saved} loading={saving} onClick={onSave}>{run.saved ? "Saved" : "Save this result"}</Button>
          {pricingChange ? <Button disabled={!canUse} onClick={onUse}>Use this value…</Button> : null}
          <Button variant="ghost" onClick={onAnother}>Try another</Button>
        </div>
        {pricingChange ? (
          <p className="text-xs text-muted">
            {run.used_at ? <>Used in <Link href="/pricing" className="font-bold text-primary-ink">Pricing and margins ›</Link> by {run.used_by_name ?? "an admin"}. </> : null}
            Use this value sends the tried values to Pricing and margins after a confirmation box. Nothing changes real prices without that step.
          </p>
        ) : null}
        {usedNote ? <p className="text-sm font-bold text-primary-ink">{usedNote}</p> : null}
      </div>
    </Card>
  );
}

/**
 * whatif build (0177; review point 131): "What moves this answer most": each assumption with a "how sure",
 * moved across its range alone, biggest gap first. Part of the AI estimate above (same label).
 */
function Movers({ res }: { res: WhatIfResults }) {
  const drivers = res.drivers ?? [];
  const answer = res.section === "b2b" ? "Shops' sales a week" : "Profit a week";
  if (!drivers.length) {
    return <p className="text-xs text-muted">Add “how sure” to the assumptions you are unsure of (Assumptions › Edit) to see what moves this answer most.</p>;
  }
  const moving = drivers.filter((d) => d.at_to !== d.at_from);
  return (
    <div className="rounded-lg border border-line-soft p-3">
      <p className="text-sm font-bold">What moves this answer most</p>
      <p className="text-xs text-muted">{answer}, the middle, with each assumption alone at the ends of how sure you are, the others as set.</p>
      {moving.length ? (
        <ol className="mt-2 space-y-1 text-sm">
          {moving.map((d, i) => {
            const spec = ASSUMPTIONS.find((a) => a.key === d.key);
            // A plain number's ends in its unit; several numbers' as % of their values.
            const f0 = spec?.fields([]) ?? [];
            const plain = f0.length === 1 && f0[0].path === "";
            const end = (x: number) => (!plain ? `${x} %` : f0[0].unit === "paise" ? formatInr(x) : String(Number(x.toFixed(2))));
            return (
              <li key={d.key} className="grid gap-x-3 sm:grid-cols-[20px_minmax(0,1fr)_auto]">
                <span className="text-muted">{i + 1}.</span>
                <span><b>{spec?.label ?? d.key}</b> <span className="text-muted">({end(d.from)} to {end(d.to)}{plain ? "" : " of the values"})</span></span>
                <span>{formatRange("profit", { low: Math.min(d.at_from, d.at_to), high: Math.max(d.at_from, d.at_to) })} <span className="text-muted">· a gap of {formatInr(Math.abs(d.at_to - d.at_from))}</span></span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {drivers.length > moving.length ? <p className="mt-1 text-xs text-muted">{drivers.length - moving.length === 1 ? "One assumption" : `${drivers.length - moving.length} assumptions`} with a “how sure” do not move this answer.</p> : null}
    </div>
  );
}

function SavedIdeas({ runs }: { runs: WhatIfRun[] }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [ticked, setTicked] = useState<string[]>([]);
  const [compare, setCompare] = useState<string[] | null>(null);
  const remove = useMutation({
    mutationFn: (ids: string[]) => reportsNext.whatIf.remove(ids),
    onSuccess: () => {
      setTicked([]);
      setCompare(null);
      void qc.invalidateQueries({ queryKey: SAVED_KEY });
    },
  });
  if (!runs.length) return null;
  // Letters by the order they were saved (A the first).
  const letter = (r: WhatIfRun) => {
    const i = [...runs].reverse().findIndex((x) => x.id === r.id);
    return i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
  };
  const shown = compare ? runs.filter((r) => compare.includes(r.id)) : [];
  return (
    <Card title={<span className="flex items-center gap-2"><AiBadge />Saved ideas, side by side</span>} sub="Ranges, never single numbers: each is an estimate labelled AI.">
      <Table head={["", "Idea", "Orders a week", "Average basket", "Profit a week", "On time", "Saved"]}>
        {runs.map((r) => (
          <tr key={r.id}>
            <td className="px-2 py-2"><input type="checkbox" aria-label={`Tick idea ${letter(r)}`} className="h-4 w-4 accent-primary" checked={ticked.includes(r.id)}
              onChange={(e) => setTicked(e.target.checked ? [...ticked, r.id] : ticked.filter((x) => x !== r.id))} /></td>
            <td className="px-2 py-2"><b>{letter(r)}</b> · {r.label}{r.used_at ? <> <Tag tone="mint">used</Tag></> : null}</td>
            <td className="px-2 py-2">{formatRange("orders", r.results.orders)}</td>
            <td className="px-2 py-2">{formatRange("basket", r.results.basket)}</td>
            <td className="px-2 py-2">{r.results.profit ? formatRange("profit", r.results.profit) : <span className="text-muted">{NO_PROFIT}{r.results.sales ? ` · sales ${formatRange("sales", r.results.sales)}` : ""}</span>}</td>
            <td className="px-2 py-2">{r.results.on_time ? formatRange("on_time", r.results.on_time) : <span className="text-muted">—</span>}</td>
            <td className="px-2 py-2 text-muted">{r.created_by_name ?? "—"}, {formatIndiaDay(indiaDay(r.saved_at ?? r.created_at), { day: "numeric", month: "short" })}</td>
          </tr>
        ))}
      </Table>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={ticked.length < 1} onClick={() => setCompare(ticked)}>Compare the ticked ones</Button>
        <Button variant="ghost" disabled={!ticked.length} loading={remove.isPending} onClick={async () => {
          if (await ask.confirm({ title: `Delete ${ticked.length === 1 ? "this idea" : `these ${ticked.length} ideas`}?`, body: "They leave this list. The record of what was tried stays in AI features.", confirmLabel: "Delete", danger: true })) remove.mutate(ticked);
        }}>Delete</Button>
      </div>
      {shown.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="text-left text-[11px] text-muted">
              <tr className="border-b border-line"><th className="px-2 py-2" />{shown.map((r) => <th key={r.id} className="px-2 py-2 font-bold">{letter(r)} · {r.label}</th>)}<th className="px-2 py-2 font-bold">Today&apos;s values (same simulation as {letter(shown[0])})</th></tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {[...ROWS, ...(shown.some((r) => r.results.sales) ? B2B_ROWS.filter((x) => x.key === "sales") : [])].map((row) => {
                const first = rowRange(shown[0].results, row.key);
                return (
                  <tr key={row.key}>
                    <td className="px-2 py-2 font-bold">{row.label}</td>
                    {shown.map((r) => {
                      const v = rowRange(r.results, row.key);
                      return <td key={r.id} className="px-2 py-2">{v ? formatRange(row.key, v) : <span className="text-muted">{row.key === "profit" ? NO_PROFIT : "—"}</span>}</td>;
                    })}
                    <td className="px-2 py-2 text-muted">{first ? formatNow(row.key, first.now) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}

function Assumptions({ data }: { data: WhatIfInputs }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const [open, setOpen] = useState<AssumptionKey | null>(null);
  const [typed, setTyped] = useState<Partial<Record<AssumptionKey, Record<string, string>>>>({});
  // whatif build (0177; point 131): "how sure: from … to …" as typed, per assumption.
  const [typedSure, setTypedSure] = useState<Partial<Record<AssumptionKey, { from: string; to: string }>>>({});
  const [error, setError] = useState<string | null>(null);
  const done = (v: WhatIfInputs) => {
    qc.setQueryData(INPUTS_KEY, v);
    setTyped({});
    setTypedSure({});
    setOpen(null);
    setError(null);
  };
  const save = useMutation({
    mutationFn: async () => {
      const values: Partial<Record<AssumptionKey, unknown>> = {};
      for (const [key, t] of Object.entries(typed) as [AssumptionKey, Record<string, string>][]) {
        const a = data.assumptions.find((x) => x.key === key);
        const spec = ASSUMPTIONS.find((x) => x.key === key);
        if (!a || !spec) continue;
        values[key] = assumptionWithFields(a.value, spec.fields(places), t);
      }
      const sure: Partial<Record<AssumptionKey, WhatIfSure | null>> = {};
      for (const [key, t] of Object.entries(typedSure) as [AssumptionKey, { from: string; to: string }][]) {
        const a = data.assumptions.find((x) => x.key === key);
        if (!a) continue;
        const read = readSure(key, values[key] ?? a.value, t.from, t.to);
        if ("error" in read) throw new Error(`FORM:${read.error}`);
        sure[key] = read.sure;
      }
      let out = data;
      if (Object.keys(values).length) out = await reportsNext.whatIf.setAssumptions(values);
      if (Object.keys(sure).length) out = await reportsNext.whatIf.setSure(sure);
      return out;
    },
    onSuccess: done,
    onError: (e) => setError(e instanceof Error && e.message.startsWith("FORM:") ? e.message.slice(5) : describeReportsError(e)),
  });
  const reset = useMutation({ mutationFn: reportsNext.whatIf.resetAssumptions, onSuccess: done, onError: (e) => setError(describeReportsError(e)) });
  const r = data.real;
  // b2bbill build (0155): the B2B shops' fields and names next to the stores'.
  const places = [...data.stores, ...(data.b2b_shops ?? [])];
  const real = [
    { what: "Cost prices", value: r.costed_lines >= 200 && r.margin_pct !== null ? `from goods received, ${r.cost_items} items; ${r.margin_pct} % margin on what sold in the last 4 weeks` : `from goods received, ${r.cost_items} items; too few sold with a cost yet, so the item margin assumption is used`, from: "Buying" },
    { what: "Rider pay", value: `${formatInr(r.rider_pay.per_drop)} a drop + ${formatInr(r.rider_pay.per_km)} a km (own vehicle)`, from: "Riders › Delivery rules" },
    { what: "Our fees", value: `10-minute: delivery ${formatInr(r.fees.ten_min.delivery_fee)}, free from ${formatInr(r.fees.ten_min.free_delivery_from)}, minimum ${formatInr(r.fees.ten_min.min_order)}; 2-day minimum ${formatInr(r.fees.two_day.min_order)}${typeof r.fees.two_day.van_min_order === "number" ? `, ${formatInr(r.fees.two_day.van_min_order)} where a van passes nearby` : ""}`, from: "Pricing and margins" },
    // whatif build (0177): the morning prices and the bookings running.
    ...(r.morning ? [{
      what: "Morning deliveries",
      value: `stop cost ${formatInr(r.morning.stop_cost ?? 0)} + ${r.morning.margin_pct ?? 0} %, free from ${r.morning.free_from_deliveries ?? 30} deliveries${r.morning.break_even_override ? `, break-even ${formatInr(r.morning.break_even_override)}` : ""}; margin on the items ${r.morning.cost_rate !== null ? `${Math.round(r.morning.cost_rate * 1000) / 10} % from real costs` : `${r.morning.unknown_cost_margin_pct} % (no cost known yet)`}; ${r.morning.bookings ? `${r.morning.bookings} bookings running${r.morning.avg_morning !== null ? `, ${formatInr(r.morning.avg_morning)} a morning` : ""}${r.morning.avg_fee !== null ? `, fee ${formatInr(r.morning.avg_fee)} on average` : ""}` : "no bookings running"}`,
      from: "Pricing and margins, bookings",
    }] : []),
    { what: "Market prices", value: r.market_prices ? `researched, ${r.market_prices} items` : "none researched in the last 30 days", from: r.market_prices_on ? `price research, ${formatIndiaDay(r.market_prices_on, { day: "numeric", month: "short" })}` : "price research" },
    { what: "Bags' cost", value: r.bag_cost === null ? "not set" : `${formatInr(r.bag_cost)} an order (bags charged ${formatInr(r.bag_fee ?? 0)})`, from: "Pricing and margins" },
    // b2bbill build (0155): our B2B deliveries' values and the B2B orders.
    ...(r.fees.b2b ? [{ what: "Our B2B fees", value: `minimum ${formatInr(r.fees.b2b.min_order)}, delivery ${formatInr(r.fees.b2b.delivery_fee)} (our own deliveries)`, from: "Pricing and margins" }] : []),
    ...(r.b2b ? [{
      what: "Real B2B orders",
      value: r.b2b.orders_28d ? `${r.b2b.orders_28d} delivered${r.b2b.avg_order_28d !== null ? `, ${formatInr(r.b2b.avg_order_28d)} average` : ""}${r.b2b.standing_pct_28d !== null ? `, ${r.b2b.standing_pct_28d} % from standing orders` : ""}` : "none delivered in the last 4 weeks",
      from: `orders, last 4 weeks; ${Object.values(r.b2b.types).reduce((x, y) => x + y, 0)} businesses saved`,
    }] : []),
    { what: "Real orders", value: data.stores.some((s) => s.orders_28d) ? data.stores.filter((s) => s.orders_28d).map((s) => `${s.name} ${s.orders_28d}${s.avg_basket_28d !== null ? ` (${formatInr(s.avg_basket_28d)} average)` : ""}`).join(" · ") : "none delivered in the last 4 weeks", from: "orders, last 4 weeks" },
  ];
  return (
    <Card title="Assumptions" sub="Visible and editable. Real numbers where we have them; the rest is the owner's judgement or the test set's patterns, marked “assumption”. After launch, set them from the real orders shown at the end.">
      <GuessMark uses={["stop_cost", "bag_cost"]} className="mt-2" />
      <ul className="divide-y divide-line-soft">
        {data.assumptions.map((a) => {
          const spec = ASSUMPTIONS.find((x) => x.key === a.key);
          if (!spec) return null;
          const fields = spec.fields(places);
          const t = typed[a.key];
          return (
            <li key={a.key} className="py-2">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{spec.label} {t || typedSure[a.key] ? <Tag tone="cream">edited, not saved</Tag> : null}</p>
                  <p className="text-xs">{describeAssumption(a.key, t ? assumptionWithFields(a.value, fields, t) : a.value, places)}
                    {a.sure ? <span className="text-muted"> · {describeSure(a.key, a.value, a.sure)}</span> : null}</p>
                  <p className="text-[11px] text-muted"><Tag tone="cream">assumption</Tag> {ASSUMPTION_SOURCE[a.source]}{a.source === "owner" && a.updated_by_name ? ` by ${a.updated_by_name}` : ""}</p>
                </div>
                <Button size="sm" variant="ghost" aria-expanded={open === a.key} onClick={() => setOpen(open === a.key ? null : a.key)}>Edit</Button>
              </div>
              {open === a.key ? (
                <div className="mt-2 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {fields.map((f) => {
                      const v = assumptionFieldValue(a.value, f.path);
                      return (
                        <Field key={f.path || "value"} label={f.label} inputMode="decimal"
                          value={t?.[f.path] ?? (v === null ? "" : levelInputText(f.unit, v))}
                          onChange={(e) => setTyped({ ...typed, [a.key]: { ...(t ?? {}), [f.path]: e.target.value } })} />
                      );
                    })}
                  </div>
                  <SureFields keyName={a.key} value={a.value} sure={a.sure ?? null} typed={typedSure[a.key]}
                    onChange={(x) => setTypedSure({ ...typedSure, [a.key]: x })} />
                </div>
              ) : null}
            </li>
          );
        })}
        {real.map((x) => (
          <li key={x.what} className="py-2">
            <p className="text-sm font-bold">{x.what}</p>
            <p className="text-xs">{x.value}</p>
            <p className="text-[11px] text-muted"><Tag tone="mint">real</Tag> {x.from} · read only</p>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={!Object.keys(typed).length && !Object.keys(typedSure).length} loading={save.isPending} onClick={() => save.mutate()}>Save assumptions</Button>
        <Button variant="ghost" loading={reset.isPending} onClick={async () => {
          if (await ask.confirm({ title: "Back to the test set's patterns?", body: "Every assumption goes back to where it started (the test set's patterns or the owner's first judgement), with no “how sure”. Saved ideas keep the assumptions they were tried on.", confirmLabel: "Back to the test set's patterns" })) reset.mutate();
        }}>Back to the test set&apos;s patterns</Button>
      </div>
      {error ? <p className="mt-2 text-sm text-danger-ink">{error}</p> : null}
    </Card>
  );
}

/**
 * whatif build (0177; review point 131): "How sure: from … to …" beside an assumption (optional). A plain
 * number's range in its unit; several numbers' as % of their values. Both empty: taken as exact.
 */
function SureFields({ keyName, value, sure, typed, onChange }: {
  keyName: AssumptionKey; value: unknown; sure: WhatIfSure | null; typed: { from: string; to: string } | undefined; onChange: (x: { from: string; to: string }) => void;
}) {
  const u = sureUnit(keyName, value);
  if (!u) return <p className="text-[11px] text-muted">No “how sure” here: it is a pattern, not one guess.</p>;
  const unit = u.kind === "plain" ? u.unit : "number";
  const shown = typed ?? { from: sure ? levelInputText(unit, sure.from) : "", to: sure ? levelInputText(unit, sure.to) : "" };
  const what = u.kind === "share" ? "% of the values above" : unit === "paise" ? "₹" : "";
  return (
    <div>
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-36" label={`How sure: from${what ? ` (${what})` : ""}`} inputMode="decimal" placeholder={u.kind === "share" ? "80" : "optional"}
          value={shown.from} onChange={(e) => onChange({ ...shown, from: e.target.value })} />
        <Field className="w-36" label="to" inputMode="decimal" placeholder={u.kind === "share" ? "120" : "optional"}
          value={shown.to} onChange={(e) => onChange({ ...shown, to: e.target.value })} />
      </div>
      <p className="mt-1 text-[11px] text-muted">Optional. Each try draws this assumption between the two, so the likely results include how unsure it is. Empty both to take it as exact.</p>
    </div>
  );
}
