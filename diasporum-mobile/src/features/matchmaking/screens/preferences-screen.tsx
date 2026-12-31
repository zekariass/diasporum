import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import Slider from "@react-native-community/slider";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import DatingPreferencesScreen from "./dating-preferences-screen";
import {
  joinedCommunities,
  preferencesRequest,
} from "../utils/dating-communities";

import { ThemedText } from "@/components/themed-text";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import {
  OptionSheetField,
  type OptionSheetOption,
} from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Card } from "@/shared/components/concept-kit";
import { Toggle } from "@/shared/components/toggle";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useTheme } from "@/hooks/use-theme";
import { useSession } from "@/core/session/session-provider";
import { createProfileApi } from "@/features/profile/services/profile-api";
import { Sheet } from "@/shared/components/sheet";
import {
  PrivacyNote,
  StepQuestion,
  WizardHeader,
} from "../components/wizard-ui";
import {
  DatingError,
  DatingGroup,
  DatingRow,
  PillButton,
  RowCard,
} from "../components/dating-kit";
import { ProfileDetails } from "../components/candidate-profile";
import { profileRequestFrom } from "../components/profile-form";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import {
  isMissingResource,
  matchmakingError,
} from "../services/matchmaking-errors";
import type {
  MatchmakingPreferencesRequest,
  MatchmakingProfile,
  MatchmakingReferenceData,
  PublicMatchmakingProfile,
} from "../types/matchmaking-types";
import {
  CHILDREN_PREFERENCES,
  WANTS_CHILDREN_PREFERENCES,
  type Choice,
} from "../types/matchmaking-options";

const DEFAULTS: MatchmakingPreferencesRequest = {
  minAge: 18,
  maxAge: 110,
  maxDistanceKm: null,
  showVerifiedOnly: false,
  hasChildrenPreference: "ANY",
  wantsChildrenPreference: "ANY",
  religionIds: [],
  languageIds: [],
  communityIds: [],
};

const MIN_AGE = 18;
const MAX_AGE = 110;
const MAX_DISTANCE_SLIDER = 500;

/** Overline heading over a white card. */
function PrefSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <DatingGroup title={title}>
      <Card style={styles.card}>
        {hint ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {hint}
          </ThemedText>
        ) : null}
        {children}
      </Card>
    </DatingGroup>
  );
}

