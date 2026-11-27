import type { Json } from "@ration/shared";

import { PHOTO_BUCKET } from "./b2b";
import { sessionUserId, type Client } from "./client";
import type { PenaltyPreview } from "./door";
import { ORDER_COLUMNS, type Order } from "./orders";
import { errorMessage } from "./errors";

export type TicketStatus = "new" | "open" | "waiting_customer" | "waiting_approval" | "resolved" | "closed";
export type RefundDestination = "wallet" | "original" | "manual" | "coupon";
/** Where a customer wants a refund: wallet (instant), original payment, or a coupon (one use, 90 days, any store, no minimum). */
export type RefundPreference = "wallet" | "original" | "coupon";

export type TicketKind = "customer" | "store";

export interface Playbook {
  category: string;
  /** Customer topics, or store topics (stock problems raised by RATION store staff). */
  kind: TicketKind;
  title: string;
  customer_label: string;
  /** About specific items: the complaint window applies and items must be chosen. */
  item_issue: boolean;
  photo_required: boolean;
  remedy: { kind: "refund" | "credit" | "none"; percent?: number; tiers?: { from: number; amount: number }[]; two_day_missed_slot?: number };
  steps: string;
  sort_order: number;
}

export interface SupportSettings {
  /** Refunds on one ticket, in all, an agent may pay alone (paise); above it an admin approves. */
  approval_above: number;
  /** Goodwill (money not for items) on one order an agent may pay alone (paise). */
  goodwill_limit?: number;
  approve_full_order: boolean;
  repeat_claims: number;
  repeat_claims_days: number;
  complaint_window_hours: number;
  /** Item problems on fresh departments (dairy, vegetables and fruits, meat and fish). */
  fresh_complaint_window_hours?: number;
  first_response_minutes: number;
  resolution_hours: number;
  refund_settlement_text: string;
  /** Missing-item claims (this many in missing_claims_days) after which an admin decides; agents settle the rest within approval_above (0087). */
  missing_claims?: number;
  missing_claims_days?: number;
}

export interface Ticket {
  id: string;
  ticket_number: string;
  /** Who raised it: the customer, or the store staff member for a store ticket. */
  user_id: string;
  kind: TicketKind;
  /** The location: the order's store, or the dark store or godown a store ticket is about. */
  store_id: string | null;
  order_id: string | null;
  category: string;
  status: TicketStatus;
  priority: "normal" | "high" | "urgent";
  source: "app" | "web" | "phone" | "whatsapp" | "email";
  refund_preference: RefundPreference;
  assignee_id: string | null;
  linked_ticket_id: string | null;
  first_response_due: string;
  first_response_at: string | null;
  resolved_at: string | null;
  rating: number | null;
  rating_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  author_id: string | null;
  author_kind: "customer" | "agent" | "system";
  body: string;
  internal: boolean;
  attachments: string[];
  created_at: string;
}

/** For database functions newer than the generated types. */
type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

export interface ComplaintWindow {
  order_item_id: string;
  fresh: boolean;
  hours: number;
  closes_at: string;
}

/** Why an item can no longer be reported (null while it can). */
export const itemWindowClosed = (w: ComplaintWindow | undefined, now = Date.now()): string | null =>
  w && Date.parse(w.closes_at) < now ? (w.fresh ? `Fresh items can be reported within ${w.hours} hours of delivery.` : `Items can be reported within ${w.hours} hours of delivery.`) : null;

export const REFUND_PREFERENCE_LABEL: Record<RefundPreference, string> = {
  wallet: "RationMart wallet",
  original: "Original payment method",
  coupon: "Coupon",
};

export interface TicketItem {
  order_item_id: string;
  quantity: number;
}

export interface SupportRefund {
  id: string;
  ticket_id: string;
  amount: number;
  destination: RefundDestination;
  items: TicketItem[];
  reference: string | null;
  approved_by: string | null;
  created_at: string;
  /**
   * To the original payment: the part of amount that went back to the RATION wallet because it
   * came from there (more than the online payment still held, 0093).
   */
  to_wallet?: number;
}

