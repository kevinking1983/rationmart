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
    onError: (e) => Alert.alert("Could not make a link", describeFamilyCartError(e)),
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
        Alert.alert("Not in stock right now", "None of these are at your store right now. They're still on the list.");
        return;
      }
      if (moved.missing) {
        Alert.alert(
          "Added to your cart",
          `${moved.missing} ${moved.missing === 1 ? "item isn't" : "items aren't"} in stock at your store right now. ${moved.missing === 1 ? "It comes" : "They come"} back on the list after you order.`,
          [{ text: "See my cart", onPress: () => router.push("/cart") }],
        );
      } else {
        router.push("/cart");
      }
    },
    onError: (e) => Alert.alert("Could not move the list", describeFamilyCartError(e)),
  });
  const putBack = useMutation({ mutationFn: familyCartApi.putBack, onSuccess: setFamily, onError: (e) => Alert.alert("Could not put them back", describeFamilyCartError(e)) });
  const leave = useMutation({ mutationFn: familyCartApi.leave, onSuccess: setFamily, onError: (e) => Alert.alert("Could not leave", describeFamilyCartError(e)) });
  const memberAction = useMutation({
    mutationFn: (a: { kind: "remove" | "payer"; member: FamilyMember }) => (a.kind === "remove" ? familyCartApi.removeMember(a.member.member_id) : familyCartApi.makePayer(a.member.member_id)),
    onSuccess: setFamily,
    onError: (e) => Alert.alert("Could not change that", describeFamilyCartError(e)),
  });

  const confirmLeave = () => {
    if (!h) return;
    const payer = h.me.role === "payer";
    const alone = h.members.length === 1;
    if (payer && !alone) {
      Alert.alert("Choose who pays first", "Hand “checks and pays” to someone in the family below, then you can leave.");
      return;
    }
    Alert.alert(
      alone ? "End the family cart?" : "Leave the family cart?",
      alone ? "The list goes, and the invite links stop working." : "What you added goes with you. You can join again with a new link.",
      [{ text: "Stay", style: "cancel" }, { text: alone ? "End it" : "Leave", style: "destructive", onPress: () => leave.mutate() }],
    );
  };
  const openMember = (m: FamilyMember) => {
    if (!h?.me.can_order || m.me) return;
    Alert.alert(m.first_name, undefined, [
      { text: `Let ${m.first_name} check and pay`, onPress: () => Alert.alert(`Hand over to ${m.first_name}?`, `${m.first_name} will check the list and order. You stay in the family cart.`, [{ text: "Cancel", style: "cancel" }, { text: "Hand over", onPress: () => memberAction.mutate({ kind: "payer", member: m }) }]) },
      { text: "Remove from the family cart", style: "destructive", onPress: () => Alert.alert(`Remove ${m.first_name}?`, "What they added goes with them.", [{ text: "Cancel", style: "cancel" }, { text: "Remove", style: "destructive", onPress: () => memberAction.mutate({ kind: "remove", member: m }) }]) },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  if (family.isLoading) return <Screen edges={["bottom"]}><ActivityIndicator color={c.primaryInk} style={{ marginTop: 40 }} accessibilityLabel="Loading" /></Screen>;
  if (family.isError) {
    return (
      <Screen edges={["bottom"]} style={{ gap: 12, alignItems: "center", paddingTop: 40 }}>
        <Typography tone="muted" center>{describeFamilyCartError(family.error)}</Typography>
        <Button title="Try again" variant="secondary" onPress={() => void family.refetch()} />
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
            <Typography variant="display">Family cart</Typography>
            <Typography variant="caption" tone="muted">Everyone at home adds. One person checks and pays.</Typography>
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
              <Button title="Start and invite family" fullWidth loading={invite.isPending} onPress={() => invite.mutate()} left={<Ionicons name="share-social-outline" size={18} color={c.onPrimary} />} />
              <Typography variant="small" tone="muted" center>You&apos;ll be the one who checks and pays. You can hand that over later.</Typography>
            </View>
          </View>
          <GroupLabel>Got an invite?</GroupLabel>
          <View style={[s.box, { marginTop: 0 }]}>
            <View style={s.paste}>
              <TextField accessibilityLabel="Paste the invite link" placeholder="Paste the link you were sent" value={pasted} onChangeText={setPasted} autoCapitalize="none" autoCorrect={false} />
              <Button title="Open the invite" variant="secondary" disabled={!token} onPress={() => token && router.push({ pathname: "/family/join", params: { code: token } })} />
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
          <Typography variant="display">Family cart</Typography>
          <Typography variant="caption" tone="muted">Everyone at home adds. {payer ? "You check and pay." : "One person checks and pays."}</Typography>
        </View>

        {banner ? (
          <Card tone={ordering ? "cream" : "mint"} style={s.banner}>
            <Typography variant="label" weight="heavy">{banner}</Typography>
            {ordering && payer ? (
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Button title="Go to my cart" size="sm" onPress={() => router.push("/cart")} />
                <Button title="Put them back on the list" size="sm" variant="ghost" loading={putBack.isPending} onPress={() => putBack.mutate()} />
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
              {ordering ? "Everything is with the order. Add more for next time." : "Nothing on the list yet. Add what you need, and it shows here for everyone."}
            </Typography>
          )}
          <View style={s.actions}>
            <Button title="Add to the list" variant="secondary" fullWidth onPress={() => setAdding(true)} left={<Ionicons name="add" size={18} color={c.primaryInk} />} />
            {payer && h.lines.length && !ordering ? (
              <Button title={`Move to my cart · ${formatInr(total)}`} fullWidth loading={toCart.isPending} onPress={() => toCart.mutate()} />
            ) : null}
          </View>
        </View>

        {ordering?.lines.length ? (
          <>
            <GroupLabel>{payer ? "In your cart" : `With ${ordering.by}'s order`}</GroupLabel>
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

        <GroupLabel>Who&apos;s in</GroupLabel>
        <View style={[s.box, { marginTop: 0 }]}>
          {h.members.map((m, i) => (
            <View key={m.member_id}>
              {i > 0 ? <View style={s.divider} /> : null}
              <View style={s.member}>
                <FamilyFaces members={[m]} />
                <View style={{ flex: 1 }}>
                  <Typography variant="body" weight="bold">{m.me ? `${m.first_name} (you)` : m.first_name}</Typography>
                  <Typography variant="small" tone="muted">{m.role === "payer" ? "Checks and pays" : "Adds to the list"}</Typography>
                </View>
                {payer && !m.me ? <Button title="Change" size="sm" variant="ghost" onPress={() => openMember(m)} accessibilityLabel={`Change ${m.first_name}`} /> : null}
              </View>
            </View>
          ))}
          <View style={s.actions}>
            {payer ? (
              <Button title="Invite family" variant="secondary" fullWidth loading={invite.isPending} onPress={() => invite.mutate()} left={<Ionicons name="share-social-outline" size={18} color={c.primaryInk} />} />
            ) : null}
            {payer && h.invites && h.invites.active > 0 ? (
              <Button title={`Stop ${h.invites.active === 1 ? "the invite link" : `all ${h.invites.active} invite links`}`} size="sm" variant="ghost" loading={stopInvites.isPending} onPress={() => stopInvites.mutate()} />
            ) : null}
            <Button title={h.members.length === 1 ? "End the family cart" : "Leave the family cart"} size="sm" variant="ghost" loading={leave.isPending} onPress={confirmLeave} />
          </View>
        </View>
        <Typography variant="small" tone="muted" center style={{ marginTop: 14, marginHorizontal: 24 }}>
          Your family sees first names only, never phone numbers or addresses.
        </Typography>
      </ScrollView>
      <AddToFamilySheet visible={adding} onClose={() => setAdding(false)} />
      <EditLineSheet key={editing?.id ?? "none"} line={editing} onClose={() => setEditing(null)} />
    </Screen>
  );
}
