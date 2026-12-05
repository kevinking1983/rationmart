import Ionicons from "@expo/vector-icons/Ionicons";
import {
  describeFamilyCartError,
  familyCartBanner,
  familyInviteLink,
  familyInviteMessage,
  familyInviteToken,
  familyPeopleLine,
  type FamilyCartState,
  type FamilyLine,
  type FamilyMember,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Share, StyleSheet, View } from "react-native";

import { GroupLabel } from "@/components/account/SettingsList";
import { addHandoffToCart, useFamilyCart } from "@/components/family/familyCart";
import { FamilyFaces, FamilyLineRow } from "@/components/family/FamilyPieces";
import { AddToFamilySheet, EditLineSheet } from "@/components/family/FamilySheets";
import { Button, Card, Screen, TextField, Typography } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { accountKeys, familyCartApi } from "@/lib/api/myAccount";
import { env } from "@/lib/env";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useCatalogSource } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { paddingBottom: 40 },
    head: { paddingHorizontal: 16, paddingTop: 8, gap: 2 },
    box: { marginHorizontal: 12, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, paddingHorizontal: 14, paddingVertical: 12 },
    people: { flexDirection: "row", alignItems: "center", gap: 10, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.lineSoft },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.lineSoft },
    banner: { marginHorizontal: 12, marginTop: 14 },
    actions: { gap: 8, paddingTop: 12 },
    member: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.fs(52), paddingVertical: 6 },
    steps: { gap: 10, marginTop: 6 },
    step: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
    num: { width: t.fs(24), height: t.fs(24), borderRadius: t.fs(12), backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    paste: { gap: 8, marginTop: 4 },
  }),
);

/**
 * The family cart (docs/family-cart.md; mockup screen 8): everyone at home adds what they need with
 * a note, one person (the payer) checks it and moves it into their cart to order. Live: changes
 * from anyone show here at once.
 */
