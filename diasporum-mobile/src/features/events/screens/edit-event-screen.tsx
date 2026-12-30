/**
 * EditEventScreen — loads the event into the shared form and PATCHes changes.
 * Route: /(app)/events/edit/[id]
 * Schedule/mode/location changes are blocked once the event has started
 * (server-side); the form shows that state up front.
 */

import React, { useCallback, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { EventsHeader } from "../components/events-header";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { RowSkeleton } from "@/shared/components/screen-states";
import { useDiscardGuard } from "@/features/business-directory/hooks/use-discard-guard";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import {
  communityRefFromAccessContext,
  communityRefFromView,
} from "@/features/communities/utils/community-targeting.utils";
import type { CommunityRef } from "@/features/communities/types/community-targeting.types";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import {
  EventForm,
  formStateFromEvent,
  uploadCover,
  coverFailureMessage,
  CoverUploadError,
  validateEventFormFields,
} from "../components/event-form";
import type { EventFormState } from "../components/event-form";
import type { EventDetail } from "../types/event-types";
import { zonedToUtc } from "../utils/event-time";
import { appAlert } from "@/shared/components/alert-host";

export default function EditEventScreen() {
  const s = useThemedStyles(createS);
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);

  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [community, setCommunity] = useState<CommunityRef | null>(null);
  const [form, setForm] = useState<EventFormState | null>(null);
  // The form as loaded, to tell whether there is anything unsaved to protect.
  const [baseline, setBaseline] = useState<EventFormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [errorToken, setErrorToken] = useState(0);
  const uploadedCover = useRef<{ uri: string; mediaId: string } | null>(null);
  // Snapshot at mount: "started" only needs an approximate current time.
  const [now] = useState(() => Date.now());

  React.useEffect(() => {
    let cancelled = false;
    eventApi
      .eventDetail(id)
      .then((d) => {
        if (cancelled) return;
        const initial = formStateFromEvent(d);
        setDetail(d);
        setForm(initial);
        setBaseline(initial);
        setLoadError(null);
        // Restore the organising community: prefer the session access contexts
        // (free), fall back to the taxonomy lookup for communities the user
        // no longer belongs to.
        const context = session?.access?.communities?.find(
          (c) => c.communityId === d.event.communityId,
        );
        if (context) {
          setCommunity(communityRefFromAccessContext(context));
        } else {
          createTaxonomyApi(apiClient)
            .community(d.event.communityId)
            .then((v) => {
              if (!cancelled) setCommunity(communityRefFromView(v));
            })
            .catch(() => {});
        }
      })
      .catch((e) => {
        if (!cancelled)
          setLoadError(
            ApiError.isApiError(e)
              ? e.userMessage
              : "We couldn't load this event. Check your connection and try again.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- event + community resolve once per id (and per retry)
  }, [eventApi, id, reloadKey]);

  const retryLoad = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setReloadKey((k) => k + 1);
  }, []);

  const onChange = useCallback((patch: Partial<EventFormState>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
    if ("cover" in patch) setCoverError(null);
  }, []);

  const fieldErrors = useMemo(
    () => (showErrors && form ? validateEventFormFields(form) : {}),
    [showErrors, form],
  );

  const dirty =
    !!form &&
    !!baseline &&
    JSON.stringify({ ...form, cover: form.cover?.uri ?? null }) !==
      JSON.stringify({ ...baseline, cover: null });
  useDiscardGuard(dirty, submitting);

  const submit = useCallback(
    async (opts: { skipCover?: boolean } = {}) => {
      if (!form || !detail || submitting) return;
      if (Object.keys(validateEventFormFields(form)).length > 0) {
        setShowErrors(true);
        setErrorToken((t) => t + 1);
        setError(
          "Some details need your attention. Check the fields marked in red.",
        );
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
        if (form.hasEnd)
          endsAt = zonedToUtc(form.endDate, form.endTime, form.timezone);
        if (!startsAt || (form.hasEnd && !endsAt)) {
          setError("That date or time isn't valid. Choose it again.");
          return;
        }
        if (endsAt && endsAt.getTime() <= startsAt.getTime()) {
          setError("The end must be after the start.");
          return;
        }

        // Diff against the loaded event — PATCH only changed fields.
        // Null fields mean "keep current" server-side, so only send set values.
        const e = detail.event;
        const eventStarted = new Date(e.startsAt).getTime() <= now;
        const patch: Record<string, unknown> = {};
        if (form.title.trim() !== e.title) patch.title = form.title.trim();
        if (form.description.trim() !== e.description)
          patch.description = form.description.trim();
        if (form.categoryId !== e.categoryId)
          patch.categoryId = form.categoryId;
        if (form.eventMode !== e.eventMode) patch.eventMode = form.eventMode;
        if (form.visibilityScope !== e.visibilityScope)
          patch.visibilityScope = form.visibilityScope;
        // Leaving COUNTRY withdraws the public listing server-side, so only send it while COUNTRY.
        if (form.visibilityScope === "COUNTRY" && form.publicListing !== (e.publicListing === true))
          patch.publicListing = form.publicListing;
        // Explicit audience replaces the stored listing rows — send it when the
        // set changed or the scope just switched in. The host stays included
        // server-side even if the user unchecks it.
        if (form.visibilityScope === "SELECTED_COMMUNITIES") {
          const prevIds = (detail.targetCommunities ?? [])
            .map((t) => t.id)
            .sort();
          const nextIds = [...form.communityIds].sort();
          if (
            e.visibilityScope !== "SELECTED_COMMUNITIES" ||
            JSON.stringify(prevIds) !== JSON.stringify(nextIds)
          ) {
            patch.communityIds = form.communityIds;
          }
        }
        if (startsAt.toISOString() !== e.startsAt)
          patch.startsAt = startsAt.toISOString();
        const endIso = form.hasEnd && endsAt ? endsAt.toISOString() : null;
        if (endIso !== null && endIso !== e.endsAt) patch.endsAt = endIso;
        // Unchecking "Add an end time" clears a previously-set endsAt.
        if (!form.hasEnd && e.endsAt !== null) patch.clearEndsAt = true;
        if (form.timezone.trim() !== e.timezone)
          patch.timezone = form.timezone.trim();
        if (
          form.eventMode === "IN_PERSON" &&
          form.locationName.trim() !== (e.locationName ?? "")
        ) {
          patch.locationName = form.locationName.trim() || undefined;
        }
        if (
          form.eventMode === "ONLINE_EXTERNAL" &&
          form.externalUrl.trim() !== (e.externalUrl ?? "")
        ) {
          patch.externalUrl = form.externalUrl.trim() || undefined;
        }
        const capacity = form.capacity.trim() ? Number(form.capacity) : null;
        if (capacity !== null && capacity !== e.capacity)
          patch.capacity = capacity;

        // Lifecycle guard (mirrors the backend): once the event has started only
        // the title, description, cover and capacity increases may change.
        // Checked before the cover upload so nothing is uploaded for a save
        // that is going to be refused.
        if (eventStarted) {
          const blocked = Object.keys(patch).filter((k) => {
            if (k === "title" || k === "description" || k === "coverMediaId")
              return false;
            if (k === "capacity") {
              return (
                e.capacity !== null && (patch.capacity as number) <= e.capacity
              );
            }
            return true;
          });
          if (blocked.length > 0) {
            setError(
              "This event already started, so only the title, description, cover and a higher capacity can change.",
            );
            return;
          }
        }

        if (form.cover && !opts.skipCover) {
          const cached = uploadedCover.current;
          if (cached && cached.uri === form.cover.uri) {
            patch.coverMediaId = cached.mediaId;
          } else {
            try {
              const mediaId = await uploadCover(apiClient, form.cover);
              uploadedCover.current = { uri: form.cover.uri, mediaId };
              patch.coverMediaId = mediaId;
            } catch (coverErr) {
              const message = coverFailureMessage(coverErr);
              setCoverError(message);
              setError(message);
              return;
            }
          }
        }

        if (Object.keys(patch).length === 0) {
          appAlert("Nothing to update", "No fields have changed.");
          return;
        }
        await eventApi.updateEvent(id, patch);
        router.replace(`/(app)/events/${id}` as never);
      } catch (err) {
        setError(
          err instanceof CoverUploadError
            ? err.message
            : ApiError.isApiError(err)
              ? err.userMessage
              : "We couldn't save your changes. Check your connection and try again.",
        );
      } finally {
        setSubmitting(false);
      }
    },
    [form, detail, now, submitting, eventApi, apiClient, id, router],
  );

  const keepOldCover = useCallback(() => {
    setForm((prev) => (prev ? { ...prev, cover: null } : prev));
    setCoverError(null);
    uploadedCover.current = null;
    setError(null);
  }, []);

  if (loading) {
    return (
      <ThemedView style={s.root}>
        <SafeAreaView style={s.safeArea} edges={["top", "left", "right"]}>
          <EventsHeader title="Edit event" onBack={safeBack} />
          <RowSkeleton rows={5} label="Loading event" />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (loadError && !detail)
    return <ErrorState message={loadError} onRetry={retryLoad} />;
  if (!form || !detail) return <ErrorState message="Event not found." />;

  const e = detail.event;
  const started = new Date(e.startsAt).getTime() <= now;
  const cancelled = e.cancelledAt !== null;
  const isDraft = e.status === "DRAFT";
  const locked = started && !cancelled;

  return (
    <ThemedView style={s.root}>
      <AppStatusBar />
      <SafeAreaView style={s.safeArea} edges={["top", "left", "right"]}>
        <EventsHeader title="Edit event" subtitle={e.title} onBack={safeBack} />

        {cancelled && (
          <View
            style={[s.banner, { backgroundColor: theme.dangerSubtle }]}
            accessibilityRole="alert"
          >
            <Ionicons name="alert-circle" size={16} color={theme.danger} />
            <ThemedText style={[s.bannerText, { color: theme.danger }]}>
              This event is cancelled and can no longer be edited.
            </ThemedText>
          </View>
        )}
        {isDraft && !cancelled && (
          <View style={[s.banner, { backgroundColor: theme.infoSurface }]}>
            <Ionicons name="document-text-outline" size={16} color={theme.info} />
            <ThemedText style={[s.bannerText, { color: theme.info }]}>
              This is a draft, so only you can see it. Saving keeps it a draft;
              publish it from the event page when it is ready.
            </ThemedText>
          </View>
        )}

        <KeyboardAvoidingView
          style={s.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
        <View style={s.formWrap}>
          <EventForm
            state={form}
            onChange={onChange}
            organisingCommunity={community}
            errors={fieldErrors}
            scrollToErrorToken={errorToken}
            coverError={coverError}
            existingCover={
              e.coverMediaId
                ? { eventId: e.id, coverMediaId: e.coverMediaId }
                : null
            }
            lockSchedule={locked}
          />
        </View>

        {error && (
          <View
            style={s.errorRow}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <Ionicons
              name="alert-circle-outline"
              size={16}
              color={theme.danger}
            />
            <View style={s.errorBody}>
              <ThemedText style={[s.errorText, { color: theme.danger }]}>
                {error}
              </ThemedText>
              {coverError && !submitting && (
                <View style={s.errorActions}>
                  <Pressable
                    onPress={() => void submit()}
                    accessibilityRole="button"
                    accessibilityLabel="Try the cover upload again"
                    style={[s.errorAction, { borderColor: theme.danger }]}
                  >
                    <ThemedText style={[s.errorActionText, { color: theme.danger }]}>
                      Try again
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      keepOldCover();
                      void submit({ skipCover: true });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Save without changing the cover"
                    style={[s.errorAction, { borderColor: theme.danger }]}
                  >
                    <ThemedText style={[s.errorActionText, { color: theme.danger }]}>
                      Save without the new cover
                    </ThemedText>
                  </Pressable>
                </View>
              )}
            </View>
          </View>
        )}

        <View style={[s.actions, { borderTopColor: theme.border }]}>
          <Pressable
            onPress={() => void submit()}
            disabled={submitting || cancelled}
            accessibilityRole="button"
            accessibilityLabel={submitting ? "Saving changes" : "Save changes"}
            accessibilityState={{ disabled: submitting || cancelled, busy: submitting }}
            style={[
              s.primaryBtn,
              (submitting || cancelled) && { opacity: 0.6 },
            ]}
          >
            <ThemedText style={s.primaryText}>
              {submitting ? "Saving…" : "Save changes"}
            </ThemedText>
          </Pressable>
        </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const createS = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    margin: Spacing.three,
    marginHorizontal: Spacing.four,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
  },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 19, fontWeight: "600" },
  formWrap: { flex: 1 },
  errorRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  errorBody: { flex: 1, gap: Spacing.two },
  errorText: { fontSize: 13, lineHeight: 19 },
  errorActions: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  errorAction: {
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    justifyContent: "center",
  },
  errorActionText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  actions: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  primaryBtn: {
    backgroundColor: theme.brand,
    borderRadius: BorderRadius.md,
    minHeight: 52,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { fontSize: 15, lineHeight: 20, fontWeight: "700", textAlign: "center", color: theme.textOnBrand },
});
