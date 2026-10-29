"use client";

import { describeAiError, type ListToCart } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AiLabel, useAiFeature } from "@/components/ai";
import { StoreGate } from "@/components/catalog/StoreGate";
import { Button, Card } from "@/components/ui";
import { aiApi, catalogApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { MAX_PER_LINE, useCart } from "@/stores/cart";

type Choice = { productId: string | null; packs: number };

const firstAvailable = (line: ListToCart["lines"][number]) => line.candidates.find((c) => c.available)?.product_id ?? null;

const readImage = (file: File) =>
  new Promise<{ media_type: "image/jpeg" | "image/png" | "image/webp"; data: string }>((resolve, reject) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return reject(new Error("Choose a JPG, PNG or WebP photo."));
    if (file.size > 4_500_000) return reject(new Error("The photo is too large. Take it again at a lower size."));
    const reader = new FileReader();
    reader.onload = () => resolve({ media_type: file.type as "image/jpeg", data: String(reader.result).replace(/^data:[^,]*,/, "") });
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.readAsDataURL(file);
  });

function ListToCartForm({ storeId }: { storeId: string }) {
  const router = useRouter();
  const add = useCart((s) => s.add);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ id: string; output: ListToCart } | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [error, setError] = useState<string | null>(null);

  const read = useMutation({
    mutationFn: async () => {
      if (!text.trim() && !file) throw new Error("Type your list or add a photo of it.");
      return aiApi.listToCart(storeId, { text: text.trim() || undefined, image: file ? await readImage(file) : undefined });
    },
    onSuccess: (r) => {
      setResult({ id: r.recommendation_id, output: r.output });
      setChoices(r.output.lines.map((l) => ({ productId: firstAvailable(l), packs: l.packs })));
    },
    onError: (e) => setError(describeAiError(e)),
  });

  const addToCart = useMutation({
    mutationFn: async () => {
      if (!result) return;
      const picked = choices.filter((c) => c.productId);
      const products = await catalogApi.byIds(storeId, picked.map((c) => c.productId!));
      for (const c of picked) {
        const p = products.find((x) => x.id === c.productId);
        if (!p) continue;
        for (let i = 0; i < Math.min(c.packs, MAX_PER_LINE); i++) add(p, storeId);
      }
      // The customer chose: record whether they kept the suggestions as they were.
      const unchanged = result.output.lines.every((l, i) => choices[i].productId === firstAvailable(l) && choices[i].packs === l.packs);
      await aiApi.decide(result.id, unchanged ? "accepted" : "edited").catch(() => {});
    },
    onSuccess: () => router.push("/checkout"),
    onError: (e) => setError(describeAiError(e)),
  });

  const discard = () => {
    if (result) void aiApi.decide(result.id, "rejected").catch(() => {});
    setResult(null);
  };
  const setChoice = (i: number, patch: Partial<Choice>) => setChoices((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const chosen = choices.filter((c) => c.productId).length;

  return (
    <div className="max-w-2xl space-y-4 py-6">
      <h1 className="text-2xl font-bold">Shopping list to cart</h1>
      <p className="text-sm text-muted">
        Type or paste your list, or add a photo of it, in Telugu, Hindi or English. RATION&apos;s AI suggests a matching item for each line; you choose what goes in your cart.
      </p>
      {!result ? (
        <Card className="space-y-3">
          <label className="block text-sm font-semibold" htmlFor="list">Your list</label>
          <textarea id="list" value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={3000}
            placeholder={"Toor dal 1 kg\nAtta 5 kg\nPaalu 2\nTomatoes"}
            className="w-full rounded-lg border border-border bg-surface p-2 text-sm outline-none focus:border-primary" />
          <label className="block text-sm font-semibold" htmlFor="list-photo">Or a photo of your list</label>
          <input id="list-photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="block w-full text-sm"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <p className="text-xs text-muted">Leave out phone numbers and addresses; only the list is read.</p>
          {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
          <Button loading={read.isPending} onClick={() => { setError(null); read.mutate(); }}>Read my list</Button>
        </Card>
      ) : (
        <Card className="space-y-3">
          <AiLabel>Suggested by AI. Check each item; nothing is added until you press Add to cart.</AiLabel>
          <ul className="divide-y divide-border">
            {result.output.lines.map((l, i) => (
              <li key={i} className="space-y-2 py-3">
                <p className="text-sm"><span className="font-semibold">{l.as_written}</span>{l.quantity !== null ? <span className="text-muted"> · {l.quantity}{l.unit ? ` ${l.unit}` : ""}</span> : null}</p>
                {l.candidates.length === 0 ? (
                  <p className="text-sm text-muted">No match at this store. <Link className="text-primary underline" href={`/search?q=${encodeURIComponent(l.search_terms[0] ?? l.as_written)}`}>Search for it</Link></p>
                ) : (
                  <fieldset className="space-y-1">
                    <legend className="sr-only">Item for {l.as_written}</legend>
                    {l.candidates.map((c) => (
                      <label key={c.product_id} className={`flex items-center gap-2 text-sm ${c.available ? "" : "opacity-60"}`}>
                        <input type="radio" name={`line-${i}`} disabled={!c.available} checked={choices[i]?.productId === c.product_id} onChange={() => setChoice(i, { productId: c.product_id })} />
                        <span className="flex-1">{c.name}{c.brand ? ` · ${c.brand}` : ""} <span className="text-muted">· {c.unit}</span></span>
                        <span>{c.available ? formatInr(c.price) : "Out of stock"}</span>
                      </label>
                    ))}
                    <label className="flex items-center gap-2 text-sm text-muted">
                      <input type="radio" name={`line-${i}`} checked={choices[i]?.productId === null} onChange={() => setChoice(i, { productId: null })} />
                      Skip this line
                    </label>
                  </fieldset>
                )}
                {choices[i]?.productId ? (
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-muted">Packs</span>
                    <Button size="sm" variant="secondary" aria-label={`Fewer packs of ${l.as_written}`} onClick={() => setChoice(i, { packs: Math.max(1, choices[i].packs - 1) })}>−</Button>
                    <span aria-live="polite" className="w-6 text-center">{choices[i].packs}</span>
                    <Button size="sm" variant="secondary" aria-label={`More packs of ${l.as_written}`} onClick={() => setChoice(i, { packs: Math.min(MAX_PER_LINE, choices[i].packs + 1) })}>+</Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {result.output.unreadable.length ? <p className="text-sm text-muted">Could not read: {result.output.unreadable.join(", ")}</p> : null}
          {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!chosen} loading={addToCart.isPending} onClick={() => { setError(null); addToCart.mutate(); }}>Add {chosen} item{chosen === 1 ? "" : "s"} to cart</Button>
            <Button variant="ghost" onClick={discard}>Discard</Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function Gate() {
  const on = useAiFeature("list_to_cart");
  if (!on) return <Card className="mt-6"><p>This feature is not available yet. Search for items, or <Link className="text-primary underline" href="/photo-order">order with a photo of your list</Link>.</p></Card>;
  return <StoreGate>{(storeId) => <ListToCartForm storeId={storeId} />}</StoreGate>;
}

export default function ListPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/list");
  }, [status, router]);
  return <Gate />;
}
