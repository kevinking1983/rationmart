/**
 * The website's (and the Console's) login-code request with the "are you human?" check (Cloudflare
 * Turnstile), owner's decision of 28 Nov 2026: the check is on for the website only.
 *
 * Why a function: the login service's own check ([auth.captcha]) is one switch for every client, so
 * it would also refuse the customer and delivery apps, which cannot show the check yet (they have no
 * web view). So the login service never asks for it; instead the website sends its code request
 * here with the token: Cloudflare confirms the token, then the code is asked for as the person
 * would have (the SMS hook's limits per number and per hour apply as always). The apps keep asking
 * the login service directly, without a token, and never see the check.
 *
 * Works only while this system has the secret key (TURNSTILE_SECRET_KEY, from TURNSTILE_SITE_KEY and
 * TURNSTILE_SECRET_KEY in its settings file); the website shows the check only with the site key.
 */

export interface LoginCodeError {
  message: string;
  status?: number;
  code?: string;
}

/** What the handler needs (the tests pass fakes). */
export interface LoginCodeDeps {
  /** TURNSTILE_SECRET_KEY is set for this system. */
  on: boolean;
  /** Cloudflare's answer for the token (siteverify), for the person's address. */
  verify(token: string, ip: string | null): Promise<boolean>;
  /** Asks the login service for an SMS code (its own answer when it refuses). */
  sendCode(phone: string, shouldCreateUser: boolean, ip: string | null): Promise<LoginCodeError | null>;
}

export interface LoginCodeAnswer {
  status: number;
  body: Record<string, unknown>;
}

/** The phone as the login service takes it (+91 and the 10 digits), or null. Test numbers start with 5. */
export const loginCodePhone = (raw: unknown): string | null => {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const ten = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[5-9]\d{9}$/.test(ten) ? `+91${ten}` : null;
};

/** The person's own address, as Cloudflare passes it on (for Turnstile and the login service's limits). */
export const clientIp = (headers: Headers): string | null =>
  headers.get("cf-connecting-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

/** The code the login service gives a failed check, so the pages show "finish the check" (humanCheck.ts). */
export const HUMAN_CHECK_REFUSED: LoginCodeAnswer = {
  status: 400,
  body: { error: "captcha_failed", code: "captcha_failed", message: "captcha protection: the check that you are human did not pass" },
};

export const handleLoginCode = async (deps: LoginCodeDeps, body: unknown, ip: string | null): Promise<LoginCodeAnswer> => {
  if (!deps.on) return { status: 404, body: { error: "NOT_AVAILABLE", message: "The check that you are human is off on this system." } };
  const b = (body ?? {}) as { phone?: unknown; token?: unknown; shouldCreateUser?: unknown };
  const phone = loginCodePhone(b.phone);
  if (!phone) return { status: 400, body: { error: "BAD_REQUEST", message: "Enter a valid 10-digit Indian mobile number" } };
  const token = typeof b.token === "string" ? b.token.trim() : "";
  // No token, or one Cloudflare does not confirm (used before, expired, made elsewhere): no code.
  if (!token || token.length > 4096 || !(await deps.verify(token, ip))) return HUMAN_CHECK_REFUSED;
  const refused = await deps.sendCode(phone, b.shouldCreateUser !== false, ip);
  if (refused) return { status: refused.status && refused.status >= 400 ? refused.status : 400, body: { error: refused.code ?? "NOT_SENT", code: refused.code ?? null, message: refused.message } };
  return { status: 200, body: { sent: true } };
};

/**
 * Cloudflare's siteverify: success, and (when it says) the page's action: "login" for a code request,
 * "waitlist" for the waitlist without a login (waitlist-join, waitlist build), so a token made for one
 * cannot be spent on the other.
 */
export const TURNSTILE_TIMEOUT_MS = 10_000;

export const turnstileVerify = async (secret: string, token: string, ip: string | null, fetchFn: typeof fetch = fetch, action = "login"): Promise<boolean> => {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    // build pay (P9): a slow check gives up after 10 s and refuses the code, as any failure does.
    const res = await fetchFn("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form, signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS) });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean; action?: string };
    return data.success === true && (!data.action || data.action === action);
  } catch {
    return false;
  }
};