export default function FamilyCartScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const firstName = useAuth((st) => st.profile?.full_name?.trim().split(/\s+/)[0] ?? null);
  const qc = useQueryClient();
  const family = useFamilyCart();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<FamilyLine | null>(null);
  const [pasted, setPasted] = useState("");
  const setFamily = (st: FamilyCartState) => qc.setQueryData(accountKeys.familyCart(userId), st);
  const h = family.data?.household ?? null;

  // The list priced at your store (the list keeps each size's list price; your store may differ).
  const source = useCatalogSource();
  const ids = useMemo(() => (h ? [...h.lines, ...(h.ordering?.lines ?? [])].map((l) => l.product_id).sort() : []), [h]);
  const prices = useQuery({
    queryKey: ["family-prices", source, ids],
    queryFn: async () => new Map((await catalogApi.byIds(source!, ids)).map((p) => [p.id, p.price])),
    enabled: !!source && ids.length > 0,
  });
  const priceOf = (l: FamilyLine) => prices.data?.get(l.product_id) ?? l.price;
  const total = (h?.lines ?? []).reduce((n, l) => n + priceOf(l) * l.quantity, 0);

  const invite = useMutation({
    mutationFn: familyCartApi.invite,
    onSuccess: async (inv) => {
      void qc.invalidateQueries({ queryKey: accountKeys.familyCart(userId) });
      // The website's address (EXPO_PUBLIC_SITE_URL); the public site when a build has none, so the link always opens.
      const link = familyInviteLink(env.siteUrl || "https://rationmart.in", inv.token);
      await Share.share({ message: familyInviteMessage(firstName ?? "Someone at home", link) }).catch(() => undefined);
    },
    onError: (e) => Alert.alert(word("family.couldNotMakeA"), describeFamilyCartError(e)),
  });
  const stopInvites = useMutation({
    mutationFn: familyCartApi.stopInvites,
    onSuccess: () => void qc.invalidateQueries({ queryKey: accountKeys.familyCart(userId) }),
  });
  const toCart = useMutation({
    mutationFn: async () => {
      const handoff = await familyCartApi.toCart();
      const moved = await addHandoffToCart(handoff);
      // Nothing could go in (nothing in stock here): the list goes back, so nobody reads "ordering".
      if (!moved.added) setFamily(await familyCartApi.putBack());
      return moved;
    },
    onSuccess: (moved) => {
      void qc.invalidateQueries({ queryKey: accountKeys.familyCart(userId) });
      if (!moved.added) {
        Alert.alert(word("family.notInStockRight"), word("family.noneOfTheseAre"));
        return;
      }
      if (moved.missing) {
        Alert.alert(
          word("family.addedToYourCart"),
          word("family.inStockAtYour", { missing: moved.missing, value: moved.missing === 1 ? word("family.itemIsnT") : word("family.itemsArenT"), value2: moved.missing === 1 ? word("family.itComes") : word("family.theyCome") }),
          [{ text: word("family.seeMyCart"), onPress: () => router.push("/cart") }],
        );
      } else {
        router.push("/cart");
      }
    },
    onError: (e) => Alert.alert(word("family.couldNotMoveThe"), describeFamilyCartError(e)),
  });
  const putBack = useMutation({ mutationFn: familyCartApi.putBack, onSuccess: setFamily, onError: (e) => Alert.alert(word("family.couldNotPutThem"), describeFamilyCartError(e)) });
  const leave = useMutation({ mutationFn: familyCartApi.leave, onSuccess: setFamily, onError: (e) => Alert.alert(word("family.couldNotLeave"), describeFamilyCartError(e)) });
  const memberAction = useMutation({
    mutationFn: (a: { kind: "remove" | "payer"; member: FamilyMember }) => (a.kind === "remove" ? familyCartApi.removeMember(a.member.member_id) : familyCartApi.makePayer(a.member.member_id)),
    onSuccess: setFamily,
    onError: (e) => Alert.alert(word("family.couldNotChangeThat"), describeFamilyCartError(e)),
  });

  const confirmLeave = () => {
    if (!h) return;
    const payer = h.me.role === "payer";
    const alone = h.members.length === 1;
    if (payer && !alone) {
      Alert.alert(word("family.chooseWhoPaysFirst"), word("family.handChecksAndPays"));
      return;
    }
    Alert.alert(
      alone ? word("family.endTheFamilyCart2") : word("family.leaveTheFamilyCart2"),
      alone ? word("family.theListGoesAnd") : word("family.whatYouAddedGoes"),
      [{ text: word("family.stay"), style: "cancel" }, { text: alone ? word("family.endIt") : word("family.leave"), style: "destructive", onPress: () => leave.mutate() }],
    );
  };
  const openMember = (m: FamilyMember) => {
    if (!h?.me.can_order || m.me) return;
    Alert.alert(m.first_name, undefined, [
      { text: word("family.letCheckAndPay", { first_name: m.first_name }), onPress: () => Alert.alert(word("family.handOverTo", { first_name: m.first_name }), word("family.willCheckTheList", { first_name: m.first_name }), [{ text: word("common.cancel"), style: "cancel" }, { text: word("family.handOver"), onPress: () => memberAction.mutate({ kind: "payer", member: m }) }]) },
      { text: word("family.removeFromTheFamily"), style: "destructive", onPress: () => Alert.alert(word("family.remove", { first_name: m.first_name }), word("family.whatTheyAddedGoes"), [{ text: word("common.cancel"), style: "cancel" }, { text: word("common.remove"), style: "destructive", onPress: () => memberAction.mutate({ kind: "remove", member: m }) }]) },
      { text: word("common.cancel"), style: "cancel" },
    ]);
  };

  if (family.isLoading) return <Screen edges={["bottom"]}><ActivityIndicator color={c.primaryInk} style={{ marginTop: 40 }} accessibilityLabel={word("common.loading")} /></Screen>;
  if (family.isError) {
    return (
      <Screen edges={["bottom"]} style={{ gap: 12, alignItems: "center", paddingTop: 40 }}>
        <Typography tone="muted" center>{describeFamilyCartError(family.error)}</Typography>
        <Button title={word("common.tryAgain")} variant="secondary" onPress={() => void family.refetch()} />
      </Screen>
    );
  }

  // Not in a family cart yet: what it is, how it works, start one, or join with a link.
  if (!h) {
    const token = familyInviteToken(pasted);
    return (
      <Screen padded={false} edges={["bottom"]} keyboard>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.head}>
            <Typography variant="display">{word("common.familyCart")}</Typography>
            <Typography variant="caption" tone="muted">{word("common.everyoneAtHomeAdds")}</Typography>
          </View>
          <View style={s.box}>
            <View style={s.steps}>
              {[
                "Invite your family with a link, on WhatsApp or any app.",
                "Everyone adds what they need, with a note if it helps.",
                "You check the list, move it into your cart and order as usual.",
              ].map((t, i) => (
                <View key={i} style={s.step}>
                  <View style={s.num}><Typography variant="small" tone="primary" weight="black">{i + 1}</Typography></View>
                  <Typography variant="body" style={{ flex: 1 }}>{t}</Typography>
                </View>
              ))}
            </View>
            <View style={s.actions}>
              <Button title={word("family.startAndInviteFamily")} fullWidth loading={invite.isPending} onPress={() => invite.mutate()} left={<Ionicons name="share-social-outline" size={18} color={c.onPrimary} />} />
              <Typography variant="small" tone="muted" center>{word("family.youLlBeThe")}</Typography>
            </View>
          </View>
          <GroupLabel>{word("family.gotAnInvite")}</GroupLabel>
          <View style={[s.box, { marginTop: 0 }]}>
            <View style={s.paste}>
              <TextField accessibilityLabel={word("family.pasteTheInviteLink")} placeholder={word("family.pasteTheLinkYou")} value={pasted} onChangeText={setPasted} autoCapitalize="none" autoCorrect={false} />
              <Button title={word("family.openTheInvite")} variant="secondary" disabled={!token} onPress={() => token && router.push({ pathname: "/family/join", params: { code: token } })} />
            </View>
          </View>
        </ScrollView>
      </Screen>
    );
  }

  const payer = h.me.can_order;
  const banner = familyCartBanner(family.data!);
  const ordering = h.ordering;
  return (
    <Screen padded={false} edges={["bottom"]}>
      <ScrollView contentContainerStyle={s.scroll} refreshControl={<RefreshControl refreshing={family.isRefetching} onRefresh={() => void family.refetch()} tintColor={c.primaryInk} />}>
        <View style={s.head}>
          <Typography variant="display">{word("common.familyCart")}</Typography>
          <Typography variant="caption" tone="muted">{word("family.everyoneAtHomeAdds2")}{payer ? word("family.youCheckAndPay") : word("family.onePersonChecksAnd")}</Typography>
        </View>

        {banner ? (
          <Card tone={ordering ? "cream" : "mint"} style={s.banner}>
            <Typography variant="label" weight="heavy">{banner}</Typography>
            {ordering && payer ? (
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Button title={word("family.goToMyCart")} size="sm" onPress={() => router.push("/cart")} />
                <Button title={word("family.putThemBackOn")} size="sm" variant="ghost" loading={putBack.isPending} onPress={() => putBack.mutate()} />
              </View>
            ) : null}
          </Card>
        ) : null}

        <View style={s.box}>
          <View style={s.people}>
            <FamilyFaces members={h.members} />
            <Typography variant="caption" tone="muted" style={{ flex: 1 }}>{familyPeopleLine(h.members)}</Typography>
          </View>
          {h.lines.length ? (
            h.lines.map((l, i) => (
              <View key={l.id}>
                {i > 0 ? <View style={s.divider} /> : null}
                <FamilyLineRow line={l} price={priceOf(l)} onPress={l.can_change ? () => setEditing(l) : undefined} />
              </View>
            ))
          ) : (
            <Typography variant="body" tone="muted" style={{ paddingVertical: 14 }}>
              {ordering ? word("family.everythingIsWithThe") : word("family.nothingOnTheList")}
            </Typography>
          )}
          <View style={s.actions}>
            <Button title={word("family.addToTheList")} variant="secondary" fullWidth onPress={() => setAdding(true)} left={<Ionicons name="add" size={18} color={c.primaryInk} />} />
            {payer && h.lines.length && !ordering ? (
              <Button title={word("family.moveToMyCart2", { total: formatInr(total) })} fullWidth loading={toCart.isPending} onPress={() => toCart.mutate()} />
            ) : null}
          </View>
        </View>

        {ordering?.lines.length ? (
          <>
            <GroupLabel>{payer ? word("family.inYourCart") : word("family.withSOrder", { by: ordering.by })}</GroupLabel>
            <View style={[s.box, { marginTop: 0 }]}>
              {ordering.lines.map((l, i) => (
                <View key={l.id}>
                  {i > 0 ? <View style={s.divider} /> : null}
                  <FamilyLineRow line={l} price={priceOf(l)} />
                </View>
              ))}
            </View>
          </>
        ) : null}

        <GroupLabel>{word("family.whoSIn")}</GroupLabel>
        <View style={[s.box, { marginTop: 0 }]}>
          {h.members.map((m, i) => (
            <View key={m.member_id}>
              {i > 0 ? <View style={s.divider} /> : null}
              <View style={s.member}>
                <FamilyFaces members={[m]} />
                <View style={{ flex: 1 }}>
                  <Typography variant="body" weight="bold">{m.me ? word("family.you2", { first_name: m.first_name }) : m.first_name}</Typography>
                  <Typography variant="small" tone="muted">{m.role === "payer" ? word("family.checksAndPays") : word("family.addsToTheList")}</Typography>
                </View>
                {payer && !m.me ? <Button title={word("common.change")} size="sm" variant="ghost" onPress={() => openMember(m)} accessibilityLabel={word("family.change", { first_name: m.first_name })} /> : null}
              </View>
            </View>
          ))}
          <View style={s.actions}>
            {payer ? (
              <Button title={word("family.inviteFamily")} variant="secondary" fullWidth loading={invite.isPending} onPress={() => invite.mutate()} left={<Ionicons name="share-social-outline" size={18} color={c.primaryInk} />} />
            ) : null}
            {payer && h.invites && h.invites.active > 0 ? (
              <Button title={word("family.stop", { value: h.invites.active === 1 ? word("family.theInviteLink") : word("family.allInviteLinks", { active: h.invites.active }) })} size="sm" variant="ghost" loading={stopInvites.isPending} onPress={() => stopInvites.mutate()} />
            ) : null}
            <Button title={h.members.length === 1 ? word("family.endTheFamilyCart") : word("family.leaveTheFamilyCart")} size="sm" variant="ghost" loading={leave.isPending} onPress={confirmLeave} />
          </View>
        </View>
        <Typography variant="small" tone="muted" center style={{ marginTop: 14, marginHorizontal: 24 }}>
          {word("family.yourFamilySeesFirst")}
        </Typography>
      </ScrollView>
      <AddToFamilySheet visible={adding} onClose={() => setAdding(false)} />
      <EditLineSheet key={editing?.id ?? "none"} line={editing} onClose={() => setEditing(null)} />
    </Screen>
  );
}
