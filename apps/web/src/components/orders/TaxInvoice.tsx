"use client";

import { TAX_INVOICE_WORDS, describeTaxInvoiceError, invoiceFileName, taxInvoiceState } from "@ration/api";
import { useMutation } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { taxInvoiceApi } from "@/lib/api";

/**
 * "Download tax invoice" on a B2B order (b2bbill build, 0155): the shop's GST tax invoice, made on RationMart,
 * as a PDF the browser saves. Off ("Tax invoice after delivery") until the order is delivered; not there for
 * other orders. The file goes to the computer's downloads; the website keeps nothing.
 */
export function TaxInvoiceButton({ order }: { order: { id: string; channel?: string | null; status?: string | null; delivered_at?: string | null } }) {
  const state = taxInvoiceState(order);
  const download = useMutation({
    mutationFn: async () => {
      const inv = await taxInvoiceApi.get(order.id);
      const blob = await taxInvoiceApi.pdf(order.id);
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
  });
  if (!state) return null;
  return (
    <div className="space-y-1">
      <Button full variant="secondary" disabled={state !== "ready"} loading={download.isPending} onClick={() => download.mutate()}>
        {state === "ready" ? TAX_INVOICE_WORDS.button : TAX_INVOICE_WORDS.after}
      </Button>
      <p className="text-caption text-muted">{download.data ? `${download.data}. ` : ""}{TAX_INVOICE_WORDS.note}</p>
      {download.error ? <p className="text-caption text-danger-ink">{describeTaxInvoiceError(download.error)}</p> : null}
    </div>
  );
}
