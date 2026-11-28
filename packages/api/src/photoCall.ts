/**
 * Handwritten list orders (photocall build, migration 0121; decided 28 Nov 2026).
 *
 * The store always calls before the bill: Call now (logged before it dials), Send a message (the
 * customer's app notification; the customer answers on the list), how the call went (confirmed; no
 * answer, try again after the team's time in Settings; asked to call later; confirmed by message)
 * and what was agreed. The bill is refused until the list is confirmed (CALL_NOT_CONFIRMED).
 *
 * The AI's read of the photo (photo_reading) is the executive's suggested cart: every line is the
 * executive's, saved under their name with the AI's suggestion kept beside it (accepted, edited,
 * rejected, or added by hand). Sending the bill records the decision on the reading.
 *
 * The customer: a photo can wait as a draft while the app shows the AI's soft guesses; then "Send to
 * my store", or fix it (with AI chat, ai.photoFix, or by hand) and add it to the cart as an ordinary
 * order, which closes the request as fixed by the customer. Console 1 builds the screens once
 * (Console 2 has them too); the apps' card comes with the redesign.
 */
import type { PaymentMethod } from "@ration/shared";

import type { PhotoReading, PhotoReadingLine } from "./ai";
import { PHOTO_BUCKET, type PhotoRequest } from "./b2b";
import type { Client } from "./client";
import { errorMessage } from "./errors";

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

export type PhotoCallStatus = "to_call" | "no_answer" | "call_later" | "confirmed" | "confirmed_by_message";
export type PhotoCallOutcome = Exclude<PhotoCallStatus, "to_call">;
/** How sure the AI's line is: Clear, Check, Unclear (ask the customer). */
export type PhotoSure = "clear" | "check" | "unclear";
export type PhotoLineDecision = "accepted" | "edited" | "rejected" | "added";

export const PHOTO_SURE_LABEL: Record<PhotoSure, string> = { clear: "Clear", check: "Check", unclear: "Unclear: ask" };

/** The call on a request, as the queue and the executive's screen read it. */
export interface PhotoCallState {
  call_status: PhotoCallStatus;
  call_attempts: number;
  next_call_at: string | null;
  agreed_note: string | null;
  called_at?: string | null;
  sent_at?: string | null;
}

export interface PhotoRequestEvent {
  kind: "call" | "message" | "reply" | "outcome" | "sent" | "fixed";
  outcome: PhotoCallOutcome | null;
  body: string | null;
  next_call_at: string | null;
  at: string;
  by_name: string | null;
}

export interface PhotoRequestLine {
  id: string;
  position: number;
  written: string | null;
  recommendation_id: string | null;
  ai_n: number | null;
  ai_product_id: string | null;
  ai_quantity: number | null;
  ai_sure: PhotoSure | null;
  product_id: string | null;
  quantity: number | null;
  removed: boolean;
  decision: PhotoLineDecision;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string;
}

/** The latest AI reading of one photo of a request (labelled AI on screen; never final). */
export interface PhotoReadingRecord {
  id: string;
  photo_path: string;
  output: PhotoReading;
  status: "pending" | "accepted" | "edited" | "rejected";
  created_at: string;
  /** Made by the customer in the app (else by someone at the store). */
  by_customer: boolean;
}

export interface PhotoRequestDetail {
  request: PhotoRequest & PhotoCallState & { user_id: string; address_id: string | null; store_name: string | null; called_by_name: string | null };
  /** Name and street line; the phone comes only with Call now (logged). */
  customer: { name: string; address: string };
  events: PhotoRequestEvent[];
  lines: PhotoRequestLine[];
  readings: PhotoReadingRecord[];
  /** Settings > Handwritten lists: when to try again after no answer. */
  retry_minutes: number;
}

/** One line of the executive's table. A line from a reading names it (reading_id and n). */
export interface PhotoLineInput {
  reading_id?: string | null;
  n?: number | null;
  written?: string | null;
  product_id: string | null;
  quantity: number | null;
  removed?: boolean;
}

