/**
 * EditEventScreen — loads the event into the shared form and PATCHes changes.
 * Route: /(app)/events/edit/[id]
 * Schedule/mode/location changes are blocked once the event has started
 * (server-side); the form shows that state up front.
 */

import React, { useCallback, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { EventsHeader } from "../components/events-header";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { LoadingScreen } from "@/shared/components/loading-screen";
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
  validateEventForm,
} from "../components/event-form";
import type { EventFormState } from "../components/event-form";
import type { EventDetail } from "../types/event-types";
import { zonedToUtc } from "../utils/event-time";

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
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Snapshot at mount: "started" only needs an approximate current time.
  const [now] = useState(() => Date.now());

  React.useEffect(() => {
    let cancelled = false;
    eventApi
      .eventDetail(id)
      .then((d) => {
        if (cancelled) return;
        setDetail(d);
        setForm(formStateFromEvent(d));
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
          setError(
            ApiError.isApiError(e) ? e.userMessage : "Failed to load event.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- event + community resolve once per id
  }, [eventApi, id]);

  const onChange = useCallback((patch: Partial<EventFormState>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const submit = useCallback(async () => {
    if (!form || !detail || submitting) return;
    const validation = validateEventForm(form);
    if (validation) {
      setError(validation);
      return;
    }
    setSubmitting(true);
    setError(null);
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
        setError("Invalid date or time.");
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
      if (form.categoryId !== e.categoryId) patch.categoryId = form.categoryId;
      if (form.eventMode !== e.eventMode) patch.eventMode = form.eventMode;
      if (form.visibilityScope !== e.visibilityScope)
        patch.visibilityScope = form.visibilityScope;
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
      if (form.cover) {
        patch.coverMediaId = await uploadCover(apiClient, form.cover);
      }

      // Lifecycle guard (mirrors the backend): once the event has started only
      // the title, description, cover and capacity increases may change.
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
            "This event already started — only the title, description, cover and capacity increases can change.",
          );
          return;
        }
      }

      if (Object.keys(patch).length === 0) {
        Alert.alert("Nothing to update", "No fields have changed.");
        return;
      }
      await eventApi.updateEvent(id, patch);
      router.replace(`/(app)/events/${id}` as never);
    } catch (err) {
      setError(
        ApiError.isApiError(err)
          ? err.userMessage
          : "Could not update the event.",
      );
    } finally {
      setSubmitting(false);
    }
  }, [form, detail, now, submitting, eventApi, apiClient, id, router]);

  if (loading) return <LoadingScreen />;
  if (error && !detail)
    return <ErrorState message={error} onRetry={() => setLoading(true)} />;
  if (!form || !detail) return <ErrorState message="Event not found." />;

  const e = detail.event;
  const started = new Date(e.startsAt).getTime() <= now;
  const cancelled = e.cancelledAt !== null;

  return (
    <ThemedView style={s.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={s.safeArea} edges={["top", "left", "right"]}>
        <EventsHeader title="Edit event" subtitle={e.title} onBack={safeBack} />

        {cancelled && (
          <View
            style={[s.banner, { backgroundColor: theme.dangerSubtle }]}
          >
            <Ionicons name="alert-circle" size={16} color={theme.danger} />
            <ThemedText style={[s.bannerText, { color: theme.danger }]}>
              This event is cancelled and can no longer be edited.
            </ThemedText>
          </View>
        )}
        {started && !cancelled && (
          <View
            style={[s.banner, { backgroundColor: theme.warningSubtle }]}
          >
            <Ionicons
              name="time-outline"
              size={16}
              color={theme.warning}
            />
            <ThemedText style={[s.bannerText, { color: theme.warning }]}>
              This event already started — only the title, description, cover
              and capacity increases can change.
            </ThemedText>
          </View>
        )}
        {e.coverMediaId && !form.cover && (
          <View style={s.existingCoverRow}>
            <Ionicons name="image" size={14} color={theme.brand} />
            <ThemedText style={s.existingCoverText} themeColor="textSecondary">
              A cover image is set — selecting a new one replaces it.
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
          />
        </View>

        {error && (
          <View style={s.errorRow}>
            <Ionicons
              name="alert-circle-outline"
              size={15}
              color={theme.danger}
            />
            <ThemedText style={[s.errorText, { color: theme.danger }]}>
              {error}
            </ThemedText>
          </View>
        )}

        <View style={[s.actions, { borderTopColor: theme.border }]}>
          <Pressable
            onPress={() => void submit()}
            disabled={submitting || cancelled}
            accessibilityRole="button"
            accessibilityLabel={submitting ? "Saving changes" : "Save changes"}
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
    alignItems: "center",
    gap: 8,
    margin: Spacing.three,
    marginHorizontal: Spacing.four,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
  },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  existingCoverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  existingCoverText: { fontSize: 12 },
  formWrap: { flex: 1 },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.one + Spacing.half,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18 },
  actions: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  primaryBtn: {
    backgroundColor: theme.brand,
    borderRadius: BorderRadius.md,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { fontSize: 15, fontWeight: "700", color: theme.textOnBrand },
});
