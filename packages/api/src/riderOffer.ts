// The rider's offer: how far the trip goes and what it pays (rideroffer build, 0197; next-level review point 219).
// The figures are worked out on the server (rider_my_offers, as My tab counts pay); these are only the lines the
// offer screen shows. Fixed rules, nothing here is AI. Run as it is by scripts/rideroffer.test.mjs.
import type { RiderOffer } from "./riderApp";

type Money = (paise: number) => string;
const kmText = (km: number) => `${Number(km).toFixed(1)} km`;

/** The offer's drop line: "To Kukatpally · 2.4 km" (the area only; null on an older server). */
export const offerDropLine = (o: RiderOffer): string | null => {
  if (o.km == null) return null;
  return o.area ? `To ${o.area} · ${kmText(o.km)}` : `${kmText(o.km)} to the drop`;
};

/** The offer's pay line, as My tab counts it: "You earn ₹47 (₹25 + ₹22 for 2.4 km)", or "₹35 (the minimum)". */
export const offerPayLine = (o: RiderOffer, money: Money): string | null => {
  if (o.pay == null) return null;
  const drop = o.drop_pay ?? 0;
  const km = o.km_pay ?? 0;
  if (o.pay > drop + km) return `You earn ${money(o.pay)} (the minimum)`;
  return `You earn ${money(o.pay)} (${money(drop)} + ${money(km)} for ${kmText(o.km ?? 0)})`;
};

/** A tip the customer already gave: "+ ₹20 tip, all yours". */
export const offerTipLine = (o: RiderOffer, money: Money): string | null => (o.tip && o.tip > 0 ? `+ ${money(o.tip)} tip, all yours` : null);
