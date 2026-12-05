import { QueryClient } from "@tanstack/react-query";

// Taps (mutations) go at once and are never held to be sent later, even when the phone thinks it is
// offline ("always"), and never retried by themselves: the screen says whether each went through.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: false },
    mutations: { networkMode: "always", retry: 0 },
  },
});

export const queryKeys = {
  summary: ["rider-summary"] as const,
  active: ["rider-active"] as const,
  pool: ["rider-pool"] as const,
  history: (from: string, to: string) => ["rider-history", from, to] as const,
  offers: ["rider-offers"] as const,
  order: (id: string) => ["rider-order", id] as const,
  stores: (ids: string[]) => ["rider-stores", [...ids].sort().join(",")] as const,
  tab: ["rider-tab"] as const,
  schedule: ["rider-schedule"] as const,
  // morning build (0144).
  mornings: ["rider-mornings"] as const,
  // cash build (0171): the pause and the handovers to confirm.
  cash: ["rider-cash"] as const,
};
