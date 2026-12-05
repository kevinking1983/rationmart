"use client";

import type { TwoDaySheet } from "@ration/api";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { TwoDaySheetsPage } from "@/components/two-day-sheets";

// Ops > 2-day plan > print sheets (opsreports build, 0179): ?store=<godown>&slot=<slot start>&sheet=pick|labels|load.
function Sheets() {
  const params = useSearchParams();
  const asked = params.get("sheet");
  const [sheet, setSheet] = useState<TwoDaySheet>(asked === "labels" || asked === "load" ? asked : "pick");
  return <TwoDaySheetsPage storeId={params.get("store")} slotStart={params.get("slot")} sheet={sheet} onSheet={setSheet} />;
}

export default function Page() {
  return (
    <Suspense>
      <Sheets />
    </Suspense>
  );
}
