"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { MAX_PHOTO_BYTES, PHOTO_TYPES, textarea } from "@/components/support";
import { PageHead } from "@/components/page-head";
import { Button, Card, Select, Spinner } from "@/components/ui";
import { describeDeskError, qk, supportApi } from "@/lib/api";
import { useWorkLocations } from "@/lib/shop";
import { useAuth } from "@/stores/auth";

/** A store staff member reports a stock problem at one of their locations. */
export default function NewStoreTicketPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const headerStore = useAuth((s) => s.storeId);
  const { locations, isLoading } = useWorkLocations();
  const topics = useQuery({ queryKey: [...qk.supportPlaybooks, "store"], queryFn: () => supportApi.playbooks("store"), staleTime: 10 * 60_000 });
  const [f, setF] = useState({ store_id: "", category: "", body: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const storeId = f.store_id || (locations.some((l) => l.id === headerStore) ? headerStore! : locations[0]?.id ?? "");
  const topic = topics.data?.find((t) => t.category === f.category);

  const send = useMutation({
    mutationFn: () => {
      if (!storeId) throw new Error("Choose the location");
      if (!topic) throw new Error("Choose what the problem is");
      if (!f.body.trim()) throw new Error("Describe the problem: products, quantities, supplier bill number");
      if (topic.photo_required && !files.length) throw new Error("Add a photo (the bill, or the damaged goods)");
      if (files.length > 5) throw new Error("Attach up to 5 photos");
      for (const file of files) {
        if (!PHOTO_TYPES.includes(file.type)) throw new Error(`${file.name} is not a JPG, PNG or WebP image`);
        if (file.size > MAX_PHOTO_BYTES) throw new Error(`${file.name} is over 8 MB`);
      }
      return supportApi.createStoreTicket(userId, { store_id: storeId, category: topic.category, body: f.body.trim() }, files.map((file) => ({ body: file, contentType: file.type })));
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ["store-tickets"] });
      router.push(`/store-support/${id}`);
    },
    onError: (e) => setError(describeDeskError(e)),
  });

  if (isLoading || topics.isLoading) return <Spinner />;
  return (
    <div className="max-w-2xl space-y-4">
      <PageHead crumbs={[{ label: "Store support", href: "/store-support" }]} title="Report a store problem" sub="Tell support what is wrong at the location. They answer here and you can follow it on Store support." />
      <Card>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setError(null); send.mutate(); }}>
          <Select label="Location" value={storeId} onChange={(e) => setF({ ...f, store_id: e.target.value })}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
          <Select label="What is it about?" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            <option value="">Choose…</option>
            {(topics.data ?? []).map((t) => <option key={t.category} value={t.category}>{t.customer_label}</option>)}
          </Select>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Details</span>
            <textarea
              value={f.body}
              onChange={(e) => setF({ ...f, body: e.target.value })}
              rows={5}
              maxLength={4000}
              className={textarea}
              placeholder="Which products and how many. For goods received: the supplier and bill number. For moving stock: where it goes."
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Photos{topic?.photo_required ? " (needed)" : " (optional)"}</span>
            <input
              type="file"
              multiple
              accept={PHOTO_TYPES.join(",")}
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-primary-ink file:bg-card file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-primary-ink"
            />
          </label>
          <Button type="submit" loading={send.isPending}>Send to support</Button>
          {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
        </form>
      </Card>
    </div>
  );
}
