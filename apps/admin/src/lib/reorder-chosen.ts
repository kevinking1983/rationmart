// Buying > Reorder suggestions: which lines "Create draft purchase orders" takes. Plain functions with no Console
// imports, so scripts/rv-screens3.test.mjs checks them.
//
// rv-screens3 review: with "Only what falls short" (also how Needs you today opens the page, ?view=short) the table
// showed only the short lines, but the drafts were made from every line, so a person who saw 3 lines got drafts for
// all of them. The drafts now hold exactly the lines on screen (with a supplier, not skipped, within the budget).

export interface ReorderLine {
  product_id: string;
  supplier_id: string | null;
  within_budget: boolean;
  short_by?: number;
}

/** The lines the table shows: all of them, or only those falling short before the supplier can deliver. */
export const reorderShown = <T extends ReorderLine>(rows: readonly T[], shortOnly: boolean): T[] =>
  shortOnly ? rows.filter((r) => (r.short_by ?? 0) > 0) : [...rows];

/** The lines the drafts are made from: shown, with a supplier, not skipped, and within the budget when one is set. */
export const reorderChosen = <T extends ReorderLine>(rows: readonly T[], o: { shortOnly: boolean; skip: Record<string, boolean>; budgetSet: boolean }): T[] =>
  reorderShown(rows, o.shortOnly).filter((r) => r.supplier_id && !o.skip[r.product_id] && (!o.budgetSet || r.within_budget));
