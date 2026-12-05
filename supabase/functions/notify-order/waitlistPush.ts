/**
 * waitlist build (0175, review point 132): "We're now open" as an app notification to the waitlist without a
 * login, when a store opens near the spot the person chose. The database's timed job (run_open_waitlist_sms)
 * posts a batch (type WAITLIST_PUSH): one entry per sign-up, with the notification token the app gave when
 * the person joined. Each was claimed before it was posted, so it goes once; what happened goes back
 * (open_waitlist_push_sent): "sent", or why not. Kept apart from index.ts so it can be tested without a
 * database or a push service.
 */

export interface WaitlistPushSend {
  id: string;
  token: string;
}

export interface WaitlistPushResult {
  id: string;
  result: string;
}

/** The words: the same for everyone (no area, no name), as the SMS. */
export const WAITLIST_OPEN_PUSH = {
  title: "We're now open",
  body: "Good news: RationMart now delivers where you asked. Open the app to start shopping.",
} as const;

/** The entries that make sense (an id and a token), each once. */
export const waitlistPushSends = (sends: unknown): WaitlistPushSend[] => {
  const seen = new Set<string>();
  const out: WaitlistPushSend[] = [];
  for (const s of Array.isArray(sends) ? (sends as Partial<WaitlistPushSend>[]) : []) {
    if (typeof s?.id !== "string" || !s.id || typeof s?.token !== "string" || !s.token.trim() || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push({ id: s.id, token: s.token.trim() });
  }
  return out;
};

/**
 * Sends every entry in one go and answers one result per entry. post answers, for each message in
 * order, null when the push service took it, or why not; a post that fails answers that failure for all.
 */
export const sendWaitlistPush = async (
  sends: unknown,
  post: (messages: { to: string; title: string; body: string; data: Record<string, string> }[]) => Promise<(string | null)[]>,
): Promise<WaitlistPushResult[]> => {
  const list = waitlistPushSends(sends);
  if (!list.length) return [];
  let answers: (string | null)[];
  try {
    answers = await post(list.map((s) => ({ to: s.token, ...WAITLIST_OPEN_PUSH, data: { role: "customer", waitlist: "open" } })));
  } catch (e) {
    const why = `not reached: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`;
    return list.map((s) => ({ id: s.id, result: why }));
  }
  return list.map((s, i) => {
    const a = answers[i];
    return { id: s.id, result: a === null ? "sent" : `not reached: ${String(a ?? "no answer").slice(0, 200)}` };
  });
};