/** What an approval is for: a refund, or a request from a ticket (0052). */
export type ApprovalKind = "refund" | "failed_delivery" | "missing_items" | "stock_left";

export const APPROVAL_KIND_LABEL: Record<ApprovalKind, string> = {
  refund: "Refund",
  failed_delivery: "Failed delivery",
  missing_items: "Missing items",
  stock_left: "Stock left",
};

/** The request's own facts (support_approvals.details); movement_ids once it is made. */
export interface ApprovalDetails {
  order_id?: string;
  order_number?: string;
  order_total?: number;
  /** failed_delivery */
  prepaid?: number;
  reason?: "customer_not_responding" | "refused" | "problem_on_the_way";
  goods?: "back_in_stock" | "lost";
  status?: string;
  /** failed_delivery (0073): the penalty as it stood when filed, and the rider's record at the door. */
  penalty?: PenaltyPreview;
  door?: string | null;
  /** missing_items */
  lines?: { order_item_id: string; product_id: string; name: string; unit_label: string; quantity: number; amount: number }[];
  /** stock_left */
  store_id?: string;
  product_id?: string;
  product?: string;
  seen?: number;
  counted?: number;
  change?: number;
  raised_by?: string;
  movement_ids?: string[];
}

export interface Approval {
  id: string;
  ticket_id: string;
  kind: ApprovalKind;
  details: ApprovalDetails;
  amount: number;
  /** Refunds and missing items only. */
  destination: RefundDestination | null;
  items: TicketItem[];
  reference: string | null;
  rules: string[];
  facts: { amount: number; order_total: number | null; claims_in_window: number; window_days: number; destination: string; off_policy: boolean };
  note: string | null;
  status: "pending" | "approved" | "rejected";
  requested_by: string;
  decided_by: string | null;
  decided_amount: number | null;
  decided_note: string | null;
  created_at: string;
}

export interface TicketAction {
  id: string;
  actor_id: string | null;
  kind: string;
  details: Record<string, unknown>;
  created_at: string;
}

/** The ticket's order with its timeline, for the agent's context panel. */
export type TicketOrder = Order & { order_events?: { status: string; note: string | null; created_at: string }[] };

export interface CustomerSummary {
  orders: number;
  tickets: number;
  refunded_tickets_30d: number;
  refunded_total: number;
}

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  new: "New",
  open: "Open",
  waiting_customer: "Waiting for customer",
  waiting_approval: "Waiting for approval",
  resolved: "Resolved",
  closed: "Closed",
};

/** What the customer sees for each status. */
export const TICKET_STATUS_CUSTOMER: Record<TicketStatus, string> = {
  new: "Received",
  open: "We are looking into it",
  waiting_customer: "We replied",
  waiting_approval: "We are looking into it",
  resolved: "Resolved",
  closed: "Closed",
};

export const APPROVAL_RULE_LABEL: Record<string, string> = {
  above_amount: "Above the refund limit for one ticket (₹200)",
  goodwill_limit: "Goodwill above the limit for one order (₹50)",
  full_order: "Refunds the whole order",
  repeat_claimant: "Repeat claimant",
  off_policy: "Outside policy",
  frequent_missing: "Frequent missing-item claims",
  no_photo: "No photo on the ticket",
};

const TICKET_COLUMNS =
  "id, ticket_number, user_id, kind, store_id, order_id, category, status, priority, source, refund_preference, assignee_id, linked_ticket_id, first_response_due, first_response_at, resolved_at, rating, rating_note, created_at, updated_at";

const uploadAll = async (client: Client, folder: string, photos: { body: Blob | ArrayBuffer; contentType: string }[]): Promise<string[]> => {
  const paths: string[] = [];
  for (const [i, photo] of photos.entries()) {
    const ext = photo.contentType.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
    const path = `${folder}/${Date.now().toString(36)}-${i}.${ext}`;
    const { error } = await client.storage.from(PHOTO_BUCKET).upload(path, photo.body, { contentType: photo.contentType });
    if (error) throw error;
    paths.push(path);
  }
  return paths;
};

