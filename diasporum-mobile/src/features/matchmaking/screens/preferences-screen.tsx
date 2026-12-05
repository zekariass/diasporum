import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import Slider from "@react-native-community/slider";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import DatingPreferencesScreen from "./dating-preferences-screen";
import { joinedCommunities, preferencesRequest } from "../utils/dating-communities";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ErrorState } from "@/shared/components/error-state";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import {
  OptionSheetField,
  type OptionSheetOption,
} from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useSession } from "@/core/session/session-provider";
import { createProfileApi } from "@/features/profile/services/profile-api";
import { Sheet } from "@/shared/components/sheet";
import { StepQuestion, WizardHeader } from "../components/wizard-ui";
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
} from "../types/matchmaking-options";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { AccentColors, StaticColors, type ThemeTokens } from '@/constants/theme';

type IconName = keyof typeof Ionicons.glyphMap;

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
const ACCENTS = {
  pink: AccentColors.pink,
  blue: AccentColors.blue,
  green: AccentColors.green,
  violet: AccentColors.violet,
} as const;
const CHILDREN_ICONS: Record<string, IconName> = {
  ANY: "remove",
  YES: "heart",
  NO: "close-circle",
};

/** Floating accent label (icon badge + uppercase text) over a rounded card. */
function PrefSection({
  accent,
  icon,
  title,
  hint,
  card,
  children,
}: {
  accent: string;
  icon: IconName;
  title: string;
  hint?: string;
  /** Card background — supplied by the screen so dark mode stays grouped. */
  card: string;
  children: ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={[styles.sectionBadge, { backgroundColor: `${accent}18` }]}>
          <Ionicons name={icon} size={14} color={accent} />
        </View>
        <ThemedText style={[styles.sectionLabel, { color: accent }]}>
          {title}
        </ThemedText>
      </View>
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: card, borderColor: theme.border },
        ]}
      >
        {hint ? (
          <ThemedText style={styles.cardHint} themeColor="textSecondary">
            {hint}
          </ThemedText>
        ) : null}
        {children}
      </View>
    </View>
  );
}

function CardDivider() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View
      style={[styles.cardDivider, { backgroundColor: theme.border }]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  );
}

