import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput } from "@/shared/components/form-input";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import {
  createServiceMarketplaceApi,
  type ServiceMarketplaceApi,
} from "../services/service-marketplace-api";
import type {
  ServiceProvider,
  ServiceReview,
} from "../types/service-marketplace-types";
import {
  ActionRow,
  Avatar,
  Card,
  EmptyState,
  InlineAlert,
  LeadMarketplaceNotice,
  MetaItem,
  Notice,
  RatingStars,
  ScreenHeader,
  SectionTitle,
  ServiceButton,
  SkeletonCards,
  StatusBadge,
  StepTracker,
  formatDistance,
  formatServiceDate,
  serviceStyles,
} from "../components/service-ui";
import { formatKm } from "../utils/service-format";

const ONBOARDING_STEPS = ["Create profile", "In review", "Approved"];

/** Where the provider sits on the onboarding tracker + what to tell them. */
export function onboardingProgress(provider: ServiceProvider): {
  step: number;
  failed: boolean;
  title: string;
  detail: string;
  tone: "info" | "success" | "warning" | "error";
} {
  switch (provider.onboardingStatus) {
    case "SUBMITTED":
      return {
        step: 1,
        failed: false,
        title: "We're reviewing your profile",
        detail:
          "Our team checks your profile, services and coverage area. You'll be able to find jobs and send quotes once it's approved.",
        tone: "info",
      };
    case "APPROVED":
      return {
        step: ONBOARDING_STEPS.length,
        failed: false,
        title: "You're approved",
        detail:
          "Matching jobs in your coverage area appear in Find work. Respond, unlock leads and send quotes from there.",
        tone: "success",
      };
    case "REJECTED":
      return {
        step: 1,
        failed: true,
        title: "Changes needed",
        detail: "Update your profile using the reviewer's note below, then resubmit it for approval.",
        tone: "error",
      };
    default:
      return {
        step: 0,
        failed: false,
        title: "Finish and submit your profile",
        detail:
          "Check your details, services and coverage, then submit for approval. Registration is free.",
        tone: "warning",
      };
  }
}

