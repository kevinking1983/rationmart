"use client";

import type { ApplyDefaultListMode } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { useDialog } from "@/components/dialog";
import { Button, Card, Spinner } from "@/components/ui";
import { defaultLists, describeWorkError } from "@/lib/api";

const SECTION_WORD = { dark_store: "10-minute", godown: "2-day", retailer: "B2B" } as const;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * A location's Inventory page: use its section's active default list. Add only what is missing,
 * fit the listing to the list (the rest stays, not offered), or replace the listing with the list
 * (the rest removed, its stock written off). Stock of list products stays; a shop's own items are
 * never touched. A dark store or godown follows the list again after a fit or a replace; products
 * it gets with no stock wait, not offered, until their first stock comes in.
 */
export function DefaultListPanel({ storeId, storeName, adminUser, onDone }: { storeId: string; storeName: string; adminUser: boolean; onDone: (message: string, tone: "success" | "danger") => void }) {
  const ask = useDialog();
  const info = useQuery({ queryKey: ["location-default-list", storeId], queryFn: () => defaultLists.forLocation(storeId) });
  // Dark stores and godowns follow their list; shops do not.
  const follows = !!info.data && info.data.section !== "retailer";
  const fill = useMutation({
    mutationFn: () => defaultLists.fillLocation(storeId),
    onSuccess: (n) => onDone(`${plural(n, "product")} added from the default list, with its prices and no stock${follows ? " (those it offers wait for their first stock)" : ""}.`, "success"),
    onError: (e) => onDone(describeWorkError(e), "danger"),
  });
  const apply = useMutation({
    mutationFn: (mode: ApplyDefaultListMode) => defaultLists.applyToLocation(storeId, mode),
    onSuccess: (r, mode) =>
      onDone(
        (mode === "fit"
          ? `Fitted to the default list: ${r.added} added, ${r.updated} took the list's price or offered setting, ${r.stopped} not on the list are no longer offered (their stock is kept).`
          : `Replaced with the default list: ${r.added} added, ${r.updated} took the list's price or offered setting, ${r.removed} removed${r.kept_for_orders ? `; ${r.kept_for_orders} kept, not offered, because open orders hold them` : ""}.`) +
          (follows ? " This store follows the default list again." : ""),
        "success",
      ),
    onError: (e) => onDone(describeWorkError(e), "danger"),
  });

  if (info.isLoading) return <Card title="Default list"><Spinner /></Card>;
  const d = info.data;
  if (!d) return null;
  const word = SECTION_WORD[d.section];
  const added = follows ? "waiting for their first stock" : "no stock";
  if (!d.products) {
    return (
      <Card title={`The ${word} default list`}>
        <p className="text-sm">
          The {word} default list is empty.{" "}
          {adminUser ? <>Fill it in <Link href="/inventory/default-lists" className="text-primary hover:underline">Inventory › Default lists</Link>.</> : "RATION has not set it up yet."}
        </p>
      </Card>
    );
  }
  const busy = fill.isPending || apply.isPending;
  const then = follows ? <p className="mt-2">The store then follows the default list again: changes to the list reach it at once.</p> : null;
  // partner build (p30): the Console's dialogs (they were the browser's confirm() and prompt()), same
  // points and the same typed REPLACE before anything is removed.
  const fit = async () => {
    const ok = await ask.confirm({
      title: `Fit ${storeName} to the ${word} default list?`,
      body: (
        <>
          <ul className="list-disc space-y-0.5 pl-5">
            <li>{plural(d.missing, "product")} added ({added})</li>
            <li>{plural(d.to_update, "product")} take the list&apos;s price or offered setting</li>
            <li>{plural(d.not_on_list_offered, "product")} not on the list stop being offered (they stay, with their stock)</li>
          </ul>
          <p className="mt-2">Stock of the list&apos;s products stays as it is.</p>
          {then}
        </>
      ),
      confirmLabel: "Fit to the list",
    });
    if (ok) apply.mutate("fit");
  };
  const replace = async () => {
    const typed = await ask.prompt({
      title: `Replace ${storeName}'s inventory with the ${word} default list?`,
      body: (
        <>
          <ul className="list-disc space-y-0.5 pl-5">
            <li>{plural(d.not_on_list, "product")} not on the list are removed{d.not_on_list_stock ? `; the stock of ${plural(d.not_on_list_stock, "product")} is written off` : ""}</li>
            {d.not_on_list_held ? <li>{plural(d.not_on_list_held, "product")} held by open orders stay, not offered, until those orders finish</li> : null}
            <li>{plural(d.missing, "product")} added (no stock); {plural(d.to_update, "product")} take the list&apos;s price or offered setting</li>
          </ul>
          <p className="mt-2">Stock of the list&apos;s products stays. This cannot be undone.</p>
          {then}
        </>
      ),
      label: "Type REPLACE to continue",
      placeholder: "REPLACE",
      confirmLabel: "Replace with the list",
      danger: true,
    });
    if (typed?.trim().toUpperCase() === "REPLACE") apply.mutate("replace");
    // hunt-console: another word typed was dropped without a word on screen.
    else if (typed !== null) onDone("Nothing was replaced: type REPLACE to replace the inventory.", "danger");
  };
  return (
    <Card title={follows ? `Follow the ${word} default list again (${plural(d.products, "product")})` : `Use the ${word} default list (${plural(d.products, "product")})`}>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <p className="font-semibold">Add what is missing</p>
          <p className="flex-1 text-sm text-muted">Adds the {d.missing} list products not here, with the list&apos;s price and offered setting and {added}. Everything here stays as it is{follows ? " and the store stays Customised" : ""}.</p>
          <Button size="sm" variant="secondary" disabled={!d.missing} loading={fill.isPending} onClick={() => fill.mutate()}>{d.missing ? `Add ${d.missing}` : "Nothing missing"}</Button>
        </div>
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <p className="font-semibold">Fit to the list</p>
          <p className="flex-1 text-sm text-muted">
            Adds the {d.missing} missing, gives {d.to_update} the list&apos;s price or offered setting, and stops offering the {d.not_on_list_offered} RATION products not on the list.
            Nothing is removed and all stock stays.{follows ? " The store then follows the list." : ""}
          </p>
          <Button size="sm" disabled={busy} loading={apply.isPending && apply.variables === "fit"} onClick={() => void fit()}>Fit to the list</Button>
        </div>
        <div className="flex flex-col gap-2 rounded-lg border border-danger/40 p-3">
          <p className="font-semibold">Replace with the list</p>
          <p className="flex-1 text-sm text-muted">
            Removes the {d.not_on_list} RATION products not on the list{d.not_on_list_stock ? ` (stock of ${d.not_on_list_stock} written off)` : ""}, then fits the rest. Stock of the list&apos;s products stays.
            {d.not_on_list_held ? ` ${d.not_on_list_held} held by open orders stay, not offered.` : ""}{follows ? " The store then follows the list." : ""}
          </p>
          <Button size="sm" variant="danger" disabled={busy} loading={apply.isPending && apply.variables === "replace"} onClick={() => void replace()}>Replace with the list</Button>
        </div>
      </div>
      {d.own_items ? <p className="mt-2 text-xs text-muted">The shop&apos;s {plural(d.own_items, "own item")} are never changed by the default list.</p> : null}
    </Card>
  );
}
