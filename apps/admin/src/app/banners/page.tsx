"use client";

import type { BannerRow } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import { useState } from "react";

import { PromoTargeting, promoDates, promoReachText, type PromoReach } from "@/components/promo-targeting";
import { useDialog } from "@/components/dialog";
import { EmptyState, PageHead, Tag } from "@/components/page-head";
import { Button, Card, Checkbox, Field, Select, Spinner } from "@/components/ui";
import { admin, describeError, qk } from "@/lib/api";

export default function BannersPage() {
  const qc = useQueryClient();
  const ask = useDialog();
  const banners = useQuery({ queryKey: qk.banners, queryFn: admin.banners.list });
  const categories = useQuery({ queryKey: qk.categories, queryFn: admin.categories.list });
  const [f, setF] = useState<Partial<BannerRow> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: qk.banners });
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list });
  const reach: PromoReach = { starts_at: f?.starts_at ?? null, ends_at: f?.ends_at ?? null, store_ids: f?.store_ids ?? [], pincodes: f?.pincodes ?? [], sections: f?.sections ?? [], new_customers: f?.new_customers ?? false, inactive_days: f?.inactive_days ?? null };
  const save = useMutation({
    mutationFn: () => {
      if (reach.starts_at && reach.ends_at && reach.ends_at <= reach.starts_at) throw new Error("The end must be after the start.");
      return admin.banners.upsert({ ...f, ...reach, image_url: f?.image_url ?? "", sort_order: f?.sort_order ?? 0, is_active: f?.is_active ?? true });
    },
    onSuccess: () => { refresh(); setF(null); },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : describeError(e)),
  });
  const storeName = (id: string) => stores.data?.find((s) => s.id === id)?.code ?? "a store";
  // console2 build (p30): Delete used to fail without a word; now it says why.
  const [listError, setListError] = useState<string | null>(null);
  const remove = useMutation({ mutationFn: (id: string) => admin.banners.remove(id), onSuccess: () => { setListError(null); refresh(); }, onError: (e) => setListError(`The banner could not be deleted: ${describeError(e)}`) });
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Main"]} title="Banners" sub="The pictures at the top of Home in the app and on the website, in their sort order."
        actions={<Button onClick={() => setF({ title: "", image_url: "", target_type: "category", target_id: "", sort_order: (banners.data?.length ?? 0) + 1, is_active: true })}>+ New banner</Button>} />
      {f ? (
        <Card title={f.id ? "Edit banner" : "New banner"}>
          <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (!f.image_url) return setError("Upload an image first"); save.mutate(); }}>
            <Field label="Title (accessibility)" value={f.title ?? ""} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <Field label="Sort order" value={String(f.sort_order ?? 0)} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) || 0 })} inputMode="numeric" />
            <Select label="Links to" value={f.target_type ?? ""} onChange={(e) => setF({ ...f, target_type: e.target.value || null, target_id: "" })}><option value="">Nothing</option><option value="category">Category</option><option value="product">Product (slug)</option></Select>
            {f.target_type === "category" ? <Select label="Category" value={f.target_id ?? ""} onChange={(e) => setF({ ...f, target_id: e.target.value })}><option value="">Choose…</option>{(categories.data ?? []).map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}</Select> : f.target_type === "product" ? <Field label="Product slug" value={f.target_id ?? ""} onChange={(e) => setF({ ...f, target_id: e.target.value })} /> : <span />}
            <div className="md:col-span-2"><PromoTargeting key={f.id ?? "new"} value={reach} onChange={(r) => setF({ ...f, ...r })} newLabel="Customers with no order yet" /></div>
            <div className="flex items-center gap-4 md:col-span-2">
              <Checkbox label="Active" checked={f.is_active ?? true} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />
              <label className="cursor-pointer text-sm text-primary-ink">{uploading ? "Uploading…" : f.image_url ? "Replace image" : "Upload image (2.4:1)"}<input type="file" accept="image/*" className="hidden" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; setUploading(true); try { setF({ ...f, image_url: await admin.uploadImage("banners", file, `banner-${Date.now()}.${file.name.split(".").pop()}`) }); } catch (err) { setError(describeError(err)); } finally { setUploading(false); } }} /></label>
              {f.image_url ? <Image src={f.image_url} alt="" width={160} height={66} className="h-16 w-40 rounded object-cover" unoptimized /> : null}
            </div>
            {error ? <p className="text-sm text-danger-ink md:col-span-2">{error}</p> : null}
            <div className="flex gap-2 md:col-span-2"><Button type="submit" loading={save.isPending}>Save</Button><Button type="button" variant="ghost" onClick={() => setF(null)}>Cancel</Button></div>
          </form>
        </Card>
      ) : null}
      {listError ? <p role="alert" className="rounded-box border border-danger bg-danger-tint px-4 py-3 text-sm text-danger-ink">{listError}</p> : null}
      {banners.isLoading ? <Spinner /> : !banners.data?.length ? <EmptyState title="No banners yet" hint={<>Add one with + New banner; Home shows no banner row until then.</>} /> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(banners.data ?? []).map((b) => (
            <div key={b.id} className="rounded-box border border-line bg-card p-3">
              <Image src={b.image_url} alt={b.title ?? ""} width={400} height={166} className="aspect-[2.4] w-full rounded-lg object-cover" unoptimized />
              <div className="mt-2 flex items-center justify-between text-sm"><span><span className="font-bold">{b.title || "Untitled"}</span> · #{b.sort_order} {b.is_active ? null : <Tag tone="grey">Hidden</Tag>}<span className="block text-xs text-muted">{promoDates(b.starts_at, b.ends_at)} · {promoReachText(b, storeName, "new customers")}</span></span><span className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => { setF(b); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button><Button size="sm" variant="ghost" loading={remove.isPending && remove.variables === b.id} onClick={async () => { if (await ask.confirm({ title: `Delete the banner${b.title ? ` "${b.title}"` : ""}?`, body: "It leaves Home in the app and on the website at once.", confirmLabel: "Delete", danger: true })) remove.mutate(b.id); }}>Delete</Button></span></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
