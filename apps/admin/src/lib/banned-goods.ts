"use client";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "./supabase";

// Banned goods can never be listed (0110): a fixed rule the team controls in Settings (not AI). The
// database refuses a banned word wherever a product is added or renamed and keeps medicines off sale
// until an admin marks them OTC; these calls read and change the lists and the marks.
const db = supabase as unknown as SupabaseClient;

export type BannedListKind = "banned" | "medicine" | "allowed";
export type BannedMarkKind = "allowed" | "otc";

export interface BannedHidden {
  product_id: string;
  name: string;
  unit_label: string;
  item_code: string | null;
  kind: "banned" | "medicine";
  word: string;
  hidden_at: string;
  /** A B2B shop's own item: the shop's name. */
  shop: string | null;
}

export interface BannedMark {
  product_id: string;
  name: string;
  unit_label: string;
  kind: BannedMarkKind;
  /** For "allowed": the banned words its name had when marked. */
  words: string[];
  reason: string;
  marked_at: string;
  marked_by: string | null;
  shop: string | null;
}

export interface BannedLogRow {
  id: number;
  at: string;
  product_id: string | null;
  product_name: string;
  action: "hidden" | "back_on_sale" | "allowed" | "otc" | "unmarked_allowed" | "unmarked_otc";
  kind: "banned" | "medicine" | null;
  word: string | null;
  reason: string | null;
  admin_name: string | null;
}

export interface BannedGoods {
  banned: string[];
  medicine: string[];
  allowed: string[];
  hidden: BannedHidden[];
  marks: BannedMark[];
  log: BannedLogRow[];
  /** After a list change: how many products the check hid and brought back. */
  checked?: { hidden: number; back: number };
}

const rpc = async <T>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export const bannedGoods = {
  get: () => rpc<BannedGoods>("admin_banned_goods"),
  /** Replaces one list; every product is checked again at once. */
  setWords: (kind: BannedListKind, words: string[]) => rpc<BannedGoods>("admin_set_banned_words", { p_kind: kind, p_words: words }),
  mark: (productId: string, kind: BannedMarkKind, reason: string) => rpc<{ back: boolean }>("admin_banned_goods_mark", { p_product_id: productId, p_kind: kind, p_reason: reason }),
  unmark: (productId: string, kind: BannedMarkKind, reason: string | null) => rpc<{ hidden: boolean }>("admin_banned_goods_unmark", { p_product_id: productId, p_kind: kind, p_reason: reason }),
  checkAll: () => rpc<{ hidden: number; back: number }>("banned_goods_check_all"),
};

/** A typed list ("beer, wine" or one per line) as words. */
export const parseWords = (text: string): string[] => [...new Set(text.split(/[,\n]/).map((w) => w.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean))];

/** The database's banned-goods refusals in plain words; null for any other error. */
export const describeBannedGoodsError = (message: string): string | null => {
  const banned = /^BANNED_GOODS:(.+)$/.exec(message);
  if (banned)
    return `"${banned[1]}" is on RationMart's banned goods list (alcohol, tobacco and the like cannot be sold), so this name cannot be saved or put on sale. If it is not a banned good (like ginger beer), an admin can add the name to Allowed names in Settings > Banned goods.`;
  const medicine = /^MEDICINE_NEEDS_OTC:(.+)$/.exec(message);
  if (medicine)
    return `This reads as a medicine ("${medicine[1]}"). Medicines go on sale only once an admin marks them sold without prescription (OTC) in Settings > Banned goods. Save it hidden (not active, not on sale) and mark it there.`;
  const bad = /^BAD_WORD:(.+)$/.exec(message);
  if (bad) return `"${bad[1]}" cannot be a word on the list: use 2 to 60 letters, digits and spaces (& ' . - are fine).`;
  const other = /^WORD_ON_OTHER_LIST:(.+)$/.exec(message);
  if (other) return `"${other[1]}" is already on another of the three lists. Take it off that list first.`;
  if (message === "NOTHING_TO_ALLOW") return "This product's name has no banned word, so there is nothing to allow.";
  return null;
};
