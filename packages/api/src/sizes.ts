import type { Client } from "./client";

/**
 * Sizes under one product (0072), for Console > Sizes and Console > Loose stock leeway (admins).
 * Loose groups sell every size from one basin count per store; branded groups wait for the owner's
 * OK or Split before customers see one product. Fixed settings the team controls, not AI.
 */

// Newer than the generated database types: called through a narrow untyped rpc.
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: Rpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type BaseUnit = "g" | "ml" | "piece" | "bunch";

export interface SizeRow {
  id: string;
  name: string;
  slug: string;
  unit_label: string;
  size_amount: number | null;
  price: number;
  mrp: number;
  is_active: boolean;
  item_code: string | null;
  images: string[];
}

export interface BasinAtStore {
  store_id: string;
  store: string;
  /** Base units (g, ml, pieces, bunches). */
  quantity: number;
  reserved: number;
  /** The leeway that applies here (the store's own, else the group's). */
  leeway: number;
  own_leeway: number | null;
}

export interface SizeGroup {
  id: string;
  name: string;
  kind: "loose" | "branded";
  status: "proposed" | "ok" | "split";
  loose_kind: string | null;
  base_unit: BaseUnit | null;
  brand: string | null;
  source_url: string | null;
  default_product_id: string | null;
  /** Base units; null: not set yet (0). */
  leeway: number | null;
  basin_product_id: string | null;
  note: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  split_members: number;
  sizes: SizeRow[];
  basin: BasinAtStore[] | null;
}

export interface LooseKind {
  kind: string;
  label: string;
  base_unit: BaseUnit;
  sizes: string[];
  leeway: number;
  sort_order: number;
}

export const SIZE_STATUS_LABEL: Record<SizeGroup["status"], string> = { proposed: "Waiting for OK", ok: "Live", split: "Split" };

/** "2.5 kg", "750 g", "1 L", "12 pcs", "2 bunches": a basin count as people say it. */
export const formatBase = (amount: number, unit: BaseUnit | null): string => {
  const trim = (n: number) => String(Math.round(n * 1000) / 1000);
  if (unit === "g") return Math.abs(amount) >= 1000 ? `${trim(amount / 1000)} kg` : `${amount} g`;
  if (unit === "ml") return Math.abs(amount) >= 1000 ? `${trim(amount / 1000)} L` : `${amount} ml`;
  if (unit === "bunch") return `${amount} ${Math.abs(amount) === 1 ? "bunch" : "bunches"}`;
  return `${amount} ${Math.abs(amount) === 1 ? "pc" : "pcs"}`;
};

export const BASE_UNIT_WORD: Record<BaseUnit, string> = { g: "grams", ml: "millilitres", piece: "pieces", bunch: "bunches" };

/** What one step of Find groups did (0107). */
export interface FindGroupsStep {
  loose_groups: number;
  loose_products: number;
  branded_proposed: number;
  /** Loose items still to make into groups after this step. */
  loose_left: number;
  /** Nothing left: the branded groups are made too. */
  done: boolean;
}

/**
 * One Find groups step lasts about this long: well inside the 8 seconds the database gives a
 * logged-in request (with thousands of products the whole job takes longer, 26 Nov 2026).
 */
export const FIND_GROUPS_STEP_MS = 2000;

