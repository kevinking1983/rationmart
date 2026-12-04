"use client";

import {
  TAX_INVOICE_WORDS, describeTaxInvoiceError, invoiceFileName, invoicePrefixProblem, invoiceSeriesLine, legalNameProblem, taxInvoiceState, type ShopInvoiceDetails,
} from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, Field, Spinner } from "@/components/ui";
import { taxInvoices } from "@/lib/api";

/**
 * The GST tax invoice of a B2B order (b2bbill build, 0155): "Download tax invoice" on the Console's
 * order page (admins, support, the shop's staff; public.tax_invoice decides). Off ("Tax invoice after
 * delivery") until the order is delivered; not there for other orders. The PDF is made by the Edge
 * Function tax-invoice and handed to the browser to save.
 */
export function TaxInvoiceCard({ order }: { order: { id: string; channel?: string | null; status?: string | null; delivered_at?: string | null } }) {
  const state = taxInvoiceState(order);
  const [error, setError] = useState<string | null>(null);
  const download = useMutation({
    mutationFn: async () => {
      const inv = await taxInvoices.get(order.id);
      const blob = await taxInvoices.pdf(order.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = invoiceFileName(inv.invoice_number);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return inv.invoice_number;
    },
    onMutate: () => setError(null),
    onError: (e) => setError(describeTaxInvoiceError(e)),
  });
  if (!state) return null;
  return (
    <Card title={TAX_INVOICE_WORDS.title}>
      <div className="space-y-2">
        <Button variant="secondary" disabled={state !== "ready"} loading={download.isPending} onClick={() => download.mutate()}>
          {state === "ready" ? TAX_INVOICE_WORDS.button : TAX_INVOICE_WORDS.after}
        </Button>
        <p className="text-xs text-muted">{download.data ? `${download.data}. ` : ""}{TAX_INVOICE_WORDS.note}</p>
        {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      </div>
    </Card>
  );
}

/**
 * A shop's details on its tax invoices (Shop settings): the legal name as on the GST registration and the
 * invoice number prefix. The shop's staff and admins; this financial year's series keeps the prefix it began with.
 */
export function ShopTaxInvoiceCard({ storeId }: { storeId: string }) {
  const qc = useQueryClient();
  const key = ["shop-invoice-details", storeId];
  const q = useQuery({ queryKey: key, queryFn: () => taxInvoices.shopDetails(storeId) });
  if (q.error) return <Card title="Tax invoices"><p className="text-sm text-danger-ink">{describeTaxInvoiceError(q.error)}</p></Card>;
  if (!q.data) return <Spinner />;
  return <ShopTaxInvoiceForm key={`${q.data.legal_name ?? ""}:${q.data.invoice_prefix ?? ""}`} d={q.data} onSaved={(v) => qc.setQueryData(key, v)} />;
}

function ShopTaxInvoiceForm({ d, onSaved }: { d: ShopInvoiceDetails; onSaved: (v: ShopInvoiceDetails) => void }) {
  const [legal, setLegal] = useState(d.legal_name ?? "");
  const [prefix, setPrefix] = useState(d.invoice_prefix ?? "");
  const [done, setDone] = useState(false);
  const problem = legalNameProblem(legal) ?? invoicePrefixProblem(prefix);
  const save = useMutation({
    mutationFn: () => taxInvoices.setShopDetails(d.store_id, legal, prefix),
    onMutate: () => setDone(false),
    onSuccess: (v) => { setDone(true); onSaved(v); },
  });
  const changed = legal.trim() !== (d.legal_name ?? "") || prefix.trim().toUpperCase() !== (d.invoice_prefix ?? "");
  return (
    <Card title="Tax invoices" sub="Every delivered Business order gets a GST tax invoice from your shop, made on RationMart. The business downloads it from its order.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!problem) save.mutate(); }}>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Legal name (as on the GST registration)" value={legal} placeholder={d.name} maxLength={160} onChange={(e) => { setLegal(e.target.value); setDone(false); }} />
          <Field label="Invoice number prefix" value={prefix} placeholder={d.prefix_now} maxLength={6} onChange={(e) => { setPrefix(e.target.value.toUpperCase()); setDone(false); }} />
        </div>
        <p className="text-xs text-muted">
          Empty: your shop&apos;s name and code. Numbers run in one series per financial year, without gaps: {d.prefix_now}/{d.fy}/000001, 000002 and on.
          {" "}{invoiceSeriesLine(d)} A new prefix starts with next year&apos;s series (from 1 April).
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="secondary" disabled={!changed || !!problem} loading={save.isPending}>Save invoice details</Button>
          {problem && changed ? <span className="text-sm text-danger-ink">{problem}</span> : null}
          {done ? <span className="text-sm text-mint-ink">Saved.</span> : null}
          {save.error ? <span className="text-sm text-danger-ink">{describeTaxInvoiceError(save.error)}</span> : null}
        </div>
      </form>
    </Card>
  );
}
