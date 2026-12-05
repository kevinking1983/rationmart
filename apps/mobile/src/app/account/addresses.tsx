import Ionicons from "@expo/vector-icons/Ionicons";
import { ADDRESS_GROUPS, addressesByKind, addressText, addressTitle, floorLiftLine, receiverLine, type AddressKind } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Group } from "@/components/account/SettingsList";
import { Button, Screen, Typography } from "@/components/ui";
import { addressesApi, type Address } from "@/lib/api/addresses";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { paddingBottom: 32 },
    intro: { marginHorizontal: 12, marginTop: 8, backgroundColor: c.cream, borderRadius: t.radius.box, padding: 14, gap: 4 },
    row: { flexDirection: "row", alignItems: "center" },
    main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 14, paddingVertical: 12, minHeight: t.fs(56) },
    tile: { width: t.fs(32), height: t.fs(32), borderRadius: t.radius.button, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    family: { backgroundColor: c.cream },
    edit: { width: t.touch, height: t.touch, alignItems: "center", justifyContent: "center", marginRight: 4 },
    current: { marginTop: 2 },
    add: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: t.fs(52) },
    empty: { marginHorizontal: 16, marginTop: 16, gap: 12 },
  }),
);

const ICON: Record<AddressKind, keyof typeof Ionicons.glyphMap> = { mine: "home-outline", family: "heart-outline", someone_else: "person-outline" };

/**
 * Account > Addresses (0120 kinds): yours, your family's (with who they are, "Amma & Nanna") and
 * people you send to. Tap one to deliver there; the pencil edits it. Opened from "Order for your
 * parents" (kind=family) the family addresses come first, with a way to add theirs.
 */
export default function AddressesScreen() {
  const s = useStyles();
  const { colors: c, fs } = useTheme();
  const { kind: focus } = useLocalSearchParams<{ kind?: string }>();
  const familyFirst = focus === "family";
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const currentId = useLocation((st) => st.location?.addressId);
  const selectSavedAddress = useLocation((st) => st.selectSavedAddress);
  const [busy, setBusy] = useState<string | null>(null);
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  const groups = addressesByKind(addresses.data ?? []);
  const order = familyFirst ? [ADDRESS_GROUPS[1], ADDRESS_GROUPS[0], ADDRESS_GROUPS[2]] : ADDRESS_GROUPS;

  const deliverTo = async (a: Address) => {
    setBusy(a.id);
    try {
      await selectSavedAddress(a);
      router.navigate("/(tabs)");
    } catch {
      Alert.alert(word("account.couldNotSwitch"), word("common.checkYourInternetConnection"));
    } finally {
      setBusy(null);
    }
  };
  const add = (kind: AddressKind) => router.push({ pathname: "/location", params: kind === "mine" ? {} : { kind } });

  const row = (a: Address) => {
    const title = addressTitle(a);
    const receiver = receiverLine(a);
    return (
      <View key={a.id} style={s.row}>
        <Pressable
          onPress={() => void deliverTo(a)}
          disabled={busy !== null}
          style={({ pressed }) => [s.main, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel={word("account.deliverTo", { title, a: addressText(a) })}
        >
          <View style={[s.tile, a.kind === "family" && s.family]}>
            {busy === a.id ? <ActivityIndicator size="small" color={c.primaryInk} /> : <Ionicons name={ICON[a.kind ?? "mine"]} size={fs(16)} color={c.primaryInk} />}
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Typography variant="body" weight="bold">{title}</Typography>
            <Typography variant="small" tone="muted" numberOfLines={2}>{addressText(a)}</Typography>
            {/* heavy build: "3rd floor, no lift". */}
            {floorLiftLine(a) ? <Typography variant="small" tone="muted">{floorLiftLine(a)}</Typography> : null}
            {receiver ? <Typography variant="small" tone="muted">{receiver}</Typography> : null}
            {a.id === currentId ? <Typography variant="small" tone="mint" weight="bold" style={s.current}>{word("account.deliveringHereNow")}</Typography> : null}
          </View>
        </Pressable>
        <Pressable onPress={() => router.push({ pathname: "/location/form", params: { id: a.id } })} hitSlop={4} style={s.edit} accessibilityRole="button" accessibilityLabel={word("account.edit", { title })}>
          <Ionicons name="create-outline" size={fs(20)} color={c.primaryInk} />
        </Pressable>
      </View>
    );
  };

  const addRow = (kind: AddressKind) => (
    <Pressable key={`add-${kind}`} onPress={() => add(kind)} style={({ pressed }) => [s.add, pressed && { opacity: 0.7 }]} accessibilityRole="button">
      <Ionicons name="add" size={fs(18)} color={c.primaryInk} />
      <Typography variant="label" tone="primary" weight="heavy">
        {kind === "family" ? (groups.family.length ? word("account.addAnotherFamilyAddress") : word("common.addYourFamilyS")) : kind === "mine" ? word("account.addAnAddress") : word("account.addSomeoneYouSend")}
      </Typography>
    </Pressable>
  );

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: familyFirst ? word("common.orderForYourParents") : word("account.addresses") }} />
      <ScrollView contentContainerStyle={s.scroll}>
        {familyFirst ? (
          <View style={s.intro}>
            <Typography variant="label" weight="heavy">{word("account.theirAddressYourPayment")}</Typography>
            <Typography variant="caption" tone="muted">
              {word("account.chooseTheirAddressAnd")}
            </Typography>
          </View>
        ) : null}
        {addresses.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} />
        ) : addresses.isError ? (
          <View style={s.empty}>
            <Typography tone="muted" center>{word("account.couldNotLoadYour")}</Typography>
            <Button title={word("common.tryAgain")} variant="secondary" onPress={() => void addresses.refetch()} />
          </View>
        ) : (
          order.map((g) =>
            // Yours and family always show (with a way to add one); "Saved for others" only once there is one.
            g.kind === "someone_else" && !groups.someone_else.length ? null : (
              <Group key={g.kind} label={g.title}>
                {[...groups[g.kind].map(row), g.kind === "someone_else" ? null : addRow(g.kind)]}
              </Group>
            ),
          )
        )}
      </ScrollView>
    </Screen>
  );
}
