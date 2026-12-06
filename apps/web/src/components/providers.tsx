"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { NotifierTap } from "@/components/NotifierTap";
import { useArrivalNote } from "@/lib/arrival";
import { useCartFollowsStore } from "@/lib/cartFollows";
import { AppearanceSync } from "@/stores/appearance";
import { useAuth } from "@/stores/auth";
import { markLocationHydrated, useLocation } from "@/stores/location";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false } } }));
  const initialise = useAuth((s) => s.initialise);
  const refreshStore = useLocation((s) => s.refreshStore);
  const hydrated = useLocation((s) => s.hydrated);

  useEffect(() => initialise(), [initialise]);
  // customer build (b2 apps): every way out of a login (Sign out, "Not now, log out" on the privacy
  // notice, account deletion, the server ending it) drops the account's cached data from this tab.
  useEffect(() => useAuth.subscribe((s, prev) => {
    if (prev.status === "signed_in" && s.status === "signed_out") client.clear();
  }), [client]);
  useEffect(() => markLocationHydrated(), []);
  useEffect(() => {
    if (hydrated) void refreshStore();
  }, [hydrated, refreshStore]);
  // Before a location the cart holds the default list's prices; once set, it moves to the store (0098).
  useCartFollowsStore();
  // sources build (0190): a link's label (and "the website") handed to the account once logged in.
  useArrivalNote();

  return (
    <QueryClientProvider client={client}>
      {/* Light / Dark / Auto and Easy mode on <html> (stores/appearance.ts). */}
      <AppearanceSync />
      {/* notify build (0143): a reminder's link noted as opened. */}
      <NotifierTap />
      {children}
    </QueryClientProvider>
  );
}