/** Customer side: get help on an order, follow the conversation, rate the help. */
export const createSupportApi = (client: Client) => ({
  /** Topics: the customer's by default, the store's, or all (the agent's desk). */
  playbooks: async (kind: TicketKind | "all" = "customer"): Promise<Playbook[]> => {
    let q = client.from("support_playbooks").select("category, kind, title, customer_label, item_issue, photo_required, remedy, steps, sort_order");
    if (kind !== "all") q = q.eq("kind", kind);
    const { data, error } = await q.order("sort_order");
    if (error) throw error;
    return (data ?? []) as unknown as Playbook[];
  },

  settings: async (): Promise<SupportSettings> => {
    // goodwill_limit and fresh_complaint_window_hours (0070) are not in the generated types yet.
    const { data, error } = await client.from("support_settings").select("*").single();
    if (error) throw error;
    return data as unknown as SupportSettings;
  },

  /** When item problems on each line of a delivered order can no longer be reported (24 hours for fresh items, else 48). */
  complaintWindows: async (orderId: string): Promise<ComplaintWindow[]> => {
    const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc("customer_complaint_windows", { p_order_id: orderId });
    if (error) throw error;
    return (data ?? []) as ComplaintWindow[];
  },

  /** Raise a ticket; photos go to the customer's own folder in the private photos bucket. */
  create: async (
    userId: string,
    input: { order_id: string | null; category: string; body: string; items?: TicketItem[]; refund_preference?: RefundPreference },
    photos: { body: Blob | ArrayBuffer; contentType: string }[] = [],
  ): Promise<string> => {
    const attachments = await uploadAll(client, `${userId}/support`, photos);
    const { data, error } = await client.rpc("create_support_ticket", {
      p_order_id: input.order_id as string,
      p_category: input.category,
      p_body: input.body,
      p_items: (input.items ?? []) as unknown as Json,
      p_attachments: attachments,
      // No answer (the wallet is Off, or the customer was not asked): back to how they paid (0114).
      p_refund_preference: input.refund_preference,
    });
    if (error) throw error;
    return data as string;
  },

  mine: async (): Promise<Ticket[]> => {
    const uid = await sessionUserId(client);
    if (!uid) return [];
    const { data, error } = await client.from("support_tickets").select(TICKET_COLUMNS).eq("user_id", uid).eq("kind", "customer").order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return (data ?? []) as Ticket[];
  },

  get: async (id: string): Promise<{ ticket: Ticket; messages: TicketMessage[]; refunds: SupportRefund[] } | null> => {
    const [t, m, r] = await Promise.all([
      client.from("support_tickets").select(TICKET_COLUMNS).eq("id", id).maybeSingle(),
      client.from("support_messages").select("id, ticket_id, author_id, author_kind, body, internal, attachments, created_at").eq("ticket_id", id).order("created_at"),
      client.from("support_refunds").select("id, ticket_id, amount, destination, items, reference, approved_by, created_at, to_wallet").eq("ticket_id", id).order("created_at"),
    ]);
    if (t.error) throw t.error;
    if (m.error) throw m.error;
    if (r.error) throw r.error;
    if (!t.data) return null;
    const ticket = t.data as Ticket;
    return { ticket, messages: (m.data ?? []) as TicketMessage[], refunds: (r.data ?? []) as unknown as SupportRefund[] };
  },

  reply: async (userId: string, ticketId: string, body: string, photos: { body: Blob | ArrayBuffer; contentType: string }[] = []): Promise<void> => {
    const attachments = await uploadAll(client, `${userId}/support`, photos);
    const { error } = await client.rpc("support_customer_reply", { p_ticket_id: ticketId, p_body: body, p_attachments: attachments });
    if (error) throw error;
  },

  /** Store staff: report a stock problem at their location (photos go to their own folder). */
  createStoreTicket: async (userId: string, input: { store_id: string; category: string; body: string }, photos: { body: Blob | ArrayBuffer; contentType: string }[] = []): Promise<string> => {
    const attachments = await uploadAll(client, `${userId}/support`, photos);
    const { data, error } = await client.rpc("create_store_ticket", { p_store_id: input.store_id, p_category: input.category, p_body: input.body, p_attachments: attachments });
    if (error) throw error;
    return data as string;
  },

  /** Store staff: their locations' store tickets, newest first. */
  storeTickets: async (storeId?: string | null): Promise<(Ticket & { profiles: { full_name: string | null } | null })[]> => {
    let q = client.from("support_tickets").select(`${TICKET_COLUMNS}, profiles!support_tickets_user_id_fkey(full_name)`).eq("kind", "store");
    if (storeId) q = q.eq("store_id", storeId);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return (data ?? []) as unknown as (Ticket & { profiles: { full_name: string | null } | null })[];
  },

  rate: async (ticketId: string, rating: number, note?: string): Promise<void> => {
    const { error } = await client.rpc("support_rate", { p_ticket_id: ticketId, p_rating: rating, p_note: note || undefined });
    if (error) throw error;
  },

  photoUrl: async (path: string): Promise<string> => {
    const { data, error } = await client.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  },
});

