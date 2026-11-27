"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "@/stores/auth";

/** A page for logged-in customers: a visitor goes to login and comes back here after. Returns the user id ("" until known). */
export const useRequireLogin = (next: string): string => {
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  useEffect(() => {
    if (status === "signed_out") router.replace(`/login?next=${encodeURIComponent(next)}`);
  }, [status, router, next]);
  return userId;
};
