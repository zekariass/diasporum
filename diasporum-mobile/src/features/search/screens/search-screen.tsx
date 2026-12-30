/**
 * SearchScreen: opened from Home with the keyboard ready. Searches every
 * member and post of the active community, and all communities, on the server.
 * "All" shows the first few of each; the other chips list everything found.
 */

import React, { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { t } from "@/core/i18n";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";
import type { CommunityView } from "@/features/communities/types/community-types";
import { PostItem } from "@/features/feed/components/post-item";
import { useActiveCommunityName } from "@/features/feed/hooks/use-active-community-name";
import type { FeedItem, ProfileSummary } from "@/features/feed/types/feed-types";
import { openPostDetail } from "@/features/feed/utils/post-detail-seed";
import { displayNameOf, PersonRow } from "@/features/people/components/person-row";
import { useRelationships } from "@/features/people/hooks/use-relationships";
import { useTheme } from "@/hooks/use-theme";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { FilterChipRow, RoundIconButton, SearchPill, SectionHeading } from "@/shared/components/concept-kit";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

import { useCommunitySearch } from "../hooks/use-community-search";
import { useMemberSearch } from "../hooks/use-member-search";
import { usePostSearch } from "../hooks/use-post-search";
import { useSearchText } from "../hooks/use-search-text";

type Section = "people" | "posts" | "communities";
type Filter = "all" | Section;

type Row =
  | { kind: "header"; key: string; section: Section; more: boolean; count?: number }
  | { kind: "failed"; key: string; section: Section }
  | { kind: "person"; key: string; person: ProfileSummary }
  | { kind: "post"; key: string; post: FeedItem }
  | { kind: "community"; key: string; community: CommunityView };

/** Rows of each section under "All". */
const PREVIEW = 3;
const SECTIONS: Section[] = ["people", "posts", "communities"];
const NONE = {
  people: "search.noPeople",
  posts: "search.noPosts",
  communities: "search.noCommunities",
} as const;
const FAILED = {
  people: "search.peopleFailed",
  posts: "search.postsFailed",
  communities: "search.communitiesFailed",
} as const;

export default function SearchScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const communityId = session?.activeCommunityId ?? "";
  const communityName = useActiveCommunityName();
  const membersClosed =
    session?.access?.communities?.find((c) => c.communityId === communityId)?.sharesCountry === false;

  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const { query, typing } = useSearchText(text);

  const people = useMemberSearch(communityId, membersClosed ? "" : query);
  const posts = usePostSearch(communityId, query);
  const communities = useCommunitySearch(query);
  const found = { people, posts, communities };

  const { rels, busy, messaging, load: loadRels, toggleFollow, message } = useRelationships();
  const peopleFound = people.items;
  useEffect(() => {
    void loadRels(peopleFound.map((p) => p.id));
  }, [peopleFound, loadRels]);

  const joined = new Set((session?.memberships ?? []).map((m) => m.communityId));

  const rowsOf = (section: Section, limit?: number): Row[] => {
    if (section === "people")
      return people.items.slice(0, limit).map((person) => ({ kind: "person", key: `u-${person.id}`, person }));
    if (section === "posts")
      return posts.items.slice(0, limit).map((post) => ({ kind: "post", key: post.itemId, post }));
    return communities.items
      .slice(0, limit)
      .map((community) => ({ kind: "community", key: `c-${community.id}`, community }));
  };

  const rows: Row[] =
    filter !== "all"
      ? rowsOf(filter)
      : SECTIONS.flatMap((section): Row[] => {
          const { items, total, hasMore, error } = found[section];
          if (!items.length && !error) return [];
          const more = items.length > PREVIEW || hasMore;
          return [
            { kind: "header", key: `h-${section}`, section, more, count: total },
            ...(error ? [{ kind: "failed" as const, key: `f-${section}`, section }] : rowsOf(section, PREVIEW)),
          ];
        });

  const retryAll = () => SECTIONS.forEach((s) => found[s].error && found[s].retry());

  const renderRow = ({ item: row }: { item: Row }) => {
    switch (row.kind) {
      case "header": {
        const name = t(`search.${row.section}`);
        return (
          <SectionHeading
            title={name}
            actionLabel={
              row.more
                ? row.count
                  ? t("search.seeAllCount", { count: row.count })
                  : t("search.seeAll")
                : undefined
            }
            actionAccessibilityLabel={t("search.seeAllLabel", { section: name })}
            onAction={() => setFilter(row.section)}
          />
        );
      }
      case "failed":
        return (
          <View style={styles.failed}>
            <ThemedText style={[TextStyles.body, styles.grow]} themeColor="textSecondary">
              {t(FAILED[row.section])}
            </ThemedText>
            <Pressable onPress={found[row.section].retry} hitSlop={8} accessibilityRole="button">
              <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">
                {t("common.retry")}
              </ThemedText>
            </Pressable>
          </View>
        );
      case "person":
        return (
          <PersonRow
            person={row.person}
            rel={rels.get(row.person.id)}
            busy={busy.has(row.person.id)}
            messaging={messaging === row.person.id}
            onOpen={(p) => router.push(`/(app)/people/${p.id}` as never)}
            onToggleFollow={(p) => void toggleFollow(p.id, displayNameOf(p))}
            onMessage={(p) => void message(p.id)}
          />
        );
      case "post":
        return (
          <PostItem
            item={row.post}
            onPress={() => openPostDetail(router, row.post)}
            onComment={() => openPostDetail(router, row.post)}
            onReact={(reaction) => void posts.react(row.post, reaction)}
            onSave={() => void posts.toggleSave(row.post)}
          />
        );
      case "community":
        return (
          <Pressable
            onPress={() => router.push(`/(app)/community/${row.community.id}` as never)}
            accessibilityRole="button"
            accessibilityLabel={t("search.openCommunity", { name: row.community.name })}
            style={({ pressed }) => [
              styles.community,
              { borderBottomColor: theme.divider },
              pressed && { backgroundColor: theme.pressed },
            ]}
          >
            <CommunityAvatar communityId={row.community.id} name={row.community.name} size={44} shape="rounded" />
            <View style={styles.grow}>
              <ThemedText style={TextStyles.name} numberOfLines={1}>
                {row.community.name}
              </ThemedText>
              {row.community.description ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                  {row.community.description}
                </ThemedText>
              ) : null}
            </View>
            {joined.has(row.community.id) ? (
              <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">
                {t("search.joined")}
              </ThemedText>
            ) : null}
          </Pressable>
        );
    }
  };

  const searching = query !== "" || typing;
  const inView = filter === "all" ? SECTIONS.map((s) => found[s]) : [found[filter]];
  const loading = query === "" || inView.some((s) => s.pending);
  const asked = SECTIONS.filter((s) => s !== "people" || !membersClosed);
  const failed = filter === "all" ? asked.every((s) => found[s].error) : !!found[filter].error;

  let body: React.ReactElement;
  if (!searching) {
    body = (
      <StateView
        icon="search-outline"
        title={communityName ? t("search.hintTitle", { name: communityName }) : t("search.hintTitleGeneric")}
        body={t("search.hintBody")}
      />
    );
  } else if (filter === "people" && membersClosed) {
    body = (
      <StateView
        icon="people-outline"
        title={t("search.membersClosed")}
        body={t("search.membersClosedBody")}
      />
    );
  } else if (loading) {
    body = <RowSkeleton rows={6} label={t("search.loading")} />;
  } else if (failed) {
    body = (
      <StateView
        icon="cloud-offline-outline"
        tone="error"
        title={t("search.failed")}
        body={inView.find((s) => s.error)?.error}
        actionLabel={t("common.retry")}
        actionIcon="refresh"
        onAction={retryAll}
      />
    );
  } else {
    body = (
      <FlatList
        testID="search-results"
        data={rows}
        renderItem={renderRow}
        keyExtractor={(row) => row.key}
        onEndReached={filter === "all" ? undefined : found[filter].loadMore}
        onEndReachedThreshold={0.4}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
        ListFooterComponent={
          filter !== "all" && found[filter].hasMore ? (
            <ActivityIndicator style={styles.footer} color={theme.brand} />
          ) : undefined
        }
        ListEmptyComponent={
          <StateView
            icon="search-outline"
            title={t(filter === "all" ? "search.noneTitle" : NONE[filter], { query })}
            body={t("search.noneBody")}
          />
        }
        showsVerticalScrollIndicator={false}
      />
    );
  }

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.header}>
          <RoundIconButton icon="chevron-back" label={t("common.back")} onPress={safeBackOrHome} />
          <SearchPill
            autoFocus
            placeholder={t("search.placeholder")}
            accessibilityLabel={t("search.title")}
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            style={styles.grow}
          />
        </View>
        {searching ? (
          <View style={styles.chips}>
            <FilterChipRow
              options={[
                { value: "all" as Filter, label: t("search.all") },
                ...SECTIONS.map((s) => ({ value: s as Filter, label: t(`search.${s}`), count: found[s].total })),
              ]}
              value={filter}
              onChange={setFilter}
            />
          </View>
        ) : null}
        {body}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  grow: { flex: 1, minWidth: 0 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  chips: { paddingBottom: Spacing.one },
  list: { flexGrow: 1, paddingBottom: Spacing.five },
  footer: { padding: Spacing.four },
  failed: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  community: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
