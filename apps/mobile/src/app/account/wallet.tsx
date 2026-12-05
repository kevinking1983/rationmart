import { DEFAULT_PREFERENCES, WALLET_OFF_CUSTOMER, WALLET_STORE_CREDIT, describeWalletError, type CustomerPreferences } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { ActivityIndicator, FlatList, StyleSheet, Switch, View } from "react-native";

import { OptionCard } from "@/components/checkout/OptionCard";
import { Button, Card, Screen, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { preferencesApi } from "@/lib/api/preferences";
import { useWalletOn } from "@/lib/api/wallet";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

interface WalletTx {
  id: string;
  amount: number;
  kind: string;
  note: string | null;
  created_at: string;
}

const KIND_LABEL: Record<string, string> = {
  refund: "Refund",
  referral: "Referral reward",
  cashback: "Cashback",
  order_debit: "Order payment",
  adjustment: "Adjustment",
  penalty: "Penalty: failed delivery",
  dues: "Dues paid",
  admin_credit: "Credit from RationMart",
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default function WalletScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const balance = useAuth((s) => s.profile?.wallet_balance ?? 0);
  // The Wallet switch (0114): while Off the wallet is not shown at all.
  const walletOn = useWalletOn();
  const tx = useQuery({
    queryKey: queryKeys.wallet(userId),
    queryFn: async (): Promise<WalletTx[]> => {
      const { data, error } = await supabase.from("wallet_transactions").select("id, amount, kind, note, created_at").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!userId && walletOn,
  });

  if (!walletOn) {
    return (
      <Screen edges={["bottom"]}>
        <Stack.Screen options={{ title: word("account.paymentsAndRefunds") }} />
        <Card style={{ marginTop: spacing.sm }}>
          <Typography variant="cardTitle">{word("account.howYouPay")}</Typography>
          <Typography variant="caption" tone="muted">{word("account.youChooseAtCheckout")}</Typography>
        </Card>
        <Card style={{ marginTop: spacing.md }}>
          <Typography variant="cardTitle">{word("common.refunds")}</Typography>
          <Typography variant="caption" tone="muted">{word("account.refundsGoBackTo")}</Typography>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.wallet") }} />
      <View style={styles.balance}>
        <Typography variant="caption" tone="onDark" style={{ opacity: 0.8 }}>{word("account.availableBalance")}</Typography>
        <Typography variant="display" tone="onDark">{formatInr(balance)}</Typography>
        <Typography variant="caption" tone="onDark" style={{ opacity: 0.8 }}>{word("account.useItAtCheckout")}</Typography>
        <Typography variant="caption" tone="onDark" style={{ opacity: 0.8 }}>{WALLET_STORE_CREDIT}</Typography>
      </View>
      <RefundDefault />
      {tx.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: spacing.xl }} accessibilityLabel={word("common.loading")} />
      ) : tx.isError ? (
        <View style={{ marginTop: spacing.xl, gap: spacing.md, alignItems: "center", paddingHorizontal: spacing.lg }}>
          <Typography tone="muted" center>{word("account.couldNotLoadYourWallet")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void tx.refetch()} />
        </View>
      ) : (
        <FlatList
          data={tx.data ?? []}
          keyExtractor={(t) => String(t.id)}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Typography variant="label" weight="medium">{KIND_LABEL[item.kind] ?? item.kind}</Typography>
                <Typography variant="caption" tone="muted">{[item.note, new Date(item.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })].filter(Boolean).join(" · ")}</Typography>
              </View>
              <Typography variant="label" weight="bold" tone={item.amount >= 0 ? "success" : "default"}>{item.amount >= 0 ? "+" : "-"}{formatInr(Math.abs(item.amount))}</Typography>
            </View>
          )}
          ListEmptyComponent={<Typography tone="muted" center style={{ marginTop: spacing.xl }}>{word("common.noWalletActivityYet")}</Typography>}
        />
      )}
    </Screen>
  );
}

/** Wallet settings: automatic refunds (missing items, cancellations, failed deliveries) to the wallet only when the customer turns it on; the time is kept. */
function RefundDefault() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const prefs = useQuery({ queryKey: queryKeys.preferences(userId), queryFn: preferencesApi.get, enabled: !!userId });
  const current = prefs.data ?? DEFAULT_PREFERENCES;
  const save = useMutation({
    mutationFn: (next: CustomerPreferences) => preferencesApi.save(next),
    onSettled: () => void qc.invalidateQueries({ queryKey: queryKeys.preferences(userId) }),
  });
  const on = (current.refund_to ?? "original") === "wallet";
  const set = (v: boolean) => save.mutate({ ...current, refund_to: v ? "wallet" : "original" });
  return (
    <View style={styles.settings}>
      <OptionCard
        icon="wallet-outline"
        title={word("common.useMyWalletBy")}
        subtitle={on ? word("account.automaticRefundsMissingItems") : word("account.offAutomaticRefundsGo")}
        selected={on}
        disabled={!prefs.data || save.isPending}
        onPress={() => set(!on)}
        right={<Switch value={on} onValueChange={set} disabled={!prefs.data || save.isPending} accessibilityLabel={word("common.useMyWalletBy")} trackColor={{ true: c.primaryInk }} />}
      />
      <Typography variant="caption" tone="muted">{word("account.forAHelpRequest")}{current.refund_to_set_at ? word("account.chosenOn", { refund_to_set_at: day(current.refund_to_set_at) }) : ""}</Typography>
      {save.isError ? <Typography variant="caption" tone="danger">{describeWalletError(save.error) ? WALLET_OFF_CUSTOMER : word("account.couldNotSaveYour")}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    settings: { marginHorizontal: spacing.lg, marginBottom: spacing.md, gap: spacing.xs },
    balance: { margin: spacing.lg, padding: spacing.xl, borderRadius: radius.lg, backgroundColor: c.primaryDark, gap: spacing.xs },
    list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.lineSoft },
  }),
);
