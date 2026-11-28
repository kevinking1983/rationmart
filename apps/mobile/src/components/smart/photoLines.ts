import { photoLineSuggestion, type ListCandidate, type PhotoFix, type PhotoFixLine, type PhotoReading } from "@ration/api";

/**
 * The customer's working copy of their handwritten list (photo-order.tsx): the AI's soft guesses to
 * start from, changed by Fix with AI chat or by hand. Nothing here touches the cart; the screen adds
 * the lines only when the customer says so.
 */
export interface WorkLine {
  /** Unique across the photos (1, 2, ...); the AI's fix refers to lines by it. */
  n: number;
  /** What the list says, as read (or as the customer typed it). */
  written: string;
  candidates: ListCandidate[];
  productId: string | null;
  packs: number;
  removed: boolean;
  /** How sure the guess is: clear, check, unclear (no product). */
  sure: "clear" | "check" | "unclear";
  /** Changed by the customer or by a fix they accepted. */
  changed: boolean;
}

/** The lines of every photo read, numbered one after another. */
export const linesFromReadings = (readings: PhotoReading[]): WorkLine[] => {
  const out: WorkLine[] = [];
  for (const r of readings) {
    for (const l of r.lines) {
      const g = photoLineSuggestion(l);
      out.push({ n: out.length + 1, written: l.text.trim(), candidates: l.candidates, productId: g.product_id, packs: g.quantity, removed: false, sure: g.sure, changed: false });
    }
  }
  return out;
};

export const nameOf = (l: WorkLine): string | null => l.candidates.find((c) => c.product_id === l.productId)?.name ?? null;

/** What Fix with AI chat is told: each line's words, the product guessed (its name) and the packs. No phone or address. */
export const toFixLines = (lines: WorkLine[]): PhotoFixLine[] =>
  lines.filter((l) => !l.removed).map((l) => ({ n: l.n, written: l.written || "(not read)", product: nameOf(l), quantity: l.productId ? l.packs : null }));

/** The AI's changes applied to the working list (only when the customer accepts them). */
export const applyFix = (lines: WorkLine[], fix: PhotoFix): WorkLine[] => {
  let next = [...lines];
  let n = Math.max(0, ...lines.map((l) => l.n));
  for (const ch of fix.changes) {
    const first = ch.candidates.find((c) => c.available)?.product_id ?? null;
    const packs = Math.max(1, Math.min(20, ch.packs || 1));
    if (ch.action === "add" || ch.n == null) {
      n += 1;
      next.push({ n, written: ch.as_written, candidates: ch.candidates, productId: first, packs, removed: false, sure: first ? "check" : "unclear", changed: true });
      continue;
    }
    next = next.map((l) => {
      if (l.n !== ch.n) return l;
      if (ch.action === "remove") return { ...l, removed: true, changed: true };
      if (ch.action === "packs") return { ...l, packs, changed: true };
      return { ...l, written: ch.as_written, candidates: ch.candidates, productId: first, packs, sure: first ? "check" : "unclear", changed: true };
    });
  }
  return next;
};

/** The lines that go to the cart: kept, with a product in stock. */
export const cartLines = (lines: WorkLine[]): { productId: string; packs: number }[] =>
  lines.filter((l) => !l.removed && l.productId && l.candidates.some((c) => c.product_id === l.productId && c.available)).map((l) => ({ productId: l.productId!, packs: l.packs }));

/** The soft guess beside a line: never final ("Toor dal?"), "Looks right" only when sure. */
export const guessText = (l: WorkLine): string => {
  const name = nameOf(l);
  if (!l.written && !name) return "Couldn't read";
  if (!name) return "Not sure";
  return l.sure === "clear" ? "Looks right" : `${name}?`;
};
