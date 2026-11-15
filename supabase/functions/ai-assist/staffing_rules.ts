/**
 * Staffing rates: orders an hour per packer and per rider. Learned per store from real pick and
 * delivery times (ai_admin_staffing_rates: order_events from packing to ready, and from picked up
 * to delivered and back) once the store has enough measured orders (staffing_settings: 50 in 4
 * weeks by default); until then the fixed numbers (12 and 4). The plan always says which is in use.
 * Fixed rules the team controls (Settings > Staffing), not AI. Tested in price_rules_test.ts.
 */
import { num, ORDERS_PER_PACKER_HOUR, ORDERS_PER_RIDER_HOUR, type Row } from "./admin_rules.ts";

export type Rates = { packer: number; rider: number; learned: boolean; why: string };

export const FIXED_RATES: Rates = {
  packer: ORDERS_PER_PACKER_HOUR, rider: ORDERS_PER_RIDER_HOUR, learned: false,
  why: `Fixed rates: about ${ORDERS_PER_PACKER_HOUR} orders an hour per packer and ${ORDERS_PER_RIDER_HOUR} per rider.`,
};

/** The rates in use from ai_admin_staffing_rates (null: the read failed, so the fixed numbers). */
export const ratesInUse = (r: Row | null): Rates => {
  if (!r) return FIXED_RATES;
  const packer = num(r.packer) || ORDERS_PER_PACKER_HOUR;
  const rider = num(r.rider) || ORDERS_PER_RIDER_HOUR;
  if (r.learned === true) {
    return {
      packer, rider, learned: true,
      why: `Learned from ${num(r.orders_measured)} delivered orders in ${num(r.weeks)} weeks: a pick takes about ${num(r.pick_minutes)} minutes (${packer} orders an hour per packer), ` +
        `a delivery about ${num(r.delivery_minutes)} minutes and the ride back (${rider} an hour per rider).`,
    };
  }
  return {
    packer, rider, learned: false,
    why: `Fixed rates (${packer} orders an hour per packer, ${rider} per rider) until ${num(r.needed)} orders in ${num(r.weeks)} weeks have pick and delivery times; ${num(r.orders_measured)} so far.`,
  };
};
