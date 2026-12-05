import { describeFamilyCartError, familyInviteToken, type FamilyInvitePreview } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { FamilyFaces } from "@/components/family/FamilyPieces";
import { Button, Card, Screen, Typography } from "@/components/ui";
import { accountKeys, familyCartApi } from "@/lib/api/myAccount";
import { askLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles(() =>
  StyleSheet.create({
    wrap: { padding: 16, gap: 14 },
    card: { gap: 10, padding: 18 },
  }),
);

const NOT_OK: Record<Exclude<FamilyInvitePreview["status"], "ok">, string> = {
  member: "You're already in this family cart.",
  in_another: "You're in another family cart. Leave it first, then open this link again.",
  full: "This family cart is full. Ask them to make room.",
  expired: "This invite link has expired. Ask for a new one.",
  not_found: "This invite link doesn't work. Ask for a new one.",
};

/**
 * An invite link opened (https://<site>/family/join?code=..., or in the app): who asked you, and
 * Join. Without an account, log in first and come straight back here.
 */
export default function JoinFamilyScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const params = useLocalSearchParams<{ code?: string }>();
  const code = familyInviteToken(String(params.code ?? ""));
  const signedIn = useAuth((st) => st.status === "signed_in");
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const qc = useQueryClient();
  const preview = useQuery({ queryKey: ["family-invite", code, userId], queryFn: () => familyCartApi.preview(code!), enabled: signedIn && !!code });
  const join = useMutation({
    mutationFn: () => familyCartApi.join(code!),
    onSuccess: (state) => {
      qc.setQueryData(accountKeys.familyCart(userId), state);
      router.replace("/family");
    },
  });

  // Signed in without a code: the family cart itself.
  if (signedIn && !code) return <Redirect href="/family" />;

  if (!signedIn) {
    return (
      <Screen padded={false} edges={["bottom"]}>
        <View style={s.wrap}>
          <Card style={s.card}>
            <Typography variant="title">{word("family.youReInvitedTo")}</Typography>
            <Typography tone="muted">{word("family.everyoneAtHomeAdds")}</Typography>
            <Button title={word("family.logInToJoin")} variant="accent" fullWidth
              onPress={() => askLogin({ next: code ? { pathname: "/family/join", params: { code } } : "/family", reason: word("family.logInToJoinYour") })} />
          </Card>
        </View>
      </Screen>
    );
  }

  const p = preview.data;
  return (
    <Screen padded={false} edges={["bottom"]}>
      <View style={s.wrap}>
        {preview.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} />
        ) : preview.isError || !p ? (
          <Card style={s.card}>
            <Typography tone="muted">{describeFamilyCartError(preview.error)}</Typography>
            <Button title={word("common.tryAgain")} variant="secondary" onPress={() => void preview.refetch()} />
          </Card>
        ) : p.status === "ok" ? (
          <Card style={s.card}>
            {p.payer ? <FamilyFaces members={[{ member_id: "payer", first_name: p.payer, role: "payer", joined_at: "", me: false }]} /> : null}
            <Typography variant="title">{p.payer ? word("family.invitedYou2", { payer: p.payer }) : word("family.youReInvited")}</Typography>
            <Typography tone="muted">
              {word("family.joinTheFamilyCartTo")}{p.payer ?? word("family.thePersonWhoInvited")}{word("family.checksTheListAndOrders")}
              {p.members ? word("family.inItNow", { members: p.members, value: p.members === 1 ? word("family.personIs") : word("family.peopleAre") }) : ""}
            </Typography>
            <Typography variant="small" tone="muted">{word("family.theFamilySeesYour")}</Typography>
            {join.isError ? <Typography variant="caption" tone="danger">{describeFamilyCartError(join.error)}</Typography> : null}
            <Button title={word("family.joinTheFamilyCart")} fullWidth loading={join.isPending} onPress={() => join.mutate()} />
            <Button title={word("common.notNow")} variant="ghost" fullWidth onPress={() => router.replace("/(tabs)")} />
          </Card>
        ) : (
          <Card style={s.card}>
            <Typography variant="cardTitle">{NOT_OK[p.status]}</Typography>
            <Button title={p.status === "member" || p.status === "in_another" ? word("family.openMyFamilyCart") : word("family.backToTheShop")} variant="secondary" fullWidth
              onPress={() => router.replace(p.status === "member" || p.status === "in_another" ? "/family" : "/(tabs)")} />
          </Card>
        )}
      </View>
    </Screen>
  );
}
