import { buildCategoryTree, categoryIcon } from "@ration/api";
import { useMemo, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { CategoryTile } from "@/components/catalog/CategoryTile";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, spacing } from "@/constants/theme";
import { useCategories } from "@/lib/categories";

export default function CategoriesScreen() {
  const { width } = useWindowDimensions();
  const categories = useCategories();
  const tree = useMemo(() => buildCategoryTree(categories.data ?? []), [categories.data]);
  const tileWidth = Math.floor((width - spacing.lg * 2) / 4);
  const bottomSpace = useCartBarSpace({ inTabs: true });
  const [pulling, setPulling] = useState(false);
  const pull = async () => {
    setPulling(true);
    await categories.refetch().catch(() => undefined);
    setPulling(false);
  };

  return (
    <Screen padded={false}>
      <Typography variant="title" style={styles.title} accessibilityRole="header">All categories</Typography>
      {categories.isLoading ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
      ) : categories.isError ? (
        <View style={styles.notice}>
          <Typography tone="muted" center>Could not load categories. Check your internet connection.</Typography>
          <Button title="Try again" onPress={() => void categories.refetch()} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} tintColor={colors.primary} />}
        >
          {tree.map((dept) => (
            <View key={dept.id}>
              <Typography variant="heading" style={styles.heading}>{dept.name}</Typography>
              <View style={styles.grid}>
                {dept.children.map((c) => (
                  <CategoryTile key={c.id} category={c} width={tileWidth} icon={categoryIcon(tree, c.slug)} />
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
      <CartBar inTabs />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  notice: { marginTop: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md, alignItems: "center" },
  heading: { paddingHorizontal: spacing.lg, marginTop: spacing.lg, marginBottom: spacing.xs },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: spacing.lg },
});
