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
import { word } from "@ration/shared/src/words";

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
      Alert.alert(word("account.notOnThisVersion"), word("account.updateTheRationmartApp"));
      return;
    }
    const mic = await askMicrophone(MIC_NOTICE);
    if (mic !== "granted") {
      // "Not now" asks nothing; blocked already offered "Open settings" on the permission screen.
      if (mic === "denied") Alert.alert(word("account.microphoneNotAllowed"), word("account.listeningForMiraNeeds"));
      return;
    }
    // The text below says how speech becomes text; switching on counts as seeing the first-use note.
    useVoice.getState().setMicNoticeSeen();
    setWake(true);
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <Stack.Screen options={{ title: word("account.voiceAssistant") }} />
      {LANGUAGE_CHOICE_SHOWN ? (
      <View style={styles.card}>
        <Typography variant="heading">{word("account.language")}</Typography>
        <Typography variant="caption" tone="muted">{word("account.theAssistantListensSpeaks")}</Typography>
        <Button title={`${language.native} (${followsPhone ? word("account.sameAsMyPhone") : language.name})`} variant="secondary" onPress={() => setPicker(true)} accessibilityLabel={word("common.languageChange", { name: language.name })} />
      </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.row}>
          <Typography variant="label" weight="semibold" style={{ flex: 1 }}>{word("account.speakAnswersAloud")}</Typography>
          <Switch value={speak} onValueChange={setSpeak} accessibilityLabel={word("account.speakAnswersAloud")} />
        </View>
        <Typography variant="caption" tone="muted">{word("account.everythingIsAlsoShownOn")}</Typography>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Typography variant="label" weight="semibold" style={{ flex: 1 }}>{word("account.listenForMira2")}</Typography>
          <Switch value={wake} onValueChange={(v) => void switchWake(v)} accessibilityLabel={word("account.listenForMira")} accessibilityHint={word("account.listenForTheWord")} />
        </View>
        <Typography variant="caption" tone="muted">
          {word("account.offUnlessYouSwitchIt")}
        </Typography>
        <Typography variant="caption" tone="muted">{word("account.onSomePhonesYou")}</Typography>
      </View>

      <View style={styles.card}>
        <Typography variant="heading">{word("common.yourPrivacy")}</Typography>
        <Typography variant="caption" tone="muted">
          {word("account.yourPhoneTurnsYour")}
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
