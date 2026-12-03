"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { MorningPickListPage } from "@/components/morning";

// Ops > Morning pick list (morning build, 0144): tomorrow's bags by round and door; store staff too.
function PickList() {
  const params = useSearchParams();
  return <MorningPickListPage initialStore={params.get("store")} />;
}

export default function Page() {
  return (
    <Suspense>
      <PickList />
    </Suspense>
  );
}
