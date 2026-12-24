/**
 * Who discovery shows, folded into the header subtitle: "All countries · All
 * communities ⌄". Tapping it opens one sheet with the country and community
 * pickers. A community the member belongs to but does not date in can be
 * switched on here; one they have not joined opens its page first.
 *
 * Everything happens inside a single sheet (pages, not stacked modals), so
 * picking never has to open a second sheet while the first is closing.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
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

type IconName = keyof typeof Ionicons.glyphMap;

interface ScopeOption {
  id: string | null;
  label: string;
  sublabel?: string;
  icon?: IconName;
}

const STATE_ORDER: DiscoveryCommunityState[] = ["DATING", "JOINED", "NOT_JOINED"];
const STATE_HINT: Record<DiscoveryCommunityState, string> = {
  DATING: "You date here",
  JOINED: "Turn on dating here",
  NOT_JOINED: "Join to date here",
};
const STATE_ICON: Record<DiscoveryCommunityState, IconName> = {
  DATING: "heart-outline",
  JOINED: "add-circle-outline",
  NOT_JOINED: "log-in-outline",
};

type Page = "menu" | "country" | "community" | "join";
const TITLES: Record<Page, string> = {
  menu: "Who you see",
  country: "Show people living in",
  community: "Show people from",
  join: "Date in this community?",
};

const countryName = (country: DiscoveryCountry) =>
  [country.flagEmoji, country.name].filter(Boolean).join(" ");

/** The current scope as text, e.g. "🇬🇧 United Kingdom · All communities". */
export function scopeSummary(filter: DiscoveryFilterState): {
  country: string;
  community: string;
} | null {
  const { options } = filter;
  if (!options) return null;
  const country = options.countries.find((c) => c.id === filter.countryId);
  const community = options.communities.find((c) => c.id === filter.communityId);
  return {
    country: country ? countryName(country) : "All countries",
    community: community?.name ?? "All communities",
  };
}

/** A row of the sheet: a choice (radio) or a way into a picker. */
function Row({
  label,
  value,
  sublabel,
  icon,
  selected,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  value?: string;
  sublabel?: string;
  icon?: IconName;
  /** Set for choices; leave out for rows that open a picker. */
  selected?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const choice = selected !== undefined;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={choice ? "radio" : "button"}
      accessibilityState={choice ? { checked: selected } : undefined}
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.borderSubtle },
        pressed && styles.pressed,
      ]}
    >
      {icon ? (
        <View style={[styles.rowIcon, { backgroundColor: theme.brandSubtle }]}>
          <Ionicons name={icon} size={18} color={theme.textBrand} />
        </View>
      ) : null}
      <View style={styles.rowCopy}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>
          {label}
        </ThemedText>
        {value || sublabel ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
            {value ?? sublabel}
          </ThemedText>
        ) : null}
      </View>
      {choice ? (
        <Ionicons
          name={selected ? "radio-button-on" : "radio-button-off"}
          size={20}
          color={selected ? theme.brand : theme.textMuted}
        />
      ) : (
        <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
      )}
    </Pressable>
  );
}

export function DiscoveryPickers({ filter }: { filter: DiscoveryFilterState }) {
  const theme = useTheme();
  const [page, setPage] = useState<Page | null>(null);
  const [joining, setJoining] = useState<DiscoveryCommunity | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { options, countryId, communityId } = filter;

  const countries = useMemo<ScopeOption[]>(
    () => [
      {
        id: null,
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

  const communities = useMemo<ScopeOption[]>(() => {
    const based = new Map(options?.countries.map((c) => [c.id, c.name]));
    return [
      {
        id: null,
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

  const summary = scopeSummary(filter);
  if (!options || !summary) return null;

  const close = () => {
    if (saving) return;
    setPage(null);
    setJoining(null);
    setError(null);
  };

  const pickCommunity = (id: string | null) => {
    if (!id) {
      filter.selectCommunity(null);
      return close();
    }
    const picked = options.communities.find((c) => c.id === id);
    if (!picked) return;
    if (picked.state === "DATING") {
      filter.selectCommunity(id);
      return close();
    }
    if (picked.state === "NOT_JOINED") {
      close();
      return router.push(`/(app)/community/${id}` as never);
    }
    setError(null);
    setJoining(picked);
    setPage("join");
  };

  const startDating = async () => {
    if (!joining || saving) return;
    setSaving(true);
    setError(null);
    try {
      await filter.startDatingIn(joining.id);
      setSaving(false);
      setJoining(null);
      setPage(null);
    } catch (cause) {
      setError(matchmakingError(cause, "Dating could not be turned on there."));
      setSaving(false);
    }
  };

  const back = (
    <Pressable
      onPress={() => {
        setError(null);
        setPage("menu");
      }}
      accessibilityRole="button"
      accessibilityLabel="Back to who you see"
      hitSlop={8}
      style={({ pressed }) => [styles.back, pressed && styles.pressed]}
    >
      <Ionicons name="chevron-back" size={16} color={theme.textBrand} />
      <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>
        Who you see
      </ThemedText>
    </Pressable>
  );

  return (
    <>
      <Pressable
        onPress={() => setPage("menu")}
        accessibilityRole="button"
        accessibilityLabel={`Showing ${summary.country}, ${summary.community}. Change who you see`}
        hitSlop={{ top: 6, bottom: 6 }}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}
      >
        <ThemedText
          style={[TextStyles.caption, styles.triggerText]}
          themeColor="textSecondary"
          numberOfLines={1}
        >
          {summary.country} · {summary.community}
        </ThemedText>
        <Ionicons name="chevron-down" size={13} color={theme.textSecondary} />
      </Pressable>

      <Sheet
        visible={page !== null}
        title={TITLES[page ?? "menu"]}
        onClose={close}
        footer={
          page === "join" ? (
            <PrimaryButton
              label="Turn on dating here"
              loading={saving}
              onPress={() => void startDating()}
            />
          ) : undefined
        }
      >
        {page === "menu" ? (
          <View>
            <Row
              label="Country"
              value={summary.country}
              icon="earth-outline"
              accessibilityLabel={`Country: ${summary.country}. Change country`}
              onPress={() => setPage("country")}
            />
            <Row
              label="Community"
              value={summary.community}
              icon="people-outline"
              accessibilityLabel={`Community: ${summary.community}. Change community`}
              onPress={() => setPage("community")}
            />
          </View>
        ) : page === "country" ? (
          <View>
            {back}
            {countries.map((option) => (
              <Row
                key={option.id ?? "all"}
                label={option.label}
                sublabel={option.sublabel}
                icon={option.icon}
                selected={(countryId ?? null) === option.id}
                onPress={() => {
                  filter.selectCountry(option.id);
                  close();
                }}
              />
            ))}
          </View>
        ) : page === "community" ? (
          <View>
            {back}
            {communities.map((option) => (
              <Row
                key={option.id ?? "all"}
                label={option.label}
                sublabel={option.sublabel}
                icon={option.icon}
                selected={(communityId ?? null) === option.id}
                onPress={() => pickCommunity(option.id)}
              />
            ))}
          </View>
        ) : page === "join" ? (
          <View style={styles.join}>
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
          </View>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  triggerText: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    alignSelf: "flex-start",
    paddingVertical: Spacing.two,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    minHeight: 56,
    paddingVertical: Spacing.two + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  rowCopy: { flex: 1, gap: 1 },
  join: { gap: Spacing.two },
});
