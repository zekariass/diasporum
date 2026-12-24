import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { confirmCommunityAction } from "@/core/session/community-actions";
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

/**
 * Dating discovery: a two-column grid of people, narrowed by country and
 * community. The same cards show received and sent likes. Liking keeps a
 * person in place so a mistaken tap can be taken back; "Not interested"
 * removes them, with undo.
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
  const openedProfile = useRef<{ fromSent: boolean } | null>(null);
  const focusedBefore = useRef(false);
  const openProfile = (profile: PublicMatchmakingProfile) => {
    openedProfile.current = { fromSent: tab === "sent" };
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
        const { fromSent } = openedProfile.current;
        openedProfile.current = null;
        for (const [id, decision] of decisions) {
          if (decision === "GONE" || (fromSent && decision === "LIKE_CANCELLED"))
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
  const empty =
    tab === "sent" ? (
      <EmptyState
        title="No outgoing likes"
        body="People you like appear here until you match or take the like back."
      />
    ) : tab === "received" ? (
      <EmptyState
        title="No likes yet"
        body="When someone likes you, they appear here so you can like them back."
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
        title="You’ve seen everyone for now"
        body="Choose another community above, or widen your age, distance and other preferences."
        action={preferencesButton}
      />
    );

  const openMenu = (profile: PublicMatchmakingProfile) => {
    setMenuFor(profile);
    setMenuOpen(true);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <SafeAreaView style={styles.root} edges={["top"]}>
        <DatingHeader
          navMenu
          title={tab === "discover" ? "Dating" : "Likes"}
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
          active={tab === "discover" ? "home" : "likes"}
          onHome={() => selectTab("discover")}
          onLikes={() => selectTab("received")}
        />
        {tab === "discover" ? (
          <DiscoveryPickers filter={filter} />
        ) : (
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

        <View style={styles.content}>
          {page.loading ? (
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
              ListEmptyComponent={empty}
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
                  ...(isLiked(menuFor)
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
