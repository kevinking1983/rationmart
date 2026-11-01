"use client";

import { useRouter } from "next/navigation";
import { Suspense, useEffect } from "react";

import { useAiFeature } from "@/components/ai";
import { ShoppingAssistant } from "@/components/ai/Assistant";
import { StoreGate } from "@/components/catalog/StoreGate";
import { useAssistantLang } from "@/stores/voice";
import { Spinner } from "@/components/ui";
import { useAuth } from "@/stores/auth";

function Gate() {
  const voiceOn = useAiFeature("voice_order");
  const listPhotoOn = useAiFeature("list_to_cart");
  const productPhotoOn = useAiFeature("photo_search");
  const lang = useAssistantLang();
  return <StoreGate>{(storeId) => <ShoppingAssistant key={`${storeId}-${lang}`} storeId={storeId} voiceOn={voiceOn} listPhotoOn={listPhotoOn} productPhotoOn={productPhotoOn} />}</StoreGate>;
}

/** The shopping assistant (voice ordering, list and product photos), for the location being shopped (B2B shops too). */
export default function AssistantPage() {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  useEffect(() => {
    if (status === "signed_out") router.replace("/login?next=/assistant");
  }, [status, router]);
  return (
    <Suspense fallback={<div className="py-20 text-center"><Spinner /></div>}>
      <Gate />
    </Suspense>
  );
}
