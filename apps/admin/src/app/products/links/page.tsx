"use client";

import type { ProductRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ProductPicker } from "@/components/product-picker";
import { useDialog } from "@/components/dialog";
import { EmptyState, NotForRole, PageHead } from "@/components/page-head";
import { Button, Card, Spinner, Table } from "@/components/ui";
import { describeError, subs } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";

type Kind = "pack_size" | "equivalent" | "complement";
const KIND: Record<Kind, string> = { pack_size: "Same item, other pack size", equivalent: "Equivalent (other brand)", complement: "Goes with it" };

/** Which products relate: used for substitutions when an item runs out (pack sizes, equivalents). */
export default function ProductLinksPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [product, setProduct] = useState<ProductRow | null>(null);
  const links = useQuery({ queryKey: ["product-links", product?.id], queryFn: () => subs.links(product!.id), enabled: !!product });
  const candidates = useQuery({ queryKey: ["link-candidates", product?.id], queryFn: () => subs.candidates(product!.id), enabled: !!product });
  const [error, setError] = useState<string | null>(null);
  const link = useMutation({
    mutationFn: ({ related, kind, remove }: { related: string; kind: Kind; remove?: boolean }) => subs.link(product!.id, related, kind, remove),
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ["product-links", product?.id] }); void qc.invalidateQueries({ queryKey: ["link-candidates", product?.id] }); },
    onError: (e) => setError(describeError(e)),
  });
  if (!adminUser) return <NotForRole crumbs={["Main"]} title="Product links" />;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHead crumbs={["Main", { label: "Products", href: "/products" }]} title="Product links" sub="When an item runs out, store staff can offer a linked pack size or equivalent, within each customer&apos;s choice. Pack sizes and equivalents link both ways." />
      <Card>{product ? <p className="text-sm">Linking <b>{product.name}</b> <span className="text-muted">· {product.item_code} · {product.unit_label}</span> <button className="ml-2 text-xs font-bold text-primary-ink underline" onClick={() => setProduct(null)}>choose another</button></p> : <ProductPicker label="Product" onPick={setProduct} />}</Card>
      {error ? <p className="rounded-box border border-danger bg-danger-tint px-4 py-3 text-sm text-danger-ink">{error}</p> : null}
      {product ? (
        <>
          <Card title="Linked now">
            {links.isLoading ? <Spinner /> : links.data?.length ? (
              <ul className="divide-y divide-line-soft text-sm">
                {links.data.map((l) => (
                  <li key={`${l.related_id}:${l.kind}`} className="flex items-center gap-3 py-2">
                    <span className="font-mono text-xs text-muted">{l.products?.item_code}</span>
                    <span className="font-bold">{l.products?.name} <span className="text-muted">· {l.products?.unit_label}</span></span>
                    <span className="text-xs text-muted">{KIND[l.kind]}</span>
                    {/* console2 build (p30): Unlink asks first (it used to go at once). */}
                    <button className="ml-auto text-xs font-bold text-danger-ink" onClick={async () => { if (await ask.confirm({ title: `Unlink ${l.products?.name ?? "this product"}?`, body: `It stops being offered as "${KIND[l.kind]}" when ${product.name} runs out.${l.kind === "complement" ? "" : " The link goes both ways, so it is removed both ways."}`, confirmLabel: "Unlink", danger: true })) link.mutate({ related: l.related_id, kind: l.kind, remove: true }); }}>Unlink</button>
                  </li>
                ))}
              </ul>
            ) : <EmptyState compact title="Nothing linked yet" hint="Link a pack size, an equivalent or something that goes with it below." />}
          </Card>
          <Card title="Possible links (same category: similar name or same brand)">
            {candidates.isLoading ? <Spinner /> : candidates.isSuccess && !candidates.data.length ? <EmptyState compact title="No similar items found" hint="Use the search below." /> : (
              <Table head={["Item", "Price", "Same brand", "", "", ""]}>
                {(candidates.data ?? []).map((c) => (
                  <tr key={c.product_id}>
                    <td className="px-3 py-2"><span className="font-bold">{c.name}</span> <span className="block text-xs text-muted">{c.item_code} · {c.unit_label}</span></td>
                    <td className="px-3 py-2">{formatInr(c.price)}</td>
                    <td className="px-3 py-2">{c.same_brand ? "Yes" : "—"}</td>
                    {(Object.keys(KIND) as Kind[]).map((k) => (
                      <td key={k} className="px-1 py-2 text-right">
                        {c.linked.includes(k) ? <span className="text-xs text-mint-ink">{KIND[k]} ✓</span>
                          : <Button size="sm" variant="secondary" onClick={() => link.mutate({ related: c.product_id, kind: k })}>{k === "pack_size" ? "Pack size" : k === "equivalent" ? "Equivalent" : "Goes with"}</Button>}
                      </td>
                    ))}
                  </tr>
                ))}
              </Table>
            )}
            <div className="mt-3"><ProductPicker label="Link any other product as an equivalent" exclude={[product.id]} onPick={(p) => link.mutate({ related: p.id, kind: "equivalent" })} /></div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
