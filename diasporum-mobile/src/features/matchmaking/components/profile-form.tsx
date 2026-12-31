import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as Location from "expo-location";
import { useSession } from "@/core/session/session-provider";
import {
  createProfileApi,
  type ProfileCompatibility,
} from "@/features/profile/services/profile-api";
import { ScrollView, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { KeyboardAvoiding } from "@/shared/components/keyboard-aware-scroll-view";
import { Card } from "@/shared/components/concept-kit";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { profileChoices } from "../types/matchmaking-options";
import type {
  MatchmakingProfile,
  MatchmakingProfileRequest,
  MatchmakingReferenceData,
  MatchmakingStatus,
  SharedProfileDraft,
} from "../types/matchmaking-types";
import { matchmakingError } from "../services/matchmaking-errors";
import { TextStyles } from "@/shared/theme/text-styles";
import { ChoiceChips, PillTabBar, SelectField } from "./matchmaking-ui";
import { DatingGroup, DatingInput, RowCard } from "./dating-kit";
import { ChoiceRow, TextRow } from "./edit-rows";
import { confirmCountryMove } from "@/features/communities/utils/confirm-country-move";
import { MatchmakingPhotoManager } from "./photo-manager";
import { useProfileGallery } from "../hooks/use-profile-gallery";
import { AvatarPicker } from "./avatar-picker";
import { DatingBioField } from "./dating-bio-field";
import { PrivacyToggles } from "./privacy-toggles";

export function useSharedProfileForm() {
  const { apiClient, session, updateProfile } = useSession();
  const api = useMemo(() => createProfileApi(apiClient), [apiClient]);
  const [catalog, setCatalog] = useState<ProfileCompatibility | null>(null);
  const [form, setForm] = useState<SharedProfileDraft>(() => ({
    city: session?.profile?.city ?? "",
    currentCountryId: session?.profile?.currentCountryId ?? null,
    interestIds: [],
    languageIds: [],
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const busy = useRef(false);
  const restored = useRef(false);
  const revision = useRef(0);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setError(null);
    try {
      const result = await api.compatibility();
      if (request !== generation.current) return;
      setCatalog(result);
      if (!restored.current)
        setForm((current) => ({
          ...current,
          interestIds: result.interestIds,
          languageIds: result.languageIds,
        }));
    } catch (cause) {
      if (request === generation.current)
        setError(
          matchmakingError(cause, "Your shared profile could not be loaded."),
        );
    }
  }, [api]);
  const invalidateLoad = useCallback(() => {
    generation.current++;
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return invalidateLoad;
  }, [invalidateLoad, load]);
  const change = (next: Partial<SharedProfileDraft>) => {
    revision.current++;
    if (next.interestIds || next.languageIds) restored.current = true;
    setDirty(true);
    setForm((current) => ({ ...current, ...next }));
  };
  const restore = useCallback((next: SharedProfileDraft) => {
    revision.current++;
    restored.current = true;
    setForm(next);
    setDirty(true);
  }, []);
  const save = async () => {
    if (busy.current || !catalog) return false;
    if (!dirty) return true;
    const savingRevision = revision.current;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      // A new country can move the home community: say so before saving.
      if (
        form.currentCountryId &&
        form.currentCountryId !== session?.profile?.currentCountryId &&
        !(await confirmCountryMove(apiClient, {
          currentCountryId: form.currentCountryId,
        }))
      )
        return false;
      await updateProfile({
        city: form.city,
        ...(form.currentCountryId
          ? { currentCountryId: form.currentCountryId }
          : {}),
      });
      setCatalog(
        await api.saveCompatibility(form.interestIds, form.languageIds),
      );
      if (revision.current === savingRevision) setDirty(false);
      return revision.current === savingRevision;
    } catch (cause) {
      setError(
        matchmakingError(
          cause,
          "Shared profile changes could not all be saved. Retry to finish saving.",
        ),
      );
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  const locate = async (remove = false) => {
    if (busy.current || !catalog) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      if (remove) await api.removeDiscoveryLocation();
      else {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted)
          throw new Error(
            "Location permission was declined. You can use Dating without a distance filter.",
          );
        const location = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        await api.saveDiscoveryLocation(
          location.coords.latitude,
          location.coords.longitude,
        );
      }
      setCatalog((current) =>
        current ? { ...current, hasDiscoveryLocation: !remove } : current,
      );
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
      busy.current = false;
      setSaving(false);
    }
  };
  return {
    form,
    catalog,
    error,
    saving,
    dirty,
    change,
    restore,
    save,
    locate,
    retry: load,
  };
}

export function SharedProfileFields({
  state,
  references,
  group,
  titled = false,
}: {
  state: ReturnType<typeof useSharedProfileForm>;
  references: MatchmakingReferenceData;
  group: "compatibility" | "location";
  /** Head the group; setup already asks the question above it. */
  titled?: boolean;
}) {
  const { form, catalog, change } = state;
  const sortedLanguages = useMemo(
    () =>
      [...(catalog?.languages ?? [])].sort((a, b) =>
        a.label.localeCompare(b.label),
      ),
    [catalog?.languages],
  );
  return (
    <>
      {state.error ? (
        <>
          <ThemedText themeColor="error" accessibilityRole="alert">
            {state.error}
          </ThemedText>
          {!catalog ? (
            <PrimaryButton
              label="Retry shared profile"
              onPress={() => void state.retry()}
            />
          ) : null}
        </>
      ) : null}
      {group === "compatibility" && catalog ? (
        <DatingGroup
          title={titled ? "What connects you" : undefined}
          hint="Choose up to 30 interests and languages. These are shared with your general profile."
        >
          <View style={styles.fields}>
            <ChoiceChips
              label="Your interests"
              choices={catalog.interests}
              value={form.interestIds}
              multi
              onChange={(value) =>
                change({
                  interestIds: (Array.isArray(value) ? value : []).slice(0, 30),
                })
              }
            />
            <ChoiceChips
              label="Your languages"
              choices={sortedLanguages}
              value={form.languageIds}
              multi
              onChange={(value) =>
                change({
                  languageIds: (Array.isArray(value) ? value : []).slice(0, 30),
                })
              }
            />
          </View>
        </DatingGroup>
      ) : null}
      {group === "location" ? (
        <DatingGroup
          title={titled ? "Where you are" : undefined}
          hint={
            titled ? "Country and city reuse your general profile." : undefined
          }
        >
          <View style={styles.fields}>
            <SelectField
              label="Current country"
              value={form.currentCountryId}
              options={references.countries}
              required
              searchable
              onChange={(currentCountryId) => change({ currentCountryId })}
            />
            <DatingInput
              label="City"
              value={form.city}
              maxLength={120}
              hint="Never enter a street address here."
              onChangeText={(city) => change({ city })}
            />
            <PrimaryButton
              label={
                catalog?.hasDiscoveryLocation
                  ? "Update approximate location"
                  : "Allow approximate location"
              }
              variant="tonal"
              loading={state.saving}
              disabled={!catalog || state.saving}
              onPress={() => void state.locate()}
            />
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              Optional, for distance filters. It is rounded before storage and
              never shown to candidates. This setting saves immediately.
              {catalog?.hasDiscoveryLocation
                ? " Removing it may prevent discovery with a distance limit until you add a location again."
                : ""}
            </ThemedText>
            {catalog?.hasDiscoveryLocation ? (
              <PrimaryButton
                label="Remove discovery location"
                variant="ghost"
                disabled={state.saving}
                onPress={() => void state.locate(true)}
              />
            ) : null}
          </View>
        </DatingGroup>
      ) : null}
    </>
  );
}

export function profileRequestFrom(
  profile: MatchmakingProfile | null,
  references: MatchmakingReferenceData,
): MatchmakingProfileRequest {
  return {
    genderKey: profile?.genderKey ?? references.genders[0]?.id ?? "",
    addressId: profile?.addressId ?? null,
    nationalityCountryId: profile?.nationalityCountryId ?? null,
    religionId: profile?.religionId ?? null,
    educationLevel: profile?.educationLevel ?? null,
    occupation: profile?.occupation ?? null,
    relationshipIntention: profile?.relationshipIntention ?? null,
    maritalStatus: profile?.maritalStatus ?? null,
    hasChildren: profile?.hasChildren ?? null,
    wantsChildren: profile?.wantsChildren ?? null,
    smoking: profile?.smoking ?? null,
    drinking: profile?.drinking ?? null,
    activityLevel: profile?.activityLevel ?? null,
    heightCm: profile?.heightCm ?? null,
    marriageTimeline: profile?.marriageTimeline ?? null,
    longDistanceRelationship: profile?.longDistanceRelationship ?? null,
    religionImportance: profile?.religionImportance ?? null,
    willingToRelocate: profile?.willingToRelocate ?? null,
    photosPublic: profile?.photosPublic ?? false,
    showRealName: profile?.showRealName ?? false,
    showCity: profile?.showCity ?? true,
    anonymousAlias: profile?.anonymousAlias ?? "Diasporum member",
    avatarKey: profile?.avatarKey ?? null,
    bio: profile?.bio ?? null,
    status:
      profile?.status === "ACTIVE" || profile?.status === "PAUSED"
        ? profile.status
        : "DRAFT",
  };
}

const EDIT_TABS = [
  { key: "identity", label: "Identity" },
  { key: "photos", label: "Photos" },
  { key: "privacy", label: "Privacy" },
  { key: "details", label: "Details" },
  { key: "lifestyle", label: "Lifestyle" },
] as const;

const YES_NO = [
  { value: "YES", label: "Yes" },
  { value: "NO", label: "No" },
];

export type EditTab = (typeof EDIT_TABS)[number]["key"];

/** The tab a link asked for, e.g. "photos" from a photo swap. */
export const editTab = (value: string | undefined): EditTab =>
  EDIT_TABS.find((tab) => tab.key === value)?.key ?? "identity";

export function ProfileForm({
  profile,
  references,
  status,
  saving,
  submitLabel,
  initialTab = "identity",
  onSubmit,
}: {
  profile: MatchmakingProfile | null;
  references: MatchmakingReferenceData;
  status: Extract<MatchmakingStatus, "DRAFT" | "ACTIVE" | "PAUSED">;
  saving: boolean;
  submitLabel: string;
  initialTab?: EditTab;
  onSubmit: (request: MatchmakingProfileRequest) => void;
}) {
  const theme = useTheme();
  const [form, setForm] = useState<MatchmakingProfileRequest>(() => ({
    ...profileRequestFrom(profile, references),
    status,
  }));
  const [height, setHeight] = useState(form.heightCm?.toString() ?? "");
  const shared = useSharedProfileForm();
  const [error, setError] = useState<string | null>(null);
  const { gallery, setGallery, hasPhoto } = useProfileGallery(
    profile,
    references,
  );
  const [tab, setTab] = useState<EditTab>(initialTab);

  const completion = useMemo(() => {
    const checks = [
      Boolean(form.bio?.trim()),
      Boolean(form.avatarKey),
      Boolean(form.genderKey),
      Boolean(form.anonymousAlias.trim()),
      Boolean(form.nationalityCountryId),
      Boolean(form.religionId),
      Boolean(form.educationLevel),
      Boolean(form.occupation?.trim()),
      Boolean(height.trim()),
      Boolean(form.relationshipIntention),
      Boolean(form.maritalStatus),
      form.hasChildren != null,
      Boolean(form.wantsChildren),
      Boolean(form.smoking),
      Boolean(form.drinking),
      Boolean(form.activityLevel),
      hasPhoto,
      Boolean(shared.form.currentCountryId),
      Boolean(shared.form.city.trim()),
      shared.form.interestIds.length > 0,
      shared.form.languageIds.length > 0,
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [form, hasPhoto, height, shared.form]);
  const heightProblem =
    height.trim() &&
    !(
      /^\d+$/.test(height.trim()) &&
      Number(height) >= 80 &&
      Number(height) <= 250
    )
      ? "Height must be a whole number between 80 and 250 cm."
      : null;

  const set = (
    field: keyof MatchmakingProfileRequest,
    value: string | number | boolean | null,
  ) => {
    setForm((current) => ({ ...current, [field]: value }));
  };
  const single =
    (field: keyof MatchmakingProfileRequest) => (value: string | null) =>
      set(field, value);
  /** A yes/no answer kept as a boolean, or null when it is not given. */
  const yesNo = (
    field: "hasChildren" | "longDistanceRelationship" | "willingToRelocate",
  ) => ({
    options: YES_NO,
    value: form[field] == null ? null : form[field] ? "YES" : "NO",
    onChange: (value: string | null) =>
      set(field, value == null ? null : value === "YES"),
  });
  const submit = async () => {
    const parsedHeight = height.trim() ? Number(height) : null;
    if (!form.genderKey || !form.anonymousAlias.trim()) {
      setError("Gender and a nickname are required.");
      setTab(form.genderKey ? "identity" : "details");
      return;
    }
    if (heightProblem) {
      setError(heightProblem);
      setTab("details");
      return;
    }
    setError(null);
    if (!(await shared.save())) return;
    onSubmit({
      ...form,
      anonymousAlias: form.anonymousAlias.trim(),
      occupation: form.occupation?.trim() || null,
      bio: form.bio?.trim() || null,
      photosPublic: form.photosPublic && hasPhoto,
      heightCm: parsedHeight,
      status,
    });
  };

  return (
    <KeyboardAvoiding style={styles.root}>
      <PillTabBar
        tabs={EDIT_TABS}
        active={tab}
        onChange={(key) => setTab(key as EditTab)}
      />

      <View style={styles.progress}>
        <View
          style={[
            styles.progressTrack,
            { backgroundColor: theme.borderDefault },
          ]}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Profile completion"
          accessibilityValue={{ min: 0, max: 100, now: completion }}
        >
          <View
            style={[
              styles.progressFill,
              { width: `${completion}%`, backgroundColor: theme.brand },
            ]}
          />
        </View>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {completion}% complete
        </ThemedText>
      </View>

      <ScrollView
        style={styles.formScroll}
        contentContainerStyle={styles.formContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {tab === "identity" ? (
          <>
            <DatingGroup title="Nickname and bio">
              <View style={styles.fields}>
                <DatingInput
                  label="Nickname"
                  value={form.anonymousAlias}
                  maxLength={80}
                  onChangeText={(value) => set("anonymousAlias", value)}
                  hint="Pick a nickname that does not give away who you are."
                  required
                />
                <DatingBioField
                  label="Bio"
                  value={form.bio}
                  onChange={(value) => set("bio", value)}
                />
              </View>
            </DatingGroup>
            <DatingGroup title="Your avatar">
              <Card style={styles.avatarCard}>
                <ThemedText
                  style={TextStyles.caption}
                  themeColor="textSecondary"
                >
                  Shown instead of a photo while your photos are private.
                </ThemedText>
                <AvatarPicker
                  avatars={references.avatars ?? []}
                  value={form.avatarKey}
                  genderKey={form.genderKey}
                  onChange={(key) => set("avatarKey", key)}
                  disabled={saving}
                />
              </Card>
            </DatingGroup>
          </>
        ) : null}

        {tab === "details" ? (
          <>
            <DatingGroup title="You">
              <RowCard>
                <ChoiceRow
                  icon="person-outline"
                  label="Gender"
                  options={references.genders}
                  value={form.genderKey}
                  onChange={single("genderKey")}
                  required
                />
              </RowCard>
            </DatingGroup>

            <DatingGroup title="Background">
              <RowCard>
                <ChoiceRow
                  icon="globe-outline"
                  label="Nationality"
                  options={references.countries}
                  searchable
                  value={form.nationalityCountryId}
                  onChange={single("nationalityCountryId")}
                />
                <ChoiceRow
                  icon="moon-outline"
                  label="Religion"
                  options={references.religions}
                  searchable
                  value={form.religionId}
                  onChange={single("religionId")}
                />
                <ChoiceRow
                  icon="star-outline"
                  label="Religion importance"
                  options={profileChoices(references, "religionImportance")}
                  value={form.religionImportance}
                  onChange={single("religionImportance")}
                />
                <ChoiceRow
                  icon="school-outline"
                  label="Education"
                  options={profileChoices(references, "education")}
                  value={form.educationLevel}
                  onChange={single("educationLevel")}
                />
                <TextRow
                  icon="briefcase-outline"
                  label="Occupation"
                  value={form.occupation ?? ""}
                  maxLength={160}
                  onChangeText={(value) => set("occupation", value)}
                />
                <TextRow
                  icon="resize-outline"
                  label="Height (cm)"
                  value={height}
                  keyboardType="number-pad"
                  maxLength={3}
                  onChangeText={setHeight}
                  hint="Optional, 80–250 cm"
                  error={heightProblem}
                />
              </RowCard>
            </DatingGroup>

            <DatingGroup title="Relationship">
              <RowCard>
                <ChoiceRow
                  icon="heart-outline"
                  label="Intention"
                  options={profileChoices(references, "intentions")}
                  value={form.relationshipIntention}
                  onChange={single("relationshipIntention")}
                />
                <ChoiceRow
                  icon="people-outline"
                  label="Marital status"
                  options={profileChoices(references, "marital")}
                  value={form.maritalStatus}
                  onChange={single("maritalStatus")}
                />
                <ChoiceRow
                  icon="happy-outline"
                  label="I have children"
                  {...yesNo("hasChildren")}
                />
                <ChoiceRow
                  icon="sparkles-outline"
                  label="Wants children"
                  options={profileChoices(references, "wantsChildren")}
                  value={form.wantsChildren}
                  onChange={single("wantsChildren")}
                />
                <ChoiceRow
                  icon="calendar-outline"
                  label="Marriage timeline"
                  options={profileChoices(references, "timeline")}
                  value={form.marriageTimeline}
                  onChange={single("marriageTimeline")}
                />
                <ChoiceRow
                  icon="airplane-outline"
                  label="Long distance"
                  title="Open to a long-distance relationship"
                  {...yesNo("longDistanceRelationship")}
                />
                <ChoiceRow
                  icon="location-outline"
                  label="Willing to relocate"
                  {...yesNo("willingToRelocate")}
                />
              </RowCard>
            </DatingGroup>

            <SharedProfileFields
              state={shared}
              references={references}
              group="location"
              titled
            />
          </>
        ) : null}

        {tab === "photos" ? (
          <DatingGroup
            title="Your photos and videos"
            hint={
              form.photosPublic && hasPhoto
                ? "Everyone who sees your profile sees these."
                : "Private: only matches you swap photos with see these."
            }
          >
            <MatchmakingPhotoManager
              gallery={gallery}
              onChange={setGallery}
              disabled={saving}
            />
          </DatingGroup>
        ) : null}

        {tab === "lifestyle" ? (
          <>
            <DatingGroup
              title="Lifestyle"
              hint="A few everyday details help members understand what life with you looks like."
            >
              <RowCard>
                <ChoiceRow
                  icon="bonfire-outline"
                  label="Smoking"
                  options={profileChoices(references, "habits")}
                  value={form.smoking}
                  onChange={single("smoking")}
                />
                <ChoiceRow
                  icon="wine-outline"
                  label="Drinking"
                  options={profileChoices(references, "habits")}
                  value={form.drinking}
                  onChange={single("drinking")}
                />
                <ChoiceRow
                  icon="fitness-outline"
                  label="Activity level"
                  options={profileChoices(references, "activity")}
                  value={form.activityLevel}
                  onChange={single("activityLevel")}
                />
              </RowCard>
            </DatingGroup>
            <SharedProfileFields
              state={shared}
              references={references}
              group="compatibility"
              titled
            />
          </>
        ) : null}

        {tab === "privacy" ? (
          <DatingGroup
            title="Privacy"
            hint="What everyone in Dating can see about you."
          >
            <View style={styles.fields}>
              <PrivacyToggles value={form} hasPhoto={hasPhoto} onChange={set} />
            </View>
          </DatingGroup>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {/* Beside the button: the field it is about may be scrolled away. */}
        {error ? (
          <ThemedText
            style={TextStyles.caption}
            themeColor="danger"
            accessibilityRole="alert"
          >
            {error}
          </ThemedText>
        ) : null}
        <PrimaryButton
          label={submitLabel}
          onPress={() => void submit()}
          loading={saving || shared.saving}
          disabled={shared.saving || !shared.catalog}
        />
      </View>
    </KeyboardAvoiding>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fields: { gap: Spacing.three },
  progress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
  },
  progressTrack: {
    flex: 1,
    height: 4,
    borderRadius: BorderRadius.full,
    overflow: "hidden",
  },
  progressFill: { height: "100%", borderRadius: BorderRadius.full },
  formScroll: { flex: 1 },
  formContent: {
    padding: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.four,
  },
  avatarCard: { padding: Spacing.three, gap: Spacing.three },
  footer: { padding: Spacing.three, gap: Spacing.two },
});
