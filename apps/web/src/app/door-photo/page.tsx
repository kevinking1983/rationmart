"use client";

import { DOOR_PHOTO_BUCKET } from "@ration/api";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";

import { supabase } from "@/lib/supabase";

// morning build (0144): the delivery app's photo at the door. The app has no camera module of its
// own (no new native module), so it opens this page in the phone's browser with a one-time upload
// link for that order's photo (made by the logged-in rider, in the page address after #, never sent
// to our server); the phone's camera takes the photo, the page shrinks it and uploads it, then sends
// the rider back to the app, which records the door as done. No login here: the link is the key.

interface Ticket {
  path: string;
  token: string;
  back: string | null;
}

const readTicket = (hash: string): Ticket | null => {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const path = p.get("p");
  const token = p.get("t");
  const back = p.get("back");
  // Only the delivery app's own links go back (rationdelivery://, its builds' schemes, or Expo Go).
  const safeBack = back && /^(rationdelivery[a-z0-9-]*:|exp\+?[a-z0-9-]*:)/i.test(back) ? back : null;
  return path && token && /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(path) ? { path, token, back: safeBack } : null;
};

/** The photo as a JPEG at most 1600 px on its long side (a phone's photo is many MB). */
const shrink = async (file: File): Promise<Blob> => {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", 0.8));
};

export default function DoorPhotoPage() {
  // The link's part after # (only in the browser: undefined while the page is drawn on the server).
  const hash = useSyncExternalStore(
    (cb) => { window.addEventListener("hashchange", cb); return () => window.removeEventListener("hashchange", cb); },
    () => window.location.hash,
    () => null,
  );
  const ticket = useMemo(() => (hash === null ? undefined : readTicket(hash)), [hash]);
  const [state, setState] = useState<"ready" | "saving" | "saved" | "failed">("ready");
  const input = useRef<HTMLInputElement>(null);

  const back = (ok: boolean) => {
    if (!ticket?.back) return;
    const sep = ticket.back.includes("?") ? "&" : "?";
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- the delivery app's own link, not a page of ours
    window.location.href = `${ticket.back}${sep}${ok ? `photo=${encodeURIComponent(ticket.path)}` : "photo="}`;
  };
  const upload = async (file: File | undefined) => {
    if (!file || !ticket) return;
    setState("saving");
    const blob = await shrink(file);
    const { error } = await supabase.storage.from(DOOR_PHOTO_BUCKET).uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType: "image/jpeg" });
    if (error) {
      setState("failed");
      return;
    }
    setState("saved");
    back(true);
  };

  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-8 text-center">
      <h1 className="text-display font-black">Photo at the door</h1>
      {ticket === undefined ? null : !ticket ? (
        <p className="text-muted">This link has no photo to take. Go back to the delivery app and tap Take the photo at the door again.</p>
      ) : state === "saved" ? (
        <>
          <p className="text-mint-ink font-bold">Photo saved.</p>
          {ticket.back ? <button type="button" className="h-12 w-full cursor-pointer rounded-xl bg-primary font-extrabold text-on-primary" onClick={() => back(true)}>Back to the delivery app</button> : <p className="text-muted">Go back to the delivery app.</p>}
        </>
      ) : (
        <>
          <p className="text-muted">Leave the bag at the door. No doorbell, no code. Take one clear photo of the bag at the door.</p>
          <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
          <button type="button" disabled={state === "saving"} onClick={() => input.current?.click()}
            className="h-14 w-full cursor-pointer rounded-xl bg-primary text-title font-extrabold text-on-primary disabled:opacity-50">
            {state === "saving" ? "Saving the photo…" : "Take the photo"}
          </button>
          {state === "failed" ? <p className="text-danger-ink" role="status">The photo was not saved. Check the connection and take it again; if it keeps failing, go back and tap Take the photo again.</p> : null}
          {ticket.back ? <button type="button" className="cursor-pointer font-bold text-primary-ink underline" onClick={() => back(false)}>Back without a photo</button> : null}
        </>
      )}
    </div>
  );
}
