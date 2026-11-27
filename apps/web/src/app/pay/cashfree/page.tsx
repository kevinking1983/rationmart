"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Spinner } from "@/components/ui";
import { APP_RETURN_KEY, loadCashfree } from "@/lib/payments";

/** Only the RATION apps' own links: ration://... or ration-<variant>://... */
const appLink = (v: string | null): string | null => (v && /^ration[a-z0-9-]*:\/\/[^\s]*$/i.test(v) ? v : null);

/**
 * The app's payment page: the app has no Cashfree SDK of its own, so it opens this page in the
 * phone's browser with the payment session. Cashfree's checkout shows the customer's UPI apps
 * first; when it closes, the page goes back to the app, and the app asks the server what happened.
 */
function PayWithCashfree() {
  const params = useSearchParams();
  const session = params.get("session");
  const [message, setMessage] = useState("Opening the payment…");

  useEffect(() => {
    const mode = params.get("mode") === "production" ? "production" : "sandbox";
    const back = appLink(params.get("back"));
    const done = () => {
      if (back) window.location.replace(back);
      else setMessage("You can go back to the RationMart app now.");
    };
    if (!session) return;
    const run = async () => {
      try {
        if (back) sessionStorage.setItem(APP_RETURN_KEY, back);
        await loadCashfree();
        await window.Cashfree!({ mode }).checkout({ paymentSessionId: session, redirectTarget: "_modal" });
      } catch {
        // The app asks the server what happened either way.
      }
      sessionStorage.removeItem(APP_RETURN_KEY);
      done();
    };
    void run();
  }, [params, session]);

  if (!session) return <p className="py-20 text-center text-muted">This payment link is not complete. Go back to the app and try again.</p>;
  return <div className="py-20 text-center"><Spinner /><p className="mt-4 text-muted">{message}</p></div>;
}

export default function PayWithCashfreePage() {
  return <Suspense><PayWithCashfree /></Suspense>;
}
