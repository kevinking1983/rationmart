"use client";

import type { CatalogSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useState } from "react";

import { useDialog } from "@/components/dialog";
import { Button, Card, Field, Select, Spinner, fmtDate } from "@/components/ui";
import { admin, browse, describeError } from "@/lib/api";
import { SettingChanges } from "./setting-changes";

// The map loads in the browser only (MapLibre needs it).
const WaitlistMap = dynamic(() => import("@/components/area-waitlist-map").then((m) => m.WaitlistMap), { ssr: false, loading: () => <Spinner /> });

const rupeesText = (paise: number) => String(Math.round(paise / 100));

/**
 * Settings > Ratings and the area waitlist: how many ratings a product needs before its stars show
 * (cheap items need more), how long a customer can change a rating, and how long "Tell me when you
 * deliver here" sign-ups are kept (12 months at most).
 */
export function CatalogSettingsCard() {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ["catalog-settings-admin"], queryFn: browse.admin.settings });
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const v = f!;
      const n = (k: string) => Number(v[k]);
      if (Object.values(v).some((x) => !/^\d+$/.test(x.trim()))) throw new Error("Enter whole numbers");
      return browse.admin.setSettings({
        rating_min_low: n("low"), rating_min_mid: n("mid"), rating_min_high: n("high"),
        rating_band_low: n("band_low") * 100, rating_band_high: n("band_high") * 100,
        rating_edit_days: n("days"), area_waitlist_months: n("months"),
      });
    },
    onSuccess: () => { setF(null); setMessage({ text: "Saved.", ok: true }); void qc.invalidateQueries({ queryKey: ["catalog-settings-admin"] }); },
    onError: (e) => setMessage({ text: e instanceof Error && !/^[A-Z_]+$/.test(e.message) ? e.message : describeError(e), ok: false }),
  });
  if (!s.data) return <Card title="Ratings and the area waitlist">{s.error ? <p className="text-sm text-danger-ink">{describeError(s.error)}</p> : <Spinner />}</Card>;
  const d: CatalogSettings = s.data;
  const v = f ?? {
    low: String(d.rating_min_low), mid: String(d.rating_min_mid), high: String(d.rating_min_high),
    band_low: rupeesText(d.rating_band_low), band_high: rupeesText(d.rating_band_high), days: String(d.rating_edit_days), months: String(d.area_waitlist_months),
  };
  const field = (key: string, label: string) => <Field label={label} value={v[key]} inputMode="numeric" onChange={(e) => { setF({ ...v, [key]: e.target.value }); setMessage(null); }} />;
  return (
    <Card title="Ratings and the area waitlist">
      <div className="space-y-4">
        <p className="text-xs text-muted">Stars and the number of ratings show on product cards and pages (app and website) only once a product has enough ratings for its price. Cheap items need more, so a few ratings cannot decide them.</p>
        <div className="grid gap-3 md:grid-cols-5">
          {field("band_low", "Low band: under (₹)")}
          {field("band_high", "High band: above (₹)")}
          {field("low", `Ratings needed under ₹${v.band_low}`)}
          {field("mid", `₹${v.band_low} to ₹${v.band_high}`)}
          {field("high", `Above ₹${v.band_high}`)}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {field("days", "Days a customer can change a rating")}
          {field("months", "Keep \"deliver here\" sign-ups (months, 12 at most)")}
        </div>
        <p className="text-xs text-muted">One rating per customer per product; the newest replaces the old. After the days above it is locked, until they receive the product again.</p>
        <Button size="sm" loading={save.isPending} disabled={!f} onClick={() => save.mutate()}>Save</Button>
        {message ? <p className={`text-sm ${message.ok ? "text-mint-ink" : "text-danger-ink"}`}>{message.text}</p> : null}
      </div>
      <SettingChanges setting="catalogue" />
    </Card>
  );
}

const PHOTO_SLOTS = ["Front", "Back (label details)", "Size in hand"] as const;

/**
 * Optional photos when adding a product: front, back with the label details, size in hand. Kept in
 * order; the first is the main photo customers see. Uploaded to the product photo store (admins).
 */
