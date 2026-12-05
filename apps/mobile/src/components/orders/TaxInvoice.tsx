import { TAX_INVOICE_WORDS, describeTaxInvoiceError, taxInvoiceState } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { taxInvoiceApi } from "@/lib/api/taxInvoice";
import { word } from "@ration/shared/src/words";

/**
 * "Download tax invoice" on a B2B order (b2bbill build, 0155): the shop's GST tax invoice, made on RationMart.
 * The server makes the PDF and answers a link that works for 5 minutes; the phone's browser opens it, where the
 * business can save or share it. The app keeps nothing: not the file, not the link (the phone rule). Off ("Tax
 * invoice after delivery") until the order is delivered; not there for other orders.
 */
export function TaxInvoiceButton({ order }: { order: { id: string; channel?: string | null; status?: string | null; delivered_at?: string | null } }) {
  const state = taxInvoiceState(order);
  const open = useMutation({
    mutationFn: async () => {
      const { url } = await taxInvoiceApi.link(order.id);
      await WebBrowser.openBrowserAsync(url);
    },
  });
  if (!state) return null;
  return (
    <View style={{ marginTop: 8, gap: 4 }}>
      <Button title={state === "ready" ? TAX_INVOICE_WORDS.button : TAX_INVOICE_WORDS.after} variant="secondary" fullWidth disabled={state !== "ready"} loading={open.isPending}
        onPress={() => open.mutate()} accessibilityHint={word("orders.opensThePdfIn")} />
      <Typography variant="caption" tone="muted">{TAX_INVOICE_WORDS.note}</Typography>
      {open.error ? <Typography variant="caption" tone="danger">{describeTaxInvoiceError(open.error)}</Typography> : null}
    </View>
  );
}