/** Where the customer's list is: the steps the app shows (Sent, Store is reading it, We call to confirm, Bill ready). */
export type PhotoStep = "choose" | "sent" | "reading" | "call" | "bill" | "done" | "closed";

export const PHOTO_STEPS: { key: Extract<PhotoStep, "sent" | "reading" | "call" | "bill">; label: string }[] = [
  { key: "sent", label: "Sent" },
  { key: "reading", label: "Store is reading it" },
  { key: "call", label: "We call to confirm" },
  { key: "bill", label: "Bill ready to accept" },
];

export interface MyPhotoRequest {
  id: string;
  store_id: string;
  channel: string;
  status: PhotoRequest["status"];
  image_paths: string[];
  note: string | null;
  order_id: string | null;
  created_at: string;
  sent_at: string | null;
  step: PhotoStep;
  call_status: PhotoCallStatus;
  next_call_at: string | null;
  messages: { from: "store" | "you"; body: string; at: string }[];
  /** The customer's own AI reading of each photo: soft guesses ("Is this what you wanted?"). */
  readings: PhotoReadingRecord[];
}

/**
 * What the AI suggested for one line of a reading, as the database reads it (core.photo_line_suggestion):
 * the first available product (else the first), a count with no unit as packs, and how sure.
 */
export const photoLineSuggestion = (l: Pick<PhotoReadingLine, "status" | "candidates" | "quantity" | "unit" | "packs" | "confidence">): { product_id: string | null; quantity: number; sure: PhotoSure } => {
  const top = l.candidates.find((c) => c.available) ?? l.candidates[0];
  const product_id = l.status === "matched" && top ? top.product_id : null;
  const quantity = l.unit === null && l.quantity !== null ? Math.max(1, Math.min(20, Math.round(l.quantity))) : Math.max(1, Math.min(20, l.packs || 1));
  const sure: PhotoSure = !product_id ? "unclear" : l.confidence >= 0.85 ? "clear" : l.confidence >= 0.6 ? "check" : "unclear";
  return { product_id, quantity, sure };
};

/** The queue's three groups: call now, waiting for a call back (until next_call_at), confirmed (send the bill). */
export type PhotoQueueGroup = "call_now" | "call_back" | "confirmed";
export const photoQueueGroup = (r: Pick<PhotoCallState, "call_status" | "next_call_at">, now = Date.now()): PhotoQueueGroup => {
  if (r.call_status === "confirmed" || r.call_status === "confirmed_by_message") return "confirmed";
  if ((r.call_status === "no_answer" || r.call_status === "call_later") && r.next_call_at && Date.parse(r.next_call_at) > now) return "call_back";
  return "call_now";
};

export const isPhotoCallConfirmed = (s: PhotoCallStatus) => s === "confirmed" || s === "confirmed_by_message";

export const describePhotoCallError = (e: unknown): string => {
  const m = errorMessage(e);
  const code = m.split(":")[0];
  const map: Record<string, string> = {
    CALL_NOT_CONFIRMED: "Confirm the list with the customer first: a call, or their answer to your message.",
    BAD_TIME: "Pick a time later today or tomorrow (within 24 hours).",
    NO_MESSAGE_SENT: "Send the customer a message first.",
    NO_REPLY: "Wait for the customer to answer your latest message.",
    NO_PHONE: "This customer has no phone number on their account. Send a message instead.",
    READING_NOT_FOUND: "The AI reading has changed. Refresh the request and try again.",
    INVALID_QUANTITY: "Enter a quantity from 1 to 99.",
    INVALID_TRANSITION: "This list has already moved on. Refresh to see where it is.",
    NOT_FOUND: "This list is no longer available. Refresh the queue.",
    FORBIDDEN: "You do not work at this location.",
    BAD_RULES: "Enter whole minutes from 1 to 240.",
    BAD_REQUEST: "Something is missing. Check and try again.",
    STORE_CLOSED: "The store is closed right now. Try again when it opens.",
  };
  return map[code] ?? m;
};

