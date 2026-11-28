"use client";

import { hoursLabel } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { PageHead } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Spinner, fmtDate } from "@/components/ui";
import { describeWorkError } from "@/lib/api";
import { useReopenLabel } from "@/lib/reopen";
import { useMyShops } from "@/lib/shop";
import { shops, type ShopExtras } from "@/lib/store-ops";

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dayLabel = (day: string) => new Date(`${day}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function HoursCard({ storeId, x, onSaved }: { storeId: string; x: ShopExtras; onSaved: () => void }) {
  const [opens, setOpens] = useState(x.opens_at.slice(0, 5));
  const [closes, setCloses] = useState(x.closes_at.slice(0, 5));
  const [done, setDone] = useState(false);
  const save = useMutation({
    mutationFn: () => shops.update(storeId, { opens_at: opens, closes_at: closes }),
    onSuccess: () => { setDone(true); onSaved(); },
  });
  return (
    <Card title="Opening hours">
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Customers can order while your shop is open, India time. The same time twice means open all day. Now: {hoursLabel(x.opens_at, x.closes_at)}.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Opens at" type="time" value={opens} onChange={(e) => { setDone(false); setOpens(e.target.value); }} className="w-36" />
          <Field label="Closes at" type="time" value={closes} onChange={(e) => { setDone(false); setCloses(e.target.value); }} className="w-36" />
          <Button loading={save.isPending} onClick={() => save.mutate()}>Save hours</Button>
          {done ? <span className="text-mint-ink">Saved.</span> : null}
        </div>
        {save.error ? <p className="text-danger-ink">{describeWorkError(save.error)}</p> : null}
      </div>
    </Card>
  );
}

function PauseCard({ storeId, x, isOpen, closedBy, onSaved }: { storeId: string; x: ShopExtras; isOpen: boolean; closedBy: string | null; onSaved: () => void }) {
  const qc = useQueryClient();
  const saved = () => {
    onSaved();
    void qc.invalidateQueries({ queryKey: ["store-reopens", storeId] });
  };
  const pause = useMutation({ mutationFn: (m: 30 | 60 | null) => shops.pause(storeId, m), onSuccess: saved });
  const resume = useMutation({ mutationFn: () => shops.resume(storeId), onSuccess: saved });
  const reopen = useReopenLabel(storeId, !!x.paused_until);
  const error = pause.error ?? resume.error;
  return (
    <Card title="Pause taking orders">
      <div className="space-y-3 text-sm">
        <p>Too busy, short of staff, or stepping out? Pause new orders; orders you already have carry on.</p>
        {x.paused_until ? (
          <p className="font-semibold text-danger-ink">Paused until {fmtDate(x.paused_until)}. Customers see {reopen ? <>&ldquo;{reopen}&rdquo;</> : "your shop as closed"}; it opens again by itself.</p>
        ) : !isOpen ? (
          <p className="font-semibold text-danger-ink">{closedBy === "shop" ? "Closed by you. Open it in Shop settings, or with Open now below." : "Closed by RATION. Contact RATION to reopen."}</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {isOpen || x.paused_until ? (
            <>
              <Button variant="secondary" loading={pause.isPending && pause.variables === 30} onClick={() => pause.mutate(30)}>30 minutes</Button>
              <Button variant="secondary" loading={pause.isPending && pause.variables === 60} onClick={() => pause.mutate(60)}>1 hour</Button>
              <Button variant="secondary" loading={pause.isPending && pause.variables === null} onClick={() => pause.mutate(null)}>The rest of the day</Button>
            </>
          ) : null}
          {!isOpen && closedBy === "shop" ? <Button loading={resume.isPending} onClick={() => resume.mutate()}>Open now</Button> : null}
        </div>
        {error ? <p className="text-danger-ink">{describeWorkError(error)}</p> : null}
      </div>
    </Card>
  );
}

function HolidaysCard({ storeId, x, onSaved }: { storeId: string; x: ShopExtras; onSaved: () => void }) {
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const [today] = useState(() => istDay(new Date()));
  const set = useMutation({
    mutationFn: ({ d, on }: { d: string; on: boolean }) => shops.holiday(storeId, d, on, on ? note.trim() : undefined),
    onSuccess: () => { setDay(""); setNote(""); onSaved(); },
  });
  return (
    <Card title="Holidays">
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">On a holiday your shop is closed for the whole day (India time) and opens again the next morning by itself.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Day" type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} className="w-44" />
          <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="e.g. Diwali" />
          <Button disabled={!day} loading={set.isPending && set.variables?.on} onClick={() => set.mutate({ d: day, on: true })}>Add holiday</Button>
        </div>
        {x.holidays.length ? (
          <ul className="divide-y divide-line-soft">
            {x.holidays.map((h) => (
              <li key={h.day} className="flex items-center gap-3 py-1.5">
                <span className="flex-1">{dayLabel(h.day)}{h.note ? <span className="text-muted"> · {h.note}</span> : null}</span>
                <Button size="sm" variant="secondary" loading={set.isPending && !set.variables?.on && set.variables?.d === h.day} onClick={() => set.mutate({ d: h.day, on: false })}>Remove</Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-muted">No holidays coming up.</p>}
        {set.error ? <p className="text-danger-ink">{describeWorkError(set.error)}</p> : null}
      </div>
    </Card>
  );
}

function CheckCard({ storeId, x, onSaved }: { storeId: string; x: ShopExtras; onSaved: () => void }) {
  const save = useMutation({ mutationFn: (on: boolean) => shops.update(storeId, { item_check: on }), onSuccess: onSaved });
  return (
    <Card title="Check items before delivery">
      <div className="space-y-2 text-sm">
        <Checkbox label="Scan every item before an order leaves" checked={x.item_check} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
        <p className="text-xs text-muted">
          Ticked: each order&apos;s items are scanned (branded items by their barcode, loose items by their item code or from a list) and the order cannot go out until every line matches.
          A USB or Bluetooth barcode scanner works in the browser; the phone&apos;s camera is the backup.
        </p>
        {save.error ? <p className="text-danger-ink">{describeWorkError(save.error)}</p> : null}
      </div>
    </Card>
  );
}

/** Partner area > Hours and pauses: opening hours, pause for 30 or 60 minutes or the day, holidays, the item check. */
export default function ShopHoursPage() {
  const qc = useQueryClient();
  const { shop } = useMyShops();
  const extras = useQuery({ queryKey: ["shop-extras", shop?.id], queryFn: () => shops.extras(shop!.id), enabled: !!shop });
  if (!shop || !extras.data) return extras.error ? <p className="text-sm text-danger-ink">{describeWorkError(extras.error)}</p> : <Spinner />;
  const saved = () => {
    void qc.invalidateQueries({ queryKey: ["shop-extras", shop.id] });
    void qc.invalidateQueries({ predicate: (q) => ["admin-all-shops", "partner-shops"].includes(String(q.queryKey[0])) });
  };
  const x = extras.data;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Shop"]} title="Hours and pauses" sub={<>{shop.name} · {shop.code}</>} />
      {/* partner build (p30): two columns as drawn: pause and holidays on the left, hours and the item check on the right. */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <PauseCard storeId={shop.id} x={x} isOpen={shop.is_open} closedBy={shop.closed_by ?? null} onSaved={saved} />
          <HolidaysCard storeId={shop.id} x={x} onSaved={saved} />
        </div>
        <div className="space-y-4">
          <HoursCard key={`${x.opens_at}-${x.closes_at}`} storeId={shop.id} x={x} onSaved={saved} />
          <CheckCard storeId={shop.id} x={x} onSaved={saved} />
        </div>
      </div>
    </div>
  );
}
