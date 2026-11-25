/**
 * Test builds (EXPO_PUBLIC_TEST_NUMBERS=on) show the technical reason under an error, so a tester can
 * send it to the developer; customers' builds never show it.
 */
export const SHOW_TEST_DETAILS = process.env.EXPO_PUBLIC_TEST_NUMBERS === "on";

/** The reason an error carries: a server error's code, message, details and hint, or the message. */
export const errorDetail = (e: unknown): string => {
  if (!e) return "";
  if (e instanceof Error && !("code" in e)) return `${e.name}: ${e.message}`;
  const x = e as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  return [x.code, x.message, x.details, x.hint].filter((v) => v !== undefined && v !== null && v !== "").map(String).join(" · ") || String(e);
};
