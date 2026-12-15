/**
 * CreateEventScreen — multi-step event creation wizard.
 * Route: /(app)/events/create
 * Steps: Audience (community/organizer/topic) → Details (form) → Review.
 * Publishes directly, or saves as a draft for later publishing.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { createBusinessApi } from "@/features/business/services/business-api";
import type { BusinessAccount } from "@/features/business/types/business-types";
import { CommunityAudienceSelector } from "@/features/communities/components/community-audience-selector";
import { useJoinedCommunities } from "@/features/communities/hooks/use-joined-communities";
import type {
  CommunityRef,
  CommunityTargeting,
} from "@/features/communities/types/community-targeting.types";
import { validateTargeting } from "@/features/communities/utils/community-targeting.utils";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { useDiscardGuard } from "@/features/business-directory/hooks/use-discard-guard";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import {
  coverFailureMessage,
  CoverUploadError,
  EventForm,
  initialFormState,
  uploadCover,
  validateEventFormFields,
  EVENT_AUDIENCE_LABELS,
  EVENT_AUDIENCE_MODES,
} from "../components/event-form";
import type { EventFormState } from "../components/event-form";
import type {
  EventCategory,
  VisibilityScope,
} from "../types/event-types";
import { formatEventDate, zonedToUtc } from "../utils/event-time";
import {
  DRAFT_EXPLANATION,
  PUBLISH_EXPLANATION,
  visibilitySummary,
} from "../utils/event-form-copy";

type Step = 0 | 1 | 2;
const STEP_TITLES = ["Audience", "Details", "Review"] as const;
const STEP_CONTENT = [
  {
    eyebrow: "SET THE SCENE",
    title: "Who is this event for?",
    description: "Choose a community and how you want to host.",
    icon: "people-outline",
  },
  {
    eyebrow: "MAKE IT YOURS",
    title: "Bring your event to life",
    description: "Share the details people need to join with confidence.",
    icon: "create-outline",
  },
  {
    eyebrow: "FINAL CHECK",
    title: "Looking good!",
    description: "Review everything, then publish or save it for later.",
    icon: "checkmark-done-outline",
  },
] as const satisfies readonly {
  eyebrow: string;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}[];

export default function CreateEventScreen() {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);
  const businessApi = React.useMemo(
    () => createBusinessApi(apiClient),
    [apiClient],
  );

  const [step, setStep] = useState<Step>(0);
  const [form, setForm] = useState<EventFormState>(initialFormState);
  const [pristine] = useState<EventFormState>(initialFormState);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Field problems only show after the first "Continue", then follow the form live.
  const [showErrors, setShowErrors] = useState(false);
  const [errorToken, setErrorToken] = useState(0);
  const [coverError, setCoverError] = useState<string | null>(null);
  // Snapshot when the review step opens: "passed" only needs an approximate clock.
  const [reviewNow, setReviewNow] = useState(0);
  // A cover already uploaded for this image is reused when a retry follows a failed save.
  const uploadedCover = useRef<{ uri: string; mediaId: string } | null>(null);
  const lastWasDraft = useRef(false);
  const fieldErrors = useMemo(
    () => (showErrors ? validateEventFormFields(form) : {}),
    [showErrors, form],
  );

  // ---- audience step state ----
  // The organising community is one of the user's ACTIVE memberships — the
  // selector derives that list from the session (no extra fetches).
  const joined = useJoinedCommunities();
  const [audience, setAudience] = useState<CommunityTargeting | null>(() =>
    session?.activeCommunityId
      ? { mode: "PRIMARY_COMMUNITY", communityId: session.activeCommunityId }
      : null,
  );
  const [community, setCommunity] = useState<CommunityRef | null>(
    () =>
      joined.communities.find(
        (c) => c.id === session?.activeCommunityId,
      ) ?? null,
  );
  const communityId = community?.id ?? null;
  const [accounts, setAccounts] = useState<BusinessAccount[]>([]);
  const [businessAccountId, setBusinessAccountId] = useState<string | null>(
    null,
  );
  const [topics, setTopics] = useState<{ id: string; name: string }[]>([]);
  const [topicCategoryId, setTopicCategoryId] = useState<string | null>(null);
  const [categories, setCategories] = useState<EventCategory[]>([]);
  const [audienceLoading, setAudienceLoading] = useState(true);

  // Business accounts + event categories (community options come from session).
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      businessApi.accounts().catch(() => ({ items: [] })),
      eventApi.categories().catch(() => ({ items: [] })),
    ])
      .then(([accountsRes, categoriesRes]) => {
        if (cancelled) return;
        setAccounts(accountsRes.items.filter((a) => a.status === "ACTIVE"));
        setCategories(categoriesRes.items);
        setAudienceLoading(false);
      })
      .catch(() => {
        if (!cancelled) setAudienceLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- memberships/actors load once per mount
  }, []);

  // Topic categories depend on the chosen community's destination country.
  const selectedCommunity = community;
  useEffect(() => {
    const countryId = selectedCommunity?.destinationCountryId;
    let cancelled = false;
    // State updates stay in promise continuations (set-state-in-effect).
    Promise.resolve()
      .then(() =>
        countryId
          ? eventApi.topicCategories(countryId)
          : { items: [] as { id: string; name: string }[] },
      )
      .then((r) => {
        if (!cancelled) setTopics(r.items);
      })
      .catch(() => {
        if (!cancelled) setTopics([]);
      });
    return () => {
      cancelled = true;
    };
  }, [eventApi, selectedCommunity?.destinationCountryId]);

  const onChange = useCallback((patch: Partial<EventFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if ("cover" in patch) setCoverError(null);
  }, []);

  const dirty =
    JSON.stringify({ ...form, cover: form.cover?.uri ?? null }) !==
    JSON.stringify({ ...pristine, cover: null });
  useDiscardGuard(dirty, submitting);

  /**
   * Maps the audience targeting onto the event contract: the radio decides the
   * distribution scope; the host stays the active community for the dynamic
   * scopes and becomes the first pick under SELECTED_COMMUNITIES. Changing the
   * host also resets the optional topic selection (it is country-scoped) —
   * done in the handler, not an effect (set-state-in-effect).
   */
  const onAudienceChange = useCallback(
    (t: CommunityTargeting) => {
      setAudience(t);
      const refFor = (id: string | undefined) =>
        joined.communities.find((c) => c.id === id) ?? null;
      const activeRef = refFor(session?.activeCommunityId ?? undefined);
      let host: CommunityRef | null;
      let scope: VisibilityScope;
      let communityIds: string[] = [];
      switch (t.mode) {
        case "PRIMARY_COMMUNITY":
          host = refFor(t.communityId) ?? activeRef;
          scope = "COMMUNITY";
          break;
        case "ALL_SAME_ORIGIN":
          host = activeRef;
          scope = "ORIGIN";
          break;
        case "ALL_SAME_CURRENT_COUNTRY":
          host = activeRef;
          scope = "COUNTRY";
          break;
        case "SELECTED_COMMUNITIES":
          communityIds = t.communityIds;
          host = refFor(t.communityIds[0]) ?? activeRef;
          scope = "SELECTED_COMMUNITIES";
          break;
      }
      setCommunity((prev) => {
        if (prev?.id !== host?.id) setTopicCategoryId(null);
        return host;
      });
      onChange({ visibilityScope: scope, communityIds });
    },
    [joined.communities, session?.activeCommunityId, onChange],
  );

  const next = useCallback(() => {
    if (step === 0) {
      const targetingError = validateTargeting(audience);
      if (targetingError || !communityId) {
        setError(
          targetingError ??
              "Choose the community this event belongs to.",
        );
        return;
      }
    }
    if (step === 1) {
      const problems = validateEventFormFields(form);
      if (Object.keys(problems).length > 0) {
        setShowErrors(true);
        setErrorToken((t) => t + 1);
        setError("Some details need your attention. Check the fields marked in red.");
        return;
      }
      const startsAt = zonedToUtc(
        form.startDate,
        form.startTime,
        form.timezone,
      );
      if (!startsAt) {
        setError("That date or time isn't valid. Choose it again.");
        return;
      }
    }
    setError(null);
    if (step === 1) setReviewNow(Date.now());
    setStep((s) => (s < 2 ? ((s + 1) as Step) : s));
  }, [step, communityId, form, audience]);

  const submit = useCallback(
    async (draft: boolean, opts: { skipCover?: boolean } = {}) => {
      if (submitting || !communityId) return;
      lastWasDraft.current = draft;
      if (Object.keys(validateEventFormFields(form)).length > 0) {
        // Something changed since the Details step: send them back to fix it.
        setShowErrors(true);
        setErrorToken((t) => t + 1);
        setError("Some details need your attention. Check the fields marked in red.");
        setStep(1);
        return;
      }
      setSubmitting(true);
      setError(null);
      setCoverError(null);
      try {
        const startsAt = zonedToUtc(
          form.startDate,
          form.startTime,
          form.timezone,
        );
        let endsAt: Date | null = null;
        if (form.hasEnd) {
          endsAt = zonedToUtc(form.endDate, form.endTime, form.timezone);
        }
        if (!startsAt || (form.hasEnd && !endsAt)) {
          setError("That date or time isn't valid. Go back and choose it again.");
          return;
        }
        if (endsAt && endsAt.getTime() <= startsAt.getTime()) {
          setError("The end must be after the start. Go back and fix the times.");
          return;
        }
        if (startsAt.getTime() <= Date.now() && !draft) {
          setError("The start has already passed. Go back and pick a later time, or save this as a draft.");
          return;
        }
        let coverMediaId: string | undefined;
        if (form.cover && !opts.skipCover) {
          const cached = uploadedCover.current;
          if (cached && cached.uri === form.cover.uri) {
            coverMediaId = cached.mediaId;
          } else {
            try {
              coverMediaId = await uploadCover(apiClient, form.cover);
              uploadedCover.current = { uri: form.cover.uri, mediaId: coverMediaId };
            } catch (coverErr) {
              const message = coverFailureMessage(coverErr);
              setCoverError(message);
              setError(message);
              return;
            }
          }
        }
        const created = await eventApi.createEvent({
          communityId,
          visibilityScope: form.visibilityScope,
          publicListing:
            form.visibilityScope === "COUNTRY" && form.publicListing ? true : undefined,
          communityIds:
            form.visibilityScope === "SELECTED_COMMUNITIES"
              ? form.communityIds
              : undefined,
          categoryId: form.categoryId as string,
          countryTopicCategoryId: topicCategoryId ?? undefined,
          title: form.title.trim(),
          description: form.description.trim(),
          eventMode: form.eventMode,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt ? endsAt.toISOString() : undefined,
          timezone: form.timezone.trim(),
          locationName:
            form.eventMode === "IN_PERSON"
              ? form.locationName.trim()
              : undefined,
          externalUrl:
            form.eventMode === "ONLINE_EXTERNAL"
              ? form.externalUrl.trim()
              : undefined,
          capacity: form.capacity.trim() ? Number(form.capacity) : undefined,
          coverMediaId,
          businessAccountId: businessAccountId ?? undefined,
          draft,
        });
        if (draft) {
          Alert.alert(
            "Draft saved",
            "You can publish it later from My events.",
          );
          safeBack();
        } else {
          router.replace(`/(app)/events/${created.event.id}` as never);
        }
      } catch (e) {
        setError(
          e instanceof CoverUploadError
            ? e.message
            : ApiError.isApiError(e)
              ? e.userMessage
              : "We couldn't create the event. Check your connection and try again.",
        );
      } finally {
        setSubmitting(false);
      }
    },
    [
      submitting,
      communityId,
      form,
      topicCategoryId,
      businessAccountId,
      eventApi,
      apiClient,
      router,
    ],
  );

  const publishLabel = submitting ? "Creating…" : "Create event";

  const reviewRows = useMemo(() => {
    const startsAt = zonedToUtc(form.startDate, form.startTime, form.timezone);
    const endsAt = form.hasEnd
      ? zonedToUtc(form.endDate, form.endTime, form.timezone)
      : null;
    const categoryName =
      categories.find((c) => c.id === form.categoryId)?.displayName ?? "—";
    const organizerName = businessAccountId
      ? (accounts.find((a) => a.id === businessAccountId)?.accountName ??
        "Business account")
      : "You (personal)";
    return [
      ["Community", selectedCommunity?.name ?? "—"],
      ["Organizer", organizerName],
      [
        "Who can see it",
        visibilitySummary(
          form.visibilityScope,
          selectedCommunity?.name,
          form.communityIds.length,
        ),
      ],
      ["Topic", topics.find((t) => t.id === topicCategoryId)?.name ?? "None"],
      ["Category", categoryName],
      ["Title", form.title.trim() || "—"],
      [
        "When",
        startsAt ? formatEventDate(startsAt.toISOString(), form.timezone) : "—",
      ],
      [
        "Ends",
        endsAt ? formatEventDate(endsAt.toISOString(), form.timezone) : "—",
      ],
      ["Timezone", form.timezone],
      [
        form.eventMode === "IN_PERSON" ? "Location" : "Link",
        form.eventMode === "IN_PERSON"
          ? form.locationName.trim() || "—"
          : form.externalUrl.trim() || "—",
      ],
      ["Capacity", form.capacity.trim() || "Unlimited"],
    ] as [string, string][];
  }, [
    form,
    categories,
    accounts,
    businessAccountId,
    selectedCommunity,
    topics,
    topicCategoryId,
  ]);

  const startsAtMs = zonedToUtc(form.startDate, form.startTime, form.timezone)?.getTime();
  const startPassed = step === 2 && reviewNow > 0 && startsAtMs != null && startsAtMs <= reviewNow;

  const createWithoutCover = useCallback(() => {
    setForm((prev) => ({ ...prev, cover: null }));
    setCoverError(null);
    uploadedCover.current = null;
    void submit(lastWasDraft.current, { skipCover: true });
  }, [submit]);

  const stepContent = STEP_CONTENT[step];
  const visibleReviewRows = reviewRows.filter(([label]) => label !== "Title");
  const categoryName =
    categories.find((category) => category.id === form.categoryId)
      ?.displayName ?? "Event";

  return (
    <ThemedView style={s.root}>
      <StatusBar style="auto" />
      <SafeAreaView
        style={s.safeArea}
        edges={["top", "bottom", "left", "right"]}
      >
        <View style={s.header}>
          <Pressable
            onPress={() =>
              step === 0 ? safeBack() : setStep((step - 1) as Step)
            }
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={step === 0 ? "Go back" : "Previous step"}
            style={({ pressed }) => [
              s.headerButton,
              { backgroundColor: theme.background, borderColor: theme.border },
              pressed && s.pressed,
            ]}
          >
            <Ionicons name="chevron-back" size={22} color={theme.text} />
          </Pressable>
          <View style={s.headerCopy}>
            <ThemedText style={s.headerTitle}>Create event</ThemedText>
            <ThemedText style={s.headerSubtitle} themeColor="textSecondary">
              Step {step + 1} of 3
            </ThemedText>
          </View>
          <View
            style={[s.stepCount, { backgroundColor: theme.primarySurface }]}
          >
            <ThemedText style={[s.stepCountText, { color: theme.primary }]}>
              {step + 1}/3
            </ThemedText>
          </View>
        </View>

        <StepProgress current={step} />

        <View style={[s.intro, { backgroundColor: theme.primarySurface }]}>
          <View style={[s.introIcon, { backgroundColor: theme.background }]}>
            <Ionicons name={stepContent.icon} size={24} color={theme.primary} />
          </View>
          <View style={s.introCopy}>
            <ThemedText style={[s.introEyebrow, { color: theme.primary }]}>
              {stepContent.eyebrow}
            </ThemedText>
            <ThemedText style={s.introTitle}>{stepContent.title}</ThemedText>
            <ThemedText style={s.introDescription} themeColor="textSecondary">
              {stepContent.description}
            </ThemedText>
          </View>
        </View>

        <KeyboardAvoidingView
          style={s.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
        {step === 0 && (
          <ScrollView
            contentContainerStyle={s.stepContent}
            showsVerticalScrollIndicator={false}
            // The audience, host and topic pickers open sheets (with search boxes) from inside this
            // ScrollView; without "handled" the first tap on a sheet row only closed the keyboard.
            keyboardShouldPersistTaps="handled"
          >
            <PickerSection
              icon="earth-outline"
              title="Audience"
              subtitle="Choose who can see and join this event."
            >
              {joined.loading || audienceLoading ? (
                <View style={s.loadingRow}>
                  <ActivityIndicator size="small" color={theme.primary} />
                  <ThemedText themeColor="textSecondary" style={s.loadingText}>
                    Loading your communities…
                  </ThemedText>
                </View>
              ) : joined.communities.length === 0 ? (
                <ThemedText themeColor="textSecondary" style={s.emptyText}>
                  You are not a member of any community.
                </ThemedText>
              ) : (
                <CommunityAudienceSelector
                  value={audience}
                  onChange={onAudienceChange}
                  modes={EVENT_AUDIENCE_MODES}
                  labels={{
                    ...EVENT_AUDIENCE_LABELS,
                    SELECTED_COMMUNITIES: {
                      label: "Select communities",
                      description:
                        "Pick one or more of your communities — the first becomes the organising community.",
                    },
                  }}
                  communities={joined.communities}
                  pickerTitle="Choose communities"
                />
              )}
            </PickerSection>

            <PickerSection
              icon="sparkles-outline"
              title="Host as"
              subtitle="Publish personally or for a business you manage."
            >
              {needsOptionSheet(accounts.length + 1) ? (
                <OptionSheetField
                  title="Host as"
                  options={accounts.map((account) => ({
                    id: account.id,
                    label: account.accountName,
                    sublabel: account.role,
                    icon: "briefcase-outline",
                  }))}
                  value={businessAccountId}
                  onChange={setBusinessAccountId}
                  clearLabel="You (personal)"
                  placeholder="You (personal)"
                />
              ) : (
                <>
                  <OptionRow
                    icon="person-outline"
                    label="You (personal)"
                    sublabel="Your personal profile"
                    selected={businessAccountId === null}
                    onPress={() => setBusinessAccountId(null)}
                  />
                  {accounts.map((account) => (
                    <OptionRow
                      key={account.id}
                      icon="briefcase-outline"
                      label={account.accountName}
                      sublabel={account.role}
                      selected={businessAccountId === account.id}
                      onPress={() => setBusinessAccountId(account.id)}
                    />
                  ))}
                </>
              )}
            </PickerSection>

            {topics.length > 0 && (
              <PickerSection
                icon="pricetag-outline"
                title="Topic (optional)"
                subtitle="Help the right people discover your event."
              >
                {needsOptionSheet(topics.length + 1) ? (
                  <OptionSheetField
                    title="Topic"
                    options={topics.map((topic) => ({
                      id: topic.id,
                      label: topic.name,
                      icon: "pricetag-outline",
                    }))}
                    value={topicCategoryId}
                    onChange={setTopicCategoryId}
                    clearLabel="None"
                    placeholder="None"
                  />
                ) : (
                  <>
                    <OptionRow
                      icon="remove-circle-outline"
                      label="None"
                      selected={topicCategoryId === null}
                      onPress={() => setTopicCategoryId(null)}
                    />
                    {topics.map((topic) => (
                      <OptionRow
                        key={topic.id}
                        icon="pricetag-outline"
                        label={topic.name}
                        selected={topicCategoryId === topic.id}
                        onPress={() => setTopicCategoryId(topic.id)}
                      />
                    ))}
                  </>
                )}
              </PickerSection>
            )}
          </ScrollView>
        )}

        {step === 1 && (
          <View style={s.formWrap}>
            <EventForm
              state={form}
              onChange={onChange}
              organisingCommunity={community}
              hideVisibilityScope
              errors={fieldErrors}
              scrollToErrorToken={errorToken}
              coverError={coverError}
            />
          </View>
        )}

        {step === 2 && (
          <ScrollView
            contentContainerStyle={s.stepContent}
            showsVerticalScrollIndicator={false}
          >
            <View
              style={[
                s.reviewHero,
                {
                  borderColor: theme.border,
                  backgroundColor: theme.background,
                },
              ]}
            >
              {form.cover ? (
                <Image
                  source={{ uri: form.cover.uri }}
                  style={s.reviewCover}
                  accessibilityLabel="Selected cover image"
                />
              ) : (
                <View
                  style={[
                    s.reviewCover,
                    s.reviewCoverEmpty,
                    { backgroundColor: theme.primarySurface },
                  ]}
                >
                  <Ionicons
                    name="calendar-outline"
                    size={40}
                    color={theme.primary}
                  />
                </View>
              )}
              <View style={s.reviewHeroBody}>
                <View
                  style={[
                    s.categoryBadge,
                    { backgroundColor: theme.primarySurface },
                  ]}
                >
                  <ThemedText
                    style={[s.categoryBadgeText, { color: theme.primary }]}
                  >
                    {categoryName}
                  </ThemedText>
                </View>
                <ThemedText style={s.reviewTitle}>
                  {form.title.trim() || "Untitled event"}
                </ThemedText>
                <View style={s.reviewDateRow}>
                  <Ionicons
                    name="time-outline"
                    size={17}
                    color={theme.primary}
                  />
                  <ThemedText style={s.reviewDate} themeColor="textSecondary">
                    {reviewRows.find(([label]) => label === "When")?.[1] ?? "—"}
                  </ThemedText>
                </View>
              </View>
            </View>

            <View
              style={[
                s.reviewCard,
                {
                  borderColor: theme.border,
                  backgroundColor: theme.background,
                },
              ]}
            >
              <View style={s.reviewCardHeader}>
                <ThemedText style={s.reviewCardTitle}>Event summary</ThemedText>
                <Pressable
                  onPress={() => setStep(1)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit event details"
                  hitSlop={8}
                  style={({ pressed }) => pressed && s.pressed}
                >
                  <ThemedText style={[s.editLink, { color: theme.primary }]}>
                    Edit details
                  </ThemedText>
                </Pressable>
              </View>
              {visibleReviewRows.map(([label, value], index) => (
                <View
                  key={label}
                  style={[
                    s.reviewRow,
                    { borderBottomColor: theme.border },
                    index === visibleReviewRows.length - 1 && s.reviewRowLast,
                  ]}
                >
                  <ThemedText style={s.reviewLabel} themeColor="textSecondary">
                    {label}
                  </ThemedText>
                  <ThemedText style={s.reviewValue}>
                    {value}
                  </ThemedText>
                </View>
              ))}
            </View>

            {form.description.trim().length > 0 && (
              <View
                style={[
                  s.reviewCard,
                  {
                    borderColor: theme.border,
                    backgroundColor: theme.background,
                  },
                ]}
              >
                <ThemedText style={s.reviewCardTitle}>
                  About this event
                </ThemedText>
                <ThemedText
                  style={s.reviewDescription}
                  themeColor="textSecondary"
                >
                  {form.description.trim()}
                </ThemedText>
              </View>
            )}

            {startPassed && (
              <View
                style={[s.reviewNote, { backgroundColor: theme.warningSurface }]}
                accessibilityRole="alert"
              >
                <Ionicons
                  name="time-outline"
                  size={20}
                  color={theme.warning}
                />
                <ThemedText style={s.reviewNoteText}>
                  The start time has already passed, so this can only be saved
                  as a draft. Go back and pick a later time to publish it.
                </ThemedText>
              </View>
            )}

            <View
              style={[
                s.reviewNote,
                { backgroundColor: theme.backgroundElement },
              ]}
            >
              <Ionicons
                name="shield-checkmark-outline"
                size={20}
                color={theme.primary}
              />
              <View style={s.reviewNoteCopy}>
                <ThemedText style={s.reviewNoteText} themeColor="textSecondary">
                  {PUBLISH_EXPLANATION}
                </ThemedText>
                <ThemedText style={s.reviewNoteText} themeColor="textSecondary">
                  {DRAFT_EXPLANATION}
                </ThemedText>
              </View>
            </View>
          </ScrollView>
        )}

        {error && (
          <View
            style={[s.errorRow, { backgroundColor: theme.errorSurface }]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <Ionicons name="alert-circle" size={19} color={theme.error} />
            <View style={s.errorBody}>
              <ThemedText style={[s.errorText, { color: theme.error }]}>
                {error}
              </ThemedText>
              {coverError && !submitting && (
                <View style={s.errorActions}>
                  <Pressable
                    onPress={() => void submit(lastWasDraft.current)}
                    accessibilityRole="button"
                    accessibilityLabel="Try the cover upload again"
                    style={({ pressed }) => [
                      s.errorAction,
                      { borderColor: theme.error },
                      pressed && s.pressed,
                    ]}
                  >
                    <ThemedText style={[s.errorActionText, { color: theme.error }]}>
                      Try again
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    onPress={createWithoutCover}
                    accessibilityRole="button"
                    accessibilityLabel="Create the event without a cover"
                    style={({ pressed }) => [
                      s.errorAction,
                      { borderColor: theme.error },
                      pressed && s.pressed,
                    ]}
                  >
                    <ThemedText style={[s.errorActionText, { color: theme.error }]}>
                      Continue without a cover
                    </ThemedText>
                  </Pressable>
                </View>
              )}
            </View>
          </View>
        )}

        <View
          style={[
            s.actions,
            { borderTopColor: theme.border, backgroundColor: theme.background },
          ]}
        >
          {step < 2 ? (
            <Pressable
              onPress={next}
              accessibilityRole="button"
              accessibilityLabel="Continue"
              style={({ pressed }) => [s.primaryBtn, pressed && s.pressed]}
            >
              <ThemedText style={s.primaryText}>Continue</ThemedText>
              <Ionicons
                name="arrow-forward"
                size={19}
                color={theme.textOnBrand}
              />
            </Pressable>
          ) : (
            <>
              <Pressable
                onPress={() => void submit(true)}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel="Save as draft"
                style={({ pressed }) => [
                  s.secondaryBtn,
                  { borderColor: theme.border },
                  pressed && s.pressed,
                  submitting && s.disabled,
                ]}
              >
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color={theme.text}
                />
                <ThemedText style={s.secondaryText}>Save draft</ThemedText>
              </Pressable>
              <Pressable
                onPress={() => void submit(false)}
                disabled={submitting || startPassed}
                accessibilityState={{ disabled: submitting || startPassed }}
                accessibilityRole="button"
                accessibilityLabel={publishLabel}
                style={({ pressed }) => [
                  s.primaryBtn,
                  pressed && s.pressed,
                  (submitting || startPassed) && s.disabled,
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={theme.textOnBrand} />
                ) : (
                  <Ionicons
                    name="calendar"
                    size={18}
                    color={theme.textOnBrand}
                  />
                )}
                <ThemedText style={s.primaryText}>{publishLabel}</ThemedText>
              </Pressable>
            </>
          )}
        </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

function StepProgress({ current }: { current: Step }) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return (
    <View style={s.stepRow} accessibilityLabel={`Step ${current + 1} of 3`}>
      {STEP_TITLES.map((title, index) => (
        <React.Fragment key={title}>
          <View style={s.stepItem}>
            <View
              style={[
                s.stepDot,
                {
                  backgroundColor:
                    index <= current
                      ? theme.brand
                      : theme.backgroundElement,
                  borderColor:
                    index <= current ? theme.brand : theme.border,
                },
              ]}
            >
              {index < current ? (
                <Ionicons
                  name="checkmark"
                  size={14}
                  color={theme.textOnBrand}
                />
              ) : (
                <ThemedText
                  style={[
                    s.stepDotText,
                    {
                      color:
                        index === current
                          ? theme.textOnBrand
                          : theme.textSecondary,
                    },
                  ]}
                >
                  {index + 1}
                </ThemedText>
              )}
            </View>
            <ThemedText
              style={[
                s.stepLabel,
                index === current && { color: theme.primary },
              ]}
              themeColor="textSecondary"
            >
              {title}
            </ThemedText>
          </View>
          {index < STEP_TITLES.length - 1 && (
            <View
              style={[
                s.stepConnector,
                {
                  backgroundColor:
                    index < current ? theme.primary : theme.border,
                },
              ]}
            />
          )}
        </React.Fragment>
      ))}
    </View>
  );
}

function PickerSection({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return (
    <View
      style={[
        s.section,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}
    >
      <View style={s.sectionHeader}>
        <View
          style={[s.sectionIcon, { backgroundColor: theme.primarySurface }]}
        >
          <Ionicons name={icon} size={19} color={theme.primary} />
        </View>
        <View style={s.sectionHeaderCopy}>
          <ThemedText style={s.sectionTitle}>{title}</ThemedText>
          <ThemedText style={s.sectionSub} themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        </View>
      </View>
      <View style={s.optionBox}>{children}</View>
    </View>
  );
}

function OptionRow({
  icon,
  label,
  sublabel,
  selected,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  sublabel?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        s.optionRow,
        {
          backgroundColor: selected ? theme.primarySurface : theme.background,
          borderColor: selected ? theme.primary : theme.border,
        },
        pressed && s.pressed,
      ]}
    >
      <View
        style={[
          s.optionIcon,
          {
            backgroundColor: selected
              ? theme.brand
              : theme.backgroundElement,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={19}
          color={selected ? theme.textOnBrand : theme.textSecondary}
        />
      </View>
      <View style={s.optionTexts}>
        <ThemedText
          style={[s.optionLabel, selected && { color: theme.primary }]}
          numberOfLines={2}
        >
          {label}
        </ThemedText>
        {sublabel ? (
          <ThemedText style={s.optionSub} themeColor="textSecondary">
            {sublabel}
          </ThemedText>
        ) : null}
      </View>
      <View
        style={[
          s.optionRadio,
          {
            borderColor: selected ? theme.primary : theme.border,
            backgroundColor: selected ? theme.brand : "transparent",
          },
        ]}
      >
        {selected && (
          <Ionicons name="checkmark" size={13} color={theme.textOnBrand} />
        )}
      </View>
    </Pressable>
  );
}

const createS = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.55 },
  header: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: { flex: 1 },
  headerTitle: { fontSize: 24, lineHeight: 30, fontWeight: "800" },
  headerSubtitle: { fontSize: 13, lineHeight: 17, marginTop: 1 },
  stepCount: {
    minWidth: 44,
    height: 32,
    paddingHorizontal: Spacing.two,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  stepCountText: { fontSize: 12, fontWeight: "800" },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  stepItem: { alignItems: "center", gap: 6 },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDotText: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  stepLabel: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  stepConnector: {
    flex: 1,
    height: 2,
    marginHorizontal: Spacing.two,
    marginBottom: 20,
    borderRadius: BorderRadius.full,
  },
  intro: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.three,
    marginHorizontal: Spacing.three,
    marginTop: Spacing.one,
    marginBottom: Spacing.one,
    padding: Spacing.three,
    borderRadius: 20,
  },
  introIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  introCopy: { flex: 1 },
  introEyebrow: {
    fontSize: 11,
    lineHeight: 12,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  introTitle: { fontSize: 19, lineHeight: 24, fontWeight: "800", marginTop: 2 },
  introDescription: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  stepContent: {
    padding: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
  },
  section: {
    gap: Spacing.three,
    padding: 14,
    borderWidth: 1,
    borderRadius: 20,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  sectionIcon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeaderCopy: { flex: 1 },
  sectionTitle: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  sectionSub: { fontSize: 12, lineHeight: 17, marginTop: 1 },
  optionBox: { gap: Spacing.two },
  optionRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderWidth: 1,
    borderRadius: 14,
  },
  optionIcon: {
    width: 38,
    height: 38,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  optionTexts: { flex: 1 },
  optionLabel: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  optionSub: { fontSize: 11, lineHeight: 16, marginTop: 1 },
  optionRadio: {
    width: 22,
    height: 22,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    padding: Spacing.two,
  },
  loadingText: { flex: 1, fontSize: 13, lineHeight: 18 },
  emptyText: { padding: Spacing.two, fontSize: 13, lineHeight: 19 },
  formWrap: { flex: 1 },
  reviewHero: { borderWidth: 1, borderRadius: 20, overflow: "hidden" },
  reviewCover: { width: "100%", height: 170 },
  reviewCoverEmpty: { alignItems: "center", justifyContent: "center" },
  reviewHeroBody: { padding: Spacing.three, gap: Spacing.two },
  categoryBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
  categoryBadgeText: { fontSize: 11, lineHeight: 15, fontWeight: "800" },
  reviewTitle: { fontSize: 24, lineHeight: 30, fontWeight: "800" },
  reviewDateRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  reviewDate: { flex: 1, fontSize: 13, lineHeight: 18 },
  reviewCard: { borderWidth: 1, borderRadius: 20, padding: Spacing.three },
  reviewCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  reviewCardTitle: { fontSize: 16, lineHeight: 22, fontWeight: "800" },
  editLink: { fontSize: 12, lineHeight: 18, fontWeight: "800" },
  reviewRow: {
    flexDirection: "row",
    gap: Spacing.three,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  reviewRowLast: { borderBottomWidth: 0, paddingBottom: 0 },
  reviewLabel: { width: 96, fontSize: 12, lineHeight: 19, fontWeight: "600" },
  reviewValue: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: "600" },
  reviewDescription: { fontSize: 14, lineHeight: 22, marginTop: Spacing.two },
  reviewNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: BorderRadius.lg,
  },
  reviewNoteCopy: { flex: 1, gap: Spacing.two },
  reviewNoteText: { flexShrink: 1, fontSize: 13, lineHeight: 19 },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    marginTop: Spacing.two,
    padding: Spacing.three,
    borderRadius: 14,
  },
  errorBody: { flex: 1, gap: Spacing.two },
  errorText: { fontSize: 13, lineHeight: 19, fontWeight: "600" },
  errorActions: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  errorAction: {
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    justifyContent: "center",
  },
  errorActionText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  actions: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 54,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: "800", textAlign: "center" },
  primaryBtn: {
    flex: 1.45,
    minHeight: 54,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    backgroundColor: theme.brand,
    borderRadius: BorderRadius.lg,
    flexDirection: "row",
    gap: Spacing.two,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: theme.brand,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 3,
  },
  primaryText: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: "800", textAlign: "center", color: theme.textOnBrand },
});