export function PhotoPicker({ photos, onChange, slug }: { photos: string[]; onChange: (photos: string[]) => void; slug: string }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = async (i: number, file: File) => {
    setBusy(i);
    setError(null);
    try {
      const url = await admin.uploadImage("product-images", file, `${slug || "product"}-${i + 1}-${Date.now()}.${file.name.split(".").pop()}`);
      const next = [...photos];
      next[i] = url;
      onChange(next.filter(Boolean));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">Photos (optional)</p>
      <div className="flex flex-wrap gap-3">
        {PHOTO_SLOTS.map((label, i) => {
          const url = photos[i];
          const open = i <= photos.length;
          return (
            <div key={label} className="w-28 space-y-1 text-center">
              {url ? (
                <span className="relative block">
                  <Image src={url} alt={label} width={112} height={112} className="h-28 w-28 rounded-lg border border-line object-cover" unoptimized />
                  <button type="button" onClick={() => onChange(photos.filter((_, k) => k !== i))} className="absolute -right-1 -top-1 rounded-full bg-danger px-1.5 text-xs text-on-primary" aria-label={`Remove the ${label.toLowerCase()} photo`}>✕</button>
                </span>
              ) : (
                <label className={`grid h-28 w-28 place-items-center rounded-lg border border-dashed border-line text-xs text-muted ${open ? "cursor-pointer hover:border-primary-ink" : "opacity-50"}`}>
                  {busy === i ? "Uploading…" : "+ Upload"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={!open || busy !== null}
                    onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(Math.min(i, photos.length), file); }} />
                </label>
              )}
              <p className="text-xs text-muted">{label}</p>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted">Customers swipe through them on the product page; the first is the main photo. More can be added later on the Products page.</p>
      {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
    </div>
  );
}

/**
 * "Tell me when you deliver here" sign-ups (customers whose place no store serves): on a map (where
 * to open next), and the admin's "Notify the waitlist for this store's area" once a store opens
 * there. Never sent automatically. No phone numbers here: the message goes to their account.
 */
export function AreaWaitlistCard({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const ask = useDialog();
  const view = useQuery({ queryKey: ["area-waitlist-admin"], queryFn: browse.admin.areaWaitlist, enabled: canEdit });
  const [storeId, setStoreId] = useState("");
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const notify = useMutation({
    mutationFn: (id: string) => browse.admin.notifyArea(id),
    // customer build (0166, R37): anyone the push cannot reach (no app on their phone) is put back to waiting.
    onSuccess: (n) => { setMessage({ text: n ? `Sending "we deliver here now" to ${n} ${n === 1 ? "person" : "people"}. Anyone it cannot reach (no RationMart app on their phone) stays waiting.` : "Nobody was waiting inside this store's area.", ok: true }); void qc.invalidateQueries({ queryKey: ["area-waitlist-admin"] }); },
    onError: (e) => setMessage({ text: describeError(e), ok: false }),
  });
  if (!canEdit) return null;
  const v = view.data;
  const waiting = v?.signups.filter((w) => !w.notified_at).length ?? 0;
  const store = v?.stores.find((s) => s.id === storeId);
  return (
    <Card title="Waiting for delivery in their area">
      {!v ? (view.error ? <p className="text-sm text-danger-ink">{describeError(view.error)}</p> : <Spinner />) : (
        <div className="space-y-4">
          <p className="text-xs text-muted">
            Customers who asked to be told when RATION delivers where they are (with their consent, for one message). {v.signups.length} sign-up{v.signups.length === 1 ? "" : "s"}, {waiting} still waiting. Kept {v.months} months, then deleted.
            Gold: waiting; grey: told; green squares: dark stores and godowns.
          </p>
          <WaitlistMap view={v} />
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-72">
              <Select label="A store that now delivers there" value={storeId} onChange={(e) => { setStoreId(e.target.value); setMessage(null); }}>
                <option value="">Choose a dark store or godown…</option>
                {v.stores.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code}) · {s.waiting} waiting</option>)}
              </Select>
            </div>
            <Button disabled={!store || !store.waiting} loading={notify.isPending}
              onClick={async () => { if (store && await ask.confirm({ title: `Send "we deliver here now" to the ${store.waiting} ${store.waiting === 1 ? "person" : "people"} waiting inside ${store.name}'s delivery area?`, body: "Each gets it once.", confirmLabel: "Notify them" })) notify.mutate(store.id); }}>
              Notify the waitlist for this store&apos;s area
            </Button>
          </div>
          {message ? <p className={`text-sm ${message.ok ? "text-mint-ink" : "text-danger-ink"}`}>{message.text}</p> : null}
          {v.signups.length ? (
            <details>
              <summary className="cursor-pointer text-sm text-primary-ink">The list ({v.signups.length})</summary>
              <ul className="mt-2 max-h-64 overflow-y-auto text-sm">
                {v.signups.map((w) => <li key={w.id} className="border-b border-line-soft py-1">{w.area ?? "—"}{w.pincode ? ` · ${w.pincode}` : ""} · {fmtDate(w.created_at)} · {w.notified_at ? `told ${fmtDate(w.notified_at)} (${w.notified_store ?? "a store"})` : "waiting"}</li>)}
              </ul>
            </details>
          ) : null}
        </div>
      )}
    </Card>
  );
}
