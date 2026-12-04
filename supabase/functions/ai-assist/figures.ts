/**
 * Ask your data: every figure in an answer must be in the reports it came from. Money in the
 * reports is in paise and answers give rupees, so a figure matches a report number directly, or
 * as rupees of a paise amount (to the rupee), allowing for rounding.
 */

/** All numbers in a report: numeric values and numbers written inside text. */
export const numbersIn = (data: unknown, out: number[] = []): number[] => {
  if (typeof data === "number" && Number.isFinite(data)) out.push(data);
  else if (typeof data === "string") for (const m of data.replace(/(\d),(?=\d)/g, "$1").matchAll(/-?\d+(?:\.\d+)?/g)) out.push(Number(m[0]));
  else if (Array.isArray(data)) data.forEach((d) => numbersIn(d, out));
  else if (data && typeof data === "object") Object.values(data).forEach((d) => numbersIn(d, out));
  return out;
};

/** Numbers written in a figure's value ("Rs 12,345.50", "45 %", "3 orders"). */
export const numbersInValue = (value: string): number[] =>
  [...value.replace(/(\d),(?=\d)/g, "$1").matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

const close = (a: number, b: number, share = 0.005) => Math.abs(a - b) <= Math.max(0.5, Math.abs(b) * share);

/**
 * Whether the number appears in the report numbers: directly, as rupees of a paise amount (to the
 * rupee), or as rounded lakhs or crores of rupees of a paise amount ("Rs 1.2 lakh").
 */
export const inReports = (x: number, reportNumbers: number[]): boolean =>
  reportNumbers.some((n) => close(x, n) || Math.abs(x * 100 - n) < 100 || close(x * 1e7, n, 0.05) || close(x * 1e9, n, 0.05));

/** The figures whose numbers could not be found in the reports. */
export const uncheckedFigures = (figures: { label: string; value: string }[], reports: unknown): string[] => {
  const nums = numbersIn(reports);
  return figures.filter((f) => numbersInValue(f.value).some((x) => !inReports(x, nums))).map((f) => `${f.label}: ${f.value}`);
};

/**
 * console build (R27): numbers written in an answer's sentences that are in none of the sources (the
 * reports read, the question asked), with the same matching as the figures. Signs are ignored, so a
 * date or a range written with hyphens ("1-7 Nov") is compared as its numbers.
 */
export const numbersNotIn = (text: string, sources: unknown): number[] => {
  const known = numbersIn(sources).map(Math.abs);
  return [...new Set(numbersInValue(text).map(Math.abs))].filter((x) => !inReports(x, known));
};
