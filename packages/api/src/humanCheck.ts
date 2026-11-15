import { errorMessage } from "./errors";

/**
 * "Are you human?" (Cloudflare Turnstile) on the login-code request, owner's point 61. Built ready
 * and off: it is on only when the site key is in the build (NEXT_PUBLIC_TURNSTILE_SITE_KEY,
 * EXPO_PUBLIC_TURNSTILE_SITE_KEY) and the login service checks tokens ([auth.captcha], written by
 * the runner from TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY in the settings file). Without the
 * keys everything works exactly as before: no widget and no token.
 *
 * A token is good for one request: after each code request (or event sign-up) the widget runs again.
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

/** The login service refused the request for a missing or failed check (its messages name "captcha"). */
export const isHumanCheckError = (e: unknown): boolean => !!e && /captcha/i.test(errorMessage(e));

export const HUMAN_CHECK_FAILED = "Please finish the check that you are human, then try again.";
/** An app without the check (an older build, or one without the web view) once the check is on. */
export const HUMAN_CHECK_APP_UPDATE = "Please update the app to log in: this version cannot do the check that you are human.";

/** What to show for a failed code request: the check's own message, else the service's. */
export const loginCodeError = (e: unknown, inApp = false): string =>
  isHumanCheckError(e) ? (inApp ? HUMAN_CHECK_APP_UPDATE : HUMAN_CHECK_FAILED) : errorMessage(e);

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
