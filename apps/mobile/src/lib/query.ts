import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    // Orders, payments and saves try at once and say what went wrong, even offline: they never
    // wait silently and run later by surprise (queries do wait, lib/online.ts).
    mutations: { networkMode: "always" },
  },
});

export const queryKeys = {
  profile: (userId: string) => ["profile", userId] as const,
  addresses: (userId: string) => ["addresses", userId] as const,
  servingStore: (lat: number, lng: number) => ["serving-store", lat.toFixed(4), lng.toFixed(4)] as const,
  /** Per location: a B2B shop arranges its own categories. */
  categories: (storeId: string | null) => ["categories", storeId ?? "ration"] as const,
  banners: ["banners"] as const,
  products: (storeId: string, categoryId?: string) => ["products", storeId, categoryId ?? "all"] as const,
  product: (slug: string) => ["product", slug] as const,
  search: (storeId: string, q: string) => ["search", storeId, q] as const,
  orders: (userId: string) => ["orders", userId] as const,
  order: (orderId: string) => ["order", orderId] as const,
  wallet: (userId: string) => ["wallet", userId] as const,
  coupons: ["coupons"] as const,
  slots: (storeId: string) => ["slots", storeId] as const,
  retailers: (lat: number, lng: number) => ["retailers", lat.toFixed(4), lng.toFixed(4)] as const,
  business: (userId: string) => ["business", userId] as const,
  photoRequests: (userId: string) => ["photo-requests", userId] as const,
  supportPlaybooks: ["support-playbooks"] as const,
  supportSettings: ["support-settings"] as const,
  supportTickets: (userId: string) => ["support-tickets", userId] as const,
  supportTicket: (ticketId: string) => ["support-ticket", ticketId] as const,
  supportPhoto: (path: string) => ["support-photo", path] as const,
  preferences: (userId: string) => ["preferences", userId] as const,
  memory: (userId: string) => ["memory", userId] as const,
  neverSubstitute: (userId: string, productId: string) => ["never-substitute", userId, productId] as const,
};
