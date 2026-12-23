/**
 * Country and community pickers above discovery. A community the member
 * belongs to but does not date in can be switched on here; one they have not
 * joined opens its page first.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { OptionSheet, type OptionSheetOption } from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { DiscoveryFilterState } from "../hooks/use-discovery-filter";
import { matchmakingError } from "../services/matchmaking-errors";
import type {
  DiscoveryCommunity,
  DiscoveryCommunityState,
  DiscoveryCountry,
} from "../types/matchmaking-types";

const ALL = "__all__";

const STATE_ORDER: DiscoveryCommunityState[] = ["DATING", "JOINED", "NOT_JOINED"];
const STATE_HINT: Record<DiscoveryCommunityState, string> = {
  DATING: "You date here",
  JOINED: "Turn on dating here",
  NOT_JOINED: "Join to date here",
};
const STATE_ICON: Record<DiscoveryCommunityState, OptionSheetOption["icon"]> = {
  DATING: "heart-outline",
  JOINED: "add-circle-outline",
  NOT_JOINED: "log-in-outline",
};

const countryName = (country: DiscoveryCountry) =>
  [country.flagEmoji, country.name].filter(Boolean).join(" ");

function PickerCard({
  label,
  value,
  icon,
  onPress,
}: {
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. Change ${label.toLowerCase()}`}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.borderDefault },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={18} color={theme.brand} />
      <View style={styles.text}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {label}
        </ThemedText>
        <ThemedText style={TextStyles.labelSmall} numberOfLines={1}>
          {value}
        </ThemedText>
      </View>
      <Ionicons name="chevron-down" size={15} color={theme.textSecondary} />
    </Pressable>
  );
}

export function DiscoveryPickers({ filter }: { filter: DiscoveryFilterState }) {
  const theme = useTheme();
  const [open, setOpen] = useState<"country" | "community" | null>(null);
  const [joining, setJoining] = useState<DiscoveryCommunity | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { options, countryId, communityId } = filter;

  const countries = useMemo<OptionSheetOption[]>(
    () => [
      {
        id: ALL,
        label: "All countries",
        sublabel: "Everyone in your dating communities",
        icon: "globe-outline",
      },
      ...(options?.countries ?? []).map((c) => ({
        id: c.id,
        label: countryName(c),
        sublabel: c.home ? "Where you live" : undefined,
      })),
    ],
    [options],
  );

  const communities = useMemo<OptionSheetOption[]>(() => {
    const based = new Map(options?.countries.map((c) => [c.id, c.name]));
    return [
      {
        id: ALL,
        label: "All my dating communities",
        sublabel: "Everyone you can meet today",
        icon: "people-outline",
      },
      ...(options?.communities ?? [])
        .filter((c) => !countryId || c.countryId === countryId)
        .sort(
          (a, b) =>
            STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
            a.name.localeCompare(b.name),
        )
        .map((c) => ({
          id: c.id,
          label: c.name,
          sublabel: [STATE_HINT[c.state], based.get(c.countryId)]
            .filter(Boolean)
            .join(" · "),
          icon: STATE_ICON[c.state],
        })),
    ];
  }, [countryId, options]);

  if (!options) return null;

  const country = options.countries.find((c) => c.id === countryId);
  const community = options.communities.find((c) => c.id === communityId);

  const pickCommunity = (id: string | null) => {
    if (!id || id === ALL) return filter.selectCommunity(null);
    const picked = options.communities.find((c) => c.id === id);
    if (!picked) return;
    if (picked.state === "DATING") return filter.selectCommunity(id);
    if (picked.state === "NOT_JOINED")
      return router.push(`/(app)/community/${id}` as never);
    setError(null);
    setJoining(picked);
  };

  const startDating = async () => {
    if (!joining || saving) return;
    setSaving(true);
    setError(null);
    try {
      await filter.startDatingIn(joining.id);
      setJoining(null);
    } catch (cause) {
      setError(matchmakingError(cause, "Dating could not be turned on there."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.bar}>
      <PickerCard
        label="Country"
        value={country ? countryName(country) : "All countries"}
        icon="earth-outline"
        onPress={() => setOpen("country")}
      />
      <PickerCard
        label="Community"
        value={community?.name ?? "All mine"}
        icon="people-outline"
        onPress={() => setOpen("community")}
      />
      <OptionSheet
        visible={open === "country"}
        title="Show people living in"
        options={countries}
        value={countryId ?? ALL}
        onSelect={(id) => filter.selectCountry(!id || id === ALL ? null : id)}
        onClose={() => setOpen(null)}
      />
      <OptionSheet
        visible={open === "community"}
        title="Show people from"
        options={communities}
        value={communityId ?? ALL}
        onSelect={pickCommunity}
        onClose={() => setOpen(null)}
      />
      <Sheet
        visible={joining !== null}
        title="Date in this community?"
        onClose={() => {
          if (!saving) setJoining(null);
        }}
        footer={
          <PrimaryButton
            label="Turn on dating here"
            loading={saving}
            onPress={() => void startDating()}
          />
        }
      >
        <ThemedText style={TextStyles.body}>
          You’ll see people from {joining?.name}, and they’ll see your dating
          profile too. Your photos and name stay as private as you set them.
        </ThemedText>
        {error ? (
          <ThemedText
            style={[TextStyles.caption, { color: theme.danger }]}
            accessibilityRole="alert"
          >
            {error}
          </ThemedText>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  card: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  pressed: { opacity: 0.8 },
  text: { flex: 1 },
});
