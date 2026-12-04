// The tax-invoice request (b2bbill build, 0155).
import { assertEquals, assertRejects } from "jsr:@std/assert@1";

import { HttpError } from "../_shared/http.ts";
import { handleTaxInvoice, statusOf } from "./handler.ts";
import { sample } from "./fixture.ts";

const ORDER = "6f0f7b7c-0000-4000-8000-000000000002";

Deno.test("answers the PDF, or a link for the app", async () => {
  const kept: string[] = [];
  const deps = {
    invoice: (id: string) => Promise.resolve(id === ORDER ? sample() : null),
    link: (path: string, bytes: Uint8Array, name: string) => {
      kept.push(`${path}:${bytes.length > 0}:${name}`);
      return Promise.resolve("https://example.test/signed");
    },
  };
  const pdf = await handleTaxInvoice({ order_id: ORDER }, deps);
  assertEquals(pdf.kind, "pdf");
  assertEquals(pdf.invoiceNumber, "SBW/26-27/000001");
  const link = await handleTaxInvoice({ order_id: ORDER, as: "link" }, deps);
  assertEquals(link.kind === "link" && link.url, "https://example.test/signed");
  assertEquals(kept, ["6f0f7b7c-0000-4000-8000-000000000001.pdf:true:Tax invoice SBW-26-27-000001.pdf"]);
});

Deno.test("refuses a bad request and passes the database's refusal on", async () => {
  const deps = {
    invoice: () => Promise.reject(new HttpError(statusOf("FORBIDDEN"), "FORBIDDEN")),
    link: () => Promise.resolve(""),
  };
  const bad = await assertRejects(() => handleTaxInvoice({ order_id: "nope" }, deps), HttpError);
  assertEquals(bad.status, 400);
  await assertRejects(() => handleTaxInvoice({ order_id: ORDER, as: "zip" }, deps), HttpError, "BAD_REQUEST");
  const no = await assertRejects(() => handleTaxInvoice({ order_id: ORDER }, deps), HttpError);
  assertEquals(no.status, 403);
  const empty = await assertRejects(() => handleTaxInvoice({ order_id: ORDER }, { ...deps, invoice: () => Promise.resolve(null) }), HttpError);
  assertEquals([empty.status, empty.code], [409, "NOT_READY"]);
  assertEquals([statusOf("NOT_FOUND"), statusOf("NOT_B2B"), statusOf("SELLER_GSTIN_MISSING"), statusOf("ODD")], [404, 409, 409, 400]);
});
