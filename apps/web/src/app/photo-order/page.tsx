"use client";

import { codBlockedText, describeOrderError, formatSlot, gstinValid, slotLabel } from "@ration/api";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { StoreGate } from "@/components/catalog/StoreGate";
import { BusinessProfileCard } from "@/components/checkout/BusinessProfileCard";
import { Button, Card, TextField } from "@/components/ui";
import { b2bApi, queryKeys, sectionsApi } from "@/lib/api";
import { useMyDues } from "@/lib/door";
import { usePaymentOptions } from "@/lib/payments";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";

const MAX_PHOTOS = 5;

function PhotoOrder({ storeId }: { storeId: string }) {
  const router = useRouter();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const { location, section, store } = useLocation();
  // A list photo handed over from Shopping list to cart (the AI could not read it well).
  const [files, setFiles] = useState<File[]>(() => {
    const pending = usePendingPhoto.getState().file;
    return pending ? [pending] : [];
  });
  useEffect(() => () => usePendingPhoto.getState().set(null), []);
  const [note, setNote] = useState("");
  const [chosen, setPay] = useState<"cod" | "upi">("cod");
  const onlineOk = usePaymentOptions().online;
  // Open dues turn cash on delivery off (0073).
  const dues = useMyDues();
  const codOff = !!dues.data?.cod_blocked;
  const pay = chosen === "cod" && codOff && onlineOk ? "upi" : chosen;
  const [slot, setSlot] = useState<string | null>(null);
  const twoDay = section === "two_day";
  const slots = useQuery({ queryKey: queryKeys.slots(storeId), queryFn: () => sectionsApi.slots(storeId), enabled: twoDay });
  const business = useQuery({ queryKey: queryKeys.business(userId), queryFn: () => b2bApi.businessProfile(userId), enabled: section === "b2b" && !!userId });

  const submit = useMutation({
    mutationFn: async () => {
      if (!location?.addressId) throw new Error("Choose a saved delivery address first (with your house or flat number).");
      if (!files.length) throw new Error("Add a photo of your list.");
      if (twoDay && !slot) throw new Error("Choose a delivery slot.");
      return b2bApi.createPhotoRequest(
        userId,
        { store_id: storeId, address_id: location.addressId, note: note.trim() || null, payment_method: pay, slot_start: twoDay ? slot : null },
        files.map((f) => ({ body: f, contentType: f.type || "image/jpeg" })),
      );
    },
    onSuccess: () => router.replace("/account/orders?photo=1"),
  });

  if (section === "b2b" && business.isSuccess && !gstinValid(business.data?.gstin)) {
    return <div className="mt-6 max-w-2xl"><BusinessProfileCard footer="B2B orders need your business name and GSTIN. Save them once and they are used for every B2B order." /></div>;
  }

  return (
    <div className="max-w-2xl space-y-4 py-6">
      <h1 className="text-2xl font-bold">Order with a photo of your list</h1>
      <p className="text-sm text-muted">
        Take a clear photo of your handwritten list. {store?.name ?? "The store"} builds the bill from it; you check the items and total and accept before anything is final.
      </p>
      <Card>
        <label className="block text-sm font-semibold" htmlFor="photos">Photos (up to {MAX_PHOTOS})</label>
        <input id="photos" type="file" accept="image/*" capture="environment" multiple className="mt-2 block w-full text-sm"
          onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS))} />
        {files.length ? <p className="mt-2 text-xs text-muted">{files.map((f) => f.name).join(", ")}</p> : null}
      </Card>
      {twoDay ? (
        <Card>
          <h2 className="font-semibold">Delivery slot</h2>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {slots.data?.map((s) => (
              <button key={s.slot_start} type="button" disabled={s.remaining < 1} onClick={() => setSlot(s.slot_start)} aria-pressed={slot === s.slot_start}
                className={`rounded-xl border p-3 text-left text-sm ${slot === s.slot_start ? "border-primary bg-primary-tint" : "border-border"} disabled:opacity-50`}>
                {formatSlot(s)}
                <span className="block text-xs text-muted">{slotLabel(s)}</span>
              </button>
            ))}
          </div>
        </Card>
      ) : null}
      <Card>
        <h2 className="font-semibold">Payment</h2>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          {codOff && dues.data ? <p className="w-full text-danger">{codBlockedText(dues.data)} <Link href="/account/dues" className="font-semibold text-primary">Pay dues</Link></p> : null}
          {(["cod", "upi"] as const).filter((m) => (onlineOk || m === "cod") && !(m === "cod" && codOff)).map((m) => (
            <label key={m} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 ${pay === m ? "border-primary bg-primary-tint" : "border-border"}`}>
              <input type="radio" name="pay" checked={pay === m} onChange={() => setPay(m)} className="accent-primary" />
              {m === "cod" ? "Pay on delivery (cash or UPI)" : "Pay online when I accept the bill"}
            </label>
          ))}
        </div>
        <div className="mt-3">
          <TextField name="note" placeholder="Anything we should know? (brands you prefer, substitutes)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </div>
      </Card>
      {submit.error ? <p className="text-sm text-danger">{describeOrderError(submit.error)}</p> : null}
      <Button variant="accent" size="lg" full loading={submit.isPending} onClick={() => submit.mutate()}>Send my list</Button>
      <p className="text-center text-xs text-muted">Delivering to {location?.label ?? "your address"}. <Link href="/account/orders" className="underline">Your orders</Link></p>
    </div>
  );
}

export default function PhotoOrderPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/photo-order");
  }, [status, router]);
  return <StoreGate>{(storeId) => <PhotoOrder storeId={storeId} />}</StoreGate>;
}
