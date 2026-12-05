import { useQuery } from "@tanstack/react-query";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { addressesApi } from "@/lib/api/addresses";
import { queryKeys } from "@/lib/query";
import { makeStyles } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

import { firstNameOf, whoLine } from "../cart/checkoutRules";
import { useWho } from "./who";
import { useOneTimeActive } from "./WhoSheet";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14, paddingVertical: 12, marginTop: 12, minHeight: t.touch + 8 },
  }),
);

/**
 * The checkout's top row (the Cart mockup): "Who is this for? Me · Lakshmi" and "Family or someone
 * else?", or "For Amma & Nanna" and Change. It opens the "Who is this order for?" sheet.
 */
export function WhoRow() {
  const s = useStyles();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const profile = useAuth((st) => st.profile);
  const location = useLocation((st) => st.location);
  const set = useWho((w) => w.set);
  const oneTime = useOneTimeActive();
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  const current = (addresses.data ?? []).find((a) => a.id === location?.addressId) ?? null;
  const who = whoLine(current, oneTime?.name ?? null);
  const me = firstNameOf(profile?.full_name);
  const open = () =>
    set({ open: true, tab: oneTime || current?.kind === "someone_else" ? "someone_else" : current?.kind === "family" ? "family" : "me" });
  return (
    <Pressable onPress={open} style={s.row} accessibilityRole="button" accessibilityLabel={word("forOthers.whoIsThisForChange", { text: who.text, value: who.forOther ? "" : me ? `, ${me}` : "" })}>
      <View style={{ flex: 1 }}>
        <Typography variant="label" numberOfLines={1}>
          <Typography variant="label" tone="muted">{word("forOthers.whoIsThisFor")}</Typography>
          <Typography variant="label" weight="heavy">{who.text}</Typography>
          {!who.forOther && me ? ` · ${me}` : ""}
        </Typography>
      </View>
      <Typography variant="label" weight="heavy" tone="primary">{who.forOther ? word("common.change") : word("common.familyOrSomeoneElse")}</Typography>
    </Pressable>
  );
}
