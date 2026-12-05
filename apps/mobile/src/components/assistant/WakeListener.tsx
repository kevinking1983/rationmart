import { Assistant, assistantLanguage } from "@ration/api";
import { router, usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAiFeature } from "@/lib/api/ai";
import { canListen, listen, microphoneAllowed } from "@/lib/speech";
import { makeStyles } from "@/lib/theme";
import { useAssistantLang, useMicBusy, useVoice } from "@/stores/voice";
import { word } from "@ration/shared/src/words";

/**
 * "Mira" (the wake phrase, decided 28 Nov 2026): listens for it only while the app is open on screen, only after the
 * customer switched it on (Account > Shopping assistant; off by default), and never while another
 * screen uses the microphone. Leaving the app stops it at once. Nothing heard is sent anywhere
 * until the wake phrase is heard: then the assistant opens with what was said after it.
 */
const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    sign: { position: "absolute", left: 12, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: c.primary, opacity: 0.92 },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.gold },
    text: { color: c.onPrimary, fontSize: t.fs(11), fontWeight: "800" },
  }),
);

export function WakeListener() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [listening, setListening] = useState(false);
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
          // Heard: wait for the end of the sentence ("Mira, add milk"), then open the assistant.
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
      if (ok && !cancelled) {
        setListening(true);
        start();
      }
    });
    return () => {
      cancelled = true;
      setListening(false);
      if (timer) clearTimeout(timer);
      stop?.();
    };
  }, [enabled, lang]);

  // The clear "Listening" sign while it waits for its name (decided 28 Nov 2026); taps go through it.
  if (!enabled || !listening) return null;
  return (
    <View style={[s.sign, { bottom: insets.bottom + 68 }]} pointerEvents="none" accessible accessibilityLabel={word("assistant.listeningForMira")} accessibilityLiveRegion="polite">
      <View style={s.dot} />
      <Text style={s.text}>{word("assistant.listeningForMira2")}</Text>
    </View>
  );
}
