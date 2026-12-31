import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ApiError } from "@/core/api/api-error";
import { confirmCommunityAction } from "@/core/session/community-actions";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { FilterChipRow, RoundIconButton } from "@/shared/components/concept-kit";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { useToast } from "@/shared/components/social/toast";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import {
  CandidateCard,
  CandidateCardSkeleton,
  GRID_GAP,
} from "../components/candidate-card";
import { DatingHeader } from "../components/dating-header";
import {
  DiscoveryDeck,
  DiscoveryDeckSkeleton,
  type DeckDecision,
  type DeckHandle,
} from "../components/discovery-deck";
import { DiscoveryPickers } from "../components/discovery-pickers";
import { MatchOverlay } from "../components/match-overlay";
import {
  DatingSectionTabs,
  EmptyState,
  REPORT_REASONS,
} from "../components/matchmaking-ui";
import { ProfileMediaViewer } from "../components/profile-media-viewer";
import { useDiscoveryFilter } from "../hooks/use-discovery-filter";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { usePagedMatchmaking } from "../hooks/use-paged-matchmaking";
import { matchmakingError } from "../services/matchmaking-errors";
import type {
  PublicMatchmakingProfile,
  SwipeResult,
} from "../types/matchmaking-types";
import { takeDecisions } from "../utils/profile-decisions";
import { AppTabBar } from "@/core/navigation/app-tab-bar";

const profileId = (profile: PublicMatchmakingProfile) => profile.userId;

type DiscoveryTab = "discover" | "received" | "sent";

/** The deck fetches the next page while this many people are left. */
const PREFETCH_AT = 4;

/** The profile is gone or already decided elsewhere: drop the card. */
const isGone = (error: unknown) =>
  ApiError.isApiError(error) &&
  (error.isNotFound || error.httpStatus === 409);

/**
 * Dating discovery: one person at a time in a deck, narrowed by country and
 * community (the header subtitle). Not interested, Like and Not for now sit
 * under the card; swiping right likes, left passes and up is Not for now.
 * Someone put aside comes back after everyone not yet seen (the server orders
 * them last). Pass and like can be undone from the toast.
 *
 * Received and sent likes keep the two-column grid of cards, where liking
 * keeps a person in place so a mistaken tap can be taken back.
 */
