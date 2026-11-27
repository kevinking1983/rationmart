/**
 * Reviewer logins (Console > Settings > Reviewer logins, 0116): Google's and Cashfree's reviewers log
 * in with a fixed phone number and a 6-digit code, without an SMS. The apps try the code with the
 * login service first; only when that fails do they ask here.
 *
 * Kept safe: it works only where the system allows it (REVIEWER_LOGINS=on: production always, the
 * test system only when its settings file says so), only while the Console switch is on, only for
 * the configured numbers, each for its own app; the database checks the code (salted hash), locks a
 * number for 15 minutes after five wrong codes and logs every try. Every refusal answers the same, so
 * nobody can learn which numbers are reviewer logins.
 *
 * The session: the login gets a random password for a moment, signs in with it (as the login
 * service does for any password login) and gets another random one straight after, so no password
 * is ever known to anybody or usable again. The apps then set the session they were given.
 */

export type ReviewerApp = "customer" | "delivery";

export interface ReviewerCheck {
  ok: boolean;
  login_id?: string;
  user_id?: string | null;
  phone?: string;
}

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  token_type?: string;
}

/** What the handler needs (the tests pass fakes). */
export interface ReviewerDeps {
  /** REVIEWER_LOGINS=on for this system. */
  allowed: boolean;
  check(phone: string, code: string, app: ReviewerApp): Promise<ReviewerCheck>;
  /** Makes the phone login (confirmed), answering its id. */
  createUser(phone: string): Promise<string>;
  setPassword(userId: string, password: string): Promise<void>;
  signIn(phone: string, password: string): Promise<Session>;
  /** Links the login; the delivery reviewer gets a test order waiting. */
  ready(loginId: string, userId: string): Promise<{ test_order: string | null }>;
  randomPassword(): string;
}

export interface ReviewerAnswer {
  status: number;
  body: Record<string, unknown>;
}

const refused: ReviewerAnswer = { status: 401, body: { error: "WRONG_CODE", message: "That code did not match." } };

/** 91 followed by an Indian mobile number, from what the app sends (+91..., 91..., or 10 digits). */
export const reviewerPhone = (raw: unknown): string | null => {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? `91${ten}` : null;
};

export const randomPassword = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/[^A-Za-z0-9]/g, "").slice(0, 40) + "Aa1!";
};

export const handleReviewerLogin = async (deps: ReviewerDeps, body: unknown): Promise<ReviewerAnswer> => {
  if (!deps.allowed) return { status: 404, body: { error: "NOT_AVAILABLE" } };
  const b = (body ?? {}) as { phone?: unknown; code?: unknown; app?: unknown };
  const phone = reviewerPhone(b.phone);
  const code = typeof b.code === "string" ? b.code.trim() : "";
  const app = b.app === "delivery" ? "delivery" : b.app === "customer" ? "customer" : null;
  if (!phone || !/^\d{6}$/.test(code) || !app) return { status: 400, body: { error: "BAD_REQUEST" } };

  const check = await deps.check(phone, code, app);
  if (!check.ok || !check.login_id) return refused;

  const userId = check.user_id ?? (await deps.createUser(phone));
  const password = deps.randomPassword();
  await deps.setPassword(userId, password);
  let session: Session;
  try {
    session = await deps.signIn(phone, password);
  } finally {
    // Whatever happened, the password used here is gone at once.
    await deps.setPassword(userId, deps.randomPassword());
  }
  const ready = await deps.ready(check.login_id, userId);
  return {
    status: 200,
    body: {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in ?? null,
      token_type: session.token_type ?? "bearer",
      test_order: ready.test_order ?? null,
    },
  };
};
