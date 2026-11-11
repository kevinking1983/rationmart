"use client";

import type { ListChange } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Badge, Button, Card, Spinner, fmtDate, rupees } from "@/components/ui";
import { defaultLists, describeWorkError } from "@/lib/api";

const SECTION_WORD = { dark_store: "10-minute", godown: "2-day", retailer: "B2B" } as const;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const followingKey = (storeId: string) => ["location-following", storeId] as const;
export const listChangesKey = (storeId: string) => ["location-list-changes", storeId] as const;

const CHANGE_LABEL: Record<ListChange["change"], string> = {
  add: "Added to the list",
  remove: "Taken off the list",
  offer: "Offered on the list",
  stop: "Stopped on the list",
  price: "New list price",
  change: "Offered or stopped, and a new list price",
};

const price = (paise: number | null, ration: number) => (paise === null ? `₹${rupees(ration)} (RATION price)` : `₹${rupees(paise)}`);

const listSide = (c: ListChange) => (!c.on_list ? "Not on the list" : c.list_listed ? `Offered at ${price(c.list_price, c.ration_price)}` : "On the list, not offered");

const storeSide = (c: ListChange) =>
  !c.at_store
    ? "Not here"
    : c.store_waiting
      ? `Waiting for first stock, ${price(c.store_price, c.ration_price)}`
      : c.store_listed
        ? `Offered at ${price(c.store_price, c.ration_price)}`
        : "Here, not offered";

/** The list changes a customised store has not taken: take each one, or keep this store's own. */
function Review({ storeId, onDone }: { storeId: string; onDone: (message: string, tone: "success" | "danger") => void }) {
  const qc = useQueryClient();
  const changes = useQuery({ queryKey: listChangesKey(storeId), queryFn: () => defaultLists.changes(storeId) });
  const decide = useMutation({
    mutationFn: ({ productId, take }: { productId: string; take: boolean; name: string }) => defaultLists.decide(storeId, productId, take),
    onSuccess: (r, v) => {
      onDone(`${v.name}: ${v.take ? "change taken" : "kept as this store has it"}. ${r.left ? `${plural(r.left, "change")} left to review.` : "Nothing left to review."}`, "success");
      void qc.invalidateQueries({ queryKey: listChangesKey(storeId) });
      void qc.invalidateQueries({ queryKey: followingKey(storeId) });
    },
    onError: (e) => onDone(describeWorkError(e), "danger"),
  });
  if (changes.isLoading) return <Spinner />;
  const rows = changes.data ?? [];
  if (!rows.length) return <p className="text-sm text-muted">No new changes on the default list to review.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-muted">
          <tr><th className="py-1 pr-2">Product</th><th className="pr-2">Change</th><th className="pr-2">On the list now</th><th className="pr-2">This store now</th><th /></tr>
        </thead>
        <tbody className="divide-y divide-divider">
          {rows.map((c) => (
            <tr key={c.product_id}>
              <td className="py-2 pr-2"><span className="font-medium">{c.name}</span> <span className="text-muted">· {c.unit_label}</span></td>
              <td className="pr-2">{CHANGE_LABEL[c.change]}<span className="block text-xs text-muted">{fmtDate(c.changed_at)}{c.changed_by ? ` by ${c.changed_by}` : ""}</span></td>
              <td className="pr-2">{listSide(c)}</td>
              <td className="pr-2">{storeSide(c)}{c.at_store && c.quantity ? <span className="block text-xs text-muted">{c.quantity} in stock</span> : null}</td>
              <td className="whitespace-nowrap py-2">
                <Button size="sm" loading={decide.isPending && decide.variables?.productId === c.product_id && decide.variables.take} disabled={decide.isPending} onClick={() => decide.mutate({ productId: c.product_id, take: true, name: c.name })}>Take this change</Button>
                <Button size="sm" variant="ghost" className="ml-1" loading={decide.isPending && decide.variables?.productId === c.product_id && !decide.variables.take} disabled={decide.isPending} onClick={() => decide.mutate({ productId: c.product_id, take: false, name: c.name })}>Keep ours</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted">Taking a change gives this product the list&apos;s offered setting and price here (a product new here waits for its first stock). Stock stays as it is. The store stays Customised until you follow the default list again.</p>
    </div>
  );
}

/**
 * A dark store's or godown's place against its section's active default list: "Following the
 * default list" (changes to it arrive at once), or "Customised" with the list changes since then,
 * a Review of them one by one, and "Follow the default list again".
 */
export function ListFollowing({ storeId, onFollowAgain, onDone }: { storeId: string; onFollowAgain: () => void; onDone: (message: string, tone: "success" | "danger") => void }) {
  const info = useQuery({ queryKey: followingKey(storeId), queryFn: () => defaultLists.following(storeId) });
  const [reviewing, setReviewing] = useState(false);
  const f = info.data;
  if (info.isLoading) return <Spinner />;
  if (info.error) return <p className="text-sm text-danger">{describeWorkError(info.error)}</p>;
  if (!f || f.follows === null) return null;
  const word = SECTION_WORD[f.section];
  if (f.follows) {
    return (
      <div className="rounded-card border border-success bg-success-tint p-3 text-sm">
        <p><Badge value="delivered" label="Following the default list" /> <span className="ml-1">This store follows the {word} default list ({plural(f.list_products ?? 0, "product")}): changes to the list reach it at once.</span></p>
        <p className="mt-1 text-xs text-muted">Offering or stopping an item here, or giving it a store price, makes this store Customised: it then keeps its own list and you review list changes here. Stock and rack changes do not.</p>
      </div>
    );
  }
  const n = f.new_changes ?? 0;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge value="placed" label="Customised" />
        <span className="flex-1">
          This store keeps its own list and does not take changes to the {word} default list by itself.
          {f.customised_at ? ` Since ${fmtDate(f.customised_at)}${f.customised_by ? ` (${f.customised_by})` : ""}${f.reason ? `: ${f.reason}.` : "."}` : ""}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{n ? `${plural(n, "new change")} on the default list` : "No new changes on the default list"}</span>
        <Button size="sm" variant="secondary" disabled={!n && !reviewing} onClick={() => setReviewing(!reviewing)}>{reviewing ? "Close review" : "Review"}</Button>
        <Button size="sm" onClick={onFollowAgain}>Follow the default list again</Button>
        {f.differences ? <span className="text-xs text-muted">{plural(f.differences, "product")} differ from the list now.</span> : null}
      </div>
      {reviewing ? <div className="mt-3"><Review storeId={storeId} onDone={onDone} /></div> : null}
    </Card>
  );
}