export default function DiscoveryScreen() {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.floor((windowWidth - Spacing.three * 2 - GRID_GAP) / 2);
  const toast = useToast();
  const api = useMatchmakingApi();
  const { apiClient, session } = useSession();
  const routeParams = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<DiscoveryTab>(() =>
    routeParams.tab === "received" ? "received" : "discover",
  );
  const filter = useDiscoveryFilter(api);
  const { countryId, communityId, reload: reloadOptions } = filter;
  const fetcher = useCallback(
    (cursor?: string) =>
      tab === "discover"
        ? api.discover({ countryId, communityId }, cursor)
        : tab === "sent"
          ? api.sentLikes(cursor)
          : api.receivedLikes(cursor),
    [api, communityId, countryId, tab],
  );
  const page = usePagedMatchmaking(
    fetcher,
    profileId,
    "Dating profiles could not be loaded.",
    tab !== "discover" || filter.ready,
  );
  const { refresh, remove, restore } = page;

  const actingRef = useRef(false);
  const [acting, setActing] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [liked, setLiked] = useState<ReadonlySet<string>>(new Set());
  const [menuFor, setMenuFor] = useState<PublicMatchmakingProfile | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewer, setViewer] = useState<{
    profile: PublicMatchmakingProfile;
    index: number;
  } | null>(null);
  const [match, setMatch] = useState<{
    result: SwipeResult;
    profile: PublicMatchmakingProfile;
  } | null>(null);

  const deckRef = useRef<DeckHandle>(null);
  // Put aside with "Not for now" in this visit. The server shows them again
  // after everyone else; when only they are left, the deck says so instead
  // of cycling through them.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const markSkipped = useCallback((id: string, on: boolean) => {
    setSkipped((current) => {
      if (current.has(id) === on) return current;
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const markLiked = useCallback((id: string, on: boolean) => {
    setLiked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const selectTab = (next: DiscoveryTab) => {
    if (next === tab) refresh();
    setTab(next);
    setActionError(null);
  };

  /** One decision at a time, with its failure shown above the list. */
  const run = async (
    id: string,
    fallback: string,
    operation: () => Promise<void>,
  ) => {
    if (actingRef.current) return;
    actingRef.current = true;
    setActing(id);
    setActionError(null);
    try {
      await operation();
    } catch (error) {
      setActionError(matchmakingError(error, fallback));
    } finally {
      actingRef.current = false;
      setActing(null);
    }
  };

  const like = (profile: PublicMatchmakingProfile) =>
    run(profile.userId, "Your like could not be sent.", async () => {
      const confirmed = await confirmCommunityAction(
        apiClient,
        session?.access,
        {
          actionKey: "EXTENDED_MATCHMAKING_LIKE",
          title: `Like ${profile.displayName}?`,
          confirmLabel: "Like",
        },
      );
      if (!confirmed) return;
      const result = await api.swipe(profile.userId, "LIKE");
      if (result.matched) {
        remove(profile.userId);
        setMatch({ result, profile });
      } else {
        markLiked(profile.userId, true);
      }
    });

  const cancelLike = (profile: PublicMatchmakingProfile) =>
    run(profile.userId, "The like could not be cancelled.", async () => {
      await api.cancelLike(profile.userId);
      markLiked(profile.userId, false);
      if (tab === "sent") remove(profile.userId);
    });

  const isLiked = (profile: PublicMatchmakingProfile) =>
    tab === "sent" || liked.has(profile.userId);
  const toggleLike = (profile: PublicMatchmakingProfile) =>
    void (isLiked(profile) ? cancelLike(profile) : like(profile));

  const undoPass = (profile: PublicMatchmakingProfile, index: number) =>
    run(profile.userId, "That could not be undone.", async () => {
      await api.rewind();
      restore(profile, index);
    });

  const pass = (profile: PublicMatchmakingProfile) =>
    run(profile.userId, "That could not be saved.", async () => {
      const index = page.items.findIndex(
        (item) => item.userId === profile.userId,
      );
      await api.swipe(profile.userId, "PASS");
      remove(profile.userId);
      toast.show(`You won’t see ${profile.displayName} again`, {
        actionLabel: "Undo",
        onAction: () => void undoPass(profile, Math.max(0, index)),
        duration: 7000,
      });
    });

  // ---- the deck (Discover) ----

  /**
   * Sends a decision on the top card. The card leaves first (unless the swipe
   * already sent it away); if sending fails it comes back, unless the person
   * is gone or was decided elsewhere, which drops the card.
   */
  const sendDecision = async <T,>(
    profile: PublicMatchmakingProfile,
    decision: DeckDecision,
    left: boolean,
    send: () => Promise<T>,
  ): Promise<T> => {
    if (!left) await deckRef.current?.dismiss(decision);
    try {
      return await send();
    } catch (error) {
      if (isGone(error)) remove(profile.userId);
      else deckRef.current?.restore();
      throw error;
    }
  };

  const undoLike = (profile: PublicMatchmakingProfile) =>
    run(profile.userId, "The like could not be cancelled.", async () => {
      await api.cancelLike(profile.userId);
      restore(profile, 0);
    });

  const likeTop = (profile: PublicMatchmakingProfile, left: boolean) =>
    run(profile.userId, "Your like could not be sent.", async () => {
      const confirmed = await confirmCommunityAction(
        apiClient,
        session?.access,
        {
          actionKey: "EXTENDED_MATCHMAKING_LIKE",
          title: `Like ${profile.displayName}?`,
          confirmLabel: "Like",
        },
      );
      if (!confirmed) {
        if (left) deckRef.current?.restore();
        return;
      }
      const result = await sendDecision(profile, "like", left, () =>
        api.swipe(profile.userId, "LIKE"),
      );
      remove(profile.userId);
      if (result.matched) {
        setMatch({ result, profile });
      } else {
        toast.show(`You liked ${profile.displayName}`, {
          actionLabel: "Undo",
          onAction: () => void undoLike(profile),
          duration: 5000,
        });
      }
    });

  const passTop = (profile: PublicMatchmakingProfile, left: boolean) =>
    run(profile.userId, "That could not be saved.", async () => {
      await sendDecision(profile, "pass", left, () =>
        api.swipe(profile.userId, "PASS"),
      );
      remove(profile.userId);
      toast.show(`You won’t see ${profile.displayName} again`, {
        actionLabel: "Undo",
        onAction: () => void undoPass(profile, 0),
        duration: 7000,
      });
    });

  /** Not for now: they come back after everyone not seen yet. */
  const later = (profile: PublicMatchmakingProfile, left: boolean) =>
    run(profile.userId, "That could not be saved.", async () => {
      await sendDecision(profile, "later", left, () => api.defer(profile.userId));
      markSkipped(profile.userId, true);
      remove(profile.userId);
    });

  const decide = (
    profile: PublicMatchmakingProfile,
    decision: DeckDecision,
    left = false,
  ) => {
    if (actingRef.current) {
      // Busy with the previous card: a swiped-away card comes back.
      if (left) deckRef.current?.restore();
      return;
    }
    if (decision === "like") void likeTop(profile, left);
    else if (decision === "pass") void passTop(profile, left);
    else void later(profile, left);
  };

  /** Shows the people put aside in this visit again, after anyone new. */
  const showSkipped = () => {
    setSkipped(new Set());
    setActionError(null);
    refresh();
  };

  const report = (profile: PublicMatchmakingProfile, reason: string) =>
    run(profile.userId, "Your report could not be sent.", async () => {
      await api.reportProfile(profile.userId, reason);
      toast.show("Report sent. Your identity is kept private.");
    });

  const block = (profile: PublicMatchmakingProfile) =>
    run(profile.userId, "This member could not be blocked.", async () => {
      await api.block(profile.userId);
      remove(profile.userId);
      toast.show(`${profile.displayName} is blocked`);
    });

  // Coming back from a profile applies what was decided there and keeps the
  // member's place; after anything else the list may be out of date.
  const openedProfile = useRef<{ fromSent: boolean; fromDeck: boolean } | null>(
    null,
  );
  const focusedBefore = useRef(false);
  const openProfile = (profile: PublicMatchmakingProfile) => {
    openedProfile.current = {
      fromSent: tab === "sent",
      fromDeck: tab === "discover",
    };
    router.push(
      `/(app)/matchmaking/profile/${profile.userId}${
        isLiked(profile) ? "?liked=1" : ""
      }` as never,
    );
  };
  useFocusEffect(
    useCallback(() => {
      const decisions = takeDecisions();
      if (!focusedBefore.current) {
        focusedBefore.current = true;
        return;
      }
      if (openedProfile.current) {
        const { fromSent, fromDeck } = openedProfile.current;
        openedProfile.current = null;
        for (const [id, decision] of decisions) {
          if (
            decision === "GONE" ||
            (fromDeck && decision === "LIKED") ||
            (fromSent && decision === "LIKE_CANCELLED")
          )
            remove(id);
          else markLiked(id, decision === "LIKED");
        }
        return;
      }
      void reloadOptions();
      refresh();
    }, [markLiked, refresh, reloadOptions, remove]),
  );

  const narrowed = Boolean(countryId || communityId);
  const preferencesButton = (
    <PrimaryButton
      label="Review preferences"
      variant="secondary"
      onPress={() => router.push("/(app)/matchmaking/preferences" as never)}
    />
  );
  const likesEmpty =
    tab === "sent" ? (
      <EmptyState
        title="No outgoing likes"
        body="People you like appear here until you match or take the like back."
      />
    ) : (
      <EmptyState
        title="No likes yet"
        body="When someone likes you, they appear here so you can like them back."
      />
    );

  // The deck: the server's order, minus nobody. Someone put aside in this
  // visit only comes back after everyone else, so once one is on top, only
  // they are left.
  const deckTab = tab === "discover";
  const onlySkippedLeft =
    deckTab && page.items.length > 0 && skipped.has(page.items[0].userId);
  const deckProfiles = onlySkippedLeft
    ? []
    : (() => {
        const top = page.items[0];
        if (!top) return [];
        const behind = page.items.find((p, i) => i > 0 && !skipped.has(p.userId));
        return behind ? [top, behind] : [top];
      })();
  const { loadMore, loading, refreshing } = page;
  const remaining = page.items.length;
  useEffect(() => {
    if (deckTab && !onlySkippedLeft && !loading && !refreshing && remaining < PREFETCH_AT)
      loadMore();
  }, [deckTab, loadMore, loading, onlySkippedLeft, refreshing, remaining]);

  const skippedCount = skipped.size;
  const deckEmpty =
    skippedCount > 0 ? (
      <EmptyState
        title="You’re all caught up"
        body={`You’ve seen everyone here. ${
          skippedCount === 1 ? "One person you" : `${skippedCount} people you`
        } put aside for now can come back.`}
        icon="checkmark-done-outline"
        action={
          <View style={styles.emptyActions}>
            <PrimaryButton label="Show skipped profiles" onPress={showSkipped} />
            {preferencesButton}
          </View>
        }
      />
    ) : narrowed ? (
      <EmptyState
        title="Nobody here yet"
        body="Try another country or community, or look across all your dating communities."
        icon="earth-outline"
        action={
          <PrimaryButton
            label="Show everyone"
            onPress={filter.showEveryone}
          />
        }
      />
    ) : (
      <EmptyState
        title="You’re all caught up"
        body="New people appear as they join. Look in another community, or widen your age, distance and other preferences."
        icon="checkmark-done-outline"
        action={
          <View style={styles.emptyActions}>
            <PrimaryButton label="Check again" variant="secondary" onPress={refresh} />
            {preferencesButton}
            <PrimaryButton
              label={t("datingExtras.lookAgain")}
              variant="ghost"
              onPress={() => router.push("/(app)/matchmaking/passes" as never)}
            />
          </View>
        }
      />
    );

  const openMenu = (profile: PublicMatchmakingProfile) => {
    setMenuFor(profile);
    setMenuOpen(true);
  };

  const deck = page.loading ? (
    <DiscoveryDeckSkeleton />
  ) : page.error && page.items.length === 0 ? (
    <ErrorState message={page.error} onRetry={refresh} />
  ) : deckProfiles.length > 0 ? (
    <DiscoveryDeck
      ref={deckRef}
      profiles={deckProfiles}
      busy={acting !== null && acting === deckProfiles[0]?.userId}
      disabled={acting !== null}
      onOpen={openProfile}
      onOpenMedia={(profile, index) => setViewer({ profile, index })}
      onMore={openMenu}
      onDecide={decide}
    />
  ) : !onlySkippedLeft && (page.loadingMore || page.nextCursor) ? (
    <DiscoveryDeckSkeleton />
  ) : (
    <ScrollView
      contentContainerStyle={styles.emptyScroll}
      refreshControl={
        <RefreshControl
          refreshing={page.refreshing}
          onRefresh={refresh}
          tintColor={theme.brand}
        />
      }
    >
      {deckEmpty}
    </ScrollView>
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <SafeAreaView style={styles.root} edges={["top"]}>
        <DatingHeader
          title="Dating"
          subtitle={
            deckTab ? (
              <DiscoveryPickers filter={filter} />
            ) : tab === "sent" ? (
              "People you like"
            ) : (
              "People who like you"
            )
          }
          actions={
            <>
              <RoundIconButton
                variant="raised"
                icon="shield-checkmark-outline"
                label="Safety and settings"
                onPress={() => router.push("/(app)/matchmaking/settings" as never)}
              />
              <RoundIconButton
                variant="raised"
                icon="options-outline"
                label="Discovery preferences"
                onPress={() => router.push("/(app)/matchmaking/preferences" as never)}
              />
            </>
          }
        />
        <DatingSectionTabs
          active={deckTab ? "home" : "likes"}
          onHome={() => selectTab("discover")}
          onLikes={() => selectTab("received")}
        />
        {deckTab ? null : (
          <View style={styles.likes}>
            <FilterChipRow
              options={[
                { value: "received", label: "Received" },
                { value: "sent", label: "Sent" },
              ]}
              value={tab}
              onChange={selectTab}
            />
          </View>
        )}

        {actionError ? (
          <ThemedText
            style={[TextStyles.caption, styles.error, { color: theme.danger }]}
            accessibilityRole="alert"
          >
            {actionError}
          </ThemedText>
        ) : null}

        <View style={[styles.content, deckTab && styles.deckContent]}>
          {deckTab ? (
            deck
          ) : page.loading ? (
            <View style={styles.grid}>
              <CandidateCardSkeleton width={cardWidth} />
            </View>
          ) : page.error && page.items.length === 0 ? (
            <ErrorState message={page.error} onRetry={refresh} />
          ) : (
            <FlatList
              data={page.items}
              extraData={[acting, liked]}
              keyExtractor={profileId}
              numColumns={2}
              columnWrapperStyle={styles.row}
              renderItem={({ item }) => (
                <CandidateCard
                  profile={item}
                  width={cardWidth}
                  liked={isLiked(item)}
                  likeLabel={tab === "received" ? "Like back" : "Like"}
                  busy={acting === item.userId}
                  disabled={acting !== null}
                  onOpen={openProfile}
                  onOpenMedia={(profile, index) => setViewer({ profile, index })}
                  onToggleLike={toggleLike}
                  onPass={(profile) => void pass(profile)}
                  onMore={openMenu}
                />
              )}
              contentContainerStyle={styles.grid}
              refreshControl={
                <RefreshControl
                  refreshing={page.refreshing}
                  onRefresh={refresh}
                  tintColor={theme.brand}
                />
              }
              onEndReached={page.loadMore}
              onEndReachedThreshold={0.6}
              ListEmptyComponent={likesEmpty}
              ListFooterComponent={
                page.loadingMore ? (
                  <ActivityIndicator style={styles.footer} color={theme.brand} />
                ) : page.error ? (
                  <View style={styles.footer}>
                    <ThemedText
                      style={[TextStyles.caption, styles.center, { color: theme.danger }]}
                      accessibilityRole="alert"
                    >
                      {page.error}
                    </ThemedText>
                    <PrimaryButton
                      label="Load more people"
                      variant="ghost"
                      onPress={page.retry}
                    />
                  </View>
                ) : undefined
              }
              initialNumToRender={6}
              windowSize={9}
            />
          )}
        </View>
      </SafeAreaView>
      <AppTabBar active="discover" />

      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={menuFor?.displayName}
        groups={
          menuFor
            ? [
                [
                  {
                    key: "view",
                    label: "View profile",
                    icon: "person-outline",
                    onPress: () => openProfile(menuFor),
                  },
                  ...(deckTab
                    ? [
                        {
                          key: "later",
                          label: "Not for now",
                          icon: "time-outline" as const,
                          onPress: () => decide(menuFor, "later"),
                        },
                        {
                          key: "pass",
                          label: "Not interested",
                          icon: "eye-off-outline" as const,
                          onPress: () => decide(menuFor, "pass"),
                        },
                      ]
                    : isLiked(menuFor)
                      ? []
                      : [
                          {
                            key: "pass",
                            label: "Not interested",
                            icon: "eye-off-outline" as const,
                            onPress: () => void pass(menuFor),
                          },
                        ]),
                ],
                [
                  {
                    key: "report",
                    label: "Report",
                    icon: "flag-outline",
                    page: {
                      title: "Why are you reporting this member?",
                      items: REPORT_REASONS.map((reason) => ({
                        key: reason.value,
                        label: reason.label,
                        onPress: () => void report(menuFor, reason.value),
                      })),
                    },
                  },
                  {
                    key: "block",
                    label: "Block",
                    icon: "ban-outline",
                    destructive: true,
                    confirm: {
                      message: `Block ${menuFor.displayName}? You won’t see each other in Dating any more.`,
                      confirmLabel: "Block",
                      confirmA11yLabel: "Confirm block",
                    },
                    onPress: () => void block(menuFor),
                  },
                ],
              ]
            : []
        }
      />
      {viewer ? (
        <ProfileMediaViewer
          profile={viewer.profile}
          index={viewer.index}
          reload={() => api.candidate(viewer.profile.userId)}
          onClose={() => setViewer(null)}
        />
      ) : null}
      <MatchOverlay
        match={match?.result ?? null}
        profile={match?.profile ?? null}
        onOpenChat={(conversationId) => {
          setMatch(null);
          router.push(`/(app)/messages/${conversationId}` as never);
        }}
        onViewMatch={(matchId) => {
          setMatch(null);
          router.push(`/(app)/matchmaking/matches/${matchId}` as never);
        }}
        onDismiss={() => setMatch(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  likes: { paddingBottom: Spacing.two },
  content: { flex: 1 },
  deckContent: { paddingTop: Spacing.one },
  emptyScroll: { flexGrow: 1, justifyContent: "center", paddingHorizontal: Spacing.three },
  emptyActions: { alignSelf: "stretch", gap: Spacing.two },
  grid: {
    flexGrow: 1,
    gap: GRID_GAP,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.four,
  },
  row: { gap: GRID_GAP },
  footer: { paddingVertical: Spacing.three, alignItems: "center" },
  center: { textAlign: "center" },
  error: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    textAlign: "center",
  },
});
