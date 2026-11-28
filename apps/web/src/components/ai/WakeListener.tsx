"use client";

import { assistantLanguage } from "@ration/api";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { canListen, listen } from "@/lib/speech";
import { useAuth } from "@/stores/auth";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";

import { miraWake } from "./wake";

/**
 * "Mira" on the website: only after the customer switched it on (off by default), only while the
 * page is visible, and never while the assistant or voice search uses the microphone. Hiding the tab
 * stops it at once. When the name is heard, the assistant opens with the rest.
 */
export function WakeListener() {
  const router = useRouter();
  const pathname = usePathname();
  const signedIn = useAuth((s) => s.status === "signed_in");
  const wake = useVoice((s) => s.wake);
  const voiceOn = useAiFeature("voice_order");
  const busy = useMicBusy((s) => s.busy > 0);
  const lang = useAssistantLang();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    const t = setTimeout(update, 0);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const enabled = signedIn && wake && voiceOn && visible && !busy && pathname !== "/assistant" && canListen();

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let stop: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let pendingGo: (() => void) | null = null;
    const again = (ms: number) => {
      stop?.();
      stop = null;
      if (!cancelled) timer = setTimeout(start, ms);
    };
    function start() {
      if (cancelled) return;
      stop = listen({
        locale: assistantLanguage(lang).locale,
        continuous: true,
        onText: (text, final) => {
          const w = miraWake(text);
          if (!w.heard) return;
          const go = () => {
            if (cancelled) return;
            cancelled = true;
            stop?.();
            router.push(w.rest ? `/assistant?say=${encodeURIComponent(w.rest)}` : "/assistant?listen=1");
          };
          if (timer) clearTimeout(timer);
          pendingGo = go;
          timer = final ? null : setTimeout(go, 1500);
          if (final) go();
        },
        onEnd: () => {
          if (pendingGo && !cancelled) return pendingGo();
          failures = 0;
          again(300);
        },
        onError: (e) => {
          if (e === "not-allowed") return;
          failures += 1;
          again(e === "no-speech" ? 300 : Math.min(30_000, 1000 * 2 ** failures));
        },
      });
    }
    start();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      stop?.();
    };
  }, [enabled, lang, router]);

  return null;
}