/** Agent side (support role and admins): inbox, conversation, remedies, approvals. */
export const createSupportDeskApi = (client: Client) => ({
  inbox: async (statuses: TicketStatus[], opts: { assignee?: string | null; kind?: TicketKind | null; limit?: number } = {}): Promise<(Ticket & { profiles: { full_name: string | null; phone: string | null } | null })[]> => {
    let q = client.from("support_tickets").select(`${TICKET_COLUMNS}, profiles!support_tickets_user_id_fkey(full_name, phone)`).in("status", statuses);
    if (opts.assignee) q = q.eq("assignee_id", opts.assignee);
    if (opts.kind) q = q.eq("kind", opts.kind);
    const { data, error } = await q.order("first_response_due").limit(opts.limit ?? 200);
    if (error) throw error;
    return (data ?? []) as unknown as (Ticket & { profiles: { full_name: string | null; phone: string | null } | null })[];
  },

  /** Everything for the ticket screen: conversation, items, refunds, approvals, actions, order, customer. */
  ticket: async (id: string) => {
    const [t, m, items, refunds, approvals, actions, orderEdits] = await Promise.all([
      client.from("support_tickets").select(`${TICKET_COLUMNS}, profiles!support_tickets_user_id_fkey(full_name, phone, wallet_balance)`).eq("id", id).maybeSingle(),
      client.from("support_messages").select("id, ticket_id, author_id, author_kind, body, internal, attachments, created_at").eq("ticket_id", id).order("created_at"),
      client.from("support_ticket_items").select("order_item_id, quantity").eq("ticket_id", id),
      client.from("support_refunds").select("id, ticket_id, amount, destination, items, reference, approved_by, created_at, to_wallet").eq("ticket_id", id).order("created_at"),
      client.from("support_approvals").select("*").eq("ticket_id", id).order("created_at"),
      client.from("support_actions").select("id, actor_id, kind, details, created_at").eq("ticket_id", id).order("created_at"),
      client.from("support_order_edits").select("*").eq("ticket_id", id).order("created_at"),
    ]);
    for (const r of [t, m, items, refunds, approvals, actions, orderEdits]) if (r.error) throw r.error;
    if (!t.data) return null;
    const ticket = t.data as unknown as Ticket & { profiles: { full_name: string | null; phone: string | null; wallet_balance: number } | null };
    let order: TicketOrder | null = null;
    let payments: { id: string; provider: string; method: string; amount: number; status: string; collected_via: string | null }[] = [];
    if (ticket.order_id) {
      const [o, p] = await Promise.all([
        client.from("orders").select(`${ORDER_COLUMNS}, order_events(status, note, created_at)`).eq("id", ticket.order_id).maybeSingle(),
        client.from("payments").select("id, provider, method, amount, status, collected_via").eq("order_id", ticket.order_id).order("created_at"),
      ]);
      if (o.error) throw o.error;
      if (p.error) throw p.error;
      order = o.data as unknown as TicketOrder | null;
      payments = (p.data ?? []) as typeof payments;
    }
    const { data: summary } = await client.rpc("support_customer_summary", { p_user_id: ticket.user_id });
    return {
      ticket,
      messages: (m.data ?? []) as TicketMessage[],
      items: (items.data ?? []) as TicketItem[],
      refunds: (refunds.data ?? []) as unknown as SupportRefund[],
      approvals: (approvals.data ?? []) as unknown as Approval[],
      /** Order changes made from this ticket before 0052 (read only). */
      orderEdits: (orderEdits.data ?? []) as unknown as OrderEdit[],
      actions: (actions.data ?? []) as unknown as TicketAction[],
      order,
      payments,
      customer: summary as unknown as CustomerSummary | null,
    };
  },

  agents: async (): Promise<{ id: string; full_name: string | null; phone: string | null; role: string }[]> => {
    const { data, error } = await client.from("profiles").select("id, full_name, phone, role").in("role", ["support", "admin"]).order("full_name");
    if (error) throw error;
    return data ?? [];
  },

  reply: async (ticketId: string, body: string, internal = false, photos: { body: Blob | ArrayBuffer; contentType: string }[] = []): Promise<void> => {
    const attachments = await uploadAll(client, `support/${ticketId}`, photos);
    const { error } = await client.rpc("support_reply", { p_ticket_id: ticketId, p_body: body, p_internal: internal, p_attachments: attachments });
    if (error) throw error;
  },

  update: async (ticketId: string, patch: { status?: TicketStatus; category?: string; priority?: Ticket["priority"]; assignee?: string; unassign?: boolean }): Promise<void> => {
    const { error } = await client.rpc("support_update_ticket", {
      p_ticket_id: ticketId,
      p_status: patch.status,
      p_category: patch.category,
      p_priority: patch.priority,
      p_assignee: patch.assignee,
      p_unassign: patch.unassign ?? false,
    });
    if (error) throw error;
  },

  /** Log a ticket for a phone call, WhatsApp message or email. */
  logTicket: async (input: { phone: string; order_number?: string; category: string; body: string; source: "phone" | "whatsapp" | "email"; refund_preference?: RefundPreference }): Promise<string> => {
    const { data, error } = await client.rpc("support_log_ticket", {
      p_phone: input.phone,
      p_order_number: input.order_number ?? "",
      p_category: input.category,
      p_body: input.body,
      p_source: input.source,
      p_refund_preference: input.refund_preference,
    });
    if (error) throw error;
    return data as string;
  },

  linkDuplicate: async (ticketId: string, originalId: string): Promise<void> => {
    const { error } = await client.rpc("support_link_duplicate", { p_ticket_id: ticketId, p_original: originalId });
    if (error) throw error;
  },

  /** Pays now, or returns approval_required with the rules that apply. Amount in paise. */
  refund: async (ticketId: string, input: { amount: number; destination: RefundDestination; items?: TicketItem[]; offPolicy?: boolean; note?: string; reference?: string }): Promise<{ status: "paid" | "approval_required"; rules?: string[] }> => {
    const { data, error } = await client.rpc("support_refund", {
      p_ticket_id: ticketId,
      p_amount: input.amount,
      p_destination: input.destination,
      p_items: (input.items ?? []) as unknown as Json,
      p_off_policy: input.offPolicy ?? false,
      p_note: input.note || undefined,
      p_reference: input.reference || undefined,
    });
    if (error) throw error;
    return data as unknown as { status: "paid" | "approval_required"; rules?: string[] };
  },

  approvals: async (status: Approval["status"] = "pending"): Promise<(Approval & { support_tickets: { ticket_number: string; category: string } | null })[]> => {
    const { data, error } = await client.from("support_approvals").select("*, support_tickets(ticket_number, category)").eq("status", status).order("created_at").limit(200);
    if (error) throw error;
    return (data ?? []) as unknown as (Approval & { support_tickets: { ticket_number: string; category: string } | null })[];
  },

  /**
   * A delivery that failed (the order picked up or on its way): why, and what happened to the
   * goods. An admin approves it in Approvals (an admin's own is made at once): the order is
   * cancelled as a failed delivery, prepaid money goes back, and the stock register follows.
   */
  requestFailedDelivery: async (ticketId: string, reason: "customer_not_responding" | "refused" | "problem_on_the_way", goods: "back_in_stock" | "lost", note?: string): Promise<RequestResult> => {
    const { data, error } = await client.rpc("support_request_failed_delivery", { p_ticket_id: ticketId, p_reason: reason, p_goods: goods, p_note: note || undefined });
    if (error) throw error;
    return data as unknown as RequestResult;
  },

  /**
   * Items missing from a delivered order: refunded and back into the stock register; the order is not changed. An agent
   * settles them alone within the ticket limit when the ticket has a photo and the customer has no frequent claims (0087).
   */
  requestMissingItems: async (ticketId: string, items: TicketItem[], destination: RefundDestination, note?: string, reference?: string): Promise<RequestResult> => {
    const { data, error } = await client.rpc("support_request_missing_items", {
      p_ticket_id: ticketId, p_items: items as unknown as Json, p_destination: destination, p_note: note || undefined, p_reference: reference || undefined,
    });
    if (error) throw error;
    return data as unknown as RequestResult;
  },

  /** The stock left of an item at the ticket's location, as counted: approved, the difference is recorded as stock lost or found. */
  requestStockLeft: async (ticketId: string, productId: string, quantityLeft: number, note?: string): Promise<RequestResult> => {
    const { data, error } = await client.rpc("support_request_stock_left", { p_ticket_id: ticketId, p_product_id: productId, p_quantity_left: quantityLeft, p_note: note || undefined });
    if (error) throw error;
    return data as unknown as RequestResult;
  },

  /** Admins: approve (a refund or missing items: optionally a lower amount, paise) or reject. */
  decide: async (approvalId: string, approve: boolean, amount?: number, note?: string): Promise<void> => {
    const { error } = await client.rpc("support_decide_approval", { p_approval_id: approvalId, p_approve: approve, p_amount: amount, p_note: note || undefined });
    if (error) throw error;
  },

  photoUrl: async (path: string): Promise<string> => {
    const { data, error } = await client.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  },

  /**
   * Change stock at the ticket's location (the assigned agent, or an admin). force: go below what
   * open orders hold; without it that is refused with STOCK_BELOW_RESERVED. Returns the new stock
   * (a refused cold delivery: the stock as it was).
   */
  stockChange: async (ticketId: string, input: StockChangeInput): Promise<number> => {
    // p_arrived_cold (0093) is newer than the generated types.
    const { data, error } = await (client as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("support_stock_change", {
      p_ticket_id: ticketId,
      p_product_id: input.product_id,
      p_kind: input.kind,
      p_quantity: input.quantity,
      p_note: input.note || undefined,
      p_reference: input.reference || undefined,
      p_unit_cost: input.unit_cost ?? undefined,
      p_to_store: input.to_store ?? undefined,
      p_force: input.force ?? false,
      p_arrived_cold: input.arrived_cold ?? undefined,
    });
    if (error) throw error;
    return data as number;
  },

  /** Open orders at a location that hold a product (shown before stock goes below them). */
  ordersHoldingStock: async (storeId: string, productId: string): Promise<{ order_id: string; order_number: string; status: string; quantity: number }[]> => {
    const { data, error } = await client.rpc("orders_holding_stock", { p_store_id: storeId, p_product_id: productId });
    if (error) throw error;
    return (data ?? []) as { order_id: string; order_number: string; status: string; quantity: number }[];
  },

  /** Support agents' queues, limits and presence (admins edit them). */
  agentSettings: async (): Promise<AgentSettings[]> => {
    const { data, error } = await client.from("support_agents").select("user_id, handles_customer, handles_store, customer_limit, store_limit, first_queue, online, last_seen_at, profiles(full_name, phone, role)");
    if (error) throw error;
    return (data ?? []) as unknown as AgentSettings[];
  },

  updateAgent: async (userId: string, patch: Partial<Pick<AgentSettings, "handles_customer" | "handles_store" | "customer_limit" | "store_limit" | "first_queue">>): Promise<void> => {
    const { error } = await client.from("support_agents").update(patch).eq("user_id", userId);
    if (error) throw error;
  },

  /** Called every minute while a support agent has the console open: marks them online and hands them waiting tickets. */
  heartbeat: async (): Promise<AgentLoad | null> => {
    const { data, error } = await client.rpc("support_heartbeat");
    if (error) throw error;
    return (data as unknown as AgentLoad | null) ?? null;
  },

  goOffline: async (): Promise<void> => {
    const { error } = await client.rpc("support_go_offline");
    if (error) throw error;
  },
});

/** One line of an order change: quantity before and after (0 = removed). */
export interface OrderChangeLine {
  item_id: string;
  name: string;
  unit_label: string;
  from: number;
  to: number;
}

/** An order change support prepared from a ticket before 0052 (kept for reading; tickets no longer change orders). */
export interface OrderEdit {
  id: string;
  ticket_id: string;
  order_id: string;
  order_number: string;
  lines: OrderChangeLine[];
  note: string | null;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  requested_by: string;
  decided_by: string | null;
  decided_note: string | null;
  decided_at: string | null;
  created_at: string;
}

/** A request from a ticket: waiting for an admin, or (an admin's own) made at once. */
export interface RequestResult {
  status: "approval_required" | "done";
  approval_id: string;
  /** Why an admin decides (missing items by an agent, 0087): above_amount, full_order, frequent_missing, no_photo. */
  rules?: string[];
  /** Missing items an agent settled alone within the limit (0087). */
  settled_by_agent?: boolean;
}

export interface StockChangeInput {
  product_id: string;
  /** In: intake, return. Out: outtake, damage. transfer: to to_store. (The stock left after a count is requestStockLeft.) */
  kind: "intake" | "return" | "outtake" | "damage" | "transfer";
  quantity: number;
  /** What happened; required from support agents, optional for admins. */
  note?: string;
  reference?: string;
  /** Paise, goods received only. */
  unit_cost?: number | null;
  to_store?: string | null;
  force?: boolean;
  /**
   * Goods in of a chilled or frozen product: did it arrive cold (0093)? Required for those (else
   * ARRIVED_COLD_ASK); false refuses the stock (nothing enters) and the ticket notes why.
   */
  arrived_cold?: boolean | null;
}

export interface AgentSettings {
  user_id: string;
  handles_customer: boolean;
  handles_store: boolean;
  customer_limit: number;
  store_limit: number;
  first_queue: TicketKind;
  online: boolean;
  last_seen_at: string | null;
  profiles: { full_name: string | null; phone: string | null; role: string } | null;
}

export interface AgentLoad {
  handles_customer: boolean;
  handles_store: boolean;
  customer_open: number;
  customer_limit: number;
  store_open: number;
  store_limit: number;
}

/** Online means a heartbeat in the last 3 minutes (as the database's support_agent_online). */
export const agentIsOnline = (a: Pick<AgentSettings, "online" | "last_seen_at">, now = Date.now()) =>
  a.online && !!a.last_seen_at && now - Date.parse(a.last_seen_at) < 3 * 60 * 1000;

/** Suggested remedy from the playbook: the affected items' value, or the late-delivery credit. */
export const suggestedRemedy = (playbook: Playbook | undefined, order: Order | null, items: TicketItem[]): number => {
  if (!playbook || !order) return 0;
  if (playbook.remedy.kind === "refund") {
    const pct = playbook.remedy.percent ?? 100;
    return items.reduce((sum, t) => {
      const line = order.order_items.find((i) => i.id === t.order_item_id);
      return sum + (line ? Math.round((line.unit_price * t.quantity * pct) / 100) : 0);
    }, 0);
  }
  if (playbook.remedy.kind === "credit") {
    if (order.channel === "two_day") {
      return order.slot_end && order.delivered_at && order.delivered_at > order.slot_end ? (playbook.remedy.two_day_missed_slot ?? 0) : 0;
    }
    if (!order.promised_at || !order.delivered_at) return 0;
    const late = (Date.parse(order.delivered_at) - Date.parse(order.promised_at)) / 60_000;
    return [...(playbook.remedy.tiers ?? [])].sort((a, b) => b.from - a.from).find((t) => late >= t.from)?.amount ?? 0;
  }
  return 0;
};

export const describeSupportError = (e: unknown): string => {
  const m = errorMessage(e);
  const code = m.split(":")[0];
  const map: Record<string, string> = {
    COMPLAINT_WINDOW_CLOSED: `${m.split(":")[1] === "24" ? "Fresh items" : "Item problems"} can be reported within ${m.split(":")[1] ?? "48"} hours of delivery. For anything else, choose "Something else".`,
    ITEMS_REQUIRED: "Choose the items that had the problem.",
    PHOTO_REQUIRED: "Add a photo of the problem. It is needed for every problem with items, a missing item too (a photo of what arrived).",
    TICKET_ALREADY_OPEN: "You already have an open request about this. Open it from Help to add a message.",
    ORDER_REQUIRED: "Choose the order this is about.",
    ORDER_NOT_FOUND: "That order was not found for this customer.",
    USER_NOT_FOUND: "No RationMart account uses that phone number.",
    FORBIDDEN: "You do not have permission to do that.",
    APPROVAL_PENDING: "An approval is still pending on this ticket.",
    REFUND_EXCEEDS_ORDER: "That would refund more than the order total.",
    ITEM_ALREADY_REFUNDED: "Some of these items have already been refunded.",
    ORIGINAL_NOT_AVAILABLE: "This order was not paid online. Refund by manual transfer (bank or UPI) with a reference, or to the wallet while it is on.",
    WALLET_OFF: "The wallet is switched off: refunds go back to how the customer paid (a cash order by bank or UPI transfer), goodwill as a coupon.",
    REFERENCE_REQUIRED: "Enter the bank or UPI transfer reference.",
    SELF_APPROVAL: "Someone else must approve what you asked for.",
    INVALID_TRANSITION: "That is not possible in the ticket's current state.",
    NOT_AN_AGENT: "Tickets can only be assigned to support agents or admins.",
    NOT_ASSIGNED: "Only the agent this ticket is assigned to (or an admin) can change stock from it.",
    TICKET_CLOSED: "This ticket is resolved. Reopen it to make changes.",
    NOT_A_RATION_LOCATION: "Stock can only be changed at RationMart dark stores and godowns.",
    STOCK_BELOW_RESERVED: `Open orders hold ${m.split(":")[1] ?? "some"} of this product, more than the stock would be.`,
    INVALID_QUANTITY: "Stock cannot go below 0.",
    BAD_REQUEST: "Check the details: product, quantity and a note are needed.",
    REQUEST_PENDING: "The same request is already waiting for an admin.",
    NOT_OUT_FOR_DELIVERY: "Only an order picked up or out for delivery can be a failed delivery.",
    NOT_DELIVERED: "Missing items are for delivered orders. For an order not delivered yet, cancel it or mark a failed delivery.",
    ORDER_CHANGED: "The order has changed since this was asked (delivered, cancelled or already recorded). Reject it.",
    COUNT_MATCHES: "That is what the stock register shows already: nothing to change.",
    USE_STOCK_LEFT: "To set the stock left after a count, use Stock left: an admin approves it.",
    BATCH_USED: "Those units have gone out since.",
  };
  return map[code] ?? m;
};
