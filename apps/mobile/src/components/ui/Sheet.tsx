import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: c.overlay },
    sheet: { backgroundColor: c.card, borderTopLeftRadius: t.radius.sheet, borderTopRightRadius: t.radius.sheet, paddingHorizontal: 16, paddingTop: 8, gap: 12, maxHeight: "90%" },
    handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: c.line, marginBottom: 4 },
    title: { fontSize: t.fs(17), lineHeight: t.fs(23), fontWeight: "800", color: c.ink },
    subtitle: { fontSize: t.fs(12), color: c.muted, marginTop: -8 },
  }),
);

/**
 * A bottom sheet (sizes, filters, sort, "All details"): rises from the bottom over a dim backdrop;
 * tapping the backdrop or Back closes it. Long content scrolls inside.
 */
export function Sheet({ visible, onClose, title, subtitle, children, footer }: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  /** Stays under the scrolling part (a "Show 24 items" or "Done" button). */
  footer?: React.ReactNode;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel={word("common.close")} accessibilityRole="button">
        {/* Taps inside the sheet stay in it. */}
        <Pressable style={[s.sheet, { paddingBottom: insets.bottom + 12 }]} onPress={() => undefined} accessibilityViewIsModal>
          <View style={s.handle} />
          {title ? <Text style={s.title} accessibilityRole="header">{title}</Text> : null}
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
          <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          {footer}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
