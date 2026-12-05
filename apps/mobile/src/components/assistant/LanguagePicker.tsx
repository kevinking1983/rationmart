import Ionicons from "@expo/vector-icons/Ionicons";
import { OFFERED_LANGUAGES, type AssistantLang } from "@ration/api";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/** The assistant's language: listening, speaking and its questions use it. */
export function LanguagePicker({ visible, value, onChoose, onClose, followsPhone }: {
  visible: boolean;
  value: AssistantLang;
  /** null: follow the phone's language. */
  onChoose: (lang: AssistantLang | null) => void;
  onClose: () => void;
  followsPhone: boolean;
}) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <Typography variant="heading" accessibilityRole="header">{word("common.assistantLanguage")}</Typography>
          <Typography variant="caption" tone="muted">{word("assistant.itListensSpeaksAnd")}</Typography>
          <ScrollView style={{ maxHeight: 420 }}>
            <Pressable onPress={() => onChoose(null)} style={styles.row} accessibilityRole="radio" accessibilityState={{ checked: followsPhone }}>
              <Ionicons name={followsPhone ? "radio-button-on" : "radio-button-off"} size={22} color={c.primaryInk} />
              <Typography style={{ flex: 1 }}>{word("assistant.sameAsMyPhone")}</Typography>
            </Pressable>
            {OFFERED_LANGUAGES.map((l) => {
              const on = !followsPhone && l.code === value;
              return (
                <Pressable key={l.code} onPress={() => onChoose(l.code)} style={styles.row} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={l.name}>
                  <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={22} color={c.primaryInk} />
                  <Typography style={{ flex: 1 }}>{l.native}</Typography>
                  <Typography variant="caption" tone="muted">{l.name}</Typography>
                </Pressable>
              );
            })}
          </ScrollView>
          <Button title={word("common.done")} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: c.overlay },
    sheet: { backgroundColor: c.card, borderTopLeftRadius: t.radius.sheet, borderTopRightRadius: t.radius.sheet, padding: 16, gap: 12 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: t.touch + 4 },
  }),
);
