import { type AccountMessage, joinMessagePages, messageKindLabel, type MessageKindLabel, messageRoute, messageWhen, nextMessagesBefore } from "@ration/api";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Group } from "@/components/account/SettingsList";
import { Button, Screen, Typography } from "@/components/ui";
import { accountKeys, messagesApi } from "@/lib/api/myAccount";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { paddingBottom: 32 },
    intro: { marginHorizontal: 16, marginTop: 8 },
    row: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 14, paddingVertical: 12, minHeight: t.fs(56) },
    dot: { width: t.fs(9), height: t.fs(9), borderRadius: t.fs(5), marginTop: t.fs(6), backgroundColor: c.primary },
    noDot: { width: t.fs(9) },
    top: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
    empty: { marginHorizontal: 24, marginTop: 40, gap: 8, alignItems: "center" },
    more: { marginHorizontal: 12, marginTop: 12 },
  }),
);

/** The kind's label above the title. */
function kindWord(k: MessageKindLabel): string {
  switch (k) {
    case "order": return word("account.messageKindOrder");
    case "standing": return word("common.standingOrder");
    case "product": return word("product.product");
    case "open": return word("account.messageKindOpen");
    case "news": return word("account.messageKindNews");
    case "statement": return word("account.messageKindStatement");
    case "safety": return word("account.messageKindSafety"); // recall build (0195)
    default: return word("account.messageKindMessage");
  }
}

/**
 * Account > Messages (messages build, 0186, point 150): every message we send, kept here as a backup to the
 * notification and the SMS. Newest first, a dot on the ones not opened yet; a tap notes it opened and opens what it
 * is about (the order, the product, the standing orders, what a reminder names). Read from the server each time
 * (memory only: the phone keeps nothing).
 */
export default function MessagesScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const list = useInfiniteQuery({
    queryKey: accountKeys.messages(userId),
    queryFn: ({ pageParam }) => messagesApi.list(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => nextMessagesBefore(last),
    enabled: !!userId,
  });
  const messages = joinMessagePages(list.data?.pages);
  const keepDays = list.data?.pages[0]?.keep_days ?? 90;

  const open = (m: AccountMessage) => {
    if (!m.read) {
      void messagesApi.open(m.id).then(() => {
        void qc.invalidateQueries({ queryKey: accountKeys.messages(userId) });
        void qc.invalidateQueries({ queryKey: accountKeys.messagesUnread(userId) });
      }).catch(() => undefined);
    }
    // b2bhome build (0154): a Business reminder opens in the Business section.
    if (m.opens?.section === "b2b") useLocation.getState().setSection("b2b");
    const to = messageRoute(m, "app");
    if (to) router.push({ pathname: to.pathname, params: to.params } as never);
  };

  const row = (m: AccountMessage) => {
    const to = messageRoute(m, "app");
    return (
      <Pressable key={m.id} onPress={() => open(m)} style={s.row} accessibilityRole={to ? "button" : undefined}
        accessibilityLabel={`${m.read ? "" : `${word("home.new")}. `}${m.title}. ${m.body}`}>
        {m.read ? <View style={s.noDot} /> : <View style={s.dot} accessibilityLabel={word("home.new")} />}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={s.top}>
            <Typography variant="small" tone="muted">{kindWord(messageKindLabel(m.kind))}</Typography>
            <Typography variant="small" tone="muted">{messageWhen(m.at)}</Typography>
          </View>
          <Typography variant="body" weight={m.read ? "bold" : "heavy"}>{m.title}</Typography>
          <Typography variant="caption" tone="muted">{m.body}</Typography>
        </View>
      </Pressable>
    );
  };

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("smart.messages") }} />
      <ScrollView contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={c.primaryInk} />}>
        {list.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} />
        ) : list.isError && !messages.length ? (
          <View style={s.empty}>
            <Typography tone="muted" center>{word("account.couldNotLoadMessages")}</Typography>
            <Button title={word("common.tryAgain")} variant="secondary" onPress={() => void list.refetch()} />
          </View>
        ) : !messages.length ? (
          <View style={s.empty}>
            <Typography variant="cardTitle" center>{word("account.noMessagesYet")}</Typography>
            <Typography variant="caption" tone="muted" center>{word("account.noMessagesYetSub")}</Typography>
          </View>
        ) : (
          <>
            <Typography variant="caption" tone="muted" style={s.intro}>{word("account.messagesKeptFor", { days: keepDays })}</Typography>
            <Group label={word("smart.messages")}>{messages.map(row)}</Group>
            {list.hasNextPage ? (
              <View style={s.more}>
                <Button title={word("account.showOlderMessages")} variant="secondary" loading={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} fullWidth />
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
