import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, usePreventRemove } from "expo-router";
import { ThemedText } from "@/components/themed-text";
import { KeyboardAvoiding } from "@/shared/components/keyboard-aware-scroll-view";
import { OptionSheetField } from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Toggle } from "@/shared/components/toggle";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { profileChoices } from "../types/matchmaking-options";
import type {
  MatchmakingProfile,
  MatchmakingProfileRequest,
  MatchmakingReferenceData,
} from "../types/matchmaking-types";
import { matchmakingError } from "../services/matchmaking-errors";
import { useProfileGallery } from "../hooks/use-profile-gallery";
import { AvatarPicker } from "./avatar-picker";
import { DatingBioField } from "./dating-bio-field";
import { DatingInput, DatingRow, RowCard } from "./dating-kit";
import { PrivacyToggles } from "./privacy-toggles";
import { MatchmakingPhotoManager } from "./photo-manager";
import { loadWizardDraft, saveWizardDraft } from "../utils/wizard-progress";
import {
  FieldLabel,
  GridItem,
  OptionCard,
  OptionCardGroup,
  OptionChips,
  OptionGrid,
  OptionRows,
  PrivacyNote,
  StepQuestion,
  StepTransition,
  WizardHeader,
} from "./wizard-ui";
import {
  profileRequestFrom,
  SharedProfileFields,
  useSharedProfileForm,
} from "./profile-form";

type IconName = keyof typeof Ionicons.glyphMap;

const GENDER_ICONS: Record<string, IconName> = {
  FEMALE: "woman-outline",
  MALE: "man-outline",
};

const INTENTION_ICONS: Record<string, IconName> = {
  MARRIAGE: "diamond-outline",
  SERIOUS_RELATIONSHIP: "heart-outline",
  LONG_TERM_DATING: "infinite-outline",
  NOT_SURE_YET: "sparkles-outline",
};

const STEPS = [
  {
    key: "gender",
    icon: "male-female-outline",
    title: "Which gender do you identify with?",
    description: "This appears on your Dating profile.",
  },
  {
    key: "alias",
    icon: "chatbubble-ellipses-outline",
    title: "Choose a nickname",
    description: "People in Dating see this name, not your real one.",
  },
  {
    key: "avatar",
    icon: "person-outline",
    title: "Pick your avatar",
    description: "It stands in for your photo until you decide to show it.",
  },
  {
    key: "intention",
    icon: "heart-outline",
    title: "What are you looking for?",
    description: "Optional — let people know what you hope to find.",
  },
  {
    key: "marital",
    icon: "person-outline",
    title: "What is your marital status?",
    description: "Pick the option that describes you best.",
  },
  {
    key: "children",
    icon: "people-outline",
    title: "A few questions about family",
    description: "Optional — share only what feels right.",
  },
  {
    key: "timeline",
    icon: "calendar-outline",
    title: "When do you hope to marry?",
    description: "Helps set expectations with candidates who share your goal.",
  },
  {
    key: "distance",
    icon: "airplane-outline",
    title: "Open to love across distance?",
    description: "Tell us how flexible you are about where you end up.",
  },
  {
    key: "origin",
    icon: "earth-outline",
    title: "Where are you from?",
    description: "Optional — share your nationality.",
  },
  {
    key: "faith",
    icon: "sparkles-outline",
    title: "Your faith",
    description: "Optional — religion matters differently to everyone.",
  },
  {
    key: "work",
    icon: "briefcase-outline",
    title: "Education and work",
    description: "A little about what you do and how far you studied.",
  },
  {
    key: "body",
    icon: "fitness-outline",
    title: "A little more about you",
    description: "Optional physical details candidates often ask about.",
  },
  {
    key: "habits",
    icon: "leaf-outline",
    title: "Your lifestyle",
    description: "Everyday habits — everything here is optional.",
  },
  {
    key: "about",
    icon: "chatbubble-outline",
    title: "Tell your story",
    description: "Optional — a few lines people read before they like you.",
  },
  {
    key: "compatibility",
    icon: "heart-half-outline",
    title: "What brings you together?",
    description:
      "Optional — interests and languages help people get to know you.",
  },
  {
    key: "location",
    icon: "location-outline",
    title: "Where is home right now?",
    description:
      "Use your existing country and city. Your exact location stays private.",
  },
  {
    key: "photos",
    icon: "camera-outline",
    title: "Add photos if you like",
    description:
      "Optional — they stay private until you show them or swap with a match.",
  },
  {
    key: "privacy",
    icon: "shield-checkmark-outline",
    title: "You stay in control",
    description: "Decide what everyone can see. You can change this any time.",
  },
  {
    key: "participation",
    icon: "compass-outline",
    title: "Ready for your next chapter?",
    description:
      "Dating is optional. Next, choose your preferences and preview your profile before activation.",
  },
] as const;

