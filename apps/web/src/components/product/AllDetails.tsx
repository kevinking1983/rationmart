"use client";

import { looseDetailsLine, productDetailRows, type Freshness, type Product, type ProductDetails } from "@ration/api";
import { formatInr } from "@ration/shared";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { Sheet } from "@/components/home/Sheet";
import { useCompany } from "@/lib/discover";
import { word } from "@ration/shared/src/words";

const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** The rows the product's own data backs (pack and law details, 0109); nothing invented. */
export const detailRows = (d: ProductDetails | null | undefined): [string, string][] => {
  if (!d?.kind) return [];
  const basin = d.kind === "loose" && d.basin_best_before ? dateText(d.basin_best_before) : null;
  return productDetailRows(d, basin);
};

/** "At a glance" chips: only facts the data has (net quantity, best before, country, diet). */
export const glanceOf = (p: Pick<Product, "unit_label" | "is_veg">, d: ProductDetails | null | undefined): { k: string; v: string; sub?: string }[] => {
  const out: { k: string; v: string; sub?: string }[] = [];
  out.push({ k: word("product.netQuantity"), v: d?.net_quantity || p.unit_label });
  const best = d?.kind === "loose" && d.basin_best_before ? dateText(d.basin_best_before) : d?.best_before;
  if (best) out.push({ k: word("product.bestBefore"), v: best.replace(/ from packing$/i, ""), sub: /from packing$/i.test(best) ? word("product.fromPacking") : undefined });
  if (d?.country_of_origin) out.push({ k: word("product.madeIn"), v: d.country_of_origin });
  if (p.is_veg != null) out.push({ k: word("common.diet"), v: p.is_veg ? word("common.vegetarian") : word("common.nonVegetarian") });
  return out;
};

function Section({ title, children, open: startOpen = true }: { title: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <section className="mt-3 overflow-hidden rounded-box border border-line bg-card">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full cursor-pointer items-center justify-between px-3.5 py-3 text-left text-card-title font-extrabold">
        {title}<span aria-hidden className="text-muted">{open ? "▴" : "▾"}</span>
      </button>
      {open ? children : null}
    </section>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl>
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[120px_1fr] gap-2.5 border-t border-line-soft px-3.5 py-2 text-caption leading-relaxed">
          <dt className="font-semibold text-muted">{k}</dt><dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * All details (the mockup's ProductInfo sheet): at a glance, why it's in our picks (the description),
 * the pack's details (net quantity, maker, address, country, best before, customer care), our promise,
 * who sells it, and "the pack is right if it differs". Only rows with data.
 */
export function AllDetails({ open, onClose, product, details, fresh, footer }: {
  open: boolean;
  onClose: () => void;
  product: Product;
  details: ProductDetails | null | undefined;
  fresh: Freshness | null | undefined;
  footer?: ReactNode;
}) {
  const company = useCompany();
  const rows = detailRows(details);
  const glance = glanceOf(product, details);
  return (
    <Sheet open={open} onClose={onClose} title={word("product.allProductDetails")} subtitle={`${product.name} · ${product.unit_label} · ${formatInr(product.price)}`} wide footer={footer} bodyClass="bg-page px-3 pb-4 pt-1">
      <Section title={word("product.atAGlance")}>
        <div className="grid grid-cols-2 gap-2 px-3.5 pb-3.5 sm:grid-cols-3">
          {glance.map((g) => <div key={g.k} className="rounded-card bg-sunken px-2.5 py-2"><span className="block text-micro font-semibold text-muted">{g.k}</span><b className="text-label">{g.v}</b></div>)}
        </div>
      </Section>
      {product.description ? (
        <Section title={word("product.whyItSIn")}>
          <p className="border-t border-line-soft px-3.5 py-3 text-caption leading-relaxed">{product.description}</p>
        </Section>
      ) : null}
      {rows.length ? (
        <Section title={word("common.productDetails")}>
          {details?.kind === "loose" ? <p className="border-t border-line-soft px-3.5 py-2 text-caption text-muted">{looseDetailsLine(details)}</p> : null}
          <Rows rows={[...rows, ...(product.brand_name ? [["Brand", product.brand_name] as [string, string]] : [])]} />
        </Section>
      ) : null}
      <Section title={word("product.ourPromise")}>
        <Rows rows={[
          ["Fresh promise", fresh ? `At least ${fresh.days} day${fresh.days === 1 ? "" : "s"} before its expiry date when it reaches you. Not right? Report it from the order within 24 hours.` : "Not right when it arrives? Report it from the order within 24 hours."],
          ["Refunds", "Always back to how you paid."],
        ]} />
      </Section>
      <Section title={word("product.soldBy")}>
        <Rows rows={[
          ["Seller", `${company.legalName} (${company.brand}), Hyderabad`],
          ["Seller FSSAI", company.fssai ?? (company.fssaiApplied ? "Applied for; the number appears here once issued" : "Shown here once issued")],
          ...(details?.store_fssai && details.store_fssai !== company.fssai ? [["Store FSSAI", details.store_fssai] as [string, string]] : []),
        ]} />
      </Section>
      <div className="mt-3 rounded-box bg-mint px-3.5 py-3 text-caption leading-relaxed">
        <b>{word("product.goodToKnow")}</b>{word("product.weKeepTheseDetails")}
      </div>
      <p className="mt-3 px-1 text-caption text-muted">
        {word("product.questionsAboutThisProduct2")}<Link href="/assistant" className="font-bold text-primary-ink underline">{word("product.askOurAssistant")}</Link>{word("product.orWriteTo")}<a href={`mailto:${company.supportEmail}`} className="font-bold text-primary-ink underline">{company.supportEmail}</a>.
      </p>
    </Sheet>
  );
}