function SheetToggleRow({
  icon,
  iconBg,
  label,
  desc,
  value,
  onChange,
}: {
  icon: IconName;
  iconBg: string;
  label: string;
  desc?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <View style={styles.toggleRow}>
      <View style={[styles.toggleIcon, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={17} color={StaticColors.white} />
      </View>
      <View style={styles.toggleCopy}>
        <ThemedText style={styles.toggleLabel}>{label}</ThemedText>
        {desc ? (
          <ThemedText style={styles.toggleDesc} themeColor="textSecondary">
            {desc}
          </ThemedText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        accessibilityLabel={label}
        trackColor={{ false: theme.border, true: theme.primaryLight }}
        thumbColor={value ? theme.primary : theme.textMuted}
      />
    </View>
  );
}

function SheetChip({
  label,
  icon,
  selected,
  accent,
  multi,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  icon?: IconName;
  selected: boolean;
  accent: string;
  /** Multi-select chips report as checkboxes; single-select groups as radio. */
  multi?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const color = selected ? accent : theme.textSecondary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={multi ? "checkbox" : "radio"}
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.chip,
        {
          borderColor: selected ? accent : theme.border,
          backgroundColor: selected ? `${accent}18` : "transparent",
        },
        pressed && styles.pressed,
      ]}
    >
      {icon ? <Ionicons name={icon} size={13} color={color} /> : null}
      <ThemedText style={[styles.chipLabel, { color: color }]}>
        {label}
      </ThemedText>
    </Pressable>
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
    <PreferencesStep onBack={onBack} />
  ) : (
    <DatingPreferencesScreen onBack={onBack} />
  );
}

function PreferencesStep({ onBack }: { onBack?: () => void }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const scheme = useColorScheme();
  const canvas = scheme === "dark" ? theme.background : theme.backgroundElement;
  const card = scheme === "dark" ? theme.backgroundElement : theme.background;
  const api = useMatchmakingApi();
  const { apiClient, session } = useSession();
  const profileApi = useMemo(() => createProfileApi(apiClient), [apiClient]);
  const [form, setForm] = useState<MatchmakingPreferencesRequest>(DEFAULTS);
  const [communityOptions, setCommunityOptions] = useState<
    OptionSheetOption[]
  >([]);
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
        sublabel: community.isDefault ? "Default community" : "Joined",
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
        preferencesResult ? preferencesRequest(preferencesResult, joined) : { ...DEFAULTS },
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

  const header = preview ? null : (
    <WizardHeader
      step={4}
      total={5}
      title="Dating preferences"
      icon="options"
      onBack={goBack}
    />
  );

  const formContent = references ? (
    <>
      <PrefSection
        accent={theme.primary}
        icon="people-outline"
        title="Who you see"
        card={card}
      >
        <ThemedText type="small" themeColor="textSecondary">
          {profile?.genderKey === "MALE"
            ? "You discover women, and women discover you."
            : profile?.genderKey === "FEMALE"
              ? "You discover men, and men discover you."
              : "Set your gender on your profile to start discovering."}
        </ThemedText>
      </PrefSection>

      <PrefSection
        accent={ACCENTS.blue}
        icon="earth-outline"
        title="Dating communities"
        hint="From the communities you’ve joined. You see, and are seen by, members who choose them too."
        card={card}
      >
        <OptionSheetField
          title="Dating communities"
          options={communityOptions}
          multi
          searchable
          values={form.communityIds}
          onChange={(ids) => set("communityIds", ids)}
          placeholder="Current community only"
          inputStyle={{ backgroundColor: canvas }}
        />
      </PrefSection>

      <PrefSection
        accent={theme.primary}
        icon="calendar-outline"
        title="Age range"
        card={card}
      >
        <View style={styles.ageReadout}>
          <View style={styles.ageValue}>
            <ThemedText style={[styles.ageNumber, { color: theme.primary }]}>
              {form.minAge}
            </ThemedText>
            <ThemedText style={styles.ageUnit} themeColor="textSecondary">
              Min
            </ThemedText>
          </View>
          <View
            style={[styles.ageDivider, { backgroundColor: theme.border }]}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <View style={styles.ageValue}>
            <ThemedText style={[styles.ageNumber, { color: theme.primary }]}>
              {form.maxAge}
            </ThemedText>
            <ThemedText style={styles.ageUnit} themeColor="textSecondary">
              Max
            </ThemedText>
          </View>
        </View>
        <View style={styles.sliderColumns}>
          <View style={styles.sliderColumn}>
            <ThemedText
              style={styles.sliderCaption}
              themeColor="textSecondary"
            >
              Minimum age
            </ThemedText>
            <Slider
              style={styles.slider}
              value={Math.min(form.minAge, Math.max(MIN_AGE, form.maxAge - 1))}
              minimumValue={MIN_AGE}
              maximumValue={Math.max(MIN_AGE, form.maxAge - 1)}
              step={1}
              onValueChange={(value) => set("minAge", value)}
              minimumTrackTintColor={theme.primary}
              maximumTrackTintColor={theme.border}
              thumbTintColor={theme.primary}
              accessibilityLabel="Minimum age"
            />
          </View>
          <View style={styles.sliderColumn}>
            <ThemedText
              style={styles.sliderCaption}
              themeColor="textSecondary"
            >
              Maximum age
            </ThemedText>
            <Slider
              style={styles.slider}
              value={Math.max(form.maxAge, Math.min(MAX_AGE, form.minAge + 1))}
              minimumValue={Math.min(MAX_AGE, form.minAge + 1)}
              maximumValue={MAX_AGE}
              step={1}
              onValueChange={(value) => set("maxAge", value)}
              minimumTrackTintColor={theme.primary}
              maximumTrackTintColor={theme.border}
              thumbTintColor={theme.primary}
              accessibilityLabel="Maximum age"
            />
          </View>
        </View>
      </PrefSection>

      <PrefSection
        accent={ACCENTS.pink}
        icon="navigate-outline"
        title="Location & distance"
        card={card}
      >
        <SheetToggleRow
          icon="navigate"
          iconBg={ACCENTS.pink}
          label="Limit maximum distance"
          desc="Turn off to include members at any distance."
          value={distanceEnabled}
          onChange={setDistanceEnabled}
        />
        {distanceEnabled ? (
          <>
            <CardDivider />
            <View
              style={[
                styles.distanceBadge,
                { backgroundColor: `${ACCENTS.pink}14` },
              ]}
            >
              <Ionicons name="navigate" size={18} color={ACCENTS.pink} />
              <ThemedText
                style={[styles.distanceValue, { color: ACCENTS.pink }]}
              >
                {form.maxDistanceKm} km
              </ThemedText>
              <ThemedText
                style={styles.distanceHint}
                themeColor="textSecondary"
              >
                radius from you
              </ThemedText>
            </View>
            <Slider
              style={styles.slider}
              value={Math.min(
                form.maxDistanceKm ?? 50,
                MAX_DISTANCE_SLIDER,
              )}
              minimumValue={1}
              maximumValue={MAX_DISTANCE_SLIDER}
              step={5}
              onValueChange={(value) => set("maxDistanceKm", value)}
              minimumTrackTintColor={ACCENTS.pink}
              maximumTrackTintColor={theme.border}
              thumbTintColor={ACCENTS.pink}
              accessibilityLabel="Maximum distance"
            />
            <View style={styles.sliderEnds}>
              <ThemedText style={styles.sliderEnd} themeColor="textSecondary">
                1 km
              </ThemedText>
              <ThemedText style={styles.sliderEnd} themeColor="textSecondary">
                500 km
              </ThemedText>
            </View>
            <CardDivider />
            <Pressable
              onPress={() => void allowLocation()}
              disabled={locating}
              accessibilityRole="button"
              accessibilityLabel={
                hasDiscoveryLocation === true
                  ? "Update approximate location"
                  : "Allow approximate location"
              }
              style={({ pressed }) => [styles.locationRow, pressed && styles.pressed]}
            >
              <View
                style={[
                  styles.toggleIcon,
                  {
                    backgroundColor:
                      hasDiscoveryLocation === true
                        ? theme.success
                        : theme.warning,
                  },
                ]}
              >
                <Ionicons
                  name={
                    hasDiscoveryLocation === true
                      ? "location-sharp"
                      : "location-outline"
                  }
                  size={17}
                  color={StaticColors.white}
                />
              </View>
              <View style={styles.toggleCopy}>
                <ThemedText style={styles.toggleLabel}>
                  {hasDiscoveryLocation === true
                    ? "Approximate location saved"
                    : "Approximate location"}
                </ThemedText>
                <ThemedText
                  style={styles.toggleDesc}
                  themeColor="textSecondary"
                >
                  Required for distance matching
                </ThemedText>
              </View>
              {locating ? (
                <ActivityIndicator size="small" color={theme.primary} />
              ) : (
                <ThemedText
                  style={[styles.locationAction, { color: theme.primary }]}
                >
                  {hasDiscoveryLocation === true ? "Update" : "Allow"}
                </ThemedText>
              )}
            </Pressable>
          </>
        ) : null}
      </PrefSection>

      <PrefSection
        accent={ACCENTS.green}
        icon="people-outline"
        title="Family & children"
        card={card}
      >
        <ThemedText style={styles.subLabel} themeColor="textSecondary">
          Already has children
        </ThemedText>
        <View style={styles.chipRow}>
          {CHILDREN_PREFERENCES.map((option) => (
            <SheetChip
              key={option.value}
              accent={ACCENTS.green}
              icon={CHILDREN_ICONS[option.value]}
              label={option.label}
              selected={form.hasChildrenPreference === option.value}
              onPress={() =>
                set(
                  "hasChildrenPreference",
                  option.value as "ANY" | "YES" | "NO",
                )
              }
              accessibilityLabel={`Already has children: ${option.label}`}
            />
          ))}
        </View>
        <CardDivider />
        <ThemedText style={styles.subLabel} themeColor="textSecondary">
          Wants children
        </ThemedText>
        <View style={styles.chipRow}>
          {WANTS_CHILDREN_PREFERENCES.map((option) => (
            <SheetChip
              key={option.value}
              accent={ACCENTS.green}
              label={option.label}
              selected={form.wantsChildrenPreference === option.value}
              onPress={() =>
                set(
                  "wantsChildrenPreference",
                  option.value as "ANY" | "YES" | "NO" | "UNSURE",
                )
              }
              accessibilityLabel={`Wants children: ${option.label}`}
            />
          ))}
        </View>
      </PrefSection>

      <PrefSection
        accent={ACCENTS.violet}
        icon="book-outline"
        title="Religion"
        card={card}
      >
        <OptionSheetField
          title="Religion"
          options={references.religions}
          multi
          values={form.religionIds}
          onChange={(ids) => set("religionIds", ids)}
          placeholder="All religions"
          inputStyle={{ backgroundColor: canvas }}
        />
      </PrefSection>

      <PrefSection
        accent={ACCENTS.pink}
        icon="language-outline"
        title="Languages"
        card={card}
      >
        <OptionSheetField
          title="Languages"
          options={languageOptions}
          multi
          values={form.languageIds}
          onChange={(ids) => set("languageIds", ids)}
          placeholder="All languages"
          inputStyle={{ backgroundColor: canvas }}
        />
      </PrefSection>
    </>
  ) : null;

  return (
    <ThemedView style={[styles.root, { backgroundColor: canvas }]}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        {header}
        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={styles.activatingContent}
        >
            {!preview ? (
              <StepQuestion
                icon="options"
                title="Who would you like to meet?"
              />
            ) : null}
            {loading ? (
              <ActivityIndicator style={styles.loader} color={theme.primary} />
            ) : error && !references ? (
              <ErrorState message={error} onRetry={() => void load()} />
            ) : preview ? (
              <View style={styles.allSetWrap}>
                <View
                  style={[
                    styles.allSetMark,
                    { backgroundColor: theme.success },
                  ]}
                >
                  <Ionicons name="checkmark" size={56} color={StaticColors.white} />
                </View>
                <View style={styles.previewHeading}>
                  <ThemedText style={styles.previewTitle}>
                    All set up!
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Your dating profile is ready to go live.
                  </ThemedText>
                </View>
                <PrimaryButton
                  label="See how you will appear"
                  variant="secondary"
                  onPress={() => setPreviewOpen(true)}
                />
                <Sheet
                  visible={previewOpen}
                  title="How you will appear"
                  onClose={() => setPreviewOpen(false)}
                >
                  <ProfileDetails
                    profile={preview}
                    references={references}
                  />
                </Sheet>
              </View>
            ) : (
              formContent
            )}
            {!loading && error ? (
              <ThemedText type="small" style={styles.error}>
                {error}
              </ThemedText>
            ) : null}
            {!preview ? (
              <ThemedText type="small" themeColor="textSecondary">
                Your profile is private by default and only becomes discoverable
                when you activate it.
              </ThemedText>
            ) : null}
            {preview ? (
              <View style={styles.footer}>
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
              </View>
            ) : !loading && references ? (
              <View style={styles.footer}>
                <Pressable
                  onPress={() => void save()}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel="Save and preview profile"
                  style={({ pressed }) => [
                    styles.footerSave,
                    { backgroundColor: theme.primary, shadowColor: theme.primary },
                    pressed && styles.pressed,
                  ]}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={theme.background} />
                  ) : (
                    <>
                      <Ionicons name="checkmark" size={18} color={theme.background} />
                      <ThemedText style={[styles.footerSaveLabel, { color: theme.background }]}>
                        Save and preview profile
                      </ThemedText>
                    </>
                  )}
                </Pressable>
              </View>
            ) : null}
        </KeyboardAwareScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  scroll: { flex: 1 },
  activatingContent: {
    paddingHorizontal: Spacing.three - Spacing.one,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.seven,
    gap: Spacing.four,
    flexGrow: 1,
  },
  loader: { marginTop: Spacing.six },
  section: { gap: Spacing.two },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.half,
  },
  sectionBadge: {
    width: 24,
    height: 24,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  sectionCard: {
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.three - 2,
  },
  cardHint: { fontSize: 13, lineHeight: 18 },
  cardDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.half,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
  },
  toggleIcon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  toggleCopy: { flex: 1, gap: 2 },
  toggleLabel: { fontSize: 15, fontWeight: "600" },
  toggleDesc: { fontSize: 13, lineHeight: 17 },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one + 2,
    paddingVertical: Spacing.two,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  chipLabel: { fontSize: 13, fontWeight: "600" },
  subLabel: { fontSize: 13, fontWeight: "600" },
  ageReadout: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.four,
  },
  ageValue: { alignItems: "center", minWidth: 64 },
  ageNumber: { fontSize: 34, fontWeight: "800", lineHeight: 38 },
  ageUnit: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  ageDivider: { width: 1, height: 40 },
  sliderColumns: {
    flexDirection: "row",
    gap: Spacing.three,
  },
  sliderColumn: { flex: 1, gap: Spacing.half },
  sliderCaption: {
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
  },
  slider: { height: 36 },
  sliderEnds: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: -Spacing.two,
  },
  sliderEnd: { fontSize: 11, fontWeight: "600" },
  distanceBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.three - 2,
  },
  distanceValue: { fontSize: 22, fontWeight: "800" },
  distanceHint: { fontSize: 12 },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
  },
  locationAction: { fontSize: 14, fontWeight: "700" },
  previewHeading: { gap: Spacing.two, alignItems: "center" },
  previewTitle: { fontSize: 22, fontWeight: "800", textAlign: "center" },
  allSetWrap: {
    flexGrow: 1,
    justifyContent: "center",
    gap: Spacing.four,
  },
  allSetMark: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
  },
  error: { textAlign: "center" },
  footer: { gap: Spacing.three - 2, paddingTop: Spacing.two },
  footerSave: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.full,
    paddingVertical: Spacing.three,
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  footerSaveLabel: { fontSize: 15, fontWeight: "600" },
  pressed: { opacity: 0.75 },
});
