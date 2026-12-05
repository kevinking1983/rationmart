import { StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/** Shown once, before the microphone is first used (DPDP: say how speech becomes text). */
export const MIC_NOTICE = "Your phone's speech service turns your voice into text (on the phone itself where it can); RationMart gets only the words.";

export function MicNotice({ onOk, onCancel }: { onOk: () => void; onCancel: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Typography variant="caption">{MIC_NOTICE}</Typography>
      <View style={styles.row}>
        <Button title={word("common.okTalk")} size="sm" onPress={onOk} />
        <Button title={word("common.typeInstead")} size="sm" variant="ghost" onPress={onCancel} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { gap: 6, padding: 12, borderRadius: t.radius.box, backgroundColor: c.mint },
    row: { flexDirection: "row", gap: 8 },
  }),
);
