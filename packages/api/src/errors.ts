/**
 * The message of a thrown value. Supabase returns errors as plain objects ({ message, code, ... }),
 * not Error instances, so `e instanceof Error` alone loses the server's message.
 */
export const errorMessage = (e: unknown): string => {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  return typeof e === "string" ? e : "Something went wrong. Please try again.";
};
