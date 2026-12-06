import { defaultStatementMonth, statementMonthChoices, statementMonthLabel, statementProblem, type StatementFile } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Button, Card, Chip, Screen, Typography } from "@/components/ui";
import { statementApi } from "@/lib/api/taxInvoice";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles(() =>
  StyleSheet.create({
    scroll: { padding: 16, gap: 14, paddingBottom: 32 },
    months: { gap: 8, paddingVertical: 2 },
    files: { gap: 8, marginTop: 4 },
    empty: { marginTop: 40, gap: 10, alignItems: "center" },
  }),
);

/**
 * Account > Statements (statement build, 0193, point 154): a business's monthly statement. Pick a month; the
 * statement PDF (every tax invoice of the month with the totals), the same list for Excel (CSV) and all the month's
 * invoices in one PDF. Each opens through a link that works for 5 minutes, in the phone's browser, where the business
 * can save or share it; the app keeps nothing (the phone rule). A summary only: the invoices are the tax documents.
 */
export default function StatementsScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const months = useQuery({ queryKey: ["statement-months", userId], queryFn: () => statementApi.months(), enabled: !!userId });
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? defaultStatementMonth(months.data);
  const statement = useQuery({ queryKey: ["statement", userId, month], queryFn: () => statementApi.get(month!), enabled: !!userId && !!month });
  const open = useMutation({
    mutationFn: async (file: StatementFile) => {
      const { url } = await statementApi.link(month!, file);
      await WebBrowser.openBrowserAsync(url);
    },
  });
  const st = statement.data;
  const label = month ? statementMonthLabel(month) : "";

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.statements") }} />
      <ScrollView contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl refreshing={months.isRefetching} onRefresh={() => { void months.refetch(); void statement.refetch(); }} tintColor={c.primaryInk} />}>
        {months.isLoading ? (
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: 32 }} accessibilityLabel={word("common.loading")} />
        ) : months.isError ? (
          <View style={s.empty}>
            <Typography tone="muted" center>
              {statementProblem(months.error) === "not_business" ? word("account.statementNotBusiness") : word("account.statementCouldNotLoad")}
            </Typography>
            <Button title={word("common.tryAgain")} variant="secondary" onPress={() => void months.refetch()} />
          </View>
        ) : (
          <>
            <Typography variant="caption" tone="muted">{word("account.statementsIntro")}</Typography>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.months}>
              {statementMonthChoices(months.data).map((m) => (
                <Chip key={m.month} label={m.month === months.data?.this_month ? word("account.statementSoFar", { month: statementMonthLabel(m.month) }) : statementMonthLabel(m.month)}
                  selected={m.month === month} onPress={() => { setPicked(m.month); open.reset(); }} />
              ))}
            </ScrollView>
            <Card style={{ gap: 8 }}>
              <Typography variant="cardTitle">{label}</Typography>
              {statement.isLoading ? (
                <ActivityIndicator color={c.primaryInk} style={{ marginTop: 12 }} accessibilityLabel={word("common.loading")} />
              ) : statement.isError || !st ? (
                <Typography tone="danger" variant="caption">{word("account.statementCouldNotLoad")}</Typography>
              ) : !st.invoices.length ? (
                <Typography tone="muted" variant="caption">{word("account.statementNoInvoices", { month: label })}</Typography>
              ) : (
                <>
                  <Typography variant="body">{word("account.statementInvoicesTotal", { count: st.totals.invoices, total: formatInr(st.totals.total) })}</Typography>
                  <View style={s.files}>
                    <Button title={word("account.statementPdf")} variant="secondary" fullWidth loading={open.isPending && open.variables === "statement"} disabled={open.isPending}
                      onPress={() => open.mutate("statement")} accessibilityHint={word("account.statementOpensFile")} />
                    <Button title={word("account.statementCsv")} variant="secondary" fullWidth loading={open.isPending && open.variables === "csv"} disabled={open.isPending}
                      onPress={() => open.mutate("csv")} accessibilityHint={word("account.statementOpensFile")} />
                    <Button title={word("account.statementAllInvoices")} variant="secondary" fullWidth loading={open.isPending && open.variables === "invoices"} disabled={open.isPending}
                      onPress={() => open.mutate("invoices")} accessibilityHint={word("account.statementOpensFile")} />
                  </View>
                  {open.error ? <Typography variant="caption" tone="danger">{word("account.statementCouldNotMake")}</Typography> : null}
                </>
              )}
              {st?.missing.length ? (
                <Typography variant="caption" tone="muted">{word("account.statementMissing", { orders: st.missing.map((m) => `#${m.order_number}`).join(", ") })}</Typography>
              ) : null}
            </Card>
            <Typography variant="caption" tone="muted">{word("account.statementOnlyYou")}</Typography>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
