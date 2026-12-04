/**
 * notify build (0143): the reminders the database plans (run_notifier, type NUDGE). Each message is
 * one approved sentence for one customer; it goes to every phone they are logged in on, on the apps'
 * own "news" Android channel (normal importance: not the loud order-update channel, and switched off
 * on its own in the phone's settings), and what reached the phones is reported back
 * (notify_sends_delivered). A tap opens what `data` says (packages/api notifierRoute); there are no
 * action buttons (owner's decision: no Fewer / Stop; the phone's own switch remains).
 */

/** Where a tap opens, as the database planned it (notify_sends.opens). */
export interface NudgeOpens {
  kind?: string;
  q?: string;
  ready?: string[];
  festival_id?: string;
  dish_id?: string;
  slug?: string;
  /** b2bhome build (0154): "b2b" for a Business reminder (the app opens the Business section first). */
  section?: string;
}

export interface NudgeSend {
  id: string;
  user_id: string;
  title: string;
  body: string;
  opens: NudgeOpens | null;
}

export interface NudgeResult {
  id: string;
  devices: number;
  error?: string;
}

/** The Android channel both apps create for these (lib/push.ts registerForPush). */
export const NEWS_CHANNEL = "news";

/** Push data: flat strings (Expo and FCM carry them as they are). `kind: "notifier"` tells the app it is one of these. */
export const nudgeData = (s: NudgeSend): Record<string, string> => {
  const o = s.opens ?? {};
  const data: Record<string, string> = { kind: "notifier", send_id: s.id, open: o.kind ?? "home" };
  if (o.q) data.q = o.q;
  if (o.ready?.length) data.ready = o.ready.slice(0, 8).join(",");
  if (o.festival_id) data.festival_id = o.festival_id;
  if (o.dish_id) data.dish_id = o.dish_id;
  if (o.slug) data.slug = o.slug;
  // b2bhome build (0154): a Business reminder opens in the Business section.
  if (o.section === "b2b") data.section = "b2b";
  return data;
};

/** The Expo messages for one customer's phones. */
export const nudgeMessages = (tokens: string[], s: NudgeSend) =>
  tokens.map((to) => ({ to, title: s.title, body: s.body, sound: "default", channelId: NEWS_CHANNEL, priority: "default", data: nudgeData(s) }));

export interface NudgeDeps {
  /** The customer's push tokens. */
  tokensOf: (userId: string) => Promise<string[]>;
  /** Sends Expo messages; returns each one's error (DeviceNotRegistered...) or null. */
  post: (messages: ReturnType<typeof nudgeMessages>) => Promise<(string | null)[]>;
  /** Removes tokens Expo says are gone. */
  forget: (tokens: string[]) => Promise<void>;
}

/**
 * Sends every message, one customer at a time; a failure on one never stops the others. A message
 * reached its customer when at least one phone took it.
 */
export const sendNudges = async (sends: NudgeSend[], deps: NudgeDeps): Promise<NudgeResult[]> => {
  const out: NudgeResult[] = [];
  for (const s of sends) {
    if (!s?.id || !s.user_id || !s.body) continue;
    try {
      const tokens = await deps.tokensOf(s.user_id);
      if (!tokens.length) {
        out.push({ id: s.id, devices: 0, error: "no phone" });
        continue;
      }
      const errors = await deps.post(nudgeMessages(tokens, s));
      const dead = tokens.filter((_, i) => errors[i] === "DeviceNotRegistered");
      if (dead.length) await deps.forget(dead);
      const reached = tokens.filter((_, i) => !errors[i]).length;
      out.push(reached ? { id: s.id, devices: reached } : { id: s.id, devices: 0, error: errors.find((e) => e) ?? "not delivered" });
    } catch (e) {
      out.push({ id: s.id, devices: 0, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) });
    }
  }
  return out;
};
