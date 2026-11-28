import type { Client } from "./client";
import { errorMessage } from "./errors";

/**
 * "Are you human?" (Cloudflare Turnstile) on the login-code request, owner's point 61: on for the
 * website and the Console only (decided 28 Nov 2026; the apps cannot show it yet and never ask for
 * it). It is on when the site key is in the build (NEXT_PUBLIC_TURNSTILE_SITE_KEY) and the edge
 * functions have the secret (both from TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in the settings
 * file): the page sends its code request with the token to the login-code function, which asks
 * Cloudflare. The login service's own check ([auth.captcha]) stays off, so the apps are never
 * refused. Without the keys everything works exactly as before: no widget and no token.
 *
 * A token is good for one request: after each code request the widget runs again.
 */

/** Turnstile's script; widgets are drawn where the page asks (render=explicit). */
export const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** Whether the check is on in this build. */
export const humanCheckOn = (siteKey: string | null | undefined): siteKey is string => typeof siteKey === "string" && siteKey.trim().length > 0;

/** The options for signInWithOtp: an SMS code, with the token when there is one. */
export const otpOptions = (opts: { captchaToken?: string | null; shouldCreateUser?: boolean } = {}) => ({
  channel: "sms" as const,
  ...(opts.shouldCreateUser === false ? { shouldCreateUser: false } : {}),
  ...(opts.captchaToken ? { captchaToken: opts.captchaToken } : {}),
});

/** The request was refused for a missing or failed check (the messages name "captcha"; login-code's code is captcha_failed). */
export const isHumanCheckError = (e: unknown): boolean =>
  !!e && (/captcha/i.test(errorMessage(e)) || (typeof e === "object" && (e as { code?: unknown }).code === "captcha_failed"));

export const HUMAN_CHECK_FAILED = "Please finish the check that you are human, then try again.";
/**
 * The apps never ask for the check. Should the login service ask for it anyway (its own check
 * switched on by hand), an app cannot log in; it says so plainly instead of a wrong code or an error.
 */
export const HUMAN_CHECK_APP_UPDATE = "Logging in from the app is paused for a moment. Please try again later, or log in on our website.";

/**
 * Asks for an SMS login code. With a human-check token (the website and the Console, while the check
 * is on) through the login-code function, which asks Cloudflare first; without one (the apps, and
 * everyone while the check is off) straight from the login service, exactly as before. Answers the
 * refusal as the login service would ({ message, status, code }), never throws for a refusal.
 */
export const requestLoginCode = async (
  client: Client,
  phone: string,
  opts: { captchaToken?: string | null; shouldCreateUser?: boolean } = {},
): Promise<{ error: { message: string; status?: number; code?: string } | null }> => {
  if (!opts.captchaToken) {
    const { error } = await client.auth.signInWithOtp({ phone, options: otpOptions({ shouldCreateUser: opts.shouldCreateUser }) });
    return { error: error ? { message: error.message, status: error.status, code: (error as { code?: string }).code } : null };
  }
  const { error } = await client.functions.invoke("login-code", { body: { phone, token: opts.captchaToken, shouldCreateUser: opts.shouldCreateUser !== false } });
  if (!error) return { error: null };
  // An answer from the function carries the refusal in its body; no answer is a lost connection.
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    const body = (await response.json().catch(() => null)) as { message?: string; code?: string | null; error?: string } | null;
    if (body) return { error: { message: body.message ?? body.error ?? "Could not send a code. Try again in a moment.", status: response.status, code: body.code ?? undefined } };
  }
  return { error: { message: "Could not send a code. Check your internet connection and try again.", status: 0 } };
};

export const LOGIN_CODE_OFFLINE = "Could not send a code. Check your internet connection and try again.";

/**
 * What to show for a failed code request: the check's own message; for no answer at all (no
 * internet: the login service's client answers status 0, hunt-customer) a plain line instead of the
 * browser's "Failed to fetch" or the phone's "Network request failed"; else the service's message.
 */
export const loginCodeError = (e: unknown, inApp = false): string =>
  isHumanCheckError(e) ? (inApp ? HUMAN_CHECK_APP_UPDATE : HUMAN_CHECK_FAILED)
    : e && typeof e === "object" && (e as { status?: unknown }).status === 0 ? LOGIN_CODE_OFFLINE
    : errorMessage(e);

// ---------------------------------------------------------------------------------------------
// The apps: a web view shows the website's /human-check page, which posts the token back.
// ---------------------------------------------------------------------------------------------
const MESSAGE_TYPE = "ration-human-check";

/** The page the apps' web view opens (on the website, a host the widget allows). */
export const humanCheckPageUrl = (siteUrl: string): string => `${siteUrl.replace(/\/$/, "")}/human-check`;

/** What /human-check posts to the app (window.ReactNativeWebView.postMessage). */
export const humanCheckMessage = (token: string): string => JSON.stringify({ type: MESSAGE_TYPE, token });

/** The token in a message from /human-check, or null for anything else. */
export const humanCheckToken = (data: unknown): string | null => {
  try {
    const m = typeof data === "string" ? (JSON.parse(data) as unknown) : data;
    if (!m || typeof m !== "object") return null;
    const { type, token } = m as { type?: unknown; token?: unknown };
    return type === MESSAGE_TYPE && typeof token === "string" && token.length > 0 && token.length <= 4096 ? token : null;
  } catch {
    return null;
  }
};
