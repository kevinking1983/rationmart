"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { useListing } from "@/components/listing";
import { CountForm, RecordForm, StockHistory } from "@/components/stock";
import { EmptyState, PageHead, Tabs } from "@/components/page-head";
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
      <PageHead crumbs={["Shop"]} title="Stock register" sub={<>Record goods received (with the supplier bill and cost), goods sent out, damage, returns and physical counts at {shop.name}. Every change is kept with who
          made it; sales are recorded when orders are delivered.
          {shop.order_mode === "review" ? " Your shop confirms every order, so keeping stock here is optional." : " Customers see only what is in stock, so keep this up to date."}</>} />
      {listing.error ? <p className="text-sm text-danger-ink">{describeWorkError(listing.error)}</p> : null}

      {picked ? (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-btn bg-sunken px-4 py-3 text-sm">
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
            <Tabs label="Which products" value={show} onChange={setShow} tabs={[
              { value: "stocked", label: "In stock", count: counts.stocked },
              { value: "low", label: "Low: 5 or fewer", count: counts.low },
              { value: "out", label: "Out of stock", count: counts.out },
              { value: "all", label: "All", count: listing.data?.length ?? 0 },
            ]} />
          </div>
          <p className="mb-3 text-sm text-muted">Click <b>Change stock</b> to record goods in or out or a physical count.</p>
          {!rows.length ? (search.trim() ? <EmptyState compact title="Nothing matches" hint="Try another name, or choose All." /> : show === "stocked" ? <EmptyState compact title="Nothing in stock yet" hint="Choose All to record goods received for any product." /> : <EmptyState compact title="Nothing here" hint={show === "out" ? "Every offered product has stock." : show === "low" ? "No offered product is running low." : "Add products on Listing and prices."} />) : (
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
