import type { ListCandidate, PhotoFix, PhotoFixLine, PhotoReading } from "@ration/api";

/**
 * The customer's handwritten list as they fix it (w-shop build): each line as written, the product
 * it now points at and how many packs. Pure functions, so the website's Fix with AI chat stays
 * predictable (and tested in scripts/web-shop.test.mjs).
 */
export interface WorkLine {
  n: number;
  written: string;
  product: ListCandidate | null;
  packs: number;
  removed: boolean;
}

const MAX_PACKS = 20;
const firstAvailable = (cs: ListCandidate[]): ListCandidate | null => cs.find((c) => c.available) ?? null;

/** The reading's soft guesses as the starting list (the first product in stock for each line). */
export const linesFromReading = (r: Pick<PhotoReading, "lines">): WorkLine[] =>
  r.lines.map((l) => ({ n: l.n, written: l.text, product: firstAvailable(l.candidates), packs: Math.max(1, l.packs || 1), removed: false }));

/** What Fix with AI chat is told: the lines still on the list (no phone or address, only the list). */
export const fixInput = (lines: WorkLine[]): PhotoFixLine[] =>
  lines.filter((l) => !l.removed).map((l) => ({ n: l.n, written: l.written, product: l.product?.name ?? null, quantity: l.packs }));

/**
 * The list after the AI's changes, which the customer has seen and said yes to ("Yes, add to cart"
 * or "Change more"): replace a line's product, change its packs, remove it, or add a new line.
 */
export const applyFix = (lines: WorkLine[], fix: Pick<PhotoFix, "changes">): WorkLine[] => {
  let next = lines.map((l) => ({ ...l }));
  let nextN = Math.max(0, ...lines.map((l) => l.n)) + 1;
  for (const c of fix.changes) {
    const packs = Math.max(1, Math.min(MAX_PACKS, c.packs || 1));
    const product = firstAvailable(c.candidates);
    if (c.action === "add") {
      next.push({ n: nextN++, written: c.as_written, product, packs, removed: false });
      continue;
    }
    next = next.map((l) => {
      if (l.n !== c.n) return l;
      if (c.action === "remove") return { ...l, removed: true };
      if (c.action === "packs") return { ...l, packs, product: product ?? l.product };
      return { ...l, written: c.as_written || l.written, product, packs };
    });
  }
  return next;
};

/** The lines that go in the cart: on the list, with a product in stock. */
export const cartLines = (lines: WorkLine[]): { product_id: string; quantity: number }[] =>
  lines.filter((l) => !l.removed && l.product?.available).map((l) => ({ product_id: l.product!.product_id, quantity: l.packs }));

/** "Toor dal?": a guess, never a claim. */
export const guessText = (l: Pick<WorkLine, "product">): string => (l.product ? `${l.product.name.replace(/\s*\(.*\)$/, "")}?` : "Not sure yet");
