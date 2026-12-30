/**
 * EventParticipantsScreen — paginated participant browsing with RSVP status
 * filters. Every request hits the authorized participants endpoint, so the
 * backend only ever returns data for events the viewer can access; the client
 * adds no bypass of its own.
 * Route: /(app)/events/participants/[id]
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { Avatar } from "@/shared/components/social/avatar";
import { useSession } from "@/core/session/session-provider";
import { createEventApi } from "../services/event-api";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type {
  EventParticipant,
  ParticipantCounts,
  RsvpStatus,
} from "../types/event-types";
import { participantTotal, participantsHasMore } from "../utils/participants";

type StatusFilter = "ALL" | RsvpStatus;

const FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "GOING", label: "Going" },
  { key: "INTERESTED", label: "Interested" },
  { key: "WAITLISTED", label: "Waitlisted" },
];

const PAGE_SIZE = 20;

export default function EventParticipantsScreen() {
  const s = useThemedStyles(createS);
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { apiClient } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);

  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [items, setItems] = useState<EventParticipant[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [counts, setCounts] = useState<ParticipantCounts | null>(null);
  const [query, setQuery] = useState("");
  const [eventTitle, setEventTitle] = useState<string | null>(null);

  const loadPage = useCallback(
    async (filter: StatusFilter, nextPage: number) => {
      if (nextPage === 0) setLoading(true);
      else setLoadingMore(true);
      try {
        const r = await eventApi.participants(
          id,
          filter === "ALL" ? undefined : filter,
          nextPage,
          PAGE_SIZE,
        );
        setItems((prev) => (nextPage === 0 ? r.items : [...prev, ...r.items]));
        setCounts(r.counts);
        // The server drops blocked people after paging, so a short page does not
        // mean the end: also compare against the count for this filter.
        setHasMore(
          participantsHasMore(r.items.length, nextPage, PAGE_SIZE, filter, r.counts),
        );
        setPage(nextPage);
        setError(null);
      } catch (e) {
        setError(
          ApiError.isApiError(e)
            ? e.userMessage
            : "Failed to load participants.",
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [eventApi, id],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state updates happen asynchronously after the fetch resolves
    void loadPage(status, 0);
  }, [loadPage, status]);

  useEffect(() => {
    let cancelled = false;
    eventApi
      .eventDetail(id)
      .then((d) => {
        if (!cancelled) setEventTitle(d.event.title);
      })
      .catch(() => {
        /* title is decorative only */
      });
    return () => {
      cancelled = true;
    };
  }, [eventApi, id]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadPage(status, 0);
  }, [loadPage, status]);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      needle
        ? items.filter(
            (p) =>
              (p.profile.displayName ?? "").toLowerCase().includes(needle) ||
              p.profile.username.toLowerCase().includes(needle),
          )
        : items,
    [items, needle],
  );

  const changeFilter = (next: StatusFilter) => {
    if (next === status) return;
    setStatus(next);
  };

  return (
    <ThemedView style={s.root}>
      <AppStatusBar />
      <SafeAreaView style={s.safeArea} edges={["top", "left", "right"]}>
        <View style={[s.header, { borderBottomColor: theme.border }]}>
          <Pressable
            onPress={safeBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={s.backBtn}
          >
            <Ionicons name="chevron-back" size={24} color={theme.text} />
          </Pressable>
          <View style={s.headerTitles}>
            <ThemedText type="title" style={s.headerTitle}>
              Participants
            </ThemedText>
            {eventTitle && (
              <ThemedText
                style={s.headerSub}
                themeColor="textSecondary"
                numberOfLines={2}
              >
                {eventTitle}
              </ThemedText>
            )}
          </View>
          <View style={s.headerSpacer} />
        </View>

        <View style={[s.searchBox, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
          <Ionicons name="search" size={18} color={theme.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name or username"
            placeholderTextColor={theme.textSecondary}
            accessibilityLabel="Search participants"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={[s.searchInput, { color: theme.text }]}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery("")}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
            </Pressable>
          ) : null}
        </View>

        <View style={s.filterRow}>
          {FILTERS.map((f) => (
            <FilterChip
              key={f.key}
              label={f.label}
              active={status === f.key}
              count={counts ? participantTotal(f.key, counts) : null}
              onPress={() => changeFilter(f.key)}
            />
          ))}
        </View>

        {loading ? (
          <RowSkeleton rows={6} label="Loading participants" />
        ) : error && items.length === 0 ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Couldn't load participants"
            body={error}
            actionLabel="Try again"
            actionIcon="refresh"
            onAction={() => void loadPage(status, 0)}
          />
        ) : (
          <ScrollView
            style={s.list}
            contentContainerStyle={s.listContent}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refresh}
                tintColor={theme.text}
              />
            }
          >
            <View style={[s.privacyNote, { backgroundColor: theme.backgroundElement }]}>
              <Ionicons name="shield-checkmark-outline" size={16} color={theme.brand} />
              <ThemedText style={s.privacyText} themeColor="textSecondary">
                Only people who can see this event are listed, and people who have blocked you or
                whom you have blocked are left out. Names and usernames are all you see here.
              </ThemedText>
            </View>
            {error ? (
              <View style={[s.inlineError, { backgroundColor: theme.errorSurface }]} accessibilityRole="alert">
                <ThemedText style={[s.inlineErrorText, { color: theme.error }]}>{error}</ThemedText>
              </View>
            ) : null}
            {items.length === 0 ? (
              <StateView
                icon="people-outline"
                title={status === "ALL" ? "No one yet" : `No one is ${FILTERS.find((f) => f.key === status)?.label.toLowerCase()}`}
                body="When people RSVP or buy tickets, they will show up here."
              />
            ) : visible.length === 0 ? (
              <StateView
                icon="search-outline"
                title="No match"
                body={
                  hasMore
                    ? "No one loaded so far matches. Load more to search further."
                    : "No one in this list matches that search."
                }
              />
            ) : null}
            {visible.map((p) => (
              <ParticipantRow key={p.profile.id} participant={p} />
            ))}
            {hasMore && (
              <Pressable
                onPress={() => void loadPage(status, page + 1)}
                disabled={loadingMore}
                accessibilityRole="button"
                accessibilityLabel="Load more participants"
                style={[
                  s.moreBtn,
                  { borderColor: theme.border },
                  loadingMore && { opacity: 0.6 },
                ]}
              >
                <ThemedText style={s.moreText}>
                  {loadingMore ? "Loading…" : "Load more"}
                </ThemedText>
              </Pressable>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function ParticipantRow({ participant }: { participant: EventParticipant }) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  const name =
    participant.profile.displayName ?? `@${participant.profile.username}`;
  return (
    <View style={[s.row, { borderBottomColor: theme.border }]}>
      <Avatar
        name={name}
        mediaId={participant.profile.avatarMediaId}
        userId={participant.profile.id}
        size={40}
      />
      <View style={s.rowText}>
        <ThemedText style={s.rowName}>{name}</ThemedText>
        {participant.profile.displayName && (
          <ThemedText style={s.rowHandle} themeColor="textSecondary">
            @{participant.profile.username}
          </ThemedText>
        )}
      </View>
      <StatusBadge status={participant.rsvpStatus} />
    </View>
  );
}

function StatusBadge({ status }: { status: RsvpStatus }) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  const label =
    status === "GOING"
      ? "Going"
      : status === "INTERESTED"
        ? "Interested"
        : status === "WAITLISTED"
          ? "Waitlisted"
          : "Not going";
  const tone =
    status === "GOING"
      ? { bg: theme.successSurface, fg: theme.success }
      : status === "INTERESTED"
        ? { bg: theme.infoSurface, fg: theme.info }
        : status === "WAITLISTED"
          ? { bg: theme.warningSurface, fg: theme.warning }
          : { bg: theme.backgroundElement, fg: theme.textSecondary };
  return (
    <View style={[s.badge, { backgroundColor: tone.bg }]}>
      <ThemedText style={[s.statusText, { color: tone.fg }]}>{label}</ThemedText>
    </View>
  );
}

function FilterChip({
  label,
  active,
  count,
  onPress,
}: {
  label: string;
  active: boolean;
  count: number | null;
  onPress: () => void;
}) {
  const s = useThemedStyles(createS);
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={[
        s.chip,
        {
          backgroundColor: active
            ? theme.brand
            : theme.backgroundElement,
          borderColor: active ? theme.brand : theme.border,
        },
      ]}
    >
      <ThemedText style={[s.chipText, active && { color: theme.textOnBrand }]}>
        {label}
      </ThemedText>
      {count !== null ? (
        <ThemedText
          style={[s.chipCount, active && { color: theme.textOnBrand }]}
          themeColor={active ? undefined : "textSecondary"}
        >
          {count}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

const createS = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitles: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 18, lineHeight: 24 },
  headerSub: { fontSize: 13, lineHeight: 18, marginTop: 1 },
  headerSpacer: { width: 8 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 48,
    marginHorizontal: Spacing.four,
    marginTop: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
  },
  searchInput: { flex: 1, minHeight: 44, fontSize: 15, paddingVertical: Spacing.one },
  privacyNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    marginHorizontal: Spacing.four,
    marginTop: Spacing.two,
    marginBottom: Spacing.two,
    padding: Spacing.three,
    borderRadius: BorderRadius.lg,
  },
  privacyText: { flex: 1, fontSize: 12, lineHeight: 18 },
  inlineError: { marginHorizontal: Spacing.four, marginBottom: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.lg },
  inlineErrorText: { fontSize: 13, lineHeight: 19, fontWeight: "600" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: BorderRadius.full, alignSelf: "center" },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  chipCount: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  list: { flex: 1 },
  listContent: { paddingBottom: Spacing.six },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  rowName: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  rowHandle: { fontSize: 13, lineHeight: 18 },
  statusText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  moreBtn: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    marginHorizontal: Spacing.four,
    marginTop: Spacing.three,
    minHeight: 48,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  moreText: { fontSize: 14, fontWeight: "600" },
});
