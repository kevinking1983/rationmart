import type { AppearanceMode } from "@ration/shared";
import { StyleSheet, Switch, View } from "react-native";

import { Segmented, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAppearanceStore } from "@/stores/appearance";

const MODES: { value: AppearanceMode; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "auto", label: "Auto" },
];

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.card, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 8 },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.lineSoft },
  }),
);

/**
 * Account > Settings: Appearance (Light / Dark / Auto, Auto following the phone) and Easy mode
 * (bigger text, fewer buttons). A setting, never promoted at the top of a screen (the owner's rule 1).
 */
export function AppearanceSettings() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const mode = useAppearanceStore((st) => st.mode);
  const setMode = useAppearanceStore((st) => st.setMode);
  const easyMode = useAppearanceStore((st) => st.easyMode);
  const setEasyMode = useAppearanceStore((st) => st.setEasyMode);
  return (
    <View style={s.box}>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Typography variant="label" weight="bold">Appearance</Typography>
          <Typography variant="small" tone="muted">Auto follows your phone</Typography>
        </View>
        <Segmented options={MODES} value={mode} onChange={setMode} accessibilityLabel="Appearance" width={168} />
      </View>
      <View style={[s.row, s.divider]}>
        <View style={{ flex: 1 }}>
          <Typography variant="label" weight="bold">Easy mode</Typography>
          <Typography variant="small" tone="muted">Bigger text, fewer buttons</Typography>
        </View>
        <Switch
          value={easyMode}
          onValueChange={setEasyMode}
          trackColor={{ false: c.line, true: c.primary }}
          thumbColor={c.card}
          accessibilityLabel="Easy mode: bigger text, fewer buttons"
        />
      </View>
    </View>
  );
}
