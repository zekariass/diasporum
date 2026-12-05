/**
 * Dating preferences (Figma "Dating — Privacy & preferences"): visibility,
 * the communities you appear in, privacy switches and filters. Every change
 * saves straight away; the backend enforces all of it.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import Slider from "@react-native-community/slider";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { createProfileApi } from "@/features/profile/services/profile-api";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { OptionSheet } from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { profileRequestFrom } from "../components/profile-form";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { isMissingResource, matchmakingError } from "../services/matchmaking-errors";
import {
  CHILDREN_PREFERENCES,
  WANTS_CHILDREN_PREFERENCES,
} from "../types/matchmaking-options";
import type {
  MatchmakingPreferences,
  MatchmakingPreferencesRequest,
  MatchmakingProfile,
  MatchmakingReferenceData,
} from "../types/matchmaking-types";
import {
  effectiveSelection,
  joinedCommunities,
  preferencesRequest,
} from "../utils/dating-communities";

const MIN_AGE = 18;
const MAX_AGE = 110;
const MAX_DISTANCE = 500;

const DEFAULT_FILTERS: Partial<MatchmakingPreferencesRequest> = {
  minAge: MIN_AGE,
  maxAge: MAX_AGE,
  maxDistanceKm: null,
  hasChildrenPreference: "ANY",
  wantsChildrenPreference: "ANY",
  religionIds: [],
  languageIds: [],
  communityIds: [],
};

type Picker = "age" | "distance" | "children" | "wants" | "religion" | "language" | null;

const labelOf = (options: readonly { value: string; label: string }[], value: string) =>
  options.find((o) => o.value === value)?.label ?? "Any";

const countLabel = (ids: string[]) => (ids.length === 0 ? "Any" : `${ids.length} selected`);

export default function DatingPreferencesScreen({ onBack }: { onBack?: () => void }) {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { apiClient, session } = useSession();
  const profileApi = useMemo(() => createProfileApi(apiClient), [apiClient]);
  const communities = useMemo(() => joinedCommunities(session), [session]);

  const [preferences, setPreferences] = useState<MatchmakingPreferences | null>(null);
  const [profile, setProfile] = useState<MatchmakingProfile | null>(null);
  const [references, setReferences] = useState<MatchmakingReferenceData | null>(null);
  const [visible, setVisible] = useState(false);
  const [hasLocation, setHasLocation] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [draft, setDraft] = useState({ minAge: MIN_AGE, maxAge: MAX_AGE, distance: null as number | null });
  const [locating, setLocating] = useState(false);
  // Saves run one after another so a quick second change is never overtaken.
  const latest = useRef<MatchmakingPreferences | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const missing = <T,>(request: Promise<T>) =>
        request.catch((cause) => (isMissingResource(cause) ? null : Promise.reject(cause)));
      const [prefs, own, refs, privacy] = await Promise.all([
        missing(api.preferences()),
        missing(api.profile()),
        api.referenceData(),
        api.privacy(),
      ]);
      latest.current = prefs;
      setPreferences(prefs);
      setProfile(own);
      setReferences(refs);
      setVisible(!!privacy.allowMatchmakingDiscovery);
      // Best effort: only the distance sheet needs it.
      profileApi.compatibility()
        .then((r) => setHasLocation(r.hasDiscoveryLocation))
        .catch(() => {});
    } catch (cause) {
      setLoadError(matchmakingError(cause, "Could not load preferences."));
    } finally {
      setLoading(false);
    }
  }, [api, profileApi]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const savePreferences = (changes: Partial<MatchmakingPreferencesRequest>) => {
    const before = latest.current;
    if (!before) return;
    const request = preferencesRequest(before, communities, changes);
    const next = { ...before, ...request };
    latest.current = next;
    setPreferences(next);
    setError(null);
    queue.current = queue.current.then(() =>
      api.savePreferences(request).catch((cause) => {
        latest.current = before;
        setPreferences(before);
        setError(matchmakingError(cause, "Could not save preferences."));
      }),
    );
  };

  const savePrivacy = async (changes: { hideNameUntilMatch?: boolean; blurPhotosUntilMatch?: boolean }) => {
    if (!profile || !references) return;
    const before = profile;
    setProfile({ ...profile, ...changes });
    setError(null);
    try {
      await api.saveProfile({ ...profileRequestFrom(before, references), ...changes });
    } catch (cause) {
      setProfile(before);
      setError(matchmakingError(cause, "Could not change that privacy setting."));
    }
  };

  const setVisibility = async (next: boolean) => {
    setVisible(next);
    setError(null);
    try {
      await api.setDiscoveryOptIn(next);
    } catch (cause) {
      setVisible(!next);
      setError(matchmakingError(cause, "Could not change your visibility."));
    }
  };

  const selected = effectiveSelection(preferences?.communityIds, communities, session?.activeCommunityId);
  const toggleCommunity = (id: string) => {
    const next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
    if (next.length === 0) {
      setError("Keep at least one community, or turn off “Visible in dating”.");
      return;
    }
    savePreferences({ communityIds: next });
  };

  const openPicker = (which: Exclude<Picker, null>) => {
    if (!preferences) return;
    setDraft({ minAge: preferences.minAge, maxAge: preferences.maxAge, distance: preferences.maxDistanceKm });
    setPicker(which);
  };

  const allowLocation = async () => {
    setLocating(true);
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Location permission was declined. You can use Dating without a distance filter.");
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await profileApi.saveDiscoveryLocation(position.coords.latitude, position.coords.longitude);
      setHasLocation(true);
    } catch (cause) {
      setError(matchmakingError(cause, cause instanceof Error ? cause.message : "Location could not be updated."));
    } finally {
      setLocating(false);
    }
  };

  const goBack = () => (onBack ? onBack() : safeBackOrHome());
  const seeing = profile?.genderKey === "MALE"
    ? "You discover women, and women discover you."
    : profile?.genderKey === "FEMALE"
      ? "You discover men, and men discover you."
      : "Set your gender on your profile to start discovering.";
  const switchColors = { trackColor: { false: theme.borderDefault, true: theme.brand }, thumbColor: theme.staticWhite };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <View style={styles.bar}>
          <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.barIcon}>
            <Ionicons name="chevron-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={[TextStyles.headline, styles.barTitle]} accessibilityRole="header">
            Dating preferences
          </ThemedText>
          <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="More options" style={styles.barIcon}>
            <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
          </Pressable>
        </View>

        {loading ? (
          <ActivityIndicator style={styles.loader} color={theme.brand} />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={() => void load()} />
        ) : !preferences ? (
          <View style={styles.empty}>
            <ThemedText style={[TextStyles.body, styles.centred]}>Finish setting up Dating to choose preferences.</ThemedText>
            <PrimaryButton label="Set up Dating" onPress={() => router.replace("/(app)/matchmaking" as never)} />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {error ? (
              <ThemedText accessibilityRole="alert" style={[TextStyles.caption, styles.pad, { color: theme.danger }]}>
                {error}
              </ThemedText>
            ) : null}

            <Row icon="eye-outline" title="Visible in dating"
              subtitle="Explicit opt-in. Turn off any time to stop appearing to new people."
              trailing={<Switch {...switchColors} value={visible} onValueChange={(v) => void setVisibility(v)} accessibilityLabel="Visible in dating" />} />

            <View style={styles.section}>
              <ThemedText style={TextStyles.overline} themeColor="textSecondary">COMMUNITIES YOU APPEAR IN</ThemedText>
              {communities.length === 0 ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">Join a community to start dating.</ThemedText>
              ) : (
                <View style={[styles.list, { borderColor: theme.borderDefault }]}>
                  {communities.map((c, index) => {
                    const on = selected.includes(c.id);
                    return (
                      <Pressable key={c.id} onPress={() => toggleCommunity(c.id)}
                        accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={c.name}
                        style={[styles.community, index > 0 && { borderTopWidth: 1, borderTopColor: theme.borderSubtle }]}>
                        <Avatar name={c.name} size={32} shape="rounded" />
                        <View style={styles.flex}>
                          <ThemedText style={TextStyles.name} numberOfLines={1}>{c.name}</ThemedText>
                          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                            {c.isDefault ? "Default community" : "Joined"}
                          </ThemedText>
                        </View>
                        <View style={[styles.check, on
                          ? { backgroundColor: theme.brand, borderColor: theme.brand }
                          : { borderColor: theme.borderStrong }]}>
                          {on ? <Ionicons name="checkmark" size={16} color={theme.textOnBrand} /> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                You only see — and are only seen by — members of communities you both chose. {seeing}
              </ThemedText>
            </View>

            <ThemedText style={[TextStyles.overline, styles.heading]} themeColor="textSecondary">PRIVACY</ThemedText>
            <Row icon="person-outline" title="Hide name until match"
              subtitle={profile?.anonymousAlias ? `Shown as “${profile.anonymousAlias}”` : undefined}
              trailing={<Switch {...switchColors} value={!!profile?.hideNameUntilMatch} disabled={!profile}
                onValueChange={(v) => void savePrivacy({ hideNameUntilMatch: v })} accessibilityLabel="Hide name until match" />} />
            <Row icon="eye-off-outline" title="Blur photos until match"
              trailing={<Switch {...switchColors} value={!!profile?.blurPhotosUntilMatch} disabled={!profile}
                onValueChange={(v) => void savePrivacy({ blurPhotosUntilMatch: v })} accessibilityLabel="Blur photos until match" />} />
            <Row icon="location-outline" title="Maximum distance"
              value={preferences.maxDistanceKm === null ? "Any" : `${preferences.maxDistanceKm} km`}
              onPress={() => openPicker("distance")} />
            <Row icon="options-outline" title="Age range" value={`${preferences.minAge}–${preferences.maxAge}`}
              onPress={() => openPicker("age")} />

            <ThemedText style={[TextStyles.overline, styles.heading]} themeColor="textSecondary">MORE FILTERS</ThemedText>
            <Row icon="people-outline" title="Already has children"
              value={labelOf(CHILDREN_PREFERENCES, preferences.hasChildrenPreference)} onPress={() => openPicker("children")} />
            <Row icon="heart-outline" title="Wants children"
              value={labelOf(WANTS_CHILDREN_PREFERENCES, preferences.wantsChildrenPreference)} onPress={() => openPicker("wants")} />
            <Row icon="book-outline" title="Religion" value={countLabel(preferences.religionIds)} onPress={() => openPicker("religion")} />
            <Row icon="language-outline" title="Languages" value={countLabel(preferences.languageIds)} onPress={() => openPicker("language")} />
          </ScrollView>
        )}
      </SafeAreaView>

      <Sheet visible={picker === "age"} title="Age range" onClose={() => setPicker(null)}
        footer={<PrimaryButton label="Save age range" onPress={() => { savePreferences({ minAge: draft.minAge, maxAge: draft.maxAge }); setPicker(null); }} />}>
        <ThemedText style={[TextStyles.title, styles.centred]}>{draft.minAge}–{draft.maxAge}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">Minimum age</ThemedText>
        <Slider value={draft.minAge} minimumValue={MIN_AGE} maximumValue={Math.max(MIN_AGE, draft.maxAge - 1)} step={1}
          onValueChange={(v) => setDraft((d) => ({ ...d, minAge: v }))} minimumTrackTintColor={theme.brand}
          maximumTrackTintColor={theme.borderDefault} thumbTintColor={theme.brand} accessibilityLabel="Minimum age" />
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">Maximum age</ThemedText>
        <Slider value={draft.maxAge} minimumValue={Math.min(MAX_AGE, draft.minAge + 1)} maximumValue={MAX_AGE} step={1}
          onValueChange={(v) => setDraft((d) => ({ ...d, maxAge: v }))} minimumTrackTintColor={theme.brand}
          maximumTrackTintColor={theme.borderDefault} thumbTintColor={theme.brand} accessibilityLabel="Maximum age" />
      </Sheet>

      <Sheet visible={picker === "distance"} title="Maximum distance" onClose={() => setPicker(null)}
        footer={<PrimaryButton label="Save distance" onPress={() => { savePreferences({ maxDistanceKm: draft.distance }); setPicker(null); }} />}>
        <View style={styles.sheetRow}>
          <ThemedText style={[TextStyles.name, styles.flex]}>Limit maximum distance</ThemedText>
          <Switch {...switchColors} value={draft.distance !== null} accessibilityLabel="Limit maximum distance"
            onValueChange={(on) => setDraft((d) => ({ ...d, distance: on ? 50 : null }))} />
        </View>
        {draft.distance !== null ? (
          <>
            <ThemedText style={[TextStyles.title, styles.centred]}>{draft.distance} km</ThemedText>
            <Slider value={Math.min(draft.distance, MAX_DISTANCE)} minimumValue={1} maximumValue={MAX_DISTANCE} step={5}
              onValueChange={(v) => setDraft((d) => ({ ...d, distance: v }))} minimumTrackTintColor={theme.brand}
              maximumTrackTintColor={theme.borderDefault} thumbTintColor={theme.brand} accessibilityLabel="Maximum distance" />
            <PrimaryButton variant="secondary" loading={locating}
              label={hasLocation ? "Update approximate location" : "Allow approximate location"}
              onPress={() => void allowLocation()} />
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              Distance matching needs your approximate location.
            </ThemedText>
          </>
        ) : null}
      </Sheet>

      <ActionSheet visible={picker === "children"} onClose={() => setPicker(null)} title="Already has children"
        groups={[CHILDREN_PREFERENCES.map((o) => ({ key: o.value, label: o.label,
          onPress: () => savePreferences({ hasChildrenPreference: o.value as MatchmakingPreferences["hasChildrenPreference"] }) }))]} />
      <ActionSheet visible={picker === "wants"} onClose={() => setPicker(null)} title="Wants children"
        groups={[WANTS_CHILDREN_PREFERENCES.map((o) => ({ key: o.value, label: o.label,
          onPress: () => savePreferences({ wantsChildrenPreference: o.value as MatchmakingPreferences["wantsChildrenPreference"] }) }))]} />
      <OptionSheet visible={picker === "religion"} title="Religion" multi onClose={() => setPicker(null)}
        options={references?.religions ?? []} values={preferences?.religionIds ?? []}
        onChange={(ids) => savePreferences({ religionIds: ids })} />
      <OptionSheet visible={picker === "language"} title="Languages" multi searchable onClose={() => setPicker(null)}
        options={references?.languages ?? []} values={preferences?.languageIds ?? []}
        onChange={(ids) => savePreferences({ languageIds: ids })} />

      <ActionSheet visible={menuOpen} onClose={() => setMenuOpen(false)}
        groups={[
          [
            { key: "settings", label: "Dating settings", icon: "settings-outline",
              onPress: () => router.push("/(app)/matchmaking/settings" as never) },
            { key: "blocked", label: "Blocked members", icon: "ban-outline",
              onPress: () => router.push("/(app)/matchmaking/blocked" as never) },
          ],
          [{ key: "reset", label: "Reset to defaults", icon: "refresh-outline", destructive: true,
            confirm: { message: "This restores the default discovery preferences.", confirmLabel: "Reset", confirmA11yLabel: "Confirm reset" },
            onPress: () => savePreferences(DEFAULT_FILTERS) }],
        ]} />
    </ThemedView>
  );
}

function Row({
  icon,
  title,
  subtitle,
  value,
  trailing,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  value?: string;
  trailing?: React.ReactNode;
  onPress?: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessible={!!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={onPress ? `${title}, ${value ?? ""}` : undefined}
      style={styles.row}
    >
      <View style={[styles.rowIcon, { backgroundColor: theme.surface }]}>
        <Ionicons name={icon} size={20} color={theme.text} />
      </View>
      <View style={styles.flex}>
        <ThemedText style={TextStyles.name}>{title}</ThemedText>
        {subtitle ? <ThemedText style={TextStyles.caption} themeColor="textSecondary">{subtitle}</ThemedText> : null}
      </View>
      {value ? <ThemedText style={TextStyles.secondary} themeColor="textSecondary">{value}</ThemedText> : null}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} /> : null}
      {trailing}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", height: 52, paddingHorizontal: 4 },
  barTitle: { flex: 1, textAlign: "center" },
  barIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  loader: { marginTop: Spacing.five },
  empty: { padding: Spacing.four, gap: Spacing.three },
  centred: { textAlign: "center" },
  content: { paddingBottom: Spacing.five },
  pad: { paddingHorizontal: Spacing.three },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12 },
  rowIcon: { width: 36, height: 36, borderRadius: BorderRadius.sm, alignItems: "center", justifyContent: "center" },
  section: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, gap: Spacing.two },
  heading: { paddingHorizontal: Spacing.three, paddingTop: 20, paddingBottom: 4 },
  list: { borderWidth: 1, borderRadius: BorderRadius.md, overflow: "hidden" },
  community: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  check: { width: 22, height: 22, borderRadius: 4, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
