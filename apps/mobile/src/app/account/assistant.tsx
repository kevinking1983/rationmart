import { assistantLanguage, LANGUAGE_CHOICE_SHOWN } from "@ration/api";
import { Stack } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, View } from "react-native";

import { LanguagePicker } from "@/components/assistant/LanguagePicker";
import { MIC_NOTICE } from "@/components/assistant/MicNotice";
import { Button, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { askMicrophone, canListen } from "@/lib/speech";
import { useAssistantLang, useVoice } from "@/stores/voice";
import { makeStyles } from "@/lib/theme";

/** The voice assistant's settings on this phone: language, speaking aloud and the wake word "Mira" (decided 28 Nov 2026). */
export default function AssistantSettingsScreen() {
  const styles = useStyles();
  const lang = useAssistantLang();
  const followsPhone = useVoice((s) => s.lang === null);
  const setLang = useVoice((s) => s.setLang);
  const wake = useVoice((s) => s.wake);
  const setWake = useVoice((s) => s.setWake);
  const speak = useVoice((s) => s.speak);
  const setSpeak = useVoice((s) => s.setSpeak);
  const [picker, setPicker] = useState(false);
  const language = assistantLanguage(lang);

  const switchWake = async (on: boolean) => {
    if (!on) return setWake(false);
    if (!canListen()) {
      Alert.alert("Not on this version", "Update the RationMart app to use your voice.");
      return;
    }
    const mic = await askMicrophone(MIC_NOTICE);
    if (mic !== "granted") {
      // "Not now" asks nothing; blocked already offered "Open settings" on the permission screen.
      if (mic === "denied") Alert.alert("Microphone not allowed", "Listening for “Mira” needs the microphone. Switch it on again to allow it.");
      return;
    }
    // The text below says how speech becomes text; switching on counts as seeing the first-use note.
    useVoice.getState().setMicNoticeSeen();
    setWake(true);
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Stack.Screen options={{ title: "Voice assistant" }} />
      {LANGUAGE_CHOICE_SHOWN ? (
      <View style={styles.card}>
        <Typography variant="heading">Language</Typography>
        <Typography variant="caption" tone="muted">The assistant listens, speaks and asks in this language, and you can mix in English. Product names and prices stay as the store lists them.</Typography>
        <Button title={`${language.native} (${followsPhone ? "same as my phone" : language.name})`} variant="secondary" onPress={() => setPicker(true)} accessibilityLabel={`Language: ${language.name}. Change`} />
      </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.row}>
          <Typography variant="label" weight="semibold" style={{ flex: 1 }}>Speak answers aloud</Typography>
          <Switch value={speak} onValueChange={setSpeak} accessibilityLabel="Speak answers aloud" />
        </View>
        <Typography variant="caption" tone="muted">Everything is also shown on screen. If your phone has no voice for it, answers are shown only.</Typography>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Typography variant="label" weight="semibold" style={{ flex: 1 }}>Listen for “Mira”</Typography>
          <Switch value={wake} onValueChange={(v) => void switchWake(v)} accessibilityLabel="Listen for Mira" accessibilityHint="Listen for the word Mira while the app is open" />
        </View>
        <Typography variant="caption" tone="muted">
          Off unless you switch it on. When on, our assistant Mira listens for its name only while the app is open on your screen (a “Listening” sign shows), and stops as soon as you leave the app or lock the phone. Say “Mira, add 2 kg onions”. It uses the microphone and more battery while it waits. Nothing you say is sent to RationMart until you say “Mira”.
        </Typography>
        <Typography variant="caption" tone="muted">On some phones you may hear a short sound each time listening restarts.</Typography>
      </View>

      <View style={styles.card}>
        <Typography variant="heading">Your privacy</Typography>
        <Typography variant="caption" tone="muted">
          Your phone turns your speech into text, on the phone itself where it can, or with its own speech service (Google or Apple). RationMart&apos;s AI then reads the words to find items; leave out phone numbers and addresses. Photos are read and not kept. The conversation stays on this phone. You decide what goes in your cart.
        </Typography>
      </View>
      <LanguagePicker visible={picker} value={lang} followsPhone={followsPhone} onChoose={setLang} onClose={() => setPicker(false)} />
    </ScrollView>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { padding: spacing.lg, gap: spacing.lg },
    card: { backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, padding: spacing.lg, gap: spacing.md },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  }),
);
