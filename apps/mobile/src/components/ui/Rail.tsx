import { FlatList, StyleSheet, View } from "react-native";

import { useTheme } from "@/lib/theme";

import { enough } from "./EmptyHidden";
import { SectionHead } from "./SectionHead";

interface Head {
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
}

/**
 * A horizontal row of cards under its SectionHead. Fewer than `min` items: nothing at all (no title,
 * no hole). Put the most urgent or most bought item first: the left is seen first.
 */
export function Rail<T>({ items, min = 3, head, renderItem, keyOf, itemWidth, gap = 10 }: {
  items: readonly T[] | null | undefined;
  /** The fewest items worth a row (3 by default). */
  min?: number;
  head?: Head;
  renderItem: (item: T, index: number) => React.ReactElement;
  keyOf: (item: T, index: number) => string;
  /** A fixed width per item (cards in a rail usually are: 118 small, 220-260 tiles). */
  itemWidth?: number;
  gap?: number;
}) {
  if (!enough(items, min)) return null;
  const list = items as readonly T[];
  return (
    <View>
      {head ? <SectionHead {...head} /> : null}
      <FlatList
        horizontal
        data={list}
        keyExtractor={(item, i) => keyOf(item, i)}
        renderItem={({ item, index }) => (itemWidth ? <View style={{ width: itemWidth }}>{renderItem(item, index)}</View> : renderItem(item, index))}
        contentContainerStyle={[styles.track, { gap }]}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

/**
 * A grid of cards (3 across in the mockup) under its SectionHead; fewer than `min` items: nothing.
 * Only whole rows are shown, so the grid never ends with a gap (`max` caps how many).
 */
export function Grid<T>({ items, columns = 3, min = columns, max, head, renderItem, keyOf }: {
  items: readonly T[] | null | undefined;
  columns?: number;
  min?: number;
  max?: number;
  head?: Head;
  renderItem: (item: T, index: number) => React.ReactElement;
  keyOf: (item: T, index: number) => string;
}) {
  const { easyMode } = useTheme();
  // Easy mode: bigger cards, so one fewer across.
  const cols = easyMode && columns > 2 ? columns - 1 : columns;
  if (!enough(items, min)) return null;
  const capped = (items as readonly T[]).slice(0, max ?? items!.length);
  const whole = capped.slice(0, Math.max(cols, capped.length - (capped.length % cols)));
  return (
    <View>
      {head ? <SectionHead {...head} /> : null}
      <View style={styles.grid}>
        {whole.map((item, i) => (
          <View key={keyOf(item, i)} style={{ width: `${100 / cols}%` as const, padding: 4 }}>
            {renderItem(item, i)}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { paddingHorizontal: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 8 },
});
