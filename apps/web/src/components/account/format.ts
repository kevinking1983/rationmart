// w-account build: small words the Account pages share.

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export const ordinal = (n: number): string => {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** "the 1st" from an India date ("2026-12-01"). */
export const dayOfMonth = (isoDate: string): string => `the ${ordinal(Number(isoDate.slice(8, 10)) || 1)}`;

/** "since March", or "since March 2025" when it was before this year (India time). */
export const sinceMonth = (iso: string, now = new Date()): string => {
  const d = new Date(iso);
  const opts = { timeZone: "Asia/Kolkata" } as const;
  const year = d.toLocaleDateString("en-IN", { ...opts, year: "numeric" });
  const month = d.toLocaleDateString("en-IN", { ...opts, month: "long" });
  return year === now.toLocaleDateString("en-IN", { ...opts, year: "numeric" }) ? `since ${month}` : `since ${month} ${year}`;
};

/** "Ravi" from "Ravi Kumar"; "" for no name. */
export const firstOf = (name: string | null | undefined): string => (name ?? "").trim().split(/\s+/)[0] ?? "";

/** The letter in the round avatar. */
export const initialOf = (name: string | null | undefined): string => (firstOf(name).charAt(0) || "R").toUpperCase();
