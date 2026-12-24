import React, { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createDirectoryApi } from "../services/directory-api";
import type { BusinessReview } from "../types/directory-types";
import { directoryErrorMessage } from "../utils/directory-errors";
import { formatDate, initials } from "../utils/directory-format";
import { TEXT_MAX } from "../utils/directory-validation";
import {
  ButtonRow,
  Card,
  DirectoryButton,
  EmptyState,
  Notice,
  RatingStars,
  SectionTitle,
  SkeletonCards,
  StarPicker,
  TextField,
  type Feedback,
} from "./directory-ui";
import { ReportSheet } from "./report-form";
import { appAlert } from "@/shared/components/alert-host";

type Panel =
  | { kind: "review"; reviewId: string | null }
  | { kind: "response"; review: BusinessReview }
  | { kind: "report"; review: BusinessReview }
  | null;

const RATING_WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

export function BusinessReviews({
  businessId,
  canManage,
  onChanged,
  averageRating = null,
  reviewCount,
  showHeader = true,
  composerSignal = 0,
  onComposerConsumed,
}: {
  businessId: string;
  canManage: boolean;
  onChanged?: () => void;
  averageRating?: number | null;
  reviewCount?: number;
  /** SectionTitle ("Reviews") — hidden when embedded under a tab header. */
  showHeader?: boolean;
  /** Increment to open the review composer (Overview "Write a Review"). */
  composerSignal?: number;
  /** Called after the composer opens so a remount doesn't reopen it. */
  onComposerConsumed?: () => void;
}) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const [items, setItems] = useState<BusinessReview[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [response, setResponse] = useState("");
  /**
   * The viewer's own review from GET /reviews/me, independent of paging.
   * undefined = unknown (managers, or the call failed): fall back to the
   * `mine` flag on loaded pages.
   */
  const [ownReview, setOwnReview] = useState<BusinessReview | null | undefined>(undefined);
  const busyRef = useRef(false);
  const sequenceRef = useRef(0);

  const load = useCallback(
    async (nextCursor?: string) => {
      const sequence = nextCursor ? sequenceRef.current : ++sequenceRef.current;
      if (nextCursor) setLoadingMore(true);
      try {
        // Reviewers only (managers can't review); a failure is silent.
        const own =
          !nextCursor && !canManage
            ? api
                .myReview(businessId)
                .then((result) => (result.review ? { ...result.review, mine: true } : null))
                .catch(() => undefined)
            : null;
        const page = await api.reviews(businessId, nextCursor);
        const ownResult = own ? await own : undefined;
        if (sequence !== sequenceRef.current) return;
        if (own) setOwnReview(ownResult);
        setItems((previous) => {
          if (!nextCursor) return page.items;
          const seen = new Set(previous.map((item) => item.id));
          return [...previous, ...page.items.filter((item) => !seen.has(item.id))];
        });
        setCursor(page.nextCursor);
        setLoadError(null);
      } catch (cause) {
        if (sequence !== sequenceRef.current) return;
        setLoadError(directoryErrorMessage(cause, "Reviews didn't load."));
      } finally {
        if (sequence === sequenceRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [api, businessId, canManage],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const mine = ownReview ?? items.find((review) => review.mine) ?? null;
  const ordered = mine ? [mine, ...items.filter((review) => review.id !== mine.id)] : items;
  const count = reviewCount ?? items.length;

  /** Runs one mutation at a time; reloads the list and parent on success. */
  const run = async (key: string, operation: () => Promise<string>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    setPanelError(null);
    try {
      const message = await operation();
      setPanel(null);
      setFeedback({ tone: "success", message });
      await load();
      onChanged?.();
    } catch (cause) {
      const message = directoryErrorMessage(cause, "That didn't work. Please try again.");
      if (panel) setPanelError(message);
      else setFeedback({ tone: "error", message });
      throw cause;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const openEditor = useCallback((review: BusinessReview | null) => {
    setRating(review?.rating ?? 5);
    setBody(review?.body ?? "");
    setPanelError(null);
    setPanel({ kind: "review", reviewId: review?.id ?? null });
  }, []);

  // "Write a Review" from outside (e.g. the Overview tab). This component
  // mounts when its tab activates — a signal already above 0 at mount is a
  // fresh request, so seenSignal starts at 0 rather than at the prop. The
  // open waits for the review list so an existing own-review resolves first;
  // consumption resets the parent's signal so remounts don't reopen.
  const [seenSignal, setSeenSignal] = useState(0);
  if (
    composerSignal !== seenSignal &&
    (composerSignal === 0 || canManage || !loading)
  ) {
    setSeenSignal(composerSignal);
    if (composerSignal > 0 && !canManage) {
      openEditor(mine);
      onComposerConsumed?.();
    }
  }

  const submitReview = () => {
    if (panel?.kind !== "review") return;
    const reviewId = panel.reviewId;
    void run("review", async () => {
      if (reviewId) {
        await api.updateReview(businessId, reviewId, rating, body.trim());
        return "Your review was updated.";
      }
      await api.createReview(businessId, rating, body.trim());
      return "Thanks! Your review is live.";
    }).catch(() => undefined);
  };

  const confirmDelete = (review: BusinessReview) =>
    appAlert(
      "Delete your review?",
      "Your rating will be removed from this business's score. You can write a new review later.",
      [
        { text: "Keep review", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            void run(`delete-${review.id}`, async () => {
              await api.deleteReview(businessId, review.id);
              return "Your review was deleted.";
            }).catch(() => undefined),
        },
      ],
    );

  const reviewerName = (review: BusinessReview) =>
    review.reviewer?.displayName || review.reviewer?.username || "Diasporum member";

  return (
    <View style={styles.root}>
      {showHeader ? (
        <SectionTitle
          title="Reviews"
          detail={
            count > 0 && averageRating != null
              ? `${Number(averageRating).toFixed(1)} out of 5 · ${count} review${count === 1 ? "" : "s"}`
              : undefined
          }
        />
      ) : null}
      {feedback ? (
        <Notice tone={feedback.tone} body={feedback.message} onDismiss={() => setFeedback(null)} />
      ) : null}

      {!canManage && !mine && !loading ? (
        <Card tone="muted">
          <ThemedText type="smallBold">Been here? Share your experience</ThemedText>
          <DirectoryButton label="Write a review" icon="create-outline" variant="secondary" onPress={() => openEditor(null)} />
        </Card>
      ) : null}

      {loading ? (
        <SkeletonCards count={2} label="Loading reviews" />
      ) : loadError && ordered.length === 0 ? (
        <Notice tone="error" body={loadError} actionLabel="Try again" onAction={() => void load()} />
      ) : ordered.length === 0 ? (
        <EmptyState
          compact
          icon="chatbubbles-outline"
          title="No reviews yet"
          hint={canManage ? "Reviews from customers will appear here." : "Be the first to review this business."}
        />
      ) : (
        ordered.map((review) => (
          <Card key={review.id} tone={review.mine ? "primary" : undefined}>
            <View style={styles.reviewHeader}>
              <View style={[styles.avatar, { backgroundColor: theme.brandSubtle }]}>
                <ThemedText style={[styles.avatarText, { color: theme.brand }]}>
                  {initials(reviewerName(review)) || "?"}
                </ThemedText>
              </View>
              <View style={styles.flex}>
                <ThemedText type="smallBold" numberOfLines={1}>
                  {review.mine ? "Your review" : reviewerName(review)}
                </ThemedText>
                <ThemedText style={styles.date} themeColor="textSecondary">
                  {formatDate(review.createdAt)}
                  {review.updatedAt !== review.createdAt ? " · edited" : ""}
                </ThemedText>
              </View>
              <RatingStars rating={review.rating} />
            </View>
            {review.body ? <ThemedText style={styles.body}>{review.body}</ThemedText> : null}
            {review.ownerResponse ? (
              <View style={[styles.response, { backgroundColor: theme.backgroundElement, borderLeftColor: theme.brand }]}>
                <ThemedText style={[styles.responseTitle, { color: theme.brand }]}>Response from the business</ThemedText>
                <ThemedText style={styles.body}>{review.ownerResponse}</ThemedText>
              </View>
            ) : null}
            <View style={styles.actions}>
              {review.mine ? (
                <>
                  <TextAction label="Edit" accessibilityLabel="Edit your review" onPress={() => openEditor(review)} />
                  <TextAction
                    label="Delete"
                    accessibilityLabel="Delete your review"
                    danger
                    disabled={busy !== null}
                    onPress={() => confirmDelete(review)}
                  />
                </>
              ) : null}
              {canManage ? (
                <TextAction
                  label={review.ownerResponse ? "Edit response" : "Respond"}
                  accessibilityLabel={`Respond to ${reviewerName(review)}`}
                  onPress={() => {
                    setResponse(review.ownerResponse ?? "");
                    setPanelError(null);
                    setPanel({ kind: "response", review });
                  }}
                />
              ) : null}
              {!review.mine && !canManage ? (
                <TextAction
                  label="Report"
                  accessibilityLabel={`Report review by ${reviewerName(review)}`}
                  muted
                  onPress={() => {
                    setPanelError(null);
                    setPanel({ kind: "report", review });
                  }}
                />
              ) : null}
            </View>
          </Card>
        ))
      )}

      {loadError && ordered.length > 0 ? (
        <Notice tone="error" body={loadError} actionLabel="Try again" onAction={() => void load()} />
      ) : null}
      {cursor ? (
        <DirectoryButton
          label="Show more reviews"
          variant="outline"
          size="sm"
          loading={loadingMore}
          onPress={() => void load(cursor)}
        />
      ) : null}

      <Sheet
        visible={panel?.kind === "review"}
        title={panel?.kind === "review" && panel.reviewId ? "Edit your review" : "Write a review"}
        onClose={() => (busy ? undefined : setPanel(null))}
        footer={
          <ButtonRow>
            <DirectoryButton label="Cancel" variant="outline" disabled={busy === "review"} onPress={() => setPanel(null)} />
            <DirectoryButton
              label={panel?.kind === "review" && panel.reviewId ? "Save review" : "Publish review"}
              loading={busy === "review"}
              onPress={submitReview}
            />
          </ButtonRow>
        }
      >
        <View style={styles.ratingBlock}>
          <StarPicker value={rating} onChange={setRating} />
          <ThemedText type="smallBold" themeColor="textSecondary">
            {RATING_WORDS[rating]}
          </ThemedText>
        </View>
        <TextField
          label="Your review (optional)"
          value={body}
          onChangeText={setBody}
          placeholder="What stood out? Service, quality, value…"
          multiline
          maxLength={TEXT_MAX}
          showCount={body.length > TEXT_MAX * 0.8}
        />
        {panelError ? <Notice tone="error" body={panelError} /> : null}
      </Sheet>

      <Sheet
        visible={panel?.kind === "response"}
        title="Respond publicly"
        onClose={() => (busy ? undefined : setPanel(null))}
        footer={
          <ButtonRow>
            {panel?.kind === "response" && panel.review.ownerResponse ? (
              <DirectoryButton
                label="Remove"
                accessibilityLabel="Remove response"
                variant="danger"
                disabled={busy !== null}
                onPress={() => {
                  if (panel?.kind !== "response") return;
                  const review = panel.review;
                  void run(`response-${review.id}`, async () => {
                    await api.respondToReview(businessId, review.id, "");
                    return "Your response was removed.";
                  }).catch(() => undefined);
                }}
              />
            ) : (
              <DirectoryButton label="Cancel" variant="outline" disabled={busy !== null} onPress={() => setPanel(null)} />
            )}
            <DirectoryButton
              label="Save response"
              loading={panel?.kind === "response" && busy === `response-${panel.review.id}`}
              disabled={!response.trim()}
              onPress={() => {
                if (panel?.kind !== "response") return;
                const review = panel.review;
                void run(`response-${review.id}`, async () => {
                  await api.respondToReview(businessId, review.id, response.trim());
                  return "Your response is now public.";
                }).catch(() => undefined);
              }}
            />
          </ButtonRow>
        }
      >
        {panel?.kind === "response" ? (
          <ThemedText type="small" themeColor="textSecondary">
            {`Replying to ${reviewerName(panel.review)}. Everyone who can see this business will see your response.`}
          </ThemedText>
        ) : null}
        <TextField
          label="Your response"
          value={response}
          onChangeText={setResponse}
          placeholder="Thank the reviewer or address their feedback"
          multiline
          maxLength={TEXT_MAX}
          showCount={response.length > TEXT_MAX * 0.8}
        />
        {panelError ? <Notice tone="error" body={panelError} /> : null}
      </Sheet>

      <ReportSheet
        visible={panel?.kind === "report"}
        title="Report review"
        subject="this review"
        busy={panel?.kind === "report" && busy === `report-${panel.review.id}`}
        onClose={() => setPanel(null)}
        onSubmit={async (reason, details) => {
          if (panel?.kind !== "report") return;
          const review = panel.review;
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(`report-${review.id}`);
          try {
            await api.reportReview(businessId, review.id, reason, details);
            setPanel(null);
            setFeedback({ tone: "success", message: "Thanks. Our moderators will review this report." });
          } finally {
            busyRef.current = false;
            setBusy(null);
          }
        }}
      />
    </View>
  );
}

function TextAction({
  label,
  accessibilityLabel,
  onPress,
  danger = false,
  muted = false,
  disabled = false,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  danger?: boolean;
  muted?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.textAction, (pressed || disabled) && styles.pressed]}
    >
      <ThemedText
        type="smallBold"
        style={{ color: danger ? theme.error : muted ? theme.textSecondary : theme.brand }}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.three },
  flex: { flex: 1 },
  reviewHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 4 },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 14, lineHeight: 18, fontWeight: "800" },
  date: { fontSize: 12, lineHeight: 16 },
  body: { fontSize: 15, lineHeight: 22 },
  response: {
    padding: Spacing.three,
    borderRadius: BorderRadius.md,
    borderLeftWidth: 3,
    gap: 4,
  },
  responseTitle: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.four },
  textAction: { minHeight: 44, justifyContent: "center" },
  pressed: { opacity: 0.6 },
  ratingBlock: { alignItems: "center", gap: Spacing.two, paddingVertical: Spacing.two },
});