export default function ProviderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(
    () => createServiceMarketplaceApi(apiClient),
    [apiClient],
  );
  const [provider, setProvider] = useState<ServiceProvider | null>(null);
  const [reviews, setReviews] = useState<ServiceReview[]>([]);
  const [reviewCursor, setReviewCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [detail, reviewPage] = await Promise.all([
        api.provider(id),
        api.providerReviews(id),
      ]);
      setProvider(detail);
      setReviews(reviewPage.items);
      setReviewCursor(reviewPage.nextCursor);
      setLoadError(null);
    } catch (cause) {
      setLoadError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not load the provider.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, id]);
  useEffect(() => {
    const task = setTimeout(() => void load(), 0);
    return () => clearTimeout(task);
  }, [load]);

  async function loadMoreReviews() {
    if (!id || !reviewCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.providerReviews(id, reviewCursor);
      setReviews((current) => {
        const ids = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !ids.has(item.id))];
      });
      setReviewCursor(page.nextCursor);
    } catch (cause) {
      setActionError(
        ApiError.isApiError(cause) ? cause.userMessage : "Could not load more reviews.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function action(key: string, work: () => Promise<ServiceProvider>) {
    if (acting) return;
    setActing(key);
    setActionError(null);
    try {
      setProvider(await work());
    } catch (cause) {
      setActionError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "The provider action failed. Please try again.",
      );
    } finally {
      setActing(null);
    }
  }

  function submitOnboarding() {
    if (!provider) return;
    Alert.alert(
      "Submit for approval?",
      "Our team will review your profile, location, and services. You can't edit the profile while it's in review.",
      [
        { text: "Keep editing", style: "cancel" },
        {
          text: "Submit for review",
          onPress: () =>
            void action("submit", () => api.submitProviderOnboarding(provider.id)),
        },
      ],
    );
  }

  function closeProvider() {
    if (!provider) return;
    Alert.alert(
      "Close this provider profile?",
      "It will no longer be discoverable and you can't reopen it. This can't be undone.",
      [
        { text: "Keep profile", style: "cancel" },
        {
          text: "Close profile",
          style: "destructive",
          onPress: () => void action("close", () => api.closeProvider(provider.id)),
        },
      ],
    );
  }

  function report() {
    if (!provider) return;
    Alert.alert(
      "Report this provider?",
      "Our moderation team will review the profile.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Report",
          style: "destructive",
          onPress: () => {
            setActing("report");
            void api
              .report(
                "SERVICE_PROVIDER",
                provider.id,
                "OTHER",
                "Reported from provider details",
              )
              .then(() =>
                Alert.alert("Thanks for reporting", "Our moderation team will take a look."),
              )
              .catch((cause) =>
                setActionError(
                  ApiError.isApiError(cause)
                    ? cause.userMessage
                    : "Could not report provider.",
                ),
              )
              .finally(() => setActing(null));
          },
        },
      ],
    );
  }

  if (loading || !provider) {
    return (
      <ThemedView style={serviceStyles.root}>
        <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
          <ScreenHeader back menu title="Provider profile" />
          {loading ? (
            <View style={serviceStyles.content}>
              <SkeletonCards count={2} label="Loading provider" />
            </View>
          ) : (
            <ErrorState
              message={loadError ?? "Provider not found."}
              onRetry={() => {
                setLoading(true);
                void load();
              }}
            />
          )}
        </SafeAreaView>
      </ThemedView>
    );
  }

  const manage = provider.canManage;
  const editable =
    ["ACTIVE", "PAUSED"].includes(provider.status) &&
    provider.onboardingStatus !== "SUBMITTED";
  const canSubmit =
    manage &&
    ["DRAFT", "IN_PROGRESS", "REJECTED"].includes(provider.onboardingStatus) &&
    ["ACTIVE", "PAUSED"].includes(provider.status);
  const approved = provider.onboardingStatus === "APPROVED";
  const progress = onboardingProgress(provider);
  const distance = formatDistance(provider.distanceMeters);
  const radius = formatKm(provider.radiusKm);
  const lifecycleEnded = ["CLOSED", "SUSPENDED"].includes(provider.status);

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader back menu title={manage ? "My provider profile" : "Provider profile"} />
        <KeyboardAvoidingView
          style={serviceStyles.keyboard}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            contentContainerStyle={serviceStyles.content}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                tintColor={theme.primary}
                onRefresh={() => {
                  setRefreshing(true);
                  void load();
                }}
              />
            }
          >
            {/* ---------------------------------------------- hero */}
            <Card>
              <View style={styles.hero}>
                <Avatar
                  name={provider.displayName}
                  business={provider.businessAccountId != null}
                  size={64}
                />
                <View style={styles.heroText}>
                  <ThemedText style={styles.name} accessibilityRole="header">
                    {provider.displayName}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {provider.businessAccountId
                      ? "Business provider"
                      : "Independent provider"}
                  </ThemedText>
                  <View style={styles.badges}>
                    {manage || provider.status !== "ACTIVE" ? (
                      <StatusBadge status={provider.status} />
                    ) : null}
                    {provider.verificationStatus === "VERIFIED" ? (
                      <StatusBadge
                        status="VERIFIED"
                        icon="shield-checkmark-outline"
                      />
                    ) : null}
                  </View>
                </View>
              </View>
              {distance || (manage && radius) ? (
                <View style={styles.metaRow}>
                  {distance ? (
                    <MetaItem
                      icon="location-outline"
                      label={distance}
                      color={theme.primary}
                    />
                  ) : null}
                  {manage && radius ? (
                    <MetaItem icon="radio-outline" label={`Covers ${radius}`} />
                  ) : null}
                </View>
              ) : null}
            </Card>

            {/* -------------------------------- owner: status + next step */}
            {manage ? (
              <Card>
                <View style={styles.rowBetween}>
                  <ThemedText style={styles.cardHeading}>
                    Profile status
                  </ThemedText>
                  <StatusBadge status={provider.onboardingStatus} />
                </View>
                <StepTracker
                  steps={ONBOARDING_STEPS}
                  current={progress.step}
                  failed={progress.failed}
                />
                <Notice
                  tone={progress.tone}
                  title={progress.title}
                  body={progress.detail}
                />
                {provider.onboardingStatus === "REJECTED" &&
                provider.onboardingRejectionReason ? (
                  <View
                    style={[
                      styles.reviewerNote,
                      { borderColor: theme.error, backgroundColor: theme.background },
                    ]}
                  >
                    <ThemedText type="smallBold" style={{ color: theme.error }}>
                      Reviewer note
                    </ThemedText>
                    <ThemedText type="small">
                      {provider.onboardingRejectionReason}
                    </ThemedText>
                  </View>
                ) : null}
                {provider.onboardingSubmittedAt &&
                provider.onboardingStatus === "SUBMITTED" ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    Submitted {formatServiceDate(provider.onboardingSubmittedAt)}
                  </ThemedText>
                ) : null}
                <InlineAlert message={actionError} />
                {lifecycleEnded ? (
                  <Notice
                    tone="warning"
                    body={
                      provider.status === "CLOSED"
                        ? "This profile is closed and no longer discoverable."
                        : "This profile is suspended. Contact support if you think this is a mistake."
                    }
                  />
                ) : null}
                {canSubmit ? (
                  <ServiceButton
                    label={
                      provider.onboardingStatus === "REJECTED"
                        ? "Resubmit for approval"
                        : "Submit for approval"
                    }
                    icon="paper-plane-outline"
                    loading={acting === "submit"}
                    disabled={Boolean(acting)}
                    onPress={submitOnboarding}
                  />
                ) : null}
                {approved && provider.status === "ACTIVE" ? (
                  <ServiceButton
                    label="Find work"
                    icon="megaphone-outline"
                    onPress={() =>
                      router.push(
                        `/(app)/services/requests/discover?providerId=${provider.id}` as never,
                      )
                    }
                  />
                ) : null}
                {approved && provider.status === "PAUSED" ? (
                  <Notice
                    tone="warning"
                    body="Your profile is paused — you won't appear in search or see new jobs until you resume."
                  />
                ) : null}
              </Card>
            ) : null}

            {/* ---------------------------------------- owner: manage */}
            {manage && !lifecycleEnded ? (
              <Card style={styles.listCard}>
                {editable ? (
                  <ActionRow
                    icon="create-outline"
                    label="Edit profile"
                    detail="Details, services and coverage area"
                    disabled={Boolean(acting)}
                    onPress={() =>
                      router.push(
                        `/(app)/services/providers/edit/${provider.id}` as never,
                      )
                    }
                  />
                ) : null}
                {approved ? (
                  <ActionRow
                    icon="briefcase-outline"
                    label="Provider workspace"
                    detail="Your responses to customers"
                    onPress={() =>
                      router.push(
                        `/(app)/services/providers/${provider.id}/workspace` as never,
                      )
                    }
                  />
                ) : null}
                {approved ? (
                  <ActionRow
                    icon="key-outline"
                    label="Purchased leads"
                    detail="Jobs you unlocked contact details for"
                    onPress={() => router.push("/(app)/services/leads" as never)}
                  />
                ) : null}
                {approved && provider.status === "ACTIVE" ? (
                  <ActionRow
                    icon="pause-circle-outline"
                    label="Pause profile"
                    detail="Hide from search and stop new jobs for now"
                    loading={acting === "pause"}
                    disabled={Boolean(acting)}
                    onPress={() =>
                      void action("pause", () => api.pauseProvider(provider.id))
                    }
                  />
                ) : null}
                {approved && provider.status === "PAUSED" ? (
                  <ActionRow
                    icon="play-circle-outline"
                    label="Resume profile"
                    detail="Show in search and receive jobs again"
                    loading={acting === "resume"}
                    disabled={Boolean(acting)}
                    onPress={() =>
                      void action("resume", () => api.resumeProvider(provider.id))
                    }
                  />
                ) : null}
                <ActionRow
                  icon="close-circle-outline"
                  label="Close profile"
                  detail="Permanently remove it from the marketplace"
                  danger
                  loading={acting === "close"}
                  disabled={Boolean(acting)}
                  onPress={closeProvider}
                />
              </Card>
            ) : null}

            {/* ---------------------------------------------- about */}
            <Card>
              <ThemedText style={styles.cardHeading}>About</ThemedText>
              <ThemedText
                type="small"
                themeColor={provider.description ? "text" : "textSecondary"}
                style={styles.body}
              >
                {provider.description ?? "No description provided yet."}
              </ThemedText>
              <ThemedText style={styles.cardHeading}>
                Services offered
              </ThemedText>
              {provider.categories.length ? (
                <View style={styles.tags}>
                  {provider.categories.map((category) => (
                    <View
                      key={category.id}
                      style={[styles.tag, { backgroundColor: theme.primarySurface }]}
                    >
                      <Ionicons
                        name="checkmark"
                        size={13}
                        color={theme.primary}
                      />
                      <ThemedText
                        style={[styles.tagText, { color: theme.primary }]}
                      >
                        {category.displayName}
                      </ThemedText>
                    </View>
                  ))}
                </View>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  No services listed yet.
                </ThemedText>
              )}
            </Card>

            {!manage ? (
              <>
                <InlineAlert message={actionError} />
                <ServiceButton
                  label="Request a service"
                  icon="add-circle-outline"
                  onPress={() =>
                    router.push("/(app)/services/requests/create" as never)
                  }
                />
              </>
            ) : null}

            <LeadMarketplaceNotice compact={manage} />

            {/* ---------------------------------------------- reviews */}
            <SectionTitle
              title="Reviews"
              detail={
                reviews.length
                  ? `${reviews.length}${reviewCursor ? "+" : ""} published review${reviews.length === 1 ? "" : "s"}`
                  : undefined
              }
            />
            {!reviews.length ? (
              <EmptyState
                icon="star-outline"
                title="No reviews yet"
                hint={
                  manage
                    ? "Customers can review you after a completed job."
                    : "Reviews appear after customers complete a job with this provider."
                }
              />
            ) : null}
            {reviews.map((review) => (
              <ReviewItem
                key={review.id}
                review={review}
                api={api}
                canRespond={manage}
                onUpdated={(updated) =>
                  setReviews((current) =>
                    current.map((item) =>
                      item.id === updated.id ? updated : item,
                    ),
                  )
                }
              />
            ))}
            {reviewCursor ? (
              <ServiceButton
                label="Show more reviews"
                variant="outline"
                size="sm"
                loading={loadingMore}
                onPress={() => void loadMoreReviews()}
              />
            ) : null}

            {!manage ? (
              <Card style={styles.listCard}>
                <ActionRow
                  icon="flag-outline"
                  label="Report provider"
                  detail="Something wrong with this profile?"
                  danger
                  loading={acting === "report"}
                  disabled={Boolean(acting)}
                  onPress={report}
                />
              </Card>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

function ReviewItem({
  review,
  api,
  canRespond,
  onUpdated,
}: {
  review: ServiceReview;
  api: ServiceMarketplaceApi;
  canRespond: boolean;
  onUpdated: (review: ServiceReview) => void;
}) {
  const theme = useTheme();
  const [replying, setReplying] = useState(false);
  const [response, setResponse] = useState(review.providerResponse ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function publish() {
    if (!response.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      onUpdated(await api.respondToReview(review.id, response.trim()));
      setReplying(false);
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not publish your reply.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <View style={styles.reviewHeader}>
        <Avatar name={review.reviewerDisplayName} size={36} />
        <View style={styles.flex}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {review.reviewerDisplayName}
          </ThemedText>
          <ThemedText style={styles.reviewDate} themeColor="textMuted">
            {formatServiceDate(review.createdAt)}
          </ThemedText>
        </View>
        <RatingStars rating={review.rating} />
      </View>
      {review.reviewText ? (
        <ThemedText type="small" style={styles.body}>
          {review.reviewText}
        </ThemedText>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          Rated {review.rating} out of 5 without a written review.
        </ThemedText>
      )}
      {review.providerResponse && !replying ? (
        <View
          style={[styles.reply, { backgroundColor: theme.backgroundElement }]}
        >
          <ThemedText type="smallBold">Response from the provider</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {review.providerResponse}
          </ThemedText>
        </View>
      ) : null}
      {canRespond && replying ? (
        <View style={styles.replyForm}>
          <FormInput
            label="Your reply"
            accessibilityHint={`Respond to ${review.reviewerDisplayName}'s review`}
            placeholder="Thank the customer or address their feedback"
            value={response}
            onChangeText={setResponse}
            multiline
            maxLength={4000}
            error={error}
          />
          <View style={styles.replyActions}>
            <ServiceButton
              label="Cancel"
              variant="outline"
              size="sm"
              disabled={saving}
              onPress={() => {
                setReplying(false);
                setResponse(review.providerResponse ?? "");
                setError(null);
              }}
            />
            <ServiceButton
              label="Publish reply"
              size="sm"
              loading={saving}
              disabled={!response.trim()}
              onPress={() => void publish()}
            />
          </View>
        </View>
      ) : null}
      {canRespond && !replying ? (
        <ServiceButton
          label={review.providerResponse ? "Edit reply" : "Reply to review"}
          variant="ghost"
          size="sm"
          icon="chatbubble-ellipses-outline"
          style={styles.replyButton}
          onPress={() => setReplying(true)}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  heroText: { flex: 1, gap: 2 },
  name: { fontSize: 22, lineHeight: 28, fontWeight: "800" },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: Spacing.one,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: Spacing.three,
    rowGap: Spacing.one,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  cardHeading: { fontSize: 16, lineHeight: 22, fontWeight: "800" },
  reviewerNote: {
    borderLeftWidth: 3,
    borderRadius: BorderRadius.sm,
    padding: Spacing.three,
    gap: 2,
  },
  listCard: { paddingVertical: Spacing.two, paddingHorizontal: Spacing.one, gap: 0 },
  body: { lineHeight: 21 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
  },
  tagText: { fontSize: 13, lineHeight: 17, fontWeight: "700" },
  reviewHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 4 },
  reviewDate: { fontSize: 12, lineHeight: 16 },
  reply: { borderRadius: BorderRadius.md, padding: Spacing.three, gap: 2 },
  replyForm: { gap: Spacing.two },
  replyActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: Spacing.two,
  },
  replyButton: { alignSelf: "flex-start", paddingHorizontal: 0 },
});
