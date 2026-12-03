"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { notifierApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/**
 * notify build (0143): a reminder's link opened on the website (/search?q=...&ready=...&n=<message>,
 * /monthly?n=..., /festival?f=...&n=..., /cook?dish=...&n=...): the tap is noted once, for the
 * Console's "opened" figure, when the customer it was sent to is logged in. Read from the address
 * after the page loads, so no page waits for it.
 */
export function NotifierTap() {
  const pathname = usePathname();
  const signedIn = useAuth((s) => s.status === "signed_in");
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!signedIn || typeof window === "undefined") return;
    const n = new URLSearchParams(window.location.search).get("n");
    if (!n || !/^[0-9a-f-]{36}$/i.test(n) || done.current === n) return;
    done.current = n;
    void notifierApi.opened(n).catch(() => undefined);
  }, [pathname, signedIn]);
  return null;
}
