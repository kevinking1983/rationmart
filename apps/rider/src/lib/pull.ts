import { useState } from "react";

/** Pull-to-refresh that only spins for the pull itself, not for background refetches. */
export function usePullRefresh(refetch: () => Promise<unknown>) {
  const [pulling, setPulling] = useState(false);
  const onRefresh = async () => {
    setPulling(true);
    await refetch().catch(() => undefined);
    setPulling(false);
  };
  return { pulling, onRefresh: () => void onRefresh() };
}
