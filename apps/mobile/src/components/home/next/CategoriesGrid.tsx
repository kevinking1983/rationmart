import { arrangeCategories, categoryIcon, type CategoryNode, type HomePersonalPackage } from "@ration/api";
import { router } from "expo-router";
import { useMemo } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { CategoryTile } from "@/components/catalog/CategoryTile";
import { SectionHead } from "@/components/ui";
import { makeStyles } from "@/lib/theme";

import { LazyBlock } from "./lazy";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    heading: { fontSize: t.fs(14), fontWeight: "800", color: c.ink, paddingHorizontal: 16, marginTop: 10, marginBottom: 2 },
    grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16 },
    all: { alignSelf: "center", marginTop: 6, minHeight: 32, justifyContent: "center" },
    allText: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk },
  }),
);

/**
 * 5. A copy of the categories grid, every category as in the Categories tab, its groups and the
 * tiles in each arranged for the customer (the tab itself keeps its fixed order). Each group draws
 * its photos as the customer scrolls to it.
 */
export function CategoriesGrid({ tree, personal }: { tree: CategoryNode[]; personal: HomePersonalPackage | null | undefined }) {
  const s = useStyles();
  const { width } = useWindowDimensions();
  const tileWidth = Math.floor((width - 32) / 4);
  const groups = useMemo(() => arrangeCategories(tree, personal), [tree, personal]);
  if (!groups.length) return null;
  return (
    <View>
      <SectionHead title={word("home.shopByCategory")} subtitle={word("home.everyCategoryAsIn")} />
      {groups.map((dept) =>
        dept.children.length ? (
          <LazyBlock key={dept.id} placeholder={(tileWidth + 40) * Math.ceil(dept.children.length / 4) + 30}>
            <Text style={s.heading} accessibilityRole="header">{dept.name}</Text>
            <View style={s.grid}>
              {dept.children.map((c) => (
                <CategoryTile key={c.id} category={c} width={tileWidth} icon={categoryIcon(tree, c.slug)} />
              ))}
            </View>
          </LazyBlock>
        ) : null,
      )}
      <Pressable onPress={() => router.navigate("/(tabs)/categories")} hitSlop={10} style={s.all} accessibilityRole="button" accessibilityLabel={word("home.seeAllCategories")}>
        <Text style={s.allText}>{word("home.seeAllCategories2")}</Text>
      </Pressable>
    </View>
  );
}
