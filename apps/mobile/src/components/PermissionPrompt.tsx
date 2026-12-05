import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect } from "react";
import { Linking, Modal, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { PERMISSION_COPY, usePermissionPrompts } from "@/lib/permissions";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * The one screen every permission goes through (lib/permissions.ts), mounted once in the root
 * layout: why RATION asks, with Allow and Not now before Android's popup; or, when Android has
 * blocked it, "Open settings" to RATION's own settings page.
 */
export function PermissionPrompt() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const req = usePermissionPrompts((s) => s.queue[0]);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    usePermissionPrompts.setState((s) => ({ hosts: s.hosts + 1 }));
    return () => usePermissionPrompts.setState((s) => ({ hosts: s.hosts - 1 }));
  }, []);
  if (!req) return null;
  const copy = PERMISSION_COPY[req.kind];
  const blocked = req.mode === "blocked";
  const settings = () => {
    req.done("settings");
    void Linking.openSettings();
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => req.done("close")} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: spacing.lg + insets.bottom }]} accessibilityViewIsModal>
          <View style={styles.icon}>
            <Ionicons name={copy.icon} size={32} color={c.primaryInk} />
          </View>
          <Typography variant="heading" center accessibilityRole="header">{blocked ? word("permissionPrompt.isOffForRationmart", { name: copy.name }) : copy.title}</Typography>
          <Typography center>{req.why ?? copy.why}</Typography>
          {copy.privacy ? <Typography variant="label" tone="muted" center>{copy.privacy}</Typography> : null}
          {req.note ? <Typography variant="caption" tone="muted" center>{req.note}</Typography> : null}
          {blocked ? (
            <>
              <Typography variant="caption" tone="muted" center>
                {word("permissionPrompt.yourPhoneStoppedAsking")}{copy.where}.
              </Typography>
              <Button title={word("permissionPrompt.openSettings")} variant="accent" size="lg" fullWidth onPress={settings} />
            </>
          ) : (
            <>
              <Typography variant="caption" tone="muted" center>{word("permissionPrompt.nextYourPhoneAsks")}</Typography>
              <Button title={word("permissionPrompt.allow")} variant="accent" size="lg" fullWidth onPress={() => req.done("allow")} />
            </>
          )}
          <Button title={word("common.notNow")} variant="ghost" fullWidth onPress={() => req.done("close")} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: c.overlay },
    sheet: { backgroundColor: c.page, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, gap: spacing.md, alignItems: "stretch" },
    icon: { alignSelf: "center", width: 64, height: 64, borderRadius: 32, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
  }),
);
