import Ionicons from "@expo/vector-icons/Ionicons";
import { REQUEST_STATUS_LINE, type MyProductRequest } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Group } from "@/components/account/SettingsList";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { accountKeys, myAccountApi } from "@/lib/api/myAccount";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { catalogSourceNow } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { paddingBottom: 32 },
    ask: { marginHorizontal: 12, marginTop: 8, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, padding: 14, gap: 10 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: t.fs(52) },
    dot: { width: t.fs(28), height: t.fs(28), borderRadius: t.fs(14), alignItems: "center", justifyContent: "center" },
    open: { backgroundColor: c.cream },
    added: { backgroundColor: c.mint },
    declined: { backgroundColor: c.sunken },
  }),
);

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/**
 * Account > Request a product (0118: request_product / my_product_requests): tell us what you could
 * not find; we say "It's in" when the store adds it. The same words still open are not asked twice.
 */
export default function RequestsScreen() {
  const s = useStyles();
  const { colors: c, fs } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const [words, setWords] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const list = useQuery({ queryKey: accountKeys.requests(userId), queryFn: myAccountApi.myRequests, enabled: !!userId });
  const ask = useMutation({
    mutationFn: (w: string) => myAccountApi.requestProduct(w, catalogSourceNow()),
    onSuccess: (_id, w) => {
      setSent(w);
      setWords("");
      void qc.invalidateQueries({ queryKey: accountKeys.requests(userId) });
    },
  });
  const submit = () => {
    const w = words.trim();
    if (w.length >= 2) ask.mutate(w);
  };

  const row = (r: MyProductRequest) => {
    const icon = r.status === "added" ? "checkmark" : r.status === "declined" ? "close" : "time-outline";
    const body = (
      <>
        <View style={[s.dot, s[r.status]]}>
          <Ionicons name={icon} size={fs(14)} color={r.status === "declined" ? c.muted : c.primaryInk} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Typography variant="body" weight="bold">{r.product?.name ?? r.words}</Typography>
          <Typography variant="small" tone={r.status === "added" ? "mint" : "muted"}>{REQUEST_STATUS_LINE[r.status]} · {day(r.created_at)}</Typography>
        </View>
        {r.product ? <Ionicons name="chevron-forward" size={fs(16)} color={c.muted} /> : null}
      </>
    );
    const product = r.product;
    return product ? (
      <Pressable key={r.id} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })} style={s.row} accessibilityRole="button">
        {body}
      </Pressable>
    ) : (
      <View key={r.id} style={s.row}>{body}</View>
    );
  };

  return (
    <Screen padded={false} edges={["bottom"]} keyboard>
      <Stack.Screen options={{ title: word("account.requestAProduct") }} />
      <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
        <View style={s.ask}>
          <Typography variant="cardTitle">{word("common.couldnTFindSomething")}</Typography>
          <Typography variant="caption" tone="muted">{word("account.tellUsWhatYou")}</Typography>
          <TextField
            accessibilityLabel={word("account.whatYouWereLooking")}
            placeholder={word("account.forExampleKashmiriChilli")}
            value={words}
            onChangeText={(v) => {
              setWords(v);
              setSent(null);
            }}
            maxLength={120}
            returnKeyType="send"
            onSubmitEditing={submit}
          />
          {sent ? <Typography variant="caption" tone="mint" weight="bold" accessibilityLiveRegion="polite">{word("account.thanksWeVeAsked")}{sent}”.</Typography> : null}
          {ask.isError ? <Typography variant="caption" tone="danger">{word("account.thatDidnTGo")}</Typography> : null}
          <Button title={word("common.requestIt")} variant="accent" disabled={words.trim().length < 2} loading={ask.isPending} onPress={submit} fullWidth />
        </View>

        {list.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 24 }} accessibilityLabel={word("common.loading")} />
        ) : (
          <Group label={word("account.whatYouAskedFor")}>{(list.data ?? []).map(row)}</Group>
        )}
      </ScrollView>
    </Screen>
  );
}
