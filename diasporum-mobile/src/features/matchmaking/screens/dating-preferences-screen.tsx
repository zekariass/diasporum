/**
 * Dating preferences (Figma "Dating — Privacy & preferences"): visibility,
 * the communities you appear in, privacy switches and filters. Every change
 * saves straight away; the backend enforces all of it.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Slider from "@react-native-community/slider";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { createProfileApi } from "@/features/profile/services/profile-api";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { OptionSheet } from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { Toggle } from "@/shared/components/toggle";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { DatingHeader } from "../components/dating-header";
import {
  DatingError,
  DatingGroup,
  DatingRow,
  DatingScreen,
  RowCard,
} from "../components/dating-kit";
import { ExtraFiltersSection } from "../components/extra-filters-section";
import { profileRequestFrom } from "../components/profile-form";
import { photosPublicHint, PRIVACY_COPY, type PrivacyChoices } from "../components/privacy-toggles";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { isMissingResource, matchmakingError } from "../services/matchmaking-errors";
import { CHILDREN_PREFERENCES, WANTS_CHILDREN_PREFERENCES } from "../types/matchmaking-options";
import type {
  MatchmakingPreferences,
  MatchmakingPreferencesRequest,
  MatchmakingProfile,
  MatchmakingReferenceData,
} from "../types/matchmaking-types";
import { effectiveSelection, joinedCommunities, preferencesRequest } from "../utils/dating-communities";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";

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
      profileApi
        .compatibility()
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

  const savePrivacy = async (changes: Partial<PrivacyChoices>) => {
    if (!profile || !references) return;
    const before = profile;
    setProfile({ ...profile, ...changes });
    setError(null);
    try {
      setProfile(await api.saveProfile({ ...profileRequestFrom(before, references), ...changes }));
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

  const hasPhoto = !!profile?.photos.some((item) => item.kind === "PHOTO");
  const goBack = () => (onBack ? onBack() : safeBackOrHome());
  const seeing =
    profile?.genderKey === "MALE"
      ? "You discover women, and women discover you."
      : profile?.genderKey === "FEMALE"
        ? "You discover men, and men discover you."
        : "Set your gender on your profile to start discovering.";
  return (
    <>
      <DatingScreen>
        <DatingHeader
          title="Dating preferences"
          onBack={goBack}
          actions={
            <RoundIconButton
              variant="raised"
              icon="ellipsis-horizontal"
              label={t("common.moreOptions")}
              onPress={() => setMenuOpen(true)}
            />
          }
        />

        {loading ? (
          <ActivityIndicator style={styles.loader} color={theme.brand} />
        ) : loadError ? (
          <DatingError message={loadError} onRetry={() => void load()} />
        ) : !preferences ? (
          <View style={styles.empty}>
            <ThemedText style={[TextStyles.body, styles.centred]}>
              Finish setting up Dating to choose preferences.
            </ThemedText>
            <PrimaryButton label="Set up Dating" onPress={() => router.replace("/(app)/matchmaking" as never)} />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {error ? (
              <ThemedText accessibilityRole="alert" style={[TextStyles.caption, { color: theme.danger }]}>
                {error}
              </ThemedText>
            ) : null}

            <RowCard>
              <DatingRow
                icon="eye-outline"
                title="Visible in dating"
                subtitle="Explicit opt-in. Turn off any time to stop appearing to new people."
                trailing={
                  <Toggle
                    value={visible}
                    onValueChange={(v) => void setVisibility(v)}
                    accessibilityLabel="Visible in dating"
                  />
                }
              />
            </RowCard>

            <DatingGroup title="Communities you appear in">
              {communities.length === 0 ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                  Join a community to start dating.
                </ThemedText>
              ) : (
                <RowCard dividerInset={Spacing.three}>
                  {communities.map((c) => {
                    const on = selected.includes(c.id);
                    return (
                      <Pressable
                        key={c.id}
                        onPress={() => toggleCommunity(c.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={c.name}
                        style={styles.community}
                      >
                        <CommunityAvatar communityId={c.id} name={c.name} size={40} shape="rounded" />
                        <View style={styles.flex}>
                          <ThemedText style={TextStyles.name} numberOfLines={1}>
                            {c.name}
                          </ThemedText>
                          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                            {c.isDefault ? "Home community" : "Joined"}
                          </ThemedText>
                        </View>
                        <View
                          style={[
                            styles.check,
                            on
                              ? { backgroundColor: theme.brand, borderColor: theme.brand }
                              : { borderColor: theme.borderStrong },
                          ]}
                        >
                          {on ? <Ionicons name="checkmark" size={16} color={theme.textOnBrand} /> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </RowCard>
              )}
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                You only see — and are only seen by — members of communities you both chose. {seeing}
              </ThemedText>
            </DatingGroup>

            <DatingGroup title="Privacy">
              <RowCard>
                <DatingRow
                  icon="images-outline"
                  title={PRIVACY_COPY.photosPublic.label}
                  subtitle={photosPublicHint(!!profile?.photosPublic, hasPhoto)}
                  trailing={
                    <Toggle
                      value={!!profile?.photosPublic}
                      disabled={!profile || !hasPhoto}
                      onValueChange={(v) => void savePrivacy({ photosPublic: v })}
                      accessibilityLabel={PRIVACY_COPY.photosPublic.label}
                    />
                  }
                />
                <DatingRow
                  icon="person-outline"
                  title={PRIVACY_COPY.showRealName.label}
                  subtitle={
                    profile?.showRealName
                      ? PRIVACY_COPY.showRealName.on
                      : `You appear as “${profile?.anonymousAlias ?? "your nickname"}”.`
                  }
                  trailing={
                    <Toggle
                      value={!!profile?.showRealName}
                      disabled={!profile}
                      onValueChange={(v) => void savePrivacy({ showRealName: v })}
                      accessibilityLabel={PRIVACY_COPY.showRealName.label}
                    />
                  }
                />
                <DatingRow
                  icon="business-outline"
                  title={PRIVACY_COPY.showCity.label}
                  subtitle={PRIVACY_COPY.showCity[profile?.showCity ? "on" : "off"]}
                  trailing={
                    <Toggle
                      value={!!profile?.showCity}
                      disabled={!profile}
                      onValueChange={(v) => void savePrivacy({ showCity: v })}
                      accessibilityLabel={PRIVACY_COPY.showCity.label}
                    />
                  }
                />
                <DatingRow
                  icon="happy-outline"
                  title="Avatar, nickname and bio"
                  onPress={() => router.push("/(app)/matchmaking/edit-profile?tab=identity" as never)}
                />
              </RowCard>
            </DatingGroup>

            <DatingGroup title="Who you see">
              <RowCard>
                <DatingRow
                  icon="location-outline"
                  title="Maximum distance"
                  value={preferences.maxDistanceKm === null ? "Any" : `${preferences.maxDistanceKm} km`}
                  onPress={() => openPicker("distance")}
                />
                <DatingRow
                  icon="options-outline"
                  title="Age range"
                  value={`${preferences.minAge}–${preferences.maxAge}`}
                  onPress={() => openPicker("age")}
                />
              </RowCard>
            </DatingGroup>

            <DatingGroup title="More filters">
              <RowCard>
                <DatingRow
                  icon="people-outline"
                  title="Already has children"
                  value={labelOf(CHILDREN_PREFERENCES, preferences.hasChildrenPreference)}
                  onPress={() => openPicker("children")}
                />
                <DatingRow
                  icon="heart-outline"
                  title="Wants children"
                  value={labelOf(WANTS_CHILDREN_PREFERENCES, preferences.wantsChildrenPreference)}
                  onPress={() => openPicker("wants")}
                />
                <DatingRow
                  icon="book-outline"
                  title="Religion"
                  value={countLabel(preferences.religionIds)}
                  onPress={() => openPicker("religion")}
                />
                <DatingRow
                  icon="language-outline"
                  title="Languages"
                  value={countLabel(preferences.languageIds)}
                  onPress={() => openPicker("language")}
                />
              </RowCard>
            </DatingGroup>

            <ExtraFiltersSection references={references} />
          </ScrollView>
        )}
      </DatingScreen>

      <Sheet
        visible={picker === "age"}
        title="Age range"
        onClose={() => setPicker(null)}
        footer={
          <PrimaryButton
            label="Save age range"
            onPress={() => {
              savePreferences({ minAge: draft.minAge, maxAge: draft.maxAge });
              setPicker(null);
            }}
          />
        }
      >
        <ThemedText style={[TextStyles.title, styles.centred]}>
          {draft.minAge}–{draft.maxAge}
        </ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          Minimum age
        </ThemedText>
        <Slider
          value={draft.minAge}
          minimumValue={MIN_AGE}
          maximumValue={Math.max(MIN_AGE, draft.maxAge - 1)}
          step={1}
          onValueChange={(v) => setDraft((d) => ({ ...d, minAge: v }))}
          minimumTrackTintColor={theme.brand}
          maximumTrackTintColor={theme.textMuted}
          thumbTintColor={theme.brand}
          accessibilityLabel="Minimum age"
        />
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          Maximum age
        </ThemedText>
        <Slider
          value={draft.maxAge}
          minimumValue={Math.min(MAX_AGE, draft.minAge + 1)}
          maximumValue={MAX_AGE}
          step={1}
          onValueChange={(v) => setDraft((d) => ({ ...d, maxAge: v }))}
          minimumTrackTintColor={theme.brand}
          maximumTrackTintColor={theme.textMuted}
          thumbTintColor={theme.brand}
          accessibilityLabel="Maximum age"
        />
      </Sheet>

      <Sheet
        visible={picker === "distance"}
        title="Maximum distance"
        onClose={() => setPicker(null)}
        footer={
          <PrimaryButton
            label="Save distance"
            onPress={() => {
              savePreferences({ maxDistanceKm: draft.distance });
              setPicker(null);
            }}
          />
        }
      >
        <View style={styles.sheetRow}>
          <ThemedText style={[TextStyles.name, styles.flex]}>Limit maximum distance</ThemedText>
          <Toggle
            value={draft.distance !== null}
            accessibilityLabel="Limit maximum distance"
            onValueChange={(on) => setDraft((d) => ({ ...d, distance: on ? 50 : null }))}
          />
        </View>
        {draft.distance !== null ? (
          <>
            <ThemedText style={[TextStyles.title, styles.centred]}>{draft.distance} km</ThemedText>
            <Slider
              value={Math.min(draft.distance, MAX_DISTANCE)}
              minimumValue={1}
              maximumValue={MAX_DISTANCE}
              step={5}
              onValueChange={(v) => setDraft((d) => ({ ...d, distance: v }))}
              minimumTrackTintColor={theme.brand}
              maximumTrackTintColor={theme.textMuted}
              thumbTintColor={theme.brand}
              accessibilityLabel="Maximum distance"
            />
            <PrimaryButton
              variant="secondary"
              loading={locating}
              label={hasLocation ? "Update approximate location" : "Allow approximate location"}
              onPress={() => void allowLocation()}
            />
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              Distance matching needs your approximate location.
            </ThemedText>
          </>
        ) : null}
      </Sheet>

      <ActionSheet
        visible={picker === "children"}
        onClose={() => setPicker(null)}
        title="Already has children"
        groups={[
          CHILDREN_PREFERENCES.map((o) => ({
            key: o.value,
            label: o.label,
            onPress: () =>
              savePreferences({ hasChildrenPreference: o.value as MatchmakingPreferences["hasChildrenPreference"] }),
          })),
        ]}
      />
      <ActionSheet
        visible={picker === "wants"}
        onClose={() => setPicker(null)}
        title="Wants children"
        groups={[
          WANTS_CHILDREN_PREFERENCES.map((o) => ({
            key: o.value,
            label: o.label,
            onPress: () =>
              savePreferences({
                wantsChildrenPreference: o.value as MatchmakingPreferences["wantsChildrenPreference"],
              }),
          })),
        ]}
      />
      <OptionSheet
        visible={picker === "religion"}
        title="Religion"
        multi
        onClose={() => setPicker(null)}
        options={references?.religions ?? []}
        values={preferences?.religionIds ?? []}
        onChange={(ids) => savePreferences({ religionIds: ids })}
      />
      <OptionSheet
        visible={picker === "language"}
        title="Languages"
        multi
        searchable
        onClose={() => setPicker(null)}
        options={references?.languages ?? []}
        values={preferences?.languageIds ?? []}
        onChange={(ids) => savePreferences({ languageIds: ids })}
      />

      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        groups={[
          [
            {
              key: "settings",
              label: "Dating settings",
              icon: "settings-outline",
              onPress: () => router.push("/(app)/matchmaking/settings" as never),
            },
            {
              key: "blocked",
              label: "Blocked members",
              icon: "ban-outline",
              onPress: () => router.push("/(app)/matchmaking/blocked" as never),
            },
          ],
          [
            {
              key: "reset",
              label: "Reset to defaults",
              icon: "refresh-outline",
              destructive: true,
              confirm: {
                message: "This restores the default discovery preferences.",
                confirmLabel: "Reset",
                confirmA11yLabel: "Confirm reset",
              },
              onPress: () => savePreferences(DEFAULT_FILTERS),
            },
          ],
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loader: { marginTop: Spacing.five },
  empty: { padding: Spacing.four, gap: Spacing.three },
  centred: { textAlign: "center" },
  content: { padding: Spacing.three, paddingTop: Spacing.one, paddingBottom: Spacing.five, gap: 20 },
  community: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: BorderRadius.sm,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
