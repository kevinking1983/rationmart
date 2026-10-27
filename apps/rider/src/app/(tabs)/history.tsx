import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";
import { OrderTile } from "@/components/OrderTile";
import { Screen, Typography } from "@/components/ui";
import { colors, spacing } from "@/constants/theme";
import { riderApi } from "@/lib/api";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";

export default function HistoryScreen() {
  const history = useQuery({ queryKey: queryKeys.history, queryFn: () => riderApi.history() });
  const pull = usePullRefresh(history.refetch);
  return (
    <Screen padded={false}>
      <Typography variant="title" style={styles.title} accessibilityRole="header">Completed</Typography>
      {history.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" />
      ) : history.isError && !history.data ? (
        <LoadError what="your completed deliveries" onRetry={pull.onRefresh} />
      ) : (
        <FlatList
          data={history.data ?? []}
          keyExtractor={(o) => o.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={colors.primary} />}
          renderItem={({ item }) => <OrderTile order={item} />}
          ListEmptyComponent={<Typography tone="muted" center style={{ marginTop: spacing.xxl }}>No completed deliveries yet.</Typography>}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ title: { paddingHorizontal: spacing.lg, paddingTop: spacing.md }, list: { padding: spacing.lg, paddingBottom: 100 } });