export const createPhotoCallApi = (client: Client) => ({
  // ---- The store (Console > Photo orders; RATION staff and shop partners at their own location) ----
  /** Everything about one list for its store. */
  detail: (requestId: string) => call<PhotoRequestDetail>(client, "photo_request_detail", { p_request_id: requestId }),
  /** Call now: logged before dialling; returns the number to dial (digits, with 91). */
  logCall: (requestId: string) => call<string>(client, "log_photo_call", { p_request_id: requestId }),
  /** How the call went. call_later needs nextAt (within 24 hours). */
  recordCall: (requestId: string, outcome: PhotoCallOutcome, note?: string | null, nextAt?: string | null) =>
    call<PhotoCallState>(client, "record_photo_call", { p_request_id: requestId, p_outcome: outcome, p_note: note ?? null, p_next_at: nextAt ?? null }),
  /** A message on the customer's list in the app, with a notification. */
  sendMessage: (requestId: string, body: string) => call<void>(client, "send_photo_request_message", { p_request_id: requestId, p_body: body }),
  /** The executive's lines, in table order (removed AI lines too, so the suggestion is decided). */
  saveLines: (requestId: string, lines: PhotoLineInput[]) =>
    call<{ lines: number; accepted: number; edited: number; rejected: number; added: number }>(client, "save_photo_request_lines", { p_request_id: requestId, p_lines: lines }),

  // ---- Settings > Handwritten lists (admins; a fixed rule the team controls, logged) ----
  settings: () => call<{ retry_minutes: number; updated_at: string; updated_by: string | null }>(client, "admin_photo_order_settings"),
  setSettings: (retryMinutes: number) => call<{ retry_minutes: number; updated_at: string; updated_by: string | null }>(client, "admin_set_photo_order_settings", { p_retry_minutes: retryMinutes }),

  // ---- The customer ----
  /**
   * Uploads the photos (to <user id>/ in the private order-photos bucket) and keeps the list as a
   * draft: the store sees it only after send(). Read it with ai.photoReading(..., requestId, path).
   */
  createDraft: async (
    userId: string,
    input: { store_id: string; address_id: string; note?: string | null; payment_method?: PaymentMethod; slot_start?: string | null },
    photos: { body: Blob | ArrayBuffer; contentType: string }[],
  ): Promise<{ id: string; paths: string[] }> => {
    const paths: string[] = [];
    for (const [i, photo] of photos.entries()) {
      const ext = photo.contentType.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
      const path = `${userId}/${Date.now().toString(36)}-${i}.${ext}`;
      const { error } = await client.storage.from(PHOTO_BUCKET).upload(path, photo.body, { contentType: photo.contentType });
      if (error) throw error;
      paths.push(path);
    }
    const id = await call<string>(client, "create_photo_request_draft", {
      p_store_id: input.store_id, p_address_id: input.address_id, p_paths: paths, p_note: input.note ?? null,
      p_payment_method: input.payment_method ?? "cod", p_slot_start: input.slot_start ?? null,
    });
    return { id, paths };
  },
  /** "Send to my store": the store reads it and calls before packing. */
  send: (requestId: string) => call<void>(client, "send_photo_request", { p_request_id: requestId }),
  /**
   * After the customer fixed the list and added it to the cart themselves (an ordinary order, no call):
   * closes the request as fixed by the customer. Record the AI decision with ai.decide first.
   */
  closeFixed: (requestId: string) => call<void>(client, "close_photo_request_fixed", { p_request_id: requestId }),
  /** The customer's own list: its step, the call, the messages and their own AI reading. */
  mine: (requestId: string) => call<MyPhotoRequest>(client, "my_photo_request", { p_request_id: requestId }),
  /** The customer answers the store's message. */
  reply: (requestId: string, body: string) => call<void>(client, "reply_photo_request", { p_request_id: requestId, p_body: body }),
});
