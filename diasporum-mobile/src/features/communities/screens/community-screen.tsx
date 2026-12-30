/**
 * CommunityScreen — Figma "Community Feed": the community's header (size, route,
 * followed members, description, Join / Invite) over Posts, Events, Members and
 * About. Posts, events and members are for members; everyone can read About.
 * Route: /(app)/community/[id]
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createEventApi } from "@/features/events/services/event-api";
import type { EventItem } from "@/features/events/types/event-types";
import { formatEventDate } from "@/features/events/utils/event-time";
import { ComposerBar } from "@/features/feed/components/composer-bar";
import { PostItem } from "@/features/feed/components/post-item";
import { PremiumPostingBanner, useLacksPremium } from "@/features/feed/components/premium-posting-banner";
import type { FeedItem, ProfileSummary } from "@/features/feed/types/feed-types";
import { openPostDetail } from "@/features/feed/utils/post-detail-seed";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { FollowedFacepile } from "../components/followed-facepile";
import { JoinedSheet } from "../components/joined-sheet";
import { useCommunityOverviews } from "../hooks/use-community-overviews";
import { postingRule } from "../utils/posting-rule";
import { sharesCountry } from "../utils/shared-country";
import { useCommunityMembers } from "../hooks/use-community-members";
import { useCommunityPosts } from "../hooks/use-community-posts";
import { createCommunityApi } from "../services/community-api";
import { membersLabel, routeLabel, summaryLine } from "../utils/community-format";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";
import { appAlert } from "@/shared/components/alert-host";
import { inviteShareUrl } from "@/core/linking/share-links";

type Tab = "POSTS" | "EVENTS" | "MEMBERS" | "ABOUT";
const TABS: { key: Tab; label: string }[] = [
  { key: "POSTS", label: "Posts" },
  { key: "EVENTS", label: "Events" },
  { key: "MEMBERS", label: "Members" },
  { key: "ABOUT", label: "About" },
];

type Row =
  | { kind: "post"; key: string; item: FeedItem }
  | { kind: "event"; key: string; event: EventItem["event"] }
  | { kind: "member"; key: string; member: ProfileSummary };

export default function CommunityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session, joinCommunity, setActiveCommunity, refresh } = useSession();
  const communityApi = useMemo(() => createCommunityApi(apiClient), [apiClient]);

  const membership = (session?.memberships ?? []).find((m) => m.communityId === id);
  const joined = membership != null;
  // Moderators keep the member list; the server applies the same rule.
  const membersClosed =
    session?.access?.communities?.find((c) => c.communityId === id)?.sharesCountry === false &&
    membership?.role !== "MODERATOR" &&
    membership?.role !== "COMMUNITY_ADMIN";
  const defaultId = session?.access?.defaultCommunityId ?? null;
  const isDefault = id === defaultId;
  const isBrowsing = id === session?.activeCommunityId;
  // Everything but the home community needs Premium to post, home or no home.
  const extended = joined && session?.access != null && !isDefault;
  const needsPremium = useLacksPremium(extended);

  const ids = useMemo(() => [id], [id]);
  const { byId, reload: reloadOverview } = useCommunityOverviews(ids);
  const overview = byId.get(id);
  const [tab, setTab] = useState<Tab>("POSTS");
  const [menu, setMenu] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const [busy, setBusy] = useState(false);

  const posts = useCommunityPosts(id, joined);
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const members = useCommunityMembers(id, joined && tab === "MEMBERS" && !membersClosed);

  useEffect(() => {
    if (!joined) return;
    let cancelled = false;
    if (tab === "EVENTS" && events == null) {
      createEventApi(apiClient)
        .communityEvents(id)
        .then((p) => !cancelled && setEvents(p.items))
        .catch(() => !cancelled && setEvents([]));
    }
    return () => {
      cancelled = true;
    };
  }, [apiClient, id, joined, tab, events]);

  const run = useCallback(
    async (work: () => Promise<unknown>, failure: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await work();
      } catch (e) {
        appAlert(failure, ApiError.isApiError(e) ? e.userMessage : "Please try again.");
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  const join = () =>
    run(async () => {
      await joinCommunity(id);
      reloadOverview();
      setWelcome(true);
    }, "Couldn't join");
  const browse = () =>
    run(async () => {
      await setActiveCommunity(id);
      router.navigate("/(app)/(tabs)" as never);
    }, "Couldn't switch community");
  const leave = () =>
    run(async () => {
      await communityApi.leave(id);
      await refresh();
      safeBack();
    }, "Couldn't leave");
  const compose = () =>
    run(async () => {
      // The composer posts to the browsed community.
      if (!isBrowsing) await setActiveCommunity(id);
      router.push("/(app)/posts/create" as never);
    }, "Couldn't open the composer");
  const invite = () => {
    void Share.share({
      message: `Join me in ${overview?.name ?? "my community"} on Diasporum.\n${inviteShareUrl(id)}`,
    }).catch(() => {});
  };

  const name = overview?.name ?? "Community";
  const wouldBeHome =
    overview?.origin?.id === session?.profile?.originCountryId &&
    overview?.destination?.id === session?.profile?.currentCountryId;
  const rows: Row[] = !joined
    ? []
    : tab === "POSTS"
      ? posts.items
          .filter((i) => i.contentType !== "EVENT_REFERENCE")
          .map((item) => ({ kind: "post", key: item.itemId, item }))
      : tab === "EVENTS"
        ? (events ?? []).map(({ event }) => ({ kind: "event", key: event.id, event }))
        : tab === "MEMBERS"
          ? members.items.map((member) => ({ kind: "member", key: member.id, member }))
          : [];

  const button = (label: string, icon: "checkmark" | "paper-plane-outline" | null, onPress: () => void, primary = false) => (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: theme.brand, borderColor: theme.brand }
          : { backgroundColor: theme.surfaceRaised, borderColor: theme.border },
        (pressed || busy) && styles.pressed,
      ]}
    >
      {icon ? <Ionicons name={icon} size={16} color={primary ? theme.textOnBrand : theme.text} /> : null}
      <ThemedText style={[TextStyles.labelSmall, { color: primary ? theme.textOnBrand : theme.text }]}>
        {label}
      </ThemedText>
    </Pressable>
  );

  const header = (
    <View>
      <View style={styles.intro}>
        <View style={styles.introTop}>
          <View style={styles.introText}>
            <ThemedText style={TextStyles.title}>{name}</ThemedText>
            {overview ? (
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                {summaryLine(overview)}
              </ThemedText>
            ) : null}
            {overview ? <FollowedFacepile overview={overview} /> : null}
          </View>
          <CommunityAvatar communityId={id} name={name} size={72} shape="rounded" />
        </View>
        {overview?.description ? <ThemedText style={TextStyles.body}>{overview.description}</ThemedText> : null}
        <View style={styles.actions}>
          {joined ? button("Joined", "checkmark", () => setMenu(true)) : button("Join", null, () => void join(), true)}
          {button("Invite", "paper-plane-outline", invite)}
        </View>
        {!joined && overview ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {wouldBeHome
              ? "Join to make this your home community, where posting is free."
              : postingRule(
                  false,
                  sharesCountry(
                    { originCountryId: overview.origin?.id, destinationCountryId: overview.destination?.id },
                    session?.profile,
                  ),
                )}
          </ThemedText>
        ) : null}
      </View>

      <View style={[styles.tabs, { borderBottomColor: theme.divider }]} accessibilityRole="tablist">
        {TABS.map((t) => {
          const active = t.key === tab;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              accessibilityRole="tab"
              accessibilityLabel={t.label}
              accessibilityState={{ selected: active }}
              style={[styles.tab, { borderBottomColor: active ? theme.text : "transparent" }]}
            >
              <ThemedText style={TextStyles.name} themeColor={active ? "text" : "textSecondary"}>
                {t.label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {joined && tab === "POSTS" ? (
        <View>
          <View style={styles.banner}>
            <PremiumPostingBanner extended={extended} />
          </View>
          {/* Without Premium the banner above already says replying is free. */}
          {needsPremium ? null : (
            <ComposerBar
              displayName={session?.profile?.displayName}
              avatarMediaId={session?.profile?.avatarMediaId}
              userId={session?.me?.id}
              onPress={() => void compose()}
            />
          )}
        </View>
      ) : null}

      {tab === "ABOUT" ? (
        <View style={styles.about}>
          {overview?.description ? <ThemedText style={TextStyles.body}>{overview.description}</ThemedText> : null}
          {overview ? (
            <>
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                {[overview.origin?.flagEmoji, routeLabel(overview), overview.destination?.flagEmoji].filter(Boolean).join(" ")}
              </ThemedText>
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                {membersLabel(overview.memberCount)}
              </ThemedText>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const loading =
    joined && ((tab === "POSTS" && posts.loading) || (tab === "EVENTS" && events == null) || (tab === "MEMBERS" && !membersClosed && members.loading));
  const emptyText = !joined
    ? "Join this community to see its posts, events and members."
    : tab === "POSTS"
      ? (posts.error ?? "No posts yet.")
      : tab === "EVENTS"
        ? "No upcoming events."
        : membersClosed
          ? "The member list is open only in communities that share your origin or residence country."
          : (members.error ?? "No members to show.");

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.bar}>
          <Pressable onPress={() => safeBack()} style={styles.barButton} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="chevron-back" size={24} color={theme.text} />
          </Pressable>
          <ThemedText style={[TextStyles.headline, styles.barTitle]} numberOfLines={1}>
            {name}
          </ThemedText>
          {joined ? (
            <Pressable onPress={() => setMenu(true)} style={styles.barButton} accessibilityRole="button" accessibilityLabel="Community options">
              <Ionicons name="ellipsis-horizontal" size={22} color={theme.text} />
            </Pressable>
          ) : (
            <View style={styles.barButton} />
          )}
        </View>

        <FlatList
          testID="community-list"
          data={rows}
          keyExtractor={(r) => r.key}
          ListHeaderComponent={header}
          onEndReached={
            tab === "POSTS" ? posts.loadMore : tab === "MEMBERS" && members.items.length > 0 ? members.loadMore : undefined
          }
          contentContainerStyle={styles.list}
          ListFooterComponent={
            !joined || tab !== "MEMBERS" ? undefined : members.error ? (
              <Pressable onPress={members.loadMore} accessibilityRole="button" style={styles.footer}>
                <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">
                  {members.items.length ? "Couldn't load more. Try again" : "Try again"}
                </ThemedText>
              </Pressable>
            ) : members.items.length && members.loading ? (
              <ActivityIndicator style={styles.footer} color={theme.textSecondary} />
            ) : undefined
          }
          ListEmptyComponent={
            tab === "ABOUT" ? undefined : loading ? (
              <ActivityIndicator style={styles.empty} color={theme.textSecondary} />
            ) : (
              <ThemedText style={[styles.empty, TextStyles.secondary]} themeColor="textSecondary">
                {emptyText}
              </ThemedText>
            )
          }
          renderItem={({ item: row }) => {
            if (row.kind === "post") {
              const item = row.item;
              const open = () => openPostDetail(router, item);
              return (
                <PostItem
                  item={item}
                  isOwner={item.author?.id === session?.me.id}
                  onPress={open}
                  onComment={open}
                  onReact={(r) => posts.react(item, r)}
                  onSave={() => posts.toggleSave(item)}
                  onPollVote={item.contentType === "POLL" ? posts.api.vote : undefined}
                  onPollChange={(poll) => posts.patch(item.sourceId, (i) => ({ ...i, payload: { ...i.payload, poll } }))}
                />
              );
            }
            if (row.kind === "event") {
              const e = row.event;
              return (
                <Pressable
                  onPress={() => router.push(`/(app)/events/${e.id}` as never)}
                  accessibilityRole="button"
                  accessibilityLabel={`View event: ${e.title}`}
                  style={[styles.event, { borderColor: theme.border }]}
                >
                  <View style={styles.eventText}>
                    <ThemedText style={TextStyles.name} numberOfLines={2}>{e.title}</ThemedText>
                    <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                      {[formatEventDate(e.startsAt, e.timezone), e.locationName].filter(Boolean).join(" · ")}
                    </ThemedText>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
                </Pressable>
              );
            }
            const m = row.member;
            return (
              <Pressable
                onPress={() => router.push(`/(app)/people/${m.id}` as never)}
                disabled={m.id === session?.me.id}
                accessibilityRole="button"
                accessibilityLabel={m.displayName ?? m.username ?? "Member"}
                style={styles.member}
              >
                <Avatar name={m.displayName ?? m.username} mediaId={m.avatarMediaId} userId={m.id} size={44} />
                <View style={styles.eventText}>
                  <ThemedText style={TextStyles.name} numberOfLines={1}>{m.displayName ?? m.username}</ThemedText>
                  {m.username ? (
                    <ThemedText style={TextStyles.caption} themeColor="textSecondary">@{m.username}</ThemedText>
                  ) : null}
                </View>
              </Pressable>
            );
          }}
        />

        <AppTabBar active="home" />

        <ActionSheet
          visible={menu}
          onClose={() => setMenu(false)}
          title={name}
          groups={[
            isBrowsing ? [] : [{ key: "browse", label: "View this community", icon: "swap-horizontal-outline", onPress: () => void browse() }],
            isDefault
              ? [{ key: "default", label: "This is your home community", icon: "home-outline" }]
              : [{
                  key: "leave",
                  label: "Leave community",
                  icon: "exit-outline",
                  destructive: true,
                  confirm: { message: `Leave ${name}?`, confirmLabel: "Leave" },
                  onPress: () => void leave(),
                }],
          ]}
        />
        <JoinedSheet
          community={welcome ? { id, name } : null}
          onClose={() => setWelcome(false)}
          onView={() => {
            setWelcome(false);
            void browse();
          }}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", height: 48, paddingHorizontal: Space.sm },
  barButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  barTitle: { flex: 1, textAlign: "center" },
  list: { paddingBottom: Space.xxxl, flexGrow: 1 },
  intro: { gap: Space.md, paddingHorizontal: Space.lg, paddingTop: Space.sm, paddingBottom: Space.md },
  introTop: { flexDirection: "row", alignItems: "center", gap: Space.lg },
  introText: { flex: 1, minWidth: 0, gap: Space.xs },
  actions: { flexDirection: "row", gap: Space.sm },
  button: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Space.sm,
    minHeight: 36,
    paddingHorizontal: Space.md,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
  },
  tabs: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Space.xl,
    height: 44,
    paddingLeft: Space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: { paddingBottom: Space.sm, borderBottomWidth: 2 },
  banner: { paddingTop: Space.md },
  about: { gap: Space.sm, padding: Space.lg },
  empty: { textAlign: "center", padding: Space.xl },
  footer: { alignSelf: "center", padding: Space.lg },
  event: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    marginHorizontal: Space.lg,
    marginTop: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  eventText: { flex: 1, minWidth: 0, gap: 2 },
  member: { flexDirection: "row", alignItems: "center", gap: Space.md, paddingHorizontal: Space.lg, paddingVertical: Space.sm },
  pressed: { opacity: 0.6 },
});
