/**
 * POST /tax-invoice  Body: { order_id, as?: "pdf" | "link" }   (logged in: the buyer, the shop's staff, support, admins)
 * The GST tax invoice of a delivered B2B order as a PDF (b2bbill build, 0155): "Download tax invoice" on the order
 * page in the app, on the website and in the Console. public.tax_invoice, called with the asking person's own login,
 * decides who may read it and issues it if the delivery did not. "pdf" answers the file (website, Console);
 * "link" keeps it in the private bucket tax-invoices and answers a link that works for 5 minutes (the app opens it
 * in the phone's viewer; nothing is kept on the phone).
 */
import { createClient } from "npm:@supabase/supabase-js@2";

import { corsHeaders, errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { handleTaxInvoice, statusOf } from "./handler.ts";

const LINK_SECONDS = 300;

Deno.serve(timed("tax-invoice", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    await requireUser(req);
    const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false },
    });
    const answer = await handleTaxInvoice(await req.json().catch(() => null), {
      invoice: async (orderId) => {
        const { data, error } = await db.rpc("tax_invoice", { p_order_id: orderId });
        if (error) {
          const code = error.message.split(":")[0] || "FORBIDDEN";
          throw new HttpError(statusOf(code), /^[A-Z_]+$/.test(code) ? code : "INTERNAL");
        }
        return data;
      },
      link: async (path, bytes, fileName) => {
        const bucket = adminClient().storage.from("tax-invoices");
        const up = await bucket.upload(path, bytes, { contentType: "application/pdf", upsert: true });
        if (up.error) throw new Error(up.error.message);
        const signed = await bucket.createSignedUrl(path, LINK_SECONDS, { download: fileName });
        if (signed.error || !signed.data?.signedUrl) throw new Error(signed.error?.message ?? "NO_LINK");
        return signed.data.signedUrl;
      },
    });
    if (answer.kind === "link") return json({ url: answer.url, file_name: answer.fileName, invoice_number: answer.invoiceNumber });
    return new Response(answer.bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${answer.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}));
