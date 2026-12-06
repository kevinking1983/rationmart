import { OFFERS_CHOICES, type NotificationPrefs, type OffersFrequency } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Switch, View } from "react-native";

import { Group, SettingRow } from "@/components/account/SettingsList";
import { Button, Screen, Segmented, Typography } from "@/components/ui";
import { BUSINESS_MESSAGES_LINE, useBusinessProfile } from "@/lib/api/b2b";
import { accountKeys, myAccountApi } from "@/lib/api/myAccount";
import { registerForPush, usePushAllowed } from "@/lib/push";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { paddingBottom: 32 },
    intro: { marginHorizontal: 16, marginTop: 4 },
    phoneOff: { marginHorizontal: 12, marginTop: 12, backgroundColor: c.cream, borderRadius: t.radius.box, padding: 14, gap: 8 },
    offers: { paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
    note: { marginHorizontal: 16, marginTop: 10 },
  }),
);

/**
 * Account > Settings > Notifications (0118: notification_prefs_get / set): order updates on or off
 * (switching off asks first: they are how you know your order is on its way), and offers off, weekly
 * or daily. Whether this phone allows notifications at all is shown first, with a way to turn them on.
 */
export default function NotificationsScreen() {
  const hasBusiness = !!useBusinessProfile().data;
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const [pushAllowed, recheckPush] = usePushAllowed();
  const prefs = useQuery({ queryKey: accountKeys.notifications(userId), queryFn: myAccountApi.notifications.get, enabled: !!userId });
  const save = useMutation({
    mutationFn: (p: { order_updates?: boolean; offers?: OffersFrequency }) => myAccountApi.notifications.set(p),
    onSuccess: (next: NotificationPrefs) => qc.setQueryData(accountKeys.notifications(userId), next),
  });
  // leftovers build (0185): the Business messages switch.
  const saveBusiness = useMutation({
    mutationFn: (on: boolean) => myAccountApi.notifications.setBusiness(on),
    onSuccess: (next: NotificationPrefs) => qc.setQueryData(accountKeys.notifications(userId), next),
  });
  const p = prefs.data;

  const turnOnPhone = async () => {
    await registerForPush(userId, { ask: "tap" });
    recheckPush();
  };
  const setOrderUpdates = (on: boolean) => {
    if (on) return save.mutate({ order_updates: true });
    Alert.alert(
      word("account.turnOffOrderUpdates"),
      word("account.youWonTHearWhen"),
      [
        { text: word("account.keepThemOn"), style: "cancel" },
        { text: word("account.turnOff"), style: "destructive", onPress: () => save.mutate({ order_updates: false }) },
      ],
    );
  };

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.notifications") }} />
      <ScrollView contentContainerStyle={s.scroll}>
        {pushAllowed === false ? (
          <View style={s.phoneOff}>
            <Typography variant="label" weight="heavy">{word("account.notificationsAreOffOn")}</Typography>
            <Typography variant="caption" tone="muted">{word("account.turnThemOnTo")}</Typography>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button title={word("account.turnOn")} size="sm" onPress={() => void turnOnPhone()} />
              <Button title={word("account.phoneSettings")} size="sm" variant="ghost" onPress={() => void Linking.openSettings()} />
            </View>
          </View>
        ) : null}

        {prefs.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} />
        ) : !p ? (
          <View style={[s.intro, { gap: 12, marginTop: 24, alignItems: "center" }]}>
            <Typography tone="muted" center>{word("account.couldNotLoadYourChoices")}</Typography>
            <Button title={word("common.tryAgain")} variant="secondary" onPress={() => void prefs.refetch()} />
          </View>
        ) : (
          <>
            <Group label={word("common.yourOrders")}>
              <SettingRow
                title={word("account.orderUpdates")}
                subtitle={word("account.whenYourOrderIs")}
                right={<Switch value={p.order_updates} onValueChange={setOrderUpdates} disabled={save.isPending} trackColor={{ false: c.line, true: c.primary }} thumbColor={c.card} accessibilityLabel={word("account.orderUpdates")} />}
              />
            </Group>
            {/* b2border build (0151): Business messages. The standing order's evening message is the business's own order: always sent.
                leftovers build (0185): the Business reminders can be switched off here. */}
            {hasBusiness ? (
              <Group label={word("common.business")}>
                <SettingRow
                  title={word("account.businessMessages")}
                  subtitle={BUSINESS_MESSAGES_LINE}
                  right={<Switch value={p.business_messages ?? true} onValueChange={(on) => saveBusiness.mutate(on)} disabled={saveBusiness.isPending} trackColor={{ false: c.line, true: c.primary }} thumbColor={c.card} accessibilityLabel={word("account.businessMessages")} />}
                />
              </Group>
            ) : null}
            <Group label={word("account.offers")}>
              <View style={s.offers}>
                <Typography variant="body" weight="bold">{word("account.offersAndNewArrivals")}</Typography>
                <Segmented
                  options={OFFERS_CHOICES.map((o) => ({ value: o.value, label: o.label }))}
                  value={p.offers}
                  onChange={(v) => save.mutate({ offers: v })}
                  accessibilityLabel={word("account.howOftenToHear")}
                />
                <Typography variant="small" tone="muted">{OFFERS_CHOICES.find((o) => o.value === p.offers)?.hint}</Typography>
              </View>
            </Group>
            {save.isError || saveBusiness.isError ? <Typography variant="caption" tone="danger" style={s.note} accessibilityLiveRegion="polite">{word("account.thatDidnTSave")}</Typography> : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
