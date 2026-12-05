/**
 * checkout build (0176, next-level review point 127): the note for the delivery partner and the
 * ticked instruction tiles kept with the address. Plain rules (no React, no imports), shared by the
 * app's and the website's checkout and checked by scripts/checkout-notes.test.mjs. Fixed rules,
 * nothing AI.
 *
 * At checkout the saved note fills itself in when the delivery address is chosen. A change there is
 * for this order only, unless the customer ticks "Save for next time". With nothing saved yet, what
 * they type is saved with the address (ticked by default: the note is saved once).
 */

/** The tiles that can be saved (the same four the checkout shows, in their order). */
export const DELIVERY_TILES = ["Avoid calling", "Don't ring the bell", "Leave at the door", "Pet at home"] as const;

export interface DeliveryNote {
  note: string;
  tiles: string[];
}

export const EMPTY_NOTE: DeliveryNote = { note: "", tiles: [] };

/** What an address has saved, cleaned: only known tiles, in their own order. */
export const savedNoteOf = (a: { delivery_note?: string | null; delivery_tiles?: readonly string[] | null } | null | undefined): DeliveryNote => ({
  note: (a?.delivery_note ?? "").trim(),
  tiles: DELIVERY_TILES.filter((t) => (a?.delivery_tiles ?? []).includes(t)),
});

const same = (a: DeliveryNote, b: DeliveryNote): boolean =>
  a.note.trim() === b.note.trim() && DELIVERY_TILES.every((t) => a.tiles.includes(t) === b.tiles.includes(t));

const blank = (n: DeliveryNote): boolean => !n.note.trim() && !DELIVERY_TILES.some((t) => n.tiles.includes(t));

/**
 * The "Save for next time" choice under the instructions: hidden (null) when checkout shows what is
 * saved; otherwise its default, on when nothing is saved yet (saved once), off when the customer
 * changed a saved note (changeable for one order).
 */
export const saveNoteDefault = (saved: DeliveryNote, current: DeliveryNote): boolean | null => {
  if (same(saved, current)) return null;
  return blank(saved);
};

/** What to save with the address at Place order, or null to leave it as it is. */
export const noteToSave = (saved: DeliveryNote, current: DeliveryNote, save: boolean | null): DeliveryNote | null => {
  if (!save || same(saved, current)) return null;
  return { note: current.note.trim().slice(0, 200), tiles: DELIVERY_TILES.filter((t) => current.tiles.includes(t)) };
};

/** The same note and tiles (spaces around the note and the tiles' order do not count). */
export const sameNote = same;

/**
 * What checkout shows when the delivery address becomes `next`: its saved note and tiles; with
 * nothing saved there, what the customer typed themselves stays (for example the note typed for a
 * new family address), but a note filled in from the address before is not carried over.
 */
export const fillNote = (before: DeliveryNote, current: DeliveryNote, next: DeliveryNote): DeliveryNote => {
  if (!blank(next)) return { note: next.note, tiles: [...next.tiles] };
  if (same(before, current)) return { ...EMPTY_NOTE, tiles: [] };
  return { note: current.note, tiles: [...current.tiles] };
};
