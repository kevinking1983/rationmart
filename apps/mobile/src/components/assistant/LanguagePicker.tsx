import Ionicons from "@expo/vector-icons/Ionicons";
import { ASSISTANT_LANGUAGES, type AssistantLang } from "@ration/api";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";

/** The assistant's language: listening, speaking and its questions use it. */
export function LanguagePicker({ visible, value, onChoose, onClose, followsPhone }: {
  visible: boolean;
  value: AssistantLang;
  /** null: follow the phone's language. */
  onChoose: (lang: AssistantLang | null) => void;
  onClose: () => void;
  followsPhone: boolean;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <Typography variant="heading" accessibilityRole="header">Assistant language</Typography>
          <Typography variant="caption" tone="muted">It listens, speaks and asks in this language. You can mix in English. Product names and prices stay as the store lists them.</Typography>
          <ScrollView style={{ maxHeight: 420 }}>
            <Pressable onPress={() => onChoose(null)} style={styles.row} accessibilityRole="radio" accessibilityState={{ checked: followsPhone }}>
              <Ionicons name={followsPhone ? "radio-button-on" : "radio-button-off"} size={22} color={colors.primary} />
              <Typography style={{ flex: 1 }}>Same as my phone</Typography>
            </Pressable>
            {ASSISTANT_LANGUAGES.map((l) => {
              const on = !followsPhone && l.code === value;
              return (
                <Pressable key={l.code} onPress={() => onChoose(l.code)} style={styles.row} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={l.name}>
                  <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={22} color={colors.primary} />
                  <Typography style={{ flex: 1 }}>{l.native}</Typography>
                  <Typography variant="caption" tone="muted">{l.name}</Typography>
                </Pressable>
              );
            })}
          </ScrollView>
          <Button title="Done" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48 },
});
