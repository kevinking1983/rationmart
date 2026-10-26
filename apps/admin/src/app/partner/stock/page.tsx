"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useListing } from "@/components/listing";
import { CountForm, RecordForm, StockHistory } from "@/components/stock";
import { Button, Card, Field, Spinner, Table } from "@/components/ui";
import { admin, describeWorkError, qk } from "@/lib/api";
import { useMyShops } from "@/lib/shop";

type Show = "stocked" | "low" | "out" | "all";

/**
 * The shop's stock register: goods received, sent out, damaged, returned and counted, each kept
 * with who did it; sales are logged when orders are delivered.
 */
export default function ShopStockPage() {
  const { shop } = useMyShops();
  const storeId = shop?.id ?? "";
  const listing = useListing(storeId);
  const [productId, setProductId] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("stocked");
  const movements = useQuery({ queryKey: qk.stockMovements(storeId, productId || undefined), queryFn: () => admin.stock.movements(storeId, productId || undefined), enabled: !!storeId });
  const picked = listing.data?.find((r) => r.product_id === productId && r.products);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (listing.data ?? [])
      .filter((r) => r.products && (!q || r.products.name.toLowerCase().includes(q)))
      .filter((r) => {
        const free = r.quantity - r.reserved;
        return show === "all" ? true : show === "stocked" ? r.quantity > 0 || r.reserved > 0 : show === "low" ? r.listed && free >= 1 && free <= 5 : r.listed && free <= 0;
      })
      .sort((a, b) => a.products!.name.localeCompare(b.products!.name));
  }, [listing.data, search, show]);

  if (!shop || listing.isLoading) return <Spinner />;
  const counts = {
    stocked: (listing.data ?? []).filter((r) => r.quantity > 0 || r.reserved > 0).length,
    low: (listing.data ?? []).filter((r) => r.listed && r.quantity - r.reserved >= 1 && r.quantity - r.reserved <= 5).length,
    out: (listing.data ?? []).filter((r) => r.listed && r.quantity - r.reserved <= 0).length,
  };
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Stock register</h1>
        <p className="text-sm text-muted">
          Record goods received (with the supplier bill and cost), goods sent out, damage, returns and physical counts at {shop.name}. Every change is kept with who
          made it; sales are recorded when orders are delivered.
          {shop.order_mode === "review" ? " Your shop confirms every order, so keeping stock here is optional." : " Customers see only what is in stock, so keep this up to date."}
        </p>
      </div>
      {listing.error ? <p className="text-sm text-danger">{describeWorkError(listing.error)}</p> : null}

      {picked ? (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-surface-muted px-4 py-3 text-sm">
            <span><span className="font-semibold">{picked.products!.name}</span> <span className="text-muted">· {picked.products!.unit_label}</span></span>
            <span>Stock <b>{picked.quantity}</b></span>
            <span>Held for orders <b>{picked.reserved}</b></span>
            <span>Available <b>{picked.quantity - picked.reserved}</b></span>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setProductId("")}>Back to all products</Button>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <RecordForm key={`r-${picked.product_id}`} storeId={storeId} product={{ id: picked.product_id, name: picked.products!.name, unit_label: picked.products!.unit_label }} reserved={picked.reserved} />
            <CountForm key={`c-${picked.product_id}`} storeId={storeId} product={{ id: picked.product_id, name: picked.products!.name, unit_label: picked.products!.unit_label }} current={picked.quantity} reserved={picked.reserved} />
          </div>
        </>
      ) : (
        <Card>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <div className="min-w-64 flex-1"><Field label="Product" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search your products by name" /></div>
            <div className="flex flex-wrap gap-1 text-sm">
              {([["stocked", `In stock (${counts.stocked})`], ["low", `Low: 5 or fewer (${counts.low})`], ["out", `Out of stock (${counts.out})`], ["all", `All (${listing.data?.length ?? 0})`]] as const).map(([v, label]) => (
                <button key={v} type="button" onClick={() => setShow(v)} className={`rounded-full border px-3 py-1 ${show === v ? "border-primary bg-primary text-white" : "border-border bg-surface"}`}>{label}</button>
              ))}
            </div>
          </div>
          <p className="mb-3 text-sm text-muted">Click <b>Change stock</b> to record goods in or out or a physical count.</p>
          {!rows.length ? <p className="text-sm text-muted">{search.trim() ? "Nothing matches." : show === "stocked" ? "Nothing in stock yet. Choose All to record goods received for any product." : "Nothing here."}</p> : (
            <Table head={["Product", "Stock", "Held for orders", "Available", ""]}>
              {rows.slice(0, 200).map((r) => (
                <tr key={r.product_id} className={r.listed && r.quantity - r.reserved <= 0 ? "bg-danger-tint/40" : ""}>
                  <td className="px-3 py-2"><span className="font-medium">{r.products!.name}</span><span className="block text-xs text-muted">{r.products!.unit_label}{r.listed ? "" : " · not offered"}</span></td>
                  <td className="px-3 py-2">{r.quantity}</td>
                  <td className="px-3 py-2 text-muted">{r.reserved}</td>
                  <td className="px-3 py-2 font-semibold">{r.quantity - r.reserved}</td>
                  <td className="px-3 py-2 text-right"><Button size="sm" onClick={() => { setProductId(r.product_id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Change stock</Button></td>
                </tr>
              ))}
            </Table>
          )}
          {rows.length > 200 ? <p className="mt-2 text-xs text-muted">Showing the first 200 of {rows.length}. Search to narrow the list.</p> : null}
        </Card>
      )}

      <StockHistory title={`History${picked ? ` · ${picked.products!.name}` : ""}`} movements={movements.data} loading={movements.isLoading} />
    </div>
  );
}
