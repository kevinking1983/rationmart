/**
 * rvops (review of the riders build, R12): the right amount typed when an admin corrects a cash
 * handover. 0 means it was recorded by mistake, and any way of typing zero counts ("0", "0.00",
 * "0.0"); before, only the text "0" did. Empty text, words, a negative amount or less than a paisa
 * are not an amount.
 */

/** Paise for the rupees typed ("3000" -> 300000, "0.00" -> 0), or null when it is not an amount. */
export const correctedPaise = (text: string): number | null => {
  const t = text.trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  const paise = Math.round(n * 100);
  // Rounded to 0 from something that is not zero ("0.001"): not what was meant.
  if (paise === 0 && n !== 0) return null;
  return paise === 0 ? 0 : paise; // never -0
};
