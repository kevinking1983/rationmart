"use client";

import { describeAdminToolsError, type PickPerson, type SimEnding, type SimSpeedMode } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { OptionList, OptionRow } from "@/components/option-row";
import { SimulationProgress } from "@/components/simulation";
import { Button, Card, Field, Select, Spinner, rupees, toPaise } from "@/components/ui";
import { admin, qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr, type PaymentMethod } from "@ration/shared";

type Kind = "dark_store" | "godown" | "retailer";
const KIND_LABEL: Record<Kind, string> = { dark_store: "10 min (dark store)", godown: "2 day (godown)", retailer: "B2B (retailer)" };
type Line = { product_id: string; item_code: string; name: string; unit_label: string; mrp: number; price: number; quantity: number; unitPrice: string };

/** Debounced copy of a value (search boxes). */
function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function CreateOrderPage() {
  const router = useRouter();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const settings = useQuery({ queryKey: qk.adminSettings, queryFn: tools.settings.get, enabled: adminUser, refetchInterval: 30_000 });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: adminUser });

  const [mode, setMode] = useState<"create" | "simulate">("create");
  // Customer and address
  const [personQuery, setPersonQuery] = useState("");
  const personSearch = useDebounced(personQuery);
  const people = useQuery({ queryKey: ["pick-people", personSearch], queryFn: () => tools.pick.people(personSearch), enabled: adminUser });
  const [customer, setCustomer] = useState<PickPerson | null>(null);
  const addresses = useQuery({ queryKey: ["pick-addresses", customer?.id], queryFn: () => tools.pick.addresses(customer!.id), enabled: !!customer });
  const [addressId, setAddressId] = useState("");
  const address = addresses.data?.find((a) => a.id === addressId) ?? null;
  // Section and location
  const [kind, setKind] = useState<Kind>("dark_store");
  const [chosenStoreId, setStoreId] = useState("");
  const locations = (stores.data ?? []).filter((s) => s.kind === kind);
  const serving = useQuery({
    queryKey: ["pick-serving", kind, address?.lat, address?.lng],
    queryFn: () => tools.pick.serving(kind as "dark_store" | "godown", address!.lat, address!.lng),
    enabled: !!address && kind !== "retailer",
  });
  // Until the admin picks one, the location that would serve this address (any other may be chosen).
  const storeId = chosenStoreId || (kind !== "retailer" ? (serving.data ?? "") : "");
  // Items
  const [productQuery, setProductQuery] = useState("");
  const productSearch = useDebounced(productQuery);
  const products = useQuery({ queryKey: ["pick-products", storeId, productSearch], queryFn: () => tools.pick.products(storeId, productSearch), enabled: !!storeId });
  const [lines, setLines] = useState<Line[]>([]);
  // Payment, slot, extras
  const [payment, setPayment] = useState<PaymentMethod>("cod");
  const [collectVia, setCollectVia] = useState<"cash" | "upi">("cash");
  const [paid, setPaid] = useState(true);
  const slots = useQuery({ queryKey: ["pick-slots", storeId], queryFn: () => tools.pick.slots(storeId), enabled: !!storeId && kind === "godown" && mode === "create" });
  const [slotStart, setSlotStart] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const [tip, setTip] = useState("");
  const [adminNote, setAdminNote] = useState("");
  // Tick boxes start from Settings; each form can change them for this one action.
  const [skipConfirmation, setSkipConfirmation] = useState<boolean | null>(null);
  const [notify, setNotify] = useState<boolean | null>(null);
  const [hiccups, setHiccups] = useState<boolean | null>(null);
  const [speed, setSpeed] = useState<SimSpeedMode | null>(null);
  const [factor, setFactor] = useState<number | null>(null);
  const s = settings.data;
  const notifyValue = notify ?? (mode === "simulate" ? s?.sim_notify : s?.create_notify) ?? true;
  const skipConfirmationValue = skipConfirmation ?? s?.create_skip_confirmation ?? false;
  const hiccupsValue = hiccups ?? s?.sim_hiccups ?? true;
  const speedDefault: SimSpeedMode = (kind === "dark_store" ? s?.sim_speed : s?.sim_speed_scheduled) ?? "adjustable";
  const speedValue: SimSpeedMode = speed === "realistic" && kind !== "dark_store" ? speedDefault : (speed ?? speedDefault);
  const factorValue = factor ?? s?.sim_factor ?? 10;
  // Simulation: who delivers, and how it ends
  const [deliveryBy, setDeliveryBy] = useState<"ration" | "shop">("ration");
  const [riderId, setRiderId] = useState("");
  const [ending, setEnding] = useState<SimEnding>("delivered");
  const riders = useQuery({ queryKey: ["pick-riders"], queryFn: tools.pick.riders, enabled: adminUser && mode === "simulate" });
  const shopPeople = useQuery({ queryKey: ["pick-shop-people", storeId], queryFn: () => tools.pick.shopPeople(storeId), enabled: !!storeId && kind === "retailer" && mode === "simulate" });
  const deliverers = deliveryBy === "shop" && kind === "retailer"
    ? (shopPeople.data ?? []).map((p) => ({ id: p.user_id, label: `${p.full_name ?? p.phone ?? "Unnamed"} (${p.role === "delivery" ? "delivery partner" : p.role})`, online: false }))
    : (riders.data ?? []).map((r) => ({ id: r.id, label: r.full_name ?? r.phone ?? "Unnamed rider", online: r.online }));
  const chosenOnline = deliverers.find((d) => d.id === riderId)?.online;

  const [error, setError] = useState<string | null>(null);
  const [simulationId, setSimulationId] = useState<string | null>(null);

  // B2B needs a GSTIN on both sides.
  const store = (stores.data ?? []).find((x) => x.id === storeId);
  const gstinProblem = kind !== "retailer" ? null
    : customer && !customer.business_profiles?.gstin ? "This customer has no GSTIN. B2B orders need the buyer's GSTIN: they add it at checkout (Your business)."
      : store && !store.gstin ? "This shop has no GSTIN yet. Add it under Stores (Edit) first."
        : null;
  const subtotal = useMemo(() => lines.reduce((n, l) => n + (l.unitPrice ? toPaise(l.unitPrice) : l.price) * l.quantity, 0), [lines]);
  const resetLocation = (k: Kind) => {
    setKind(k);
    setStoreId("");
    setLines([]);
    setSlotStart("");
    if (k !== "retailer") setDeliveryBy("ration");
    if (k !== "retailer" && ending === "rejected_by_customer") setEnding("delivered");
  };
  const addLine = (p: { product_id: string; item_code: string; name: string; unit_label: string; mrp: number; price: number }) =>
    setLines((ls) => (ls.some((l) => l.product_id === p.product_id) ? ls.map((l) => (l.product_id === p.product_id ? { ...l, quantity: l.quantity + 1 } : l)) : [...ls, { ...p, quantity: 1, unitPrice: "" }]));

  const items = lines.map((l) => ({ product_id: l.product_id, quantity: l.quantity, ...(l.unitPrice ? { unit_price: toPaise(l.unitPrice) } : {}) }));
  const ready = !!customer && !!addressId && !!storeId && lines.length > 0 && !gstinProblem && (mode === "create" || ending !== "delivered" || !!riderId);

  const create = useMutation({
    mutationFn: () => {
      const slot = slots.data?.find((x) => x.slot_start === slotStart);
      return tools.orders.create({
        userId: customer!.id, storeId, addressId, items, paymentMethod: payment, paid: payment !== "cod" && paid,
        slotStart: slot?.slot_start ?? null, slotEnd: slot?.slot_end ?? null, customerNote: customerNote || null, tip: toPaise(tip),
        skipConfirmation: skipConfirmationValue, notify: notifyValue, note: adminNote || null,
      });
    },
    onSuccess: (r) => router.push(`/orders/${r.order_id}`),
    onError: (e) => setError(describeAdminToolsError(e)),
  });
  const simulate = useMutation({
    mutationFn: () =>
      tools.simulations.start({
        user_id: customer!.id, address_id: addressId, store_id: storeId,
        items: items.map(({ product_id, quantity }) => ({ product_id, quantity })),
        payment_method: payment, collect_via: collectVia, customer_note: customerNote || null, tip: toPaise(tip),
        delivery: { by: kind === "retailer" ? deliveryBy : "ration", rider_id: riderId || null },
        speed: { mode: speedValue, factor: factorValue }, ending, hiccups: hiccupsValue, notify: notifyValue,
      }),
    onSuccess: (id) => setSimulationId(id),
    onError: (e) => setError(describeAdminToolsError(e)),
  });

  if (!adminUser) return <p className="text-muted">Only admins can create or simulate orders.</p>;
  if (stores.isLoading || settings.isLoading) return <Spinner />;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{mode === "create" ? "Create an order" : "Simulate an order"}</h1>
          <div className="ml-auto inline-flex rounded-lg border border-border p-1 text-sm" role="tablist">
            {(["create", "simulate"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null); }} className={`rounded-md px-3 py-1.5 font-semibold ${mode === m ? "bg-primary text-white" : "text-primary"}`}>
                {m === "create" ? "Create" : "Simulate"}
              </button>
            ))}
          </div>
        </div>
        {mode === "simulate" ? (
          <p className="text-sm text-muted">
            Plays a whole order as if it happened: the store or shop receives it, packs it, a rider delivers it along real roads, with realistic times on every step.
            It is a real order in every screen; a copy is kept under Simulations so simulated orders can be removed together.
          </p>
        ) : null}

        <Card title="1. Customer and address">
          {customer ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="font-semibold">{customer.full_name ?? "Unnamed"}</span><span className="text-muted">{customer.phone}</span>
              {customer.business_profiles ? <span className="text-xs text-muted">{customer.business_profiles.business_name} · {customer.business_profiles.gstin ? `GSTIN ${customer.business_profiles.gstin}` : "no GSTIN"}</span> : null}
              <Button size="sm" variant="ghost" onClick={() => { setCustomer(null); setAddressId(""); setStoreId(""); }}>Change</Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Field placeholder="Search by name or phone" value={personQuery} onChange={(e) => setPersonQuery(e.target.value)} aria-label="Search customers" />
              <ul className="max-h-56 divide-y divide-divider overflow-y-auto rounded-lg border border-border text-sm">
                {(people.data ?? []).map((p) => (
                  <li key={p.id}><button className="flex w-full justify-between px-3 py-2 text-left hover:bg-surface-muted" onClick={() => setCustomer(p)}><span>{p.full_name ?? "Unnamed"} <span className="text-muted">· {p.role}{p.business_profiles?.gstin ? ` · GSTIN ${p.business_profiles.gstin}` : ""}</span></span><span className="text-muted">{p.phone}</span></button></li>
                ))}
                {people.data?.length === 0 ? <li className="px-3 py-2 text-muted">Nobody found.</li> : null}
              </ul>
            </div>
          )}
          {customer ? (
            <div className="mt-3">
              {addresses.data?.length === 0 ? (
                <p className="text-sm text-danger">This customer has no saved address. They add one in the app or website first.</p>
              ) : (
                <Select label="Delivery address" value={addressId} onChange={(e) => { setAddressId(e.target.value); setStoreId(""); }}>
                  <option value="">Choose an address…</option>
                  {(addresses.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.label}: {[a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(", ")}</option>)}
                </Select>
              )}
            </div>
          ) : null}
        </Card>

        <Card title="2. Section and location">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <button key={k} onClick={() => resetLocation(k)} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${kind === k ? "border-primary bg-primary text-white" : "border-border text-primary"}`}>{KIND_LABEL[k]}</button>
            ))}
          </div>
          <div className="mt-3">
            <Select label={kind === "retailer" ? "Shop" : kind === "godown" ? "Godown" : "Dark store"} value={storeId} onChange={(e) => { setStoreId(e.target.value); setLines([]); }}>
              <option value="">Choose…</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id} disabled={kind === "retailer" && !l.gstin}>
                  {l.name} ({l.code}){kind === "retailer" ? (l.gstin ? ` · GSTIN ${l.gstin}` : " · no GSTIN, cannot take orders") : ""}{l.id === serving.data ? " · serves this address" : ""}{l.is_open ? "" : " · closed"}
                </option>
              ))}
            </Select>
            {address && kind !== "retailer" && serving.isSuccess && !serving.data ? <p className="mt-1 text-xs text-muted">No {kind === "godown" ? "godown" : "dark store"} covers this address; you can still choose one.</p> : null}
          </div>
          {kind === "godown" && mode === "create" && storeId ? (
            <div className="mt-3">
              <Select label="Delivery slot" value={slotStart} onChange={(e) => setSlotStart(e.target.value)}>
                <option value="">First open slot</option>
                {(slots.data ?? []).map((x) => <option key={x.slot_start} value={x.slot_start}>{new Date(x.slot_start).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} – {new Date(x.slot_end).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })} ({x.remaining} left)</option>)}
              </Select>
            </div>
          ) : null}
          {kind === "godown" && mode === "simulate" ? <p className="mt-2 text-xs text-muted">The simulation picks a recent delivery slot and places the order a day or two before it.</p> : null}
          {gstinProblem ? <p className="mt-2 text-sm text-danger">{gstinProblem}</p> : null}
        </Card>

        <Card title="3. Items">
          {!storeId ? <p className="text-sm text-muted">Choose a location first.</p> : (
            <div className="space-y-3">
              <Field placeholder="Search by name or item ID (e.g. GK02-0013)" value={productQuery} onChange={(e) => setProductQuery(e.target.value)} aria-label="Search products by name or item ID" />
              <p className="text-xs text-muted">
                {products.isLoading ? "Loading this location's items…" : `${products.data?.length ?? 0} ${productSearch.trim() ? "matching" : ""} items at this location`}
                {" "}· Item IDs: department + category number + serial (GK02-0013 = Grocery & Kitchen, category 2, item 13); a shop&apos;s own items start with the shop code.
              </p>
              <ul className="max-h-80 divide-y divide-divider overflow-y-auto rounded-lg border border-border text-sm">
                {(products.data ?? []).map((p) => (
                  <li key={p.product_id} className="flex items-center gap-3 px-3 py-1.5">
                    <span className="w-24 shrink-0 font-mono text-xs text-muted">{p.item_code}</span>
                    <span className="flex-1">{p.name} <span className="text-muted">· {p.unit_label}</span></span>
                    <span className="text-xs text-muted">{kind === "retailer" ? (p.listed ? "listed" : "not listed") : `${p.available} free`}</span>
                    <span className="w-20 text-right">{formatInr(p.price)}</span>
                    <Button size="sm" variant="secondary" onClick={() => addLine(p)}>Add</Button>
                  </li>
                ))}
                {products.data?.length === 0 ? <li className="px-3 py-2 text-muted">No products found.</li> : null}
              </ul>
              {lines.length ? (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted"><tr><th className="py-1">Item ID</th><th>Item</th><th>Qty</th><th>Price (₹, empty = location&apos;s)</th><th className="text-right">Line</th><th /></tr></thead>
                  <tbody className="divide-y divide-divider">
                    {lines.map((l) => (
                      <tr key={l.product_id}>
                        <td className="py-1.5 font-mono text-xs text-muted">{l.item_code}</td>
                        <td>{l.name} <span className="text-muted">· {l.unit_label}</span></td>
                        <td><input type="number" min={1} max={500} value={l.quantity} onChange={(e) => setLines((ls) => ls.map((x) => (x.product_id === l.product_id ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x)))} className="h-8 w-16 rounded border border-border px-2" aria-label={`Quantity of ${l.name}`} /></td>
                        <td><input type="number" min={0} step="0.01" placeholder={rupees(l.price)} value={l.unitPrice} onChange={(e) => setLines((ls) => ls.map((x) => (x.product_id === l.product_id ? { ...x, unitPrice: e.target.value } : x)))} className="h-8 w-24 rounded border border-border px-2" aria-label={`Price of ${l.name}`} /> <span className="text-xs text-muted">MRP {rupees(l.mrp)}</span></td>
                        <td className="text-right">{formatInr((l.unitPrice ? toPaise(l.unitPrice) : l.price) * l.quantity)}</td>
                        <td className="text-right"><button className="text-xs text-danger" onClick={() => setLines((ls) => ls.filter((x) => x.product_id !== l.product_id))}>Remove</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {lines.length ? <p className="text-right text-sm">Items {formatInr(subtotal)} <span className="text-muted">(fees are added as for any order)</span></p> : null}
            </div>
          )}
        </Card>

        <Card title="4. Payment and notes">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Payment" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
              <option value="cod">Pay on delivery</option>
              <option value="upi">Online: UPI</option>
              <option value="card">Online: card</option>
              <option value="netbanking">Online: net banking</option>
            </Select>
            {payment === "cod" && mode === "simulate" ? (
              <Select label="Customer pays the rider by" value={collectVia} onChange={(e) => setCollectVia(e.target.value as "cash" | "upi")}>
                <option value="cash">Cash</option>
                <option value="upi">UPI to RATION&apos;s QR</option>
              </Select>
            ) : null}
            {payment !== "cod" && mode === "create" ? (
              <div className="self-end pb-2"><OptionRow n={1} label="The customer has already paid" hint="Ticked: recorded as paid, never charged. Unticked: the customer pays in the app." checked={paid} onChange={setPaid} /></div>
            ) : null}
            {payment !== "cod" && mode === "simulate" ? <p className="self-end pb-2 text-xs text-muted">The customer pays online right after ordering (B2B: after the shop confirms), recorded like a real gateway payment.</p> : null}
            <Field label="Note from the customer" value={customerNote} onChange={(e) => setCustomerNote(e.target.value)} />
            <Field label="Tip (₹)" type="number" min={0} value={tip} onChange={(e) => setTip(e.target.value)} />
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        {mode === "simulate" ? (
          <Card title="Simulation">
            <div className="space-y-3">
              {kind === "retailer" ? (
                <Select label="Delivered by" value={deliveryBy} onChange={(e) => { setDeliveryBy(e.target.value as "ration" | "shop"); setRiderId(""); }}>
                  <option value="ration">RATION delivery</option>
                  <option value="shop">The shop&apos;s own people</option>
                </Select>
              ) : null}
              <Select label={deliveryBy === "shop" && kind === "retailer" ? "Shop's delivery person" : "RATION rider"} value={riderId} onChange={(e) => setRiderId(e.target.value)}>
                <option value="">Choose…</option>
                {deliverers.map((d) => <option key={d.id} value={d.id}>{d.label}{d.online ? " · online now" : ""}</option>)}
              </Select>
              {deliverers.length === 0 && (deliveryBy === "ration" ? riders.isSuccess : shopPeople.isSuccess) ? <p className="text-xs text-danger">Nobody to choose: add {deliveryBy === "shop" ? "the shop's people (Partner area > Team or Delivery partners)" : "a rider under People"} first.</p> : null}
              {chosenOnline ? <p className="text-xs text-gold-text">This rider is online now. While the simulation runs, their phone&apos;s location is paused so it does not fight the simulated one.</p> : null}
              <div>
                <p className="mb-1 text-sm font-medium">Speed</p>
                <div className="space-y-1 text-sm">
                  <label className="flex items-center gap-2"><input type="radio" checked={speedValue === "instant"} onChange={() => setSpeed("instant")} />Instant: finished at once</label>
                  <label className="flex items-center gap-2"><input type="radio" checked={speedValue === "adjustable"} onChange={() => setSpeed("adjustable")} />Adjustable:
                    <input type="number" min={1} max={500} value={factorValue} onChange={(e) => { setSpeed("adjustable"); setFactor(Math.min(500, Math.max(1, Number(e.target.value) || 1))); }} className="h-7 w-16 rounded border border-border px-1" aria-label="Times faster" /> times faster</label>
                  <label className={`flex items-center gap-2 ${kind === "dark_store" ? "" : "text-muted"}`}><input type="radio" disabled={kind !== "dark_store"} checked={speedValue === "realistic"} onChange={() => setSpeed("realistic")} />Realistic: real time {kind === "dark_store" ? "" : "(10-minute orders only)"}</label>
                </div>
                <p className="mt-1 text-xs text-muted">At any speed the order records realistic times for every step.</p>
              </div>
              <Select label="How it ends" value={ending} onChange={(e) => setEnding(e.target.value as SimEnding)}>
                <option value="delivered">Delivered</option>
                <option value="cancelled_by_store">{kind === "retailer" ? "Shop declines" : "Store cancels"}</option>
                {kind === "retailer" ? <option value="rejected_by_customer">Shop changes it, customer declines</option> : null}
              </Select>
              <OptionList>
                <OptionRow n={1} label="Send alerts to the chosen customer and rider" checked={notifyValue} onChange={setNotify} />
                <OptionRow n={2} label="Add realistic delays and surprises" checked={hiccupsValue} onChange={setHiccups} />
              </OptionList>
              <p className="text-xs text-muted">Stock: the sale shows in the stock register and the same quantity is added to the item&apos;s latest stock-in line, so the count does not change.</p>
              {!s?.simulator_online ? <p className="text-xs text-danger">The ride simulator is not running here. It runs with the test environment (npm run test-env -- start).</p> : null}
              {error ? <p className="text-sm text-danger">{error}</p> : null}
              <Button className="w-full" variant="accent" disabled={!ready || !s?.simulator_online || (!!simulationId && !simulate.isError)} loading={simulate.isPending} onClick={() => { setError(null); simulate.mutate(); }}>Start simulation</Button>
              {simulationId ? (
                <>
                  <SimulationProgress id={simulationId} />
                  <Button className="w-full" variant="secondary" onClick={() => { setSimulationId(null); simulate.reset(); }}>Simulate another</Button>
                </>
              ) : null}
            </div>
          </Card>
        ) : (
          <Card title="Create">
            <div className="space-y-3">
              <OptionList>
                <OptionRow n={1} label="Send alerts to the customer, rider and shop" checked={notifyValue} onChange={setNotify} />
                {kind === "retailer" ? <OptionRow n={2} label="Skip the shop's stock check" scope="B2B" checked={skipConfirmationValue} onChange={setSkipConfirmation} /> : null}
              </OptionList>
              <p className="text-xs text-muted">A real rider (or the shop) delivers it in their app: the count goes down and the stock register records the sale, like any order.</p>
              <Field label="Admin note (admin log only)" value={adminNote} onChange={(e) => setAdminNote(e.target.value)} />
              <p className="text-xs text-muted">The order is placed at the chosen location whatever its hours or delivery area. Prices never go above MRP.</p>
              {error ? <p className="text-sm text-danger">{error}</p> : null}
              <Button className="w-full" disabled={!ready} loading={create.isPending} onClick={() => { setError(null); create.mutate(); }}>Create order</Button>
            </div>
          </Card>
        )}
        <p className="text-xs text-muted">Every admin action is recorded in the <Link href="/admin-log" className="text-primary">admin log</Link>.</p>
      </div>
    </div>
  );
}
