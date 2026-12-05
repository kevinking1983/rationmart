import { brandMark } from "@ration/shared";
import { StyleSheet, Text, View } from "react-native";

import { useCompany } from "@/lib/api/company";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.primaryDark, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 28, gap: 6, marginTop: 28 },
    title: { color: c.onPrimary, fontSize: t.fs(24), lineHeight: t.fs(30), fontWeight: "900" },
    line: { color: c.onPrimaryMuted, fontSize: t.fs(12) },
  }),
);

/**
 * The green brand ending of a screen (the owner's rule: never a dry stop): a warm line and the
 * brand with its company, from Console > Company.
 */
export function Closing({ title }: { title: string }) {
  const s = useStyles();
  const company = useCompany();
  return (
    <View style={s.box} accessible accessibilityRole="text">
      <Text style={s.title}>{title}</Text>
      <Text style={s.line}>{brandMark(company)}{word("common.aBrandOf")}{company.legalName}</Text>
    </View>
  );
}