/** Single choice as pills; the chosen one is dark, as in the other steps. */
function ChoicePills({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Choice[];
  value: string;
  onChange: (value: string) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.choice}>
      <ThemedText style={TextStyles.name}>{label}</ThemedText>
      <View style={styles.pills}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              onPress={() => onChange(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${label}: ${option.label}`}
              style={({ pressed }) => [
                styles.pill,
                {
                  borderColor: selected
                    ? theme.inverseBackground
                    : theme.borderDefault,
                  backgroundColor: selected
                    ? theme.inverseBackground
                    : theme.surfaceRaised,
                },
                pressed && styles.pressed,
              ]}
            >
              <ThemedText
                style={TextStyles.labelSmall}
                themeColor={selected ? "inverseText" : "textSecondary"}
              >
                {option.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Preferences route. During onboarding (or activation) it is the guided step
 * below; afterwards it is the Figma privacy and preferences screen.
 */
export default function PreferencesScreen({
  onboarding = false,
  onBack,
}: {
  onboarding?: boolean;
  onBack?: () => void;
}) {
  const params = useLocalSearchParams<{ activate?: string }>();
  return onboarding || params.activate === "true" ? (
    <PreferencesStep
      onBack={onBack}
      // Setup already keeps its content inside the safe area.
      edges={onboarding ? [] : ["top", "bottom"]}
    />
  ) : (
    <DatingPreferencesScreen onBack={onBack} />
  );
}

function PreferencesStep({
  onBack,
  edges,
}: {
  onBack?: () => void;
  edges: Edge[];
}) {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { apiClient, session } = useSession();
  const profileApi = useMemo(() => createProfileApi(apiClient), [apiClient]);
  const [form, setForm] = useState<MatchmakingPreferencesRequest>(DEFAULTS);
  const [communityOptions, setCommunityOptions] = useState<OptionSheetOption[]>(
    [],
  );
  const [profile, setProfile] = useState<MatchmakingProfile | null>(null);
  const [hasDiscoveryLocation, setHasDiscoveryLocation] = useState<
    boolean | null
  >(null);
  const [references, setReferences] = useState<MatchmakingReferenceData | null>(
    null,
  );
  const [preview, setPreview] = useState<PublicMatchmakingProfile | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [activatingProfile, setActivatingProfile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const distanceEnabled = form.maxDistanceKm !== null;
  const languageOptions = useMemo(
    () =>
      [...(references?.languages ?? [])].sort((a, b) =>
        a.label.localeCompare(b.label),
      ),
    [references?.languages],
  );

  const joined = useMemo(() => joinedCommunities(session), [session]);
  /** Only joined communities can be chosen; the backend rejects any other. */
  const loadCommunityOptions = useCallback(
    (): OptionSheetOption[] =>
      joined.map((community) => ({
        id: community.id,
        label: community.name,
        sublabel: community.isDefault ? "Home community" : "Joined",
      })),
    [joined],
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      const [profileResult, preferencesResult, referencesResult] =
        await Promise.all([
          api
            .profile()
            .catch((cause) =>
              isMissingResource(cause) ? null : Promise.reject(cause),
            ),
          api
            .preferences()
            .catch((cause) =>
              isMissingResource(cause) ? null : Promise.reject(cause),
            ),
          api.referenceData(),
        ]);
      setProfile(profileResult);
      setForm(
        preferencesResult
          ? preferencesRequest(preferencesResult, joined)
          : { ...DEFAULTS },
      );
      setReferences(referencesResult);
      setCommunityOptions(loadCommunityOptions());
      // Approximate-location state is best-effort — never blocks the form.
      profileApi
        .compatibility()
        .then((result) => setHasDiscoveryLocation(result.hasDiscoveryLocation))
        .catch(() => {});
    } catch (cause) {
      setError(matchmakingError(cause, "Could not load preferences."));
    } finally {
      setLoading(false);
    }
  }, [api, profileApi, joined, loadCommunityOptions]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const set = <K extends keyof MatchmakingPreferencesRequest>(
    key: K,
    value: MatchmakingPreferencesRequest[K],
  ) => setForm((current) => ({ ...current, [key]: value }));

  const setDistanceEnabled = (enabled: boolean) =>
    set("maxDistanceKm", enabled ? 50 : null);

  const goBack = () => (onBack ? onBack() : safeBackOrHome());

  const validate = (request: MatchmakingPreferencesRequest) => {
    const { minAge, maxAge, maxDistanceKm } = request;
    if (
      !Number.isInteger(minAge) ||
      !Number.isInteger(maxAge) ||
      minAge < MIN_AGE ||
      maxAge > MAX_AGE ||
      minAge > maxAge
    ) {
      setError(`Enter an age range between ${MIN_AGE} and ${MAX_AGE}.`);
      return false;
    }
    if (
      maxDistanceKm !== null &&
      (!Number.isInteger(maxDistanceKm) ||
        maxDistanceKm < 1 ||
        maxDistanceKm > 20000)
    ) {
      setError("Enter a distance between 1 and 20,000 km.");
      return false;
    }
    return true;
  };

  const save = async () => {
    if (!validate(form)) return;
    setSaving(true);
    setError(null);
    try {
      await api.savePreferences(form);
      setPreview(await api.preview());
    } catch (cause) {
      setError(matchmakingError(cause, "Could not save preferences."));
    } finally {
      setSaving(false);
    }
  };

  const activate = async () => {
    if (!references) return;
    setActivatingProfile(true);
    setError(null);
    try {
      await api.saveProfile({
        ...profileRequestFrom(profile, references),
        status: "ACTIVE",
      });
      await api.setDiscoveryOptIn(true);
      router.replace("/(app)/matchmaking" as never);
    } catch (cause) {
      setError(matchmakingError(cause, "Could not activate your profile."));
    } finally {
      setActivatingProfile(false);
    }
  };

  const allowLocation = async () => {
    setLocating(true);
    setError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted)
        throw new Error(
          "Location permission was declined. You can use Dating without a distance filter.",
        );
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      await profileApi.saveDiscoveryLocation(
        position.coords.latitude,
        position.coords.longitude,
      );
      setHasDiscoveryLocation(true);
    } catch (cause) {
      setError(
        matchmakingError(
          cause,
          cause instanceof Error
            ? cause.message
            : "Location could not be updated.",
        ),
      );
    } finally {
      setLocating(false);
    }
  };

  const formContent = references ? (
    <>
      <PrefSection title="Who you see">
        <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
          {profile?.genderKey === "MALE"
            ? "You discover women, and women discover you."
            : profile?.genderKey === "FEMALE"
              ? "You discover men, and men discover you."
              : "Set your gender on your profile to start discovering."}
        </ThemedText>
      </PrefSection>

      <PrefSection
        title="Dating communities"
        hint="From the communities you’ve joined. You see, and are seen by, members who choose them too."
      >
        <OptionSheetField
          title="Dating communities"
          options={communityOptions}
          multi
          searchable
          values={form.communityIds}
          onChange={(ids) => set("communityIds", ids)}
          placeholder="Current community only"
        />
      </PrefSection>

      <PrefSection title="Age range">
        <ThemedText style={[TextStyles.title, styles.centred]}>
          {form.minAge}–{form.maxAge}
        </ThemedText>
        <View style={styles.sliderColumns}>
          <View style={styles.sliderColumn}>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              Minimum age
            </ThemedText>
            <Slider
              style={styles.slider}
              value={Math.min(form.minAge, Math.max(MIN_AGE, form.maxAge - 1))}
              minimumValue={MIN_AGE}
              maximumValue={Math.max(MIN_AGE, form.maxAge - 1)}
              step={1}
              onValueChange={(value) => set("minAge", value)}
              minimumTrackTintColor={theme.brand}
              maximumTrackTintColor={theme.borderStrong}
              thumbTintColor={theme.brand}
              accessibilityLabel="Minimum age"
            />
          </View>
          <View style={styles.sliderColumn}>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              Maximum age
            </ThemedText>
            <Slider
              style={styles.slider}
              value={Math.max(form.maxAge, Math.min(MAX_AGE, form.minAge + 1))}
              minimumValue={Math.min(MAX_AGE, form.minAge + 1)}
              maximumValue={MAX_AGE}
              step={1}
              onValueChange={(value) => set("maxAge", value)}
              minimumTrackTintColor={theme.brand}
              maximumTrackTintColor={theme.borderStrong}
              thumbTintColor={theme.brand}
              accessibilityLabel="Maximum age"
            />
          </View>
        </View>
      </PrefSection>

      <DatingGroup title="Location & distance">
        <RowCard>
          <DatingRow
            icon="navigate-outline"
            title="Limit maximum distance"
            subtitle="Turn off to include members at any distance."
            trailing={
              <Toggle
                value={distanceEnabled}
                onValueChange={setDistanceEnabled}
                accessibilityLabel="Limit maximum distance"
              />
            }
          />
          {distanceEnabled ? (
            <View style={styles.card}>
              <ThemedText style={[TextStyles.title, styles.centred]}>
                {form.maxDistanceKm} km
              </ThemedText>
              <Slider
                style={styles.slider}
                value={Math.min(form.maxDistanceKm ?? 50, MAX_DISTANCE_SLIDER)}
                minimumValue={1}
                maximumValue={MAX_DISTANCE_SLIDER}
                step={5}
                onValueChange={(value) => set("maxDistanceKm", value)}
                minimumTrackTintColor={theme.brand}
                maximumTrackTintColor={theme.borderStrong}
                thumbTintColor={theme.brand}
                accessibilityLabel="Maximum distance"
              />
            </View>
          ) : null}
          {distanceEnabled ? (
            <DatingRow
              icon={
                hasDiscoveryLocation === true ? "location" : "location-outline"
              }
              title={
                hasDiscoveryLocation === true
                  ? "Approximate location saved"
                  : "Approximate location"
              }
              subtitle="Required for distance matching"
              trailing={
                <PillButton
                  label={hasDiscoveryLocation === true ? "Update" : "Allow"}
                  accessibilityLabel={
                    hasDiscoveryLocation === true
                      ? "Update approximate location"
                      : "Allow approximate location"
                  }
                  loading={locating}
                  onPress={() => void allowLocation()}
                />
              }
            />
          ) : null}
        </RowCard>
      </DatingGroup>

      <PrefSection title="Family & children">
        <ChoicePills
          label="Already has children"
          options={CHILDREN_PREFERENCES}
          value={form.hasChildrenPreference}
          onChange={(value) =>
            set("hasChildrenPreference", value as "ANY" | "YES" | "NO")
          }
        />
        <ChoicePills
          label="Wants children"
          options={WANTS_CHILDREN_PREFERENCES}
          value={form.wantsChildrenPreference}
          onChange={(value) =>
            set(
              "wantsChildrenPreference",
              value as "ANY" | "YES" | "NO" | "UNSURE",
            )
          }
        />
      </PrefSection>

      <PrefSection title="Religion">
        <OptionSheetField
          title="Religion"
          options={references.religions}
          multi
          values={form.religionIds}
          onChange={(ids) => set("religionIds", ids)}
          placeholder="All religions"
        />
      </PrefSection>

      <PrefSection title="Languages">
        <OptionSheetField
          title="Languages"
          options={languageOptions}
          multi
          values={form.languageIds}
          onChange={(ids) => set("languageIds", ids)}
          placeholder="All languages"
        />
      </PrefSection>

      <PrivacyNote>
        Your profile is private by default and only becomes discoverable when
        you activate it.
      </PrivacyNote>
    </>
  ) : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <SafeAreaView style={styles.root} edges={edges}>
        {preview ? null : <WizardHeader step={4} total={5} onBack={goBack} />}
        <KeyboardAwareScrollView
          style={styles.root}
          contentContainerStyle={styles.content}
        >
          {preview ? null : (
            <StepQuestion
              icon="options-outline"
              stage="Dating preferences"
              title="Who would you like to meet?"
            />
          )}
          {loading ? (
            <ActivityIndicator style={styles.loader} color={theme.brand} />
          ) : error && !references ? (
            <DatingError message={error} onRetry={() => void load()} />
          ) : preview ? (
            <View style={styles.done}>
              <View
                style={[
                  styles.doneMark,
                  { backgroundColor: theme.successSubtle },
                ]}
              >
                <Ionicons name="checkmark" size={48} color={theme.success} />
              </View>
              <ThemedText
                style={[TextStyles.largeTitle, styles.centred]}
                accessibilityRole="header"
              >
                All set up!
              </ThemedText>
              <ThemedText
                style={[TextStyles.body, styles.centred]}
                themeColor="textSecondary"
              >
                Your dating profile is ready to go live.
              </ThemedText>
              <PrimaryButton
                label="See how you will appear"
                variant="outline"
                onPress={() => setPreviewOpen(true)}
              />
              <Sheet
                visible={previewOpen}
                title="How you will appear"
                onClose={() => setPreviewOpen(false)}
              >
                <ProfileDetails profile={preview} references={references} />
              </Sheet>
            </View>
          ) : (
            formContent
          )}
        </KeyboardAwareScrollView>
        {!loading && references ? (
          <View style={styles.footer}>
            {error ? (
              <ThemedText
                style={[TextStyles.caption, styles.centred]}
                themeColor="danger"
                accessibilityRole="alert"
              >
                {error}
              </ThemedText>
            ) : null}
            {preview ? (
              <>
                <PrimaryButton
                  label="Activate my profile"
                  onPress={() => void activate()}
                  loading={activatingProfile}
                  disabled={activatingProfile}
                />
                <PrimaryButton
                  label="Keep editing"
                  variant="ghost"
                  onPress={() => setPreview(null)}
                  disabled={activatingProfile}
                />
              </>
            ) : (
              <PrimaryButton
                label="Save and preview profile"
                onPress={() => void save()}
                loading={saving}
              />
            )}
          </View>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    paddingHorizontal: Spacing.four,
    paddingTop: 12,
    paddingBottom: Spacing.five,
    gap: Spacing.four,
    flexGrow: 1,
  },
  loader: { marginTop: Spacing.six },
  card: { padding: Spacing.three, gap: Spacing.three },
  centred: { textAlign: "center" },
  choice: { gap: Spacing.two },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  pill: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  sliderColumns: { flexDirection: "row", gap: Spacing.three },
  sliderColumn: { flex: 1, gap: Spacing.half },
  slider: { height: 36 },
  done: { flexGrow: 1, justifyContent: "center", gap: Spacing.three },
  doneMark: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  pressed: { opacity: 0.75 },
});
