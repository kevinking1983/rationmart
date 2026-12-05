import { buildCategoryTree, categoryIcon } from "@ration/api";
import { useMemo, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";

import { CartBar, useCartBarSpace } from "@/components/cart/CartBar";
import { CategoryTile } from "@/components/catalog/CategoryTile";
import { B2bGate } from "@/components/sections/B2bGate";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, spacing } from "@/constants/theme";
import { useB2bAccess } from "@/lib/api/b2b";
import { useCategories } from "@/lib/categories";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

export default function CategoriesScreen() {
  const { width } = useWindowDimensions();
  const categories = useCategories();
  // B2B shows nothing before login and a GSTIN (0099), not even RATION's shelves to explore.
  const section = useLocation((s) => s.section);
  const b2bAccess = useB2bAccess();
  const b2bClosed = section === "b2b" && b2bAccess !== "ok";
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
      <Typography variant="title" style={styles.title} accessibilityRole="header">{word("categories.allCategories")}</Typography>
      {b2bClosed ? (
        <B2bGate />
      ) : categories.isLoading ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel={word("common.loading")} />
      ) : categories.isError ? (
        <View style={styles.notice}>
          <Typography tone="muted" center>{word("common.couldNotLoadCategories")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void categories.refetch()} />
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
