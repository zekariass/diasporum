/**
 * "Filters" bottom sheet: settings rows (category, location), a discrete
 * distance slider, a status segmented control, minimum-rating chips, an
 * "Only show" checklist (verified, my community, sponsored) and a fixed
 * "Show N businesses" button whose count previews the draft live.
 * Nothing is applied until the button; Reset restores the defaults.
 * Mount it only while open so the draft starts from the applied filters.
 */
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Sheet } from "@/shared/components/sheet";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { BusinessCategory } from "../types/directory-types";
import {
  EMPTY_DISCOVERY,
  RADIUS_OPTIONS_KM,
  RATING_OPTIONS,
  radiusLabel,
  type DiscoveryFilterState,
} from "../utils/directory-discovery";
import { categoryIcon } from "../utils/directory-category-icons";
import { LocationSheet } from "./location-sheet";
import { DirectoryButton } from "./directory-ui";
import { StaticColors } from '@/constants/theme';

type Picker = "category" | "location" | null;

export function DiscoveryFiltersSheet({
  applied,
  categories,
  hasCommunity,
  preview,
  onApply,
  onClose,
}: {
  applied: DiscoveryFilterState;
  categories: BusinessCategory[];
  hasCommunity: boolean;
  /** Debounced by the sheet; resolves the "N businesses" preview count. */
  preview: (state: DiscoveryFilterState) => Promise<number>;
  onApply: (state: DiscoveryFilterState) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState<DiscoveryFilterState>(applied);
  const [picker, setPicker] = useState<Picker>(null);
  const [count, setCount] = useState<number | null>(null);
  const sequenceRef = useRef(0);

  const patch = (value: Partial<DiscoveryFilterState>) =>
    setDraft((previous) => ({ ...previous, ...value }));

  // Live "Show N" preview — debounced so slider/draft churn stays cheap.
  useEffect(() => {
    const sequence = ++sequenceRef.current;
    const timer = setTimeout(() => {
      preview(draft)
        .then((total) => {
          if (sequence === sequenceRef.current) setCount(total);
        })
        .catch(() => {
          if (sequence === sequenceRef.current) setCount(null);
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [draft, preview]);

  const categoryName =
    categories.find((category) => category.id === draft.categoryId)?.name ??
    "All categories";
  const locationLabel = draft.city
    ? draft.city
    : draft.origin
      ? "Near you"
      : "Anywhere";
  const distanceIndex = RADIUS_OPTIONS_KM.indexOf(
    (draft.radiusKm ?? -1) as (typeof RADIUS_OPTIONS_KM)[number],
  );
  const selectedStop = draft.radiusKm === null ? RADIUS_OPTIONS_KM.length : distanceIndex;

  const chooseDistance = (index: number) => {
    if (index === RADIUS_OPTIONS_KM.length) {
      patch({ radiusKm: null });
      return;
    }
    patch({ radiusKm: RADIUS_OPTIONS_KM[index] });
  };

  const onlyShowRows: {
    key: string;
    icon: React.ComponentProps<typeof Ionicons>["name"];
    iconColor: string;
    label: string;
    active: boolean;
    onPress: () => void;
  }[] = [
    {
      key: "verified",
      icon: "checkmark-circle",
      iconColor: theme.info,
      label: "Verified businesses",
      active: draft.verifiedOnly,
      onPress: () => patch({ verifiedOnly: !draft.verifiedOnly }),
    },
    {
      key: "community",
      icon: "people-outline",
      iconColor: theme.textSecondary,
      label: "In my community",
      active: draft.communityOnly,
      onPress: () => patch({ communityOnly: !draft.communityOnly }),
    },
    {
      key: "sponsored",
      icon: "ribbon-outline",
      iconColor: theme.warning,
      label: "Sponsored",
      active: draft.sponsoredOnly,
      onPress: () => patch({ sponsoredOnly: !draft.sponsoredOnly }),
    },
  ];

  return (
    <>
      <Sheet
        visible
        title="Filters"
        onClose={onClose}
        closeSide="left"
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset filters"
            onPress={() => setDraft({ ...EMPTY_DISCOVERY })}
            style={styles.reset}
          >
            <ThemedText style={[styles.resetText, { color: theme.primary }]}>
              Reset
            </ThemedText>
          </Pressable>
        }
        footer={
          <DirectoryButton
            label={
              count === null
                ? "Show businesses"
                : `Show ${count} ${count === 1 ? "business" : "businesses"}`
            }
            onPress={() => onApply(draft)}
          />
        }
      >
        <FilterRow
          icon="pricetag-outline"
          label="Category"
          value={categoryName}
          onPress={() => setPicker("category")}
        />
        <FilterRow
          icon="location-outline"
          label="Location"
          value={locationLabel}
          onPress={() => setPicker("location")}
        />
        <SectionHeader label="Distance" />
        <DistanceSlider
          selected={selectedStop}
          originReady={Boolean(draft.origin)}
          onSelect={chooseDistance}
          onNeedOrigin={() => setPicker("location")}
        />

        <SectionHeader label="Status" />
        <View style={styles.segmented}>
          {(
            [
              { value: null, label: "All", dot: null },
              { value: true, label: "Open now", dot: theme.success },
              { value: false, label: "Closed", dot: theme.error },
            ] as const
          ).map((option) => (
            <Pressable
              key={option.label}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              accessibilityState={{ selected: draft.openNow === option.value }}
              onPress={() => patch({ openNow: option.value })}
              style={[
                styles.segment,
                {
                  borderColor:
                    draft.openNow === option.value ? theme.primary : theme.border,
                  backgroundColor:
                    draft.openNow === option.value
                      ? theme.primarySurface
                      : theme.background,
                },
              ]}
            >
              {option.dot ? (
                <View style={[styles.dot, { backgroundColor: option.dot }]} />
              ) : null}
              <ThemedText
                style={[
                  styles.segmentText,
                  draft.openNow === option.value && { color: theme.primary },
                ]}
              >
                {option.label}
              </ThemedText>
            </Pressable>
          ))}
        </View>

        <SectionHeader label="Minimum rating" />
        <View style={styles.ratingRow}>
          {RATING_OPTIONS.map((rating) => (
            <Pressable
              key={rating ?? "any"}
              accessibilityRole="button"
              accessibilityLabel={
                rating === null ? "Any rating" : `${rating.toFixed(1)} stars and up`
              }
              accessibilityState={{ selected: draft.minRating === rating }}
              onPress={() => patch({ minRating: rating })}
              style={[
                styles.ratingChip,
                {
                  borderColor:
                    draft.minRating === rating ? theme.primary : theme.border,
                  backgroundColor:
                    draft.minRating === rating
                      ? theme.primarySurface
                      : theme.background,
                },
              ]}
            >
              {rating !== null ? (
                <Ionicons name="star" size={13} color={theme.warning} />
              ) : null}
              <ThemedText
                style={[
                  styles.ratingText,
                  draft.minRating === rating && { color: theme.primary },
                ]}
              >
                {rating === null ? "Any" : `${rating.toFixed(1)}+`}
              </ThemedText>
            </Pressable>
          ))}
        </View>

        <SectionHeader label="Only show" />
        {onlyShowRows.map((row) =>
          row.key === "community" && !hasCommunity ? null : (
            <CheckRow
              key={row.key}
              icon={row.icon}
              iconColor={row.iconColor}
              label={row.label}
              checked={row.active}
              onPress={row.onPress}
            />
          ),
        )}
      </Sheet>

      {picker === "category" ? (
        <CategoryPickerSheet
          categories={categories}
          selectedId={draft.categoryId}
          onSelect={(categoryId) => {
            patch({ categoryId });
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      ) : null}
      {picker === "location" ? (
        <LocationSheet
          city={draft.city}
          origin={draft.origin}
          onApply={({ city, origin }) => {
            patch({ city, origin, radiusKm: origin ? draft.radiusKm : null });
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      ) : null}
    </>
  );
}

/** Icon + label + current value + chevron, styled like a settings row. */
function FilterRow({
  icon,
  label,
  value,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderColor: theme.border },
        pressed && styles.rowPressed,
      ]}
    >
      <Ionicons name={icon} size={19} color={theme.textSecondary} />
      <ThemedText style={styles.rowLabel}>{label}</ThemedText>
      <ThemedText
        style={styles.rowValue}
        themeColor="textSecondary"
        numberOfLines={1}
      >
        {value}
      </ThemedText>
      <Ionicons name="chevron-forward" size={16} color={theme.textMuted} />
    </Pressable>
  );
}

function SectionHeader({ label }: { label: string }) {
  return (
    <ThemedText style={styles.sectionTitle} accessibilityRole="header">
      {label}
    </ThemedText>
  );
}

/** Square-checkbox option row ("Only show"). */
function CheckRow({
  icon,
  iconColor,
  label,
  checked,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  iconColor: string;
  label: string;
  checked: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={onPress}
      style={({ pressed }) => [styles.checkRow, pressed && styles.rowPressed]}
    >
      <View
        style={[
          styles.checkbox,
          {
            borderColor: checked ? theme.primary : theme.border,
            backgroundColor: checked ? theme.primary : theme.background,
          },
        ]}
      >
        {checked ? <Ionicons name="checkmark" size={14} color={StaticColors.white} /> : null}
      </View>
      <Ionicons name={icon} size={18} color={iconColor} />
      <ThemedText style={styles.checkLabel}>{label}</ThemedText>
    </Pressable>
  );
}

/**
 * Discrete distance slider — five stops (Near me / 5 / 10 / 25 km / Any)
 * rendered as a track with the selected stop as the thumb. Each stop is a
 * tap target; stops need a search origin (the location row supplies it).
 */
function DistanceSlider({
  selected,
  originReady,
  onSelect,
  onNeedOrigin,
}: {
  selected: number;
  originReady: boolean;
  onSelect: (index: number) => void;
  onNeedOrigin: () => void;
}) {
  const theme = useTheme();
  const stops = [...RADIUS_OPTIONS_KM.map(radiusLabel), "Any"];
  const last = stops.length - 1;
  return (
    <View>
      <View style={styles.track}>
        <View
          style={[
            styles.trackFill,
            {
              backgroundColor: theme.primary,
              width: `${(selected / last) * 100}%`,
            },
          ]}
        />
        {stops.map((stop, index) => (
          <View
            key={stop}
            pointerEvents="none"
            style={[
              styles.stop,
              {
                left: `${(index / last) * 100}%`,
                backgroundColor:
                  index <= selected ? theme.primary : theme.border,
              },
            ]}
          />
        ))}
        <View
          style={[
            styles.thumb,
            {
              left: `${(selected / last) * 100}%`,
              borderColor: theme.primary,
              backgroundColor: theme.background,
            },
          ]}
        />
      </View>
      <View style={styles.stopLabels}>
        {stops.map((stop, index) => (
          <Pressable
            key={stop}
            accessibilityRole="button"
            accessibilityLabel={index === last ? "Any distance" : `Within ${stop}`}
            accessibilityState={{ selected: index === selected }}
            onPress={() =>
              index === last || originReady ? onSelect(index) : onNeedOrigin()
            }
            style={styles.stopLabelWrap}
          >
            <ThemedText
              style={[
                styles.stopLabel,
                index === selected && { color: theme.primary, fontWeight: "800" },
              ]}
              themeColor="textSecondary"
            >
              {stop}
            </ThemedText>
          </Pressable>
        ))}
      </View>
      {!originReady ? (
        <ThemedText style={styles.hint} themeColor="textSecondary">
          Set a location to limit results by distance.
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Radio-style category list in a second sheet stacked over the filter one. */
function CategoryPickerSheet({
  categories,
  selectedId,
  onSelect,
  onClose,
}: {
  categories: BusinessCategory[];
  selectedId: string | null;
  onSelect: (categoryId: string | null) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const rows: { id: string | null; name: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
    { id: null, name: "All categories", icon: "apps-outline" },
    ...categories.map((category) => ({
      id: category.id,
      name: category.name,
      icon: categoryIcon(category),
    })),
  ];
  return (
    <Sheet visible title="Category" onClose={onClose} closeSide="left">
      {rows.map((row) => (
        <Pressable
          key={row.id ?? "all"}
          accessibilityRole="button"
          accessibilityState={{ selected: selectedId === row.id }}
          onPress={() => onSelect(row.id)}
          style={({ pressed }) => [
            styles.pickRow,
            { borderColor: theme.border },
            selectedId === row.id && { borderColor: theme.primary, backgroundColor: theme.primarySurface },
            pressed && styles.rowPressed,
          ]}
        >
          <Ionicons
            name={row.icon}
            size={18}
            color={selectedId === row.id ? theme.primary : theme.textSecondary}
          />
          <ThemedText
            style={[
              styles.rowLabel,
              selectedId === row.id && { color: theme.primary },
            ]}
          >
            {row.name}
          </ThemedText>
          {selectedId === row.id ? (
            <Ionicons name="checkmark" size={18} color={theme.primary} />
          ) : null}
        </Pressable>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  reset: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  resetText: { fontSize: 15, fontWeight: "700" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
  },
  rowPressed: { opacity: 0.85 },
  rowLabel: { fontSize: 15, fontWeight: "700" },
  rowValue: { flex: 1, textAlign: "right", fontSize: 14 },
  sectionTitle: { fontSize: 16, fontWeight: "800", marginTop: Spacing.two },
  segmented: { flexDirection: "row", gap: Spacing.two },
  segment: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    minHeight: 44,
  },
  segmentText: { fontSize: 14, fontWeight: "700" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
    minHeight: 44,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  checkLabel: { fontSize: 14, fontWeight: "600" },
  ratingRow: { flexDirection: "row", gap: Spacing.two },
  ratingChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    minHeight: 44,
  },
  ratingText: { fontSize: 14, fontWeight: "700" },
  track: {
    height: 4,
    borderRadius: 2,
    marginTop: Spacing.three,
    marginBottom: Spacing.two,
  },
  trackFill: { position: "absolute", height: 4, borderRadius: 2 },
  stop: {
    position: "absolute",
    top: -3,
    width: 10,
    height: 10,
    borderRadius: 5,
    marginLeft: -5,
  },
  thumb: {
    position: "absolute",
    top: -8,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 3,
    marginLeft: -10,
  },
  stopLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  stopLabelWrap: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center" },
  stopLabel: { fontSize: 12, fontWeight: "600" },
  hint: { fontSize: 12, lineHeight: 17, marginTop: Spacing.one },
  pickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
  },
});
