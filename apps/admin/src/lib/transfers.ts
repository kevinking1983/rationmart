"use client";

import { errorMessage } from "@ration/api";
import type { SupabaseClient } from "@supabase/supabase-js";

import { describeError } from "./api";
import { supabase } from "./supabase";

// transfer build (0172, review point 129): transfer sheets between RATION's own places. Sent as one,
// on the way (in no store's stock, so nobody can order it) until the receiving store's staff confirm
// each line; a shortfall is a gap an admin settles with a reason. The functions are newer than the
// generated types: an untyped client, with the shapes written out below.
const db = supabase as unknown as SupabaseClient;

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type TransferView = "on_the_way" | "gaps" | "received" | "all";
export type GapOutcome = "lost" | "found" | "returned";

export interface TransferPlace { id: string; code: string; name: string; kind: "dark_store" | "godown" }

export interface TransferLine {
  id: string;
  product_id: string;
  name: string;
  unit_label: string;
  item_code: string | null;
  sent: number;
  /** What the receiving store counted; null until confirmed. */
  received: number | null;
  /** Sent minus received, once confirmed. */
  gap: number | null;
  received_at: string | null;
  received_by: string | null;
  gap_outcome: GapOutcome | null;
  gap_reason: string | null;
  gap_settled_at: string | null;
  gap_settled_by: string | null;
  batches: { batch_code: string | null; expiry_date: string | null; quantity: number; on_the_way: number }[];
}

export interface TransferLogEntry { kind: "sent" | "received" | "gap_settled"; at: string; by: string | null; item: string | null; details: Record<string, unknown> }

export interface TransferSheet {
  id: string;
  transfer_number: string;
  status: "on_the_way" | "received";
  note: string | null;
  from: TransferPlace;
  to: TransferPlace;
  sent_at: string;
  sent_by: string | null;
  received_at: string | null;
  received_by: string | null;
  ticket_number: string | null;
  can_confirm: boolean;
  can_settle: boolean;
  lines: TransferLine[];
  units_sent: number;
  units_received: number;
  open_gaps: number;
  log: TransferLogEntry[];
}

export const transfers = {
  list: (view: TransferView, storeId?: string | null) => rpc<TransferSheet[]>("staff_transfers", { p_view: view, p_store_id: storeId || null }),
  /** Admins: one sheet, many products. Returns the sheet's id. */
  send: (fromStore: string, toStore: string, lines: { product_id: string; quantity: number }[], note?: string) =>
    rpc<string>("staff_send_transfer", { p_from_store: fromStore, p_to_store: toStore, p_lines: lines, p_note: note?.trim() || null }),
  /** The receiving store's staff (or an admin): what arrived, line by line. */
  confirm: (transferId: string, lines: { line_id: string; received: number }[], note?: string) =>
    rpc<{ confirmed: number; gaps: number; status: "on_the_way" | "received" }>("staff_confirm_transfer", { p_transfer_id: transferId, p_lines: lines, p_note: note?.trim() || null }),
  /** Admins: settle a gap with a reason. */
  settle: (lineId: string, outcome: GapOutcome, reason: string) => rpc<void>("admin_settle_transfer_gap", { p_line_id: lineId, p_outcome: outcome, p_reason: reason.trim() }),
};

export const OUTCOME_LABEL: Record<GapOutcome, string> = {
  lost: "Lost or damaged on the way",
  found: "Found: it is at the receiving store",
  returned: "Went back to the sender",
};
export const OUTCOME_HINT: Record<GapOutcome, string> = {
  lost: "Nothing moves: the units left the sender when the sheet was sent.",
  found: "The units come into the receiving store's stock, with their batches.",
  returned: "The units go back into the sender's stock, into the batches they left from.",
};

export const describeTransferError = (e: unknown): string => {
  const m = errorMessage(e);
  const short = /^NOT_ENOUGH_STOCK:(.+)$/.exec(m);
  if (short) return `There is not that much ${short[1]} at the sending place. Lower the quantity or take the line off.`;
  const held = /^HELD_FOR_ORDERS:(\d+):(.+)$/.exec(m);
  if (held) return `${held[2]}: ${held[1]} are held for open orders at the sending place.`;
  const over = /^MORE_THAN_SENT:(\d+)$/.exec(m);
  if (over) return `Only ${over[1]} were sent on this line. Type what you counted, up to ${over[1]}.`;
  const map: Record<string, string> = {
    BAD_REQUEST: "Check the sheet: two different places, at least one line, and every quantity 1 or more.",
    NOT_A_RATION_LOCATION: "Transfers go only between RATION's dark stores and godowns (supplier stock has its own purchase orders).",
    ALREADY_RECEIVED: "This sheet has been received already. Refresh the page.",
    ALREADY_CONFIRMED: "That line has been confirmed already. Refresh the page.",
    NO_GAP: "That line has no gap to settle (or it was settled already). Refresh the page.",
    REASON_REQUIRED: "Write the reason (3 characters or more).",
  };
  return map[m] ?? describeError(e);
};
