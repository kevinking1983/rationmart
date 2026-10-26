import { createSupportApi, type Order, type Playbook, type Ticket } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

export type { Playbook, SupportRefund, SupportSettings, Ticket, TicketItem, TicketMessage, TicketStatus } from "@ration/api";
export { describeSupportError, TICKET_STATUS_CUSTOMER } from "@ration/api";
export const supportApi = createSupportApi(supabase);

/** Issues the customer can pick, in the order support set. */
export const usePlaybooks = () => useQuery({ queryKey: queryKeys.supportPlaybooks, queryFn: () => supportApi.playbooks(), staleTime: 60 * 60_000 });

export const useSupportSettings = () => useQuery({ queryKey: queryKeys.supportSettings, queryFn: supportApi.settings, staleTime: 60 * 60_000 });

/** The signed-in customer's help requests, newest first. */
export const useSupportTickets = (enabled = true) => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: queryKeys.supportTickets(userId), queryFn: supportApi.mine, enabled: enabled && !!userId, staleTime: 15_000 });
};

export const isOpenTicket = (t: Ticket) => t.status !== "resolved" && t.status !== "closed";

/** Orders the shop or customer has not confirmed yet: nothing to get help with until they are. */
export const isPendingOrder = (o: Order) => o.status === "pending_payment" || o.status === "awaiting_confirmation" || o.status === "awaiting_customer";

/** Why an item issue cannot be raised on this order (delivered, within the complaint window), or null. */
export const itemIssueBlocked = (order: Order, windowHours: number): string | null => {
  if (order.status !== "delivered" || !order.delivered_at) return "You can report item problems once the order is delivered.";
  if (Date.parse(order.delivered_at) < Date.now() - windowHours * 3_600_000) return `Item problems can be reported within ${windowHours} hours of delivery.`;
  return null;
};

/** Refunds can go back to the original method only when the order was paid online. */
export const paidOnline = (order: Order) => order.payment_method !== "cod" && order.payment_method !== "ration_wallet";

export const playbookLabel = (playbooks: Playbook[] | undefined, category: string) => playbooks?.find((p) => p.category === category)?.customer_label ?? category;
