/**
 * console build (b2): a price typed in rupees in the Console assistant's boxes. The box keeps the
 * person's own text while they type ("4", "45", "45.5", or empty while retyping); only a whole,
 * valid amount reaches the suggestion, and the box shows the saved price again when it loses focus.
 * Before, every key press was turned into a price at once, so an empty box became ₹1 and "45" could
 * not be typed after deleting.
 */

/** Paise for text typed as rupees ("45.5" -> 4550), or null while it is not an amount above zero yet. */
export const typedRupees = (text: string): number | null => {
  const t = text.trim();
  if (!/^\d+(?:\.\d{0,2})?$/.test(t)) return null;
  const paise = Math.round(Number(t) * 100);
  return paise > 0 ? paise : null;
};

/** The text a box shows for a price in paise ("4550" -> "45.5", "4500" -> "45"). */
export const rupeesText = (paise: number): string => String(Math.round(paise) / 100);