const STAGES = [
  { title: "Basic profile", start: 0, end: 14 },
  { title: "Location", start: 15, end: 15 },
  { title: "Photos", start: 16, end: 16 },
  { title: "Privacy", start: 17, end: 18 },
] as const;

const stageAt = (step: number) =>
  STAGES.findIndex((stage) => step >= stage.start && step <= stage.end);

/**
 * Guided step-by-step Dating profile creation — one or two questions per
 * screen so the form never feels like a wall of fields. The same request
 * shape as before is assembled locally and only submitted on the final step;
 * leaving mid-flow best-effort saves a server-side DRAFT so onboarding can
 * be resumed, and the furthest step is stored locally for the same reason.
 */
export function SetupWizard({
  profile,
  references,
  optIn,
  optInSaving,
  onOptInChange,
  saving,
  submitError,
  onSubmit,
  onSaveDraft,
  userId,
}: {
  profile: MatchmakingProfile | null;
  references: MatchmakingReferenceData;
  optIn: boolean;
  optInSaving: boolean;
  onOptInChange: (value: boolean) => void;
  saving: boolean;
  submitError: string | null;
  onSubmit: (request: MatchmakingProfileRequest) => Promise<boolean>;
  /** Best-effort silent draft save used when the user exits mid-flow. */
  onSaveDraft: (request: MatchmakingProfileRequest) => Promise<void>;
  userId: string | null;
}) {
  const theme = useTheme();
  const [step, setStep] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [form, setForm] = useState<MatchmakingProfileRequest>(() => ({
    ...profileRequestFrom(profile, references),
    // No silent defaults — required answers are explicit user choices.
    genderKey: profile?.genderKey ?? "",
    anonymousAlias: profile?.anonymousAlias ?? "",
    status: "DRAFT",
  }));
  const [height, setHeight] = useState(form.heightCm?.toString() ?? "");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  const submitted = useRef(false);
  const actionBusy = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const shared = useSharedProfileForm();
  const { restore: restoreShared } = shared;
  const { gallery, setGallery, hasPhoto } = useProfileGallery(
    profile,
    references,
  );
  const [galleryReady, setGalleryReady] = useState(() => profile != null);
  const gallerySyncing = useRef(false);

  const set = (
    field: keyof MatchmakingProfileRequest,
    value: string | number | boolean | null,
  ) => {
    setDirty(true);
    setForm((current) => ({ ...current, [field]: value }));
  };
  const single =
    (field: keyof MatchmakingProfileRequest) =>
    (value: string | null | string[]) => {
      set(field, Array.isArray(value) ? (value[0] ?? null) : value);
    };
  const updateHeight = (value: string) => {
    setDirty(true);
    setHeight(value);
  };

  const parsedHeight = height.trim() ? Number(height) : null;
  const heightInvalid =
    parsedHeight !== null &&
    (!Number.isInteger(parsedHeight) ||
      parsedHeight < 80 ||
      parsedHeight > 250);
  const last = step === STEPS.length - 1;

  const buildRequest = (): MatchmakingProfileRequest => ({
    ...form,
    anonymousAlias: form.anonymousAlias.trim(),
    occupation: form.occupation?.trim() || null,
    bio: form.bio?.trim() || null,
    photosPublic: form.photosPublic && hasPhoto,
    heightCm: parsedHeight,
    status: "DRAFT",
  });

  /** Minimum data a DRAFT save needs — mirrors backend required fields. */
  const canSaveDraft =
    Boolean(form.genderKey) &&
    Boolean(form.anonymousAlias.trim()) &&
    !heightInvalid;

  // Leaving mid-flow with usable answers → silently persist the draft, then
  // let the blocked navigation continue. On re-entry the draft restores all
  // answers and the stored step marker resumes where the user stopped.
  usePreventRemove(
    (dirty || shared.dirty) && canSaveDraft && !saving && !submitting,
    ({ repeat }) => {
      if (submitted.current) {
        repeat();
        return;
      }
      void Promise.resolve(onSaveDraft(buildRequest()))
        .catch(() => {})
        .finally(() => {
          setDirty(false);
          repeat();
        });
    },
  );

  // Resume — restore the step and the locally saved answers so even an app
  // kill mid-flow continues where it stopped. The server draft is only
  // written on leave/submit, so the local copy can be fresher.
  useEffect(() => {
    let active = true;
    void loadWizardDraft(userId).then((saved) => {
      if (!active) return;
      if (saved && (!profile || profile.status === "DRAFT")) {
        setForm((current) => ({ ...current, ...saved.request }));
        setHeight(saved.request.heightCm?.toString() ?? "");
        const keyedStep = STEPS.findIndex((item) => item.key === saved.stepKey);
        setStep(
          keyedStep >= 0 ? keyedStep : Math.min(saved.step, STEPS.length - 1),
        );
        if (saved.shared) restoreShared(saved.shared);
        // Restored answers are unsaved relative to the server — keep persisting.
        setDirty(true);
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [userId, profile, restoreShared]);

  // Persist every change locally — this is what survives an app close.
  useEffect(() => {
    if (hydrated && (dirty || shared.dirty) && !submitted.current) {
      void saveWizardDraft(userId, {
        step,
        stepKey: STEPS[step].key,
        request: { ...form, heightCm: heightInvalid ? null : parsedHeight },
        shared: shared.catalog ? shared.form : undefined,
      });
    }
  }, [
    hydrated,
    dirty,
    userId,
    step,
    form,
    parsedHeight,
    heightInvalid,
    shared.dirty,
    shared.form,
    shared.catalog,
  ]);

  // Photos step — photo endpoints need a server-side profile row, so persist
  // the draft once before the gallery manager starts attaching media.
  useEffect(() => {
    if (STEPS[step].key !== "photos" || galleryReady || !canSaveDraft) return;
    if (gallerySyncing.current) return;
    gallerySyncing.current = true;
    void Promise.resolve(onSaveDraft(buildRequest()))
      .then(() => setGalleryReady(true))
      .catch(() => {})
      .finally(() => {
        gallerySyncing.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, galleryReady, canSaveDraft]);

  /** Inline validation message for the current step, or null when it passes. */
  const stepProblem = (): string | null => {
    const key = STEPS[step].key;
    if (key === "gender" && !form.genderKey) {
      return "Choose your gender to continue.";
    }
    if (key === "alias" && !form.anonymousAlias.trim()) {
      return "Enter a nickname to continue.";
    }
    if (key === "body" && heightInvalid) {
      return "Height must be a whole number between 80 and 250 cm.";
    }
    if (key === "location" && !shared.form.currentCountryId) {
      return "Choose your current country to continue.";
    }
    // Photos are optional: without one the avatar is shown.
    return null;
  };

  /** Continue stays disabled while required answers are missing or invalid. */
  const blocked =
    Boolean(stepProblem()) ||
    saving ||
    optInSaving ||
    shared.saving ||
    submitting ||
    (last && !shared.catalog);

  const goTo = (nextStep: number) => {
    setDirection(nextStep > step ? 1 : -1);
    setError(null);
    setStep(nextStep);
  };

  const finish = async (exit: boolean) => {
    if (actionBusy.current) return;
    actionBusy.current = true;
    submitted.current = true;
    setSubmitting(true);
    try {
      await saveWizardDraft(userId, {
        step,
        stepKey: STEPS[step].key,
        request: buildRequest(),
        shared: shared.catalog ? shared.form : undefined,
      });
      if (!(await shared.save())) {
        submitted.current = false;
        return;
      }
      if (exit) {
        await onSaveDraft(buildRequest());
        setDirty(false);
        router.back();
      } else {
        const success = await onSubmit(buildRequest());
        submitted.current = success;
        if (success) {
          setDirty(false);
          await saveWizardDraft(userId, {
            step,
            stepKey: STEPS[step].key,
            request: buildRequest(),
            shared: shared.catalog ? shared.form : undefined,
            profileSaved: true,
          });
        }
      }
    } catch (cause) {
      submitted.current = false;
      setError(
        matchmakingError(
          cause,
          "Your answers could not be saved. Please retry.",
        ),
      );
    } finally {
      actionBusy.current = false;
      setSubmitting(false);
    }
  };

  const next = () => {
    if (blocked || actionBusy.current) return;
    const problem = stepProblem();
    if (problem) {
      setError(problem);
      return;
    }
    if (!last) {
      goTo(step + 1);
      return;
    }
    void finish(false);
  };

  const back = () => {
    if (step > 0) {
      goTo(step - 1);
      return;
    }
    safeBackOrHome();
  };

  const raised = { backgroundColor: theme.surfaceRaised };
  const content: Record<string, React.ReactNode> = {
    gender: (
      <OptionCardGroup
        options={references.genders.map((gender) => ({
          value: gender.id,
          label: gender.label,
          icon: GENDER_ICONS[gender.id] ?? "person-outline",
        }))}
        value={form.genderKey}
        onChange={(genderKey) => set("genderKey", genderKey)}
        placeholder="Gender"
      />
    ),
    alias: (
      <>
        <DatingInput
          label="Nickname"
          value={form.anonymousAlias}
          maxLength={80}
          placeholder="e.g. Moon traveller"
          required
          onChangeText={(value) => set("anonymousAlias", value)}
        />
        <PrivacyNote>
          Avoid your full name or a handle you use elsewhere. Matches see this
          nickname too, unless you choose to show your real name.
        </PrivacyNote>
      </>
    ),
    avatar: (
      <AvatarPicker
        avatars={references.avatars ?? []}
        value={form.avatarKey}
        genderKey={form.genderKey}
        onChange={(key) => set("avatarKey", key)}
      />
    ),
    intention: (
      <OptionCardGroup
        options={profileChoices(references, "intentions").map((option) => ({
          value: option.value,
          label: option.label,
          icon: INTENTION_ICONS[option.value] ?? "heart-outline",
        }))}
        value={form.relationshipIntention}
        onChange={(relationshipIntention) =>
          set("relationshipIntention", relationshipIntention)
        }
        clearable
        placeholder="Relationship intention"
      />
    ),
    marital: (
      <OptionRows
        label="Marital status"
        options={profileChoices(references, "marital")}
        value={form.maritalStatus}
        onChange={single("maritalStatus")}
      />
    ),
    children: (
      <>
        <View style={styles.fieldGroup}>
          <FieldLabel label="Do you have children?" />
          <OptionGrid>
            <GridItem>
              <OptionCard
                icon="checkmark"
                label="Yes"
                selected={form.hasChildren === true}
                accessibilityLabel="Have children: Yes"
                onPress={() =>
                  set("hasChildren", form.hasChildren === true ? null : true)
                }
              />
            </GridItem>
            <GridItem>
              <OptionCard
                icon="close"
                label="No"
                selected={form.hasChildren === false}
                accessibilityLabel="Have children: No"
                onPress={() =>
                  set("hasChildren", form.hasChildren === false ? null : false)
                }
              />
            </GridItem>
          </OptionGrid>
        </View>
        <OptionChips
          label="Would you like children?"
          options={profileChoices(references, "wantsChildren")}
          value={form.wantsChildren}
          onChange={single("wantsChildren")}
        />
      </>
    ),
    timeline: (
      <OptionRows
        label="Marriage timeline"
        options={profileChoices(references, "timeline")}
        value={form.marriageTimeline}
        onChange={single("marriageTimeline")}
      />
    ),
    distance: (
      <>
        {(["longDistanceRelationship", "willingToRelocate"] as const).map(
          (field) => (
            <OptionChips
              key={field}
              label={
                field === "longDistanceRelationship"
                  ? "Open to a long-distance relationship"
                  : "Willing to relocate"
              }
              options={[
                { value: "YES", label: "Yes" },
                { value: "NO", label: "No" },
              ]}
              value={form[field] == null ? null : form[field] ? "YES" : "NO"}
              onChange={(value) =>
                set(field, value == null ? null : value === "YES")
              }
            />
          ),
        )}
      </>
    ),
    origin: (
      <OptionSheetField
        label="Nationality"
        title="Nationality"
        options={references.countries}
        value={form.nationalityCountryId}
        onChange={single("nationalityCountryId")}
        searchable
        placeholder="Select nationality"
        inputStyle={raised}
      />
    ),
    faith: (
      <>
        <OptionSheetField
          label="Religion"
          options={references.religions}
          value={form.religionId}
          onChange={single("religionId")}
          searchable
          placeholder="Select religion"
          inputStyle={raised}
        />
        <OptionChips
          label="How important is religion to you?"
          options={profileChoices(references, "religionImportance")}
          value={form.religionImportance}
          onChange={single("religionImportance")}
        />
      </>
    ),
    work: (
      <>
        <OptionChips
          label="Education"
          options={profileChoices(references, "education")}
          value={form.educationLevel}
          onChange={single("educationLevel")}
        />
        <DatingInput
          label="Occupation"
          value={form.occupation ?? ""}
          maxLength={160}
          placeholder="e.g. Software engineer"
          onChangeText={(value) => set("occupation", value)}
        />
      </>
    ),
    body: (
      <>
        <DatingInput
          label="Height"
          value={height}
          keyboardType="number-pad"
          maxLength={3}
          placeholder="170"
          hint="Optional, 80–250 cm"
          error={
            heightInvalid
              ? "Height must be a whole number between 80 and 250 cm."
              : null
          }
          onChangeText={updateHeight}
          endAdornment={<ThemedText themeColor="textSecondary">cm</ThemedText>}
        />
        <OptionChips
          label="Activity level"
          options={profileChoices(references, "activity")}
          value={form.activityLevel}
          onChange={single("activityLevel")}
        />
      </>
    ),
    habits: (
      <>
        <OptionChips
          label="Smoking"
          options={profileChoices(references, "habits")}
          value={form.smoking}
          onChange={single("smoking")}
        />
        <OptionChips
          label="Drinking"
          options={profileChoices(references, "habits")}
          value={form.drinking}
          onChange={single("drinking")}
        />
      </>
    ),
    photos: (
      <>
        {galleryReady ? (
          <MatchmakingPhotoManager gallery={gallery} onChange={setGallery} />
        ) : (
          <View style={styles.loading}>
            <ActivityIndicator color={theme.brand} />
          </View>
        )}
        <PrivacyNote>
          Nobody sees these until you show your photos to everyone, or agree to
          swap photos with a match.
        </PrivacyNote>
      </>
    ),
    about: (
      <DatingBioField value={form.bio} onChange={(bio) => set("bio", bio)} />
    ),
    compatibility: (
      <SharedProfileFields
        state={shared}
        references={references}
        group="compatibility"
      />
    ),
    location: (
      <SharedProfileFields
        state={shared}
        references={references}
        group="location"
      />
    ),
    privacy: <PrivacyToggles value={form} hasPhoto={hasPhoto} onChange={set} />,
    participation: (
      <>
        <RowCard>
          <DatingRow
            icon="compass-outline"
            title="Allow Matchmaking discovery"
            subtitle="Required for activation. You can pause or delete your profile later."
            trailing={
              <Toggle
                value={optIn}
                disabled={optInSaving}
                onValueChange={onOptInChange}
                accessibilityLabel="Allow Matchmaking discovery"
              />
            }
          />
        </RowCard>
        <PrivacyNote icon="shield-checkmark-outline">
          You can pause discovery at any time. Mutual likes open a conversation,
          and reporting and blocking are always available.
        </PrivacyNote>
      </>
    ),
  };

  if (!hydrated) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme.brand} />
      </View>
    );
  }

  const current = STEPS[step];
  const stage = STAGES[stageAt(step)];
  const message = error ?? submitError ?? shared.error;
  return (
    <KeyboardAvoiding style={styles.root}>
      <WizardHeader
        step={stageAt(step)}
        total={5}
        onBack={() => {
          if (!saving && !submitting && !shared.saving) back();
        }}
      />
      <StepTransition step={step} direction={direction}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <StepQuestion
            icon={current.icon}
            stage={stage.title}
            question={
              stage.start === 0
                ? { number: step + 1, total: stage.end + 1 }
                : undefined
            }
            title={current.title}
            description={current.description}
          />
          <View
            style={styles.answers}
            pointerEvents={submitting || saving ? "none" : "auto"}
          >
            {content[current.key]}
          </View>
          {message ? (
            <ThemedText
              themeColor="error"
              style={styles.error}
              accessibilityRole="alert"
            >
              {message}
            </ThemedText>
          ) : null}
        </ScrollView>
      </StepTransition>
      <View style={styles.footer}>
        {canSaveDraft && !last ? (
          <PrimaryButton
            label="Save & exit"
            variant="outline"
            style={styles.footerExit}
            disabled={blocked || !shared.catalog}
            onPress={() => void finish(true)}
          />
        ) : null}
        <PrimaryButton
          label={last ? "Save and set preferences" : "Continue"}
          onPress={next}
          loading={saving || submitting}
          disabled={blocked}
          style={styles.footerContinue}
        />
      </View>
    </KeyboardAvoiding>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: {
    flex: 1,
    minHeight: 128,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    padding: Spacing.four,
    paddingTop: 12,
    paddingBottom: Spacing.five,
    gap: Spacing.four,
    flexGrow: 1,
  },
  answers: { gap: Spacing.four },
  fieldGroup: { gap: Spacing.two },
  error: { fontSize: 13 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  footerExit: { minWidth: 0, paddingHorizontal: Spacing.four },
  footerContinue: { flex: 1, minWidth: 0, paddingHorizontal: Spacing.three },
});
