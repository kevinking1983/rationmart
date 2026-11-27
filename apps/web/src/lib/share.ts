"use client";

/**
 * Sharing a link from the website (w-account build): the browser's own share menu where it has one
 * (phones: WhatsApp or any app, as the app's Share), otherwise the message is copied so it can be
 * pasted anywhere. No SMS from RationMart (decided 28 Nov 2026).
 */
export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

export const shareMessage = async (message: string, title = "RationMart"): Promise<ShareResult> => {
  const nav = typeof navigator === "undefined" ? null : navigator;
  if (nav?.share) {
    try {
      await nav.share({ title, text: message });
      return "shared";
    } catch (e) {
      // The person closed the menu: nothing to say.
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  try {
    await nav?.clipboard?.writeText(message);
    return nav?.clipboard ? "copied" : "failed";
  } catch {
    return "failed";
  }
};

/** WhatsApp's own "send to" page with the message filled in (the person picks the chat). */
export const whatsappLink = (message: string): string => `https://wa.me/?text=${encodeURIComponent(message)}`;

/** The line to show after a share attempt; null when nothing needs saying. */
export const shareNote = (r: ShareResult | null): string | null =>
  r === "copied" ? "Copied. Paste it in WhatsApp or any chat." : r === "failed" ? "Couldn't open sharing here. Use the WhatsApp button instead." : null;
