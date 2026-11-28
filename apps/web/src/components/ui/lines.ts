// Full lines (web build, the owner's rule for every row): a row shows a whole number of lines at
// every width, trimmed to fit. Done with classes per breakpoint, so the server's page and the first
// render are the same.
//
// A row with fewer items than one line still shows them all on that one line (hunt-customer): hiding
// it instead made rows the phone shows vanish on a tablet or laptop (5 regulars in Buy again, 4
// recently viewed, 5 fresh items), so a customer on a laptop lost the row altogether.

export type Breakpoint = "base" | "sm" | "md" | "lg";
const HIDE: Record<Breakpoint, string> = { base: "hidden", sm: "sm:hidden", md: "md:hidden", lg: "lg:hidden" };
const SHOW: Record<Breakpoint, string> = { base: "block", sm: "sm:block", md: "md:block", lg: "lg:block" };

/** From a breakpoint up (until the next one listed): this many columns, at most this many lines. */
export interface LineRule { bp: Breakpoint; cols: number; lines: number }

/** How many of n items show in lines of `cols`, at most `lines` of them: whole lines, or all of them when they fill less than one. */
export const fullLines = (n: number, cols: number, lines: number): number =>
  n <= 0 ? 0 : n < cols ? n : Math.min(Math.floor(n / cols), lines) * cols;

/** The classes that show a row where it has something to show, and each item only inside its lines. */
export function lineClasses(n: number, rules: readonly LineRule[]) {
  const shown = rules.map((r) => ({ bp: r.bp, k: fullLines(n, r.cols, r.lines) }));
  return {
    row: shown.map((x) => (x.k ? SHOW[x.bp] : HIDE[x.bp])).join(" "),
    item: (i: number) => shown.map((x) => (i < x.k ? SHOW[x.bp] : HIDE[x.bp])).join(" "),
  };
}
