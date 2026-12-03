"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { NotifierTap } from "@/components/NotifierTap";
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
  useEffect(() => markLocationHydrated(), []);
  useEffect(() => {
    if (hydrated) void refreshStore();
  }, [hydrated, refreshStore]);
  // Before a location the cart holds the default list's prices; once set, it moves to the store (0098).
  useCartFollowsStore();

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
