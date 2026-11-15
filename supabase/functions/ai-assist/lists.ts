/**
 * Shopping list lines matched to the catalogue (not AI): shared by list_to_cart (index.ts) and
 * photo_reading (vision.ts). The AI only gives the words; the products come from the database.
 */
import type { Json } from "./util.ts";

export type Call = <T>(fn: string, args?: Json) => Promise<T>;
export type ListLine = { as_written: string; quantity: number | null; unit: string | null; search_terms: string[] };
export type MatchedLine = ListLine & { packs: number; candidates: Json[]; ai?: boolean };
type Candidates = { term: string; candidates: Json[] }[];

/** Packs for a line: "2" with no unit is two packs; "1 kg" is one pack of the size asked. */
export const packsFor = (l: ListLine) => (l.unit === null && l.quantity !== null && Number.isInteger(l.quantity) && l.quantity > 0 ? Math.min(l.quantity, 20) : 1);

/** Catalogue search (not AI) for lines the AI read: the first search term, then the second for lines with no match. */
export const findCandidates = async (call: Call, storeId: string, lines: ListLine[]): Promise<MatchedLine[]> => {
  if (!lines.length) return [];
  const first = await call<Candidates>("ai_catalog_candidates", { p_store_id: storeId, p_terms: lines.map((l) => l.search_terms[0] ?? l.as_written) });
  const retry = lines.map((l, i) => (first[i]?.candidates.length === 0 && l.search_terms[1] ? i : -1)).filter((i) => i >= 0);
  if (retry.length) {
    const second = await call<Candidates>("ai_catalog_candidates", { p_store_id: storeId, p_terms: retry.map((i) => lines[i].search_terms[1]) });
    retry.forEach((lineIndex, k) => (first[lineIndex] = second[k]));
  }
  return lines.map((l, i) => ({ ...l, packs: packsFor(l), candidates: first[i]?.candidates ?? [], ai: true }));
};
