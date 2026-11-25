/**
 * Explore without logging in (decided 23 Nov 2026): visitors browse the shop, fill a cart and
 * pick an area without an account; login (phone and code) is asked only when they need one: to
 * place an order, and for orders, help, the wallet, the assistant, photo orders, lists and the
 * account. After login they go on to what they asked for, or back to where they were.
 */
import { router, type Href } from "expo-router";
import { create } from "zustand";

import { useAuth } from "@/stores/auth";

interface LoginReturn {
  /** Where to go once logged in; null: stay where the login was asked (the screen under it). */
  next: Href | null;
  /** One line on the login screen saying why it is asked ("Log in to place your order"). */
  reason: string | null;
}

export const useLoginReturn = create<LoginReturn>(() => ({ next: null, reason: null }));

export const isSignedIn = () => useAuth.getState().status === "signed_in";

/** Opens the login screens; once logged in the app goes on to `next`, or back to this screen. */
export const askLogin = (opts: { next?: Href; reason?: string } = {}) => {
  useLoginReturn.setState({ next: opts.next ?? null, reason: opts.reason ?? null });
  router.push("/(auth)/login");
};

/** Opens a screen that needs an account: straight there when logged in, through login first otherwise. */
export const openWithLogin = (href: Href, reason?: string) => {
  if (isSignedIn()) router.push(href);
  else askLogin({ next: href, reason });
};

/** Called once the login went through: the place to go on to (cleared, so it is used once). */
export const takeLoginReturn = (): Href | null => {
  const { next } = useLoginReturn.getState();
  useLoginReturn.setState({ next: null, reason: null });
  return next;
};
