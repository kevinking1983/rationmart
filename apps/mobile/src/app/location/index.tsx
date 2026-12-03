import Ionicons from "@expo/vector-icons/Ionicons";
import { addressText, addressTitle, floorLiftLine } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Linking, Pressable, StyleSheet, View } from "react-native";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { addressesApi, type Address } from "@/lib/api/addresses";
import { pinMapAvailable } from "@/components/location/PinMapOrNothing";
import { DEFAULT_MAP_START, getRoughPosition, maps, type PlaceSuggestion } from "@/lib/maps";
import { useCloseLocation } from "@/lib/nav";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

const labelIcon: Record<Address["label"], keyof typeof Ionicons.glyphMap> = {
  home: "home-outline",
  work: "briefcase-outline",
  other: "location-outline",
};


export default function LocationScreen() {
  // m-account build: "Add your family's address" (Account > Addresses) carries kind=family to the form.
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const forFamily = kind === "family";
  const kindParam = forFamily ? { kind: "family" } : {};
  const styles = useStyles();
  const { colors: c } = useTheme();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const { detectLocation, selectSavedAddress, setLocation, status, error, errorCode } = useLocation();
  const close = useCloseLocation();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"gps" | "place" | "saved" | "map" | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });

  // Search as the user types (debounced; the free geocoders allow about one request a second).
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await maps.autocomplete(q, useLocation.getState().location ?? undefined);
        if (!cancelled) {
          setSuggestions(res);
          setSearchError(null);
        }
      } catch {
        if (!cancelled) setSearchError("Could not search right now. Check your internet connection and try again.");
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  const searchMode = query.trim().length >= 3;

  const onDevice = async () => {
    setPickError(null);
    setBusy("gps");
    const ok = await detectLocation();
    setBusy(null);
    if (ok) router.push({ pathname: "/location/confirm", params: kindParam });
  };

  // Pick on the map: start from the current delivery point, else the phone's last known position,
  // else the city, and let the user drag the pin to their door.
  const onPickOnMap = async () => {
    setPickError(null);
    setBusy("map");
    try {
      const current = useLocation.getState().location;
      const rough = current ? null : await getRoughPosition();
      const start = current ? { point: current, zoom: 17 } : rough ? { point: rough, zoom: 16 } : DEFAULT_MAP_START;
      if (!current) await setLocation(await maps.reverseGeocode(start.point));
      router.push({ pathname: "/location/confirm", params: { zoom: String(start.zoom), ...kindParam } });
    } finally {
      setBusy(null);
    }
  };

  const onSuggestion = async (s: PlaceSuggestion) => {
    setPickError(null);
    setBusy("place");
    try {
      await setLocation(await maps.placeDetails(s.id));
      router.push({ pathname: "/location/confirm", params: kindParam });
    } catch {
      setPickError("Could not open that place. Try another result or search again.");
    } finally {
      setBusy(null);
    }
  };

  const onSaved = async (a: Address) => {
    setPickError(null);
    setBusy("saved");
    try {
      await selectSavedAddress(a);
      close();
    } catch {
      setPickError("Could not switch to that address. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const locating = busy === "gps" || status === "resolving";

  return (
    <Screen edges={["top", "bottom"]} padded={false} keyboard>
      <View style={styles.header}>
        <Pressable onPress={close} hitSlop={14} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Close">
          <Ionicons name="close" size={26} color={c.ink} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header">{forFamily ? "Where does your family live?" : "Set delivery location"}</Typography>
        <View style={styles.iconButton} />
      </View>

      <View style={styles.search}>
        <TextField
          accessibilityLabel="Search for your area or street"
          placeholder="Search for area, street name..."
          value={query}
          onChangeText={setQuery}
          prefix={<Ionicons name="search" size={18} color={c.muted} />}
          suffix={
            searching ? (
              <ActivityIndicator size="small" color={c.primaryInk} />
            ) : query ? (
              <Pressable onPress={() => setQuery("")} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={20} color={c.muted} />
              </Pressable>
            ) : undefined
          }
          autoCorrect={false}
          returnKeyType="search"
        />
        {query.trim().length > 0 && query.trim().length < 3 ? (
          <Typography variant="caption" tone="muted" style={styles.hint}>Type at least 3 letters to search.</Typography>
        ) : null}
      </View>

      {pickError ? <Typography variant="caption" tone="danger" style={styles.error}>{pickError}</Typography> : null}

      {searchMode ? (
        <FlatList
          data={suggestions}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listPad}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onSuggestion(item)}
              disabled={busy !== null}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              android_ripple={{ color: c.mint }}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}${item.subtitle ? `, ${item.subtitle}` : ""}`}
            >
              <Ionicons name="location-outline" size={20} color={c.muted} />
              <View style={styles.rowBody}>
                <Typography weight="medium">{item.title}</Typography>
                {item.subtitle ? <Typography variant="caption" tone="muted" numberOfLines={2}>{item.subtitle}</Typography> : null}
              </View>
              {busy === "place" ? <ActivityIndicator size="small" color={c.primaryInk} /> : null}
            </Pressable>
          )}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          ListEmptyComponent={
            searching ? undefined : (
              <Typography tone={searchError ? "danger" : "muted"} center style={styles.empty}>
                {searchError ?? "No places found. Try a nearby landmark, area or street name."}
              </Typography>
            )
          }
        />
      ) : (
        <FlatList
          data={addresses.data ?? []}
          keyExtractor={(a) => a.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listPad}
          ListHeaderComponent={
            <View>
              <Pressable
                onPress={onDevice}
                style={({ pressed }) => [styles.current, pressed && styles.pressed]}
                disabled={busy !== null}
                accessibilityRole="button"
                accessibilityLabel="Use my current location"
                accessibilityState={{ busy: locating, disabled: busy !== null }}
              >
                <View style={styles.currentIcon}>
                  {locating ? <ActivityIndicator color={c.primaryInk} /> : <Ionicons name="navigate" size={20} color={c.primaryInk} />}
                </View>
                <View style={styles.rowBody}>
                  <Typography weight="semibold" style={{ color: c.primaryInk }}>Use my current location</Typography>
                  <Typography variant="caption" tone="muted">{locating ? "Finding you… this can take a few seconds" : "Using your phone's GPS"}</Typography>
                </View>
                <Ionicons name="chevron-forward" size={18} color={c.muted} />
              </Pressable>
              {pinMapAvailable ? (
                <Pressable
                  onPress={onPickOnMap}
                  style={({ pressed }) => [styles.current, pressed && styles.pressed]}
                  disabled={busy !== null}
                  accessibilityRole="button"
                  accessibilityLabel="Pick your location on the map"
                  accessibilityState={{ busy: busy === "map", disabled: busy !== null }}
                >
                  <View style={styles.currentIcon}>
                    {busy === "map" ? <ActivityIndicator color={c.primaryInk} /> : <Ionicons name="map-outline" size={20} color={c.primaryInk} />}
                  </View>
                  <View style={styles.rowBody}>
                    <Typography weight="semibold" style={{ color: c.primaryInk }}>Pick on the map</Typography>
                    <Typography variant="caption" tone="muted">Drag the pin to your door</Typography>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={c.muted} />
                </Pressable>
              ) : null}
              {error ? (
                <View style={styles.errorBox} accessibilityLiveRegion="polite">
                  <Typography variant="caption" tone="danger" center>{error}</Typography>
                  {errorCode === "blocked" ? (
                    <Button title="Open Settings" size="sm" variant="secondary" onPress={() => void Linking.openSettings()} />
                  ) : errorCode === "denied" || errorCode === "off" || errorCode === "timeout" ? (
                    <Button title="Try again" size="sm" variant="secondary" onPress={onDevice} />
                  ) : null}
                </View>
              ) : null}
              {addresses.data?.length ? <Typography variant="label" tone="muted" style={styles.section}>SAVED ADDRESSES</Typography> : null}
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.savedRow}>
              <Pressable
                onPress={() => onSaved(item)}
                disabled={busy !== null}
                style={({ pressed }) => [styles.row, styles.savedMain, pressed && styles.pressed]}
                android_ripple={{ color: c.mint }}
                accessibilityRole="button"
                accessibilityLabel={`Deliver to ${addressTitle(item)}, ${addressText(item)}`}
              >
                <Ionicons name={item.kind === "family" ? "heart-outline" : item.kind === "someone_else" ? "person-outline" : labelIcon[item.label]} size={20} color={c.muted} />
                <View style={styles.rowBody}>
                  <Typography weight="medium">{addressTitle(item)}</Typography>
                  <Typography variant="caption" tone="muted" numberOfLines={2}>{addressText(item)}</Typography>
                  {/* heavy build: "3rd floor, no lift" (an address saved before shows none). */}
                  {floorLiftLine(item) ? <Typography variant="caption" tone="muted">{floorLiftLine(item)}</Typography> : null}
                </View>
              </Pressable>
              <Pressable
                onPress={() => router.push({ pathname: "/location/form", params: { id: item.id } })}
                hitSlop={8}
                style={styles.edit}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${addressTitle(item)} address`}
              >
                <Ionicons name="create-outline" size={20} color={c.primaryInk} />
              </Pressable>
            </View>
          )}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          ListEmptyComponent={
            addresses.isLoading ? (
              <ActivityIndicator color={c.primaryInk} style={styles.empty} />
            ) : addresses.isError ? (
              <View style={styles.emptyBox}>
                <Typography tone="danger" center>Could not load your saved addresses.</Typography>
                <Button title="Try again" size="sm" variant="secondary" onPress={() => void addresses.refetch()} />
              </View>
            ) : (
              <Typography tone="muted" center style={styles.empty}>
                {userId
                  ? "No saved addresses yet. Use your current location or search above."
                  : "Use your current location, pick on the map or search above. Nothing is saved until you log in; your saved addresses show here after."}
              </Typography>
            )
          }
        />
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    search: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
    hint: { marginTop: spacing.xs },
    listPad: { paddingBottom: spacing.xxl },
    current: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      marginHorizontal: spacing.lg,
      marginBottom: spacing.sm,
      padding: spacing.md,
      minHeight: 64,
      backgroundColor: c.card,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.line,
    },
    currentIcon: { width: 36, height: 36, borderRadius: radius.pill, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    section: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm, letterSpacing: 0.6 },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 56 },
    savedRow: { flexDirection: "row", alignItems: "center" },
    savedMain: { flex: 1, paddingRight: spacing.sm },
    edit: { width: 48, height: 48, alignItems: "center", justifyContent: "center", marginRight: spacing.sm },
    pressed: { opacity: 0.7 },
    rowBody: { flex: 1, gap: 2 },
    sep: { height: 1, backgroundColor: c.lineSoft, marginLeft: spacing.lg + 20 + spacing.md },
    error: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
    errorBox: { marginHorizontal: spacing.lg, marginBottom: spacing.sm, padding: spacing.md, gap: spacing.sm, borderRadius: radius.md, backgroundColor: c.dangerTint },
    empty: { marginTop: spacing.xxl, paddingHorizontal: spacing.lg },
    emptyBox: { marginTop: spacing.xxl, alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg },
  }),
);
