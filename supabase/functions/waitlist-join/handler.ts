/**
 * The waitlist without a login (waitlist build, 0139; owner's decision of 30 Nov 2026, option B):
 * "Join the list" on the website and in the app sends a name, an Indian mobile number and an area
 * here, with no login and no SMS. This function:
 *
 *   1. on the website, asks Cloudflare about the "are you human?" token (Turnstile, action "waitlist"),
 *      exactly as login-code does for a code request, while this system has the secret key. The apps
 *      cannot show the check yet (no web view: a new native module), so they are not asked;
 *   2. turns the phone or computer's id (the app's install id, or the website's browser id) and the
 *      internet address the request came from into one-way keyed hashes, so the database never holds
 *      either;
 *   3. calls waitlist_join_open with the service key, which applies the rules: each number once per area,
 *      and the daily limits per phone or computer and per internet address (Console > Settings).
 *
 * b2border build (0151): business: true (the Business section's "No business delivery here yet") joins the
 * area's business list, with the business name and type when given (both optional).
 *
 * waitlist build (0175, point 132): the app sends its spot on the map (required: SPOT_REQUIRED without it) and,
 * when the person allowed notifications, its notification token (push_token) for the one "We're now open".
 *
 * Answers 200 { status: "joined" | "already" }; 429 { error: "DAILY_LIMIT" }; 400 { error: CODE } for
 * a refusal (CONSENT_REQUIRED, NAME_REQUIRED, INVALID_PHONE, AREA_REQUIRED, SPOT_REQUIRED, ALREADY_SERVED, BAD_REQUEST,
 * or captcha_failed for the human check).
 */
import { HUMAN_CHECK_REFUSED } from "../login-code/handler.ts";

export interface JoinArgs {
  p_name: string;
  p_phone: string;
  p_area: string;
  p_lat: number | null;
  p_lng: number | null;
  p_pincode: string | null;
  p_source: "web" | "app";
  p_device: string;
  p_network: string | null;
  p_consent: boolean;
  /** b2border (0151): sent only for the business list. */
  p_business?: boolean;
  p_business_name?: string | null;
  p_business_type?: string | null;
  /** waitlist build (0175): the app's notification token, sent only by the app when notifications are allowed. */
  p_push_token?: string | null;
}

/** What the handler needs (the tests pass fakes). */
export interface WaitlistDeps {
  /** TURNSTILE_SECRET_KEY is set for this system: the website must pass the check. */
  checkOn: boolean;
  /** Cloudflare's answer for the token, for the person's address. */
  verify(token: string, ip: string | null): Promise<boolean>;
  /** A one-way keyed hash (hex). */
  hash(text: string): Promise<string>;
  /** waitlist_join_open: its status, or a thrown error whose message is the refusal's code. */
  join(args: JoinArgs): Promise<{ status?: string } | null>;
}

export interface WaitlistAnswer {
  status: number;
  body: Record<string, unknown>;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const refused = (code: string, status = 400): WaitlistAnswer => ({ status, body: { error: code } });

export const handleWaitlistJoin = async (deps: WaitlistDeps, body: unknown, ip: string | null): Promise<WaitlistAnswer> => {
  const b = (body ?? {}) as Record<string, unknown>;
  const from = b.from === "web" || b.from === "app" ? b.from : null;
  const device = str(b.device, 200).trim();
  if (!from || device.length < 8 || device.length > 128) return refused("BAD_REQUEST");
  // The website passes the human check first; nothing is saved or counted without it.
  if (from === "web" && deps.checkOn) {
    const token = typeof b.token === "string" ? b.token.trim() : "";
    if (!token || token.length > 4096 || !(await deps.verify(token, ip))) return HUMAN_CHECK_REFUSED;
  }
  let r: { status?: string } | null;
  try {
    r = await deps.join({
      p_name: str(b.name, 200),
      p_phone: str(b.phone, 40),
      p_area: str(b.area, 200),
      p_lat: num(b.lat),
      p_lng: num(b.lng),
      p_pincode: str(b.pincode, 20) || null,
      p_source: from,
      p_device: await deps.hash(`device:${device}`),
      p_network: ip ? await deps.hash(`ip:${ip}`) : null,
      p_consent: b.consent === true,
      // b2border (0151): the Business tag.
      ...(b.business === true
        ? { p_business: true, p_business_name: str(b.business_name, 120).trim() || null, p_business_type: str(b.business_type, 40).trim() || null }
        : {}),
      // waitlist build (0175, point 132): "We're now open" also as an app notification (the app's token).
      ...(from === "app" && typeof b.push_token === "string" && b.push_token.trim() ? { p_push_token: str(b.push_token, 300).trim() } : {}),
    });
  } catch (e) {
    const message = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);
    const code = message.split(":")[0].trim();
    if (/^[A-Z_]+$/.test(code)) return refused(code);
    console.error("waitlist-join:", message);
    return refused("INTERNAL", 500);
  }
  if (r?.status === "joined" || r?.status === "already") return { status: 200, body: { status: r.status } };
  if (r?.status === "limited") return refused("DAILY_LIMIT", 429);
  return refused("INTERNAL", 500);
};

/** HMAC-SHA-256 with this system's own key, so an address cannot be found again by trying them all. */
export const keyedHash = async (key: string, text: string): Promise<string> => {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key || "ration-waitlist"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text)));
  return Array.from(sig, (x) => x.toString(16).padStart(2, "0")).join("");
};
