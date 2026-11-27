/**
 * "Never empty" (the owner's rule 2): a row with too few items hides itself, so no screen shows
 * holes or a lonely card. Rail and Grid use it; use it around anything else that lists things.
 */
export const enough = (items: readonly unknown[] | null | undefined, min = 1): boolean => (items?.length ?? 0) >= min;

/** Draws its children only when there are at least `min` items (otherwise nothing, not even the title). */
export function EmptyHidden({ items, min = 1, children }: { items: readonly unknown[] | null | undefined; min?: number; children: React.ReactNode }) {
  return enough(items, min) ? <>{children}</> : null;
}
