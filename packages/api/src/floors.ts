// heavy build (0150): heavy items to the door. The floor and the lift on an address (asked by the
// address forms, shown on the saved address line and to the delivery partner) and the order's
// weight on the delivery partner's order card: "3rd floor, no lift, 32 kg". The heavy line (gold)
// is a fixed rule in Console > Riders > Delivery rules, not AI.
import type { Client } from "./client";

/** The highest floor the forms offer. */
export const FLOOR_MAX = 30;

/** The floors the forms offer, ground (0) first. */
export const FLOORS: readonly number[] = Array.from({ length: FLOOR_MAX + 1 }, (_, n) => n);

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
};

/** A floor in the forms' list: "Ground", "1st", "3rd", "30th". */
export const floorOption = (n: number): string => (n === 0 ? "Ground" : ordinal(n));

/** A floor on its own: "Ground floor", "3rd floor". */
export const floorName = (n: number): string => (n === 0 ? "Ground floor" : `${ordinal(n)} floor`);

export interface FloorLift {
  floor?: number | null;
  lift?: boolean | null;
}

/**
 * The floor and the lift on one line: "3rd floor, no lift", "3rd floor, lift", "Ground floor";
 * null for an address saved before the floor was asked (nothing is shown).
 */
export const floorLiftLine = (a: FloorLift | null | undefined): string | null => {
  const f = a?.floor;
  if (f == null || !Number.isInteger(f) || f < 0) return null;
  if (f === 0) return floorName(0);
  return a?.lift == null ? floorName(f) : `${floorName(f)}, ${a.lift ? "lift" : "no lift"}`;
};

/** The order's weight: "32 kg", "about 32 kg" (some weights unknown), "under 1 kg"; null when nothing is known. */
export const weightText = (kg: number | null | undefined, about = false): string | null => {
  if (kg == null || !Number.isFinite(kg) || kg <= 0) return null;
  if (kg < 1) return "under 1 kg";
  return `${about ? "about " : ""}${Math.round(kg)} kg`;
};

/** The delivery partner's line: "3rd floor, no lift, 32 kg"; null when there is neither. */
export const riderLoadLine = (a: FloorLift | null | undefined, load: Pick<OrderLoad, "kg" | "about"> | null | undefined): string | null =>
  [floorLiftLine(a), weightText(load?.kg, load?.about ?? false)].filter(Boolean).join(", ") || null;

/** What the address forms say when the floor or the lift is missing; null when both are fine. */
export const floorFormError = (floor: number | null | undefined, lift: boolean | null | undefined): string | null => {
  if (floor == null || !Number.isInteger(floor) || floor < 0 || floor > FLOOR_MAX) return "Choose the floor (Ground if it is a house).";
  if (floor > 0 && lift == null) return "Choose Yes or No for the lift.";
  return null;
};

/** The floor and lift to save: the ground floor has no lift question. */
export const floorFields = (floor: number | null | undefined, lift: boolean | null | undefined): { floor: number | null; lift: boolean | null } => ({
  floor: floor ?? null,
  lift: floor != null && floor > 0 ? lift ?? null : null,
});

/** The order's weight (public.order_load): known weights only; heavy over Delivery rules' heavy weight. */
export interface OrderLoad {
  kg: number;
  /** Some line's weight is not known (counted as nothing). */
  about: boolean;
  heavy: boolean;
  heavy_kg: number;
}

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Error | null }> };

/** The order's weight for its delivery partner (while the order is theirs), the location's staff and support. */
export const fetchOrderLoad = async (client: Client, orderId: string): Promise<OrderLoad | null> => {
  const { data, error } = await (client as unknown as Rpc).rpc("order_load", { p_order_id: orderId });
  if (error) throw error;
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  return { kg: Number(d.kg ?? 0), about: d.about === true, heavy: d.heavy === true, heavy_kg: Number(d.heavy_kg ?? 0) };
};