export const createSizesApi = (client: Client) => {
  /** One step of Find groups (maxMs: stop making loose groups after that long; null: everything in one call). */
  const proposeStep = (maxMs: number | null = FIND_GROUPS_STEP_MS) => call<FindGroupsStep>(client, "admin_sizes_propose", { p_max_ms: maxMs });
  return {
    groups: () => call<SizeGroup[]>(client, "admin_size_groups"),
    proposeStep,
    /**
     * Finds groups among products not in one: loose items live at once (their stock moved into a basin), branded ones proposed.
     * Runs step after step until done; onStep gets the totals so far and how many loose items are left, for progress on screen.
     * Each step is saved as it finishes, so after a failure the groups made so far stay and pressing again carries on.
     */
    propose: async (onStep?: (soFar: { loose_groups: number; loose_products: number; branded_proposed: number; loose_left: number }) => void) => {
      const sum = { loose_groups: 0, loose_products: 0, branded_proposed: 0 };
      // Each step makes at least one group, so this ends; the cap only guards against a step that never says done.
      for (let step = 0; step < 10000; step++) {
        const r = await proposeStep();
        sum.loose_groups += r.loose_groups;
        sum.loose_products += r.loose_products;
        sum.branded_proposed += r.branded_proposed;
        if (r.done) return sum;
        onStep?.({ ...sum, loose_left: r.loose_left });
      }
      throw new Error("FIND_GROUPS_UNFINISHED");
    },
    /** Starting sizes and leeway by kind for loose groups (one group, or all). */
    fillStarting: (groupId?: string | null) => call<{ sizes_added: number; leeways_set: number }>(client, "admin_sizes_fill_starting", { p_group_id: groupId ?? null }),
    decide: (groupId: string, decision: "ok" | "split") => call<void>(client, "admin_size_group_decide", { p_group_id: groupId, p_decision: decision }),
    update: (groupId: string, patch: Partial<{ name: string; source_url: string | null; default_product_id: string; loose_kind: string; note: string | null }>) =>
      call<void>(client, "admin_size_group_update", { p_group_id: groupId, p_patch: patch }),
    /** Into another group, or its own product again (null). */
    move: (productId: string, groupId: string | null) => call<void>(client, "admin_size_move", { p_product_id: productId, p_group_id: groupId }),
    /** A new size of a loose group (paise; without a price, the default size's price per gram to the rupee). */
    add: (groupId: string, label: string, price?: number | null, mrp?: number | null) =>
      call<string>(client, "admin_size_add", { p_group_id: groupId, p_label: label, p_price: price ?? null, p_mrp: mrp ?? null }),
    remove: (productId: string) => call<void>(client, "admin_size_remove", { p_product_id: productId }),
    makeLoose: (name: string, productIds: string[], looseKind?: string | null) =>
      call<string>(client, "admin_size_make_loose", { p_name: name, p_product_ids: productIds, p_loose_kind: looseKind ?? null }),
    /** The group's leeway (storeId null), or one store's own (leeway null removes it); base units. */
    setLeeway: (groupId: string, storeId: string | null, leeway: number | null) =>
      call<void>(client, "admin_set_leeway", { p_group_id: groupId, p_store_id: storeId, p_leeway: leeway }),
    starting: () => call<{ kinds: LooseKind[]; few_left_at: number }>(client, "admin_size_starting"),
    setLooseKind: (kind: string, sizes: string[], leeway: number) => call<void>(client, "admin_set_loose_kind", { p_kind: kind, p_sizes: sizes, p_leeway: leeway }),
    setFewLeftAt: (n: number) => call<void>(client, "admin_size_settings_set", { p_few_left_at: n }),
  };
};

export type SizesApi = ReturnType<typeof createSizesApi>;

/** The database's refusals, in the Console's words. */
export const describeSizesError = (code: string): string | null => {
  if (code.startsWith("SIZE_UNIT_MISMATCH")) return "That size is not in the basin's unit (grams, millilitres, pieces or bunches).";
  return (
    {
      SIZE_EXISTS: "This size is already on sale.",
      LOOSE_SIZE: "A loose size stays with its basin. Remove the size instead.",
      ALREADY_GROUPED: "One of these products already has a group.",
      COUNT_THE_BASIN: "Loose sizes are counted in the basin. Count the basin product instead.",
      PRICE_ABOVE_MRP: "The price must be positive and not above the MRP.",
      FIND_GROUPS_UNFINISHED: "Find groups stopped before the end.",
    } as Record<string, string>
  )[code] ?? null;
};
