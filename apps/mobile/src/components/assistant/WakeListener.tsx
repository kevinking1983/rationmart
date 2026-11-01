import { Assistant, assistantLanguage } from "@ration/api";
import { router, usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { useAiFeature } from "@/lib/api/ai";
import { canListen, listen, microphoneAllowed } from "@/lib/speech";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";

/**
 * "Hey RATION": listens for the wake phrase only while the app is open on screen, only after the
 * customer switched it on (Account > Shopping assistant; off by default), and never while another
 * screen uses the microphone. Leaving the app stops it at once. Nothing heard is sent anywhere
 * until the wake phrase is heard: then the assistant opens with what was said after it.
 */
export function WakeListener() {
  const wake = useVoice((s) => s.wake);
  const voiceOn = useAiFeature("voice_order");
  const busy = useMicBusy((s) => s.busy > 0);
  const lang = useAssistantLang();
  const pathname = usePathname();
  const [active, setActive] = useState(AppState.currentState === "active");

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => sub.remove();
  }, []);

  const enabled = wake && voiceOn && active && !busy && pathname !== "/assistant" && canListen();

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
          const w = Assistant.wakePhrase(text);
          if (!w.heard) return;
          // Heard: wait for the end of the sentence ("Hey RATION, add milk"), then open the assistant.
          const go = () => {
            if (cancelled) return;
            cancelled = true;
            stop?.();
            router.push({ pathname: "/assistant", params: w.rest ? { say: w.rest } : { listen: "1" } });
          };
          if (timer) clearTimeout(timer);
          pendingGo = go;
          timer = final ? null : setTimeout(go, 1500);
          if (final) go();
        },
        // Phones stop listening after a pause: start again.
        onEnd: () => {
          if (pendingGo && !cancelled) return pendingGo();
          failures = 0;
          again(300);
        },
        onError: (e) => {
          if (e === "not-allowed") return; // the customer took the microphone away: stay quiet
          failures += 1;
          again(e === "no-speech" ? 300 : Math.min(30_000, 1000 * 2 ** failures));
        },
      });
    }
    void microphoneAllowed().then((ok) => {
      if (ok && !cancelled) start();
    });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      stop?.();
    };
  }, [enabled, lang]);

  return null;
}
