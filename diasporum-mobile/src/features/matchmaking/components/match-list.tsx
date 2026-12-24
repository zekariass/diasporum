/**
 * MatchList — the mutual matches as rows of one grouped card: picture, name
 * and age, where the photo swap stands (or their place), when you matched
 * and a chat button. Tapping a row opens the match detail route.
 * `LikesStrip` sits above it: the people who like the viewer as a row of
 * circles, led by a bubble that opens the full Likes list.
 */
import React from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton, SectionOverline } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { relativeTime } from "@/shared/utils/intl";
import type { MatchView, PublicMatchmakingProfile } from "../types/matchmaking-types";
import { nameWithAge, placeOf } from "../utils/person-meta";
import { DatingAvatar } from "./dating-avatar";

const AVATAR = 52;
const BUBBLE = 64;

/** What is worth knowing at a glance: an open photo request beats the rest. */
function revealNote(match: MatchView): { label: string; pending: boolean } | null {
  switch (match.reveal?.state) {
    case "REQUEST_RECEIVED":
      return { label: "Wants to swap photos", pending: true };
    case "REQUEST_SENT":
      return { label: "Photo request sent", pending: false };
    case "REVEALED":
      return { label: "Photos swapped", pending: false };
    default:
      return null;
  }
}

function MatchRow({
  match,
  first,
  last,
}: {
  match: MatchView;
  first: boolean;
  last: boolean;
}) {
  const theme = useTheme();
  const { other } = match;
  const note = revealNote(match);
  const subtitle = note?.label ?? placeOf(other) ?? "You matched — say hello";
  const matchedAgo = relativeTime(match.matchedAt);
  const chatId = match.status === "MATCHED" ? match.conversationId : null;
  return (
    <View
      style={[
        styles.rowShell,
        { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
        first && styles.rowFirst,
        last && styles.rowLast,
      ]}
    >
      <Pressable
        onPress={() => router.push(`/(app)/matchmaking/matches/${match.id}` as never)}
        accessibilityRole="button"
        accessibilityLabel={`View match with ${other.displayName}${note?.pending ? `. ${note.label}` : ""}`}
        // The row is one accessible element, which hides the nested chat
        // button from VoiceOver; offer chat as an action on the row instead.
        accessibilityActions={chatId ? [{ name: "chat", label: `Chat with ${other.displayName}` }] : undefined}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "chat" && chatId) openChat(chatId);
        }}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
      >
        <DatingAvatar
          photoUrl={other.photoUrl}
          avatarKey={other.avatarKey}
          name={other.displayName}
          size={AVATAR}
          online={other.online}
        />
        <View style={[styles.rowBody, !last && { borderBottomColor: theme.borderSubtle }, !last && styles.divider]}>
          <View style={styles.rowCopy}>
            <View style={styles.nameRow}>
              <ThemedText style={[TextStyles.name, styles.shrink]} numberOfLines={1}>
                {nameWithAge(other)}
              </ThemedText>
              {other.verificationStatus === "VERIFIED" ? (
                <Ionicons
                  name="checkmark-circle"
                  size={15}
                  color={theme.textBrand}
                  accessibilityLabel="Verified"
                />
              ) : null}
            </View>
            <ThemedText
              style={TextStyles.secondary}
              themeColor={note?.pending ? "textBrand" : "textSecondary"}
              numberOfLines={1}
            >
              {subtitle}
            </ThemedText>
          </View>
          <View style={styles.rowEnd}>
            {matchedAgo ? (
              <ThemedText style={TextStyles.caption} themeColor="textMuted">
                {matchedAgo}
              </ThemedText>
            ) : null}
            {note?.pending ? (
              <View style={[styles.pendingDot, { backgroundColor: theme.brand }]} />
            ) : null}
          </View>
          {chatId ? (
            <RoundIconButton
              icon="chatbubble-ellipses-outline"
              label={`Chat with ${other.displayName}`}
              size={38}
              onPress={() => openChat(chatId)}
            />
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

const openChat = (conversationId: string) => router.push(`/(app)/messages/${conversationId}` as never);

/** People who like the viewer, as circles; the lead bubble opens them all. */
export function LikesStrip({
  likes,
  more = false,
}: {
  likes: PublicMatchmakingProfile[];
  /** More likes exist beyond this first page, so the count is a floor. */
  more?: boolean;
}) {
  const theme = useTheme();
  if (likes.length === 0) return null;
  const count = more ? `${likes.length}+` : String(likes.length);
  const openLikes = () => router.replace("/(app)/matchmaking?tab=received" as never);
  return (
    <View>
      <SectionOverline actionLabel="See all" onAction={openLikes}>
        Likes you
      </SectionOverline>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.strip}
      >
        <Pressable
          onPress={openLikes}
          accessibilityRole="button"
          accessibilityLabel={`All likes, ${count}`}
          style={({ pressed }) => [styles.bubbleItem, pressed && styles.pressed]}
        >
          <View style={[styles.bubble, { backgroundColor: theme.brand }]}>
            <Ionicons name="heart" size={18} color={theme.textOnBrand} />
            <ThemedText style={[TextStyles.labelSmall, { color: theme.textOnBrand }]}>
              {count}
            </ThemedText>
          </View>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
            Likes
          </ThemedText>
        </Pressable>
        {likes.map((person) => (
          <Pressable
            key={person.userId}
            onPress={() => router.push(`/(app)/matchmaking/profile/${person.userId}` as never)}
            accessibilityRole="button"
            accessibilityLabel={`${person.displayName} likes you. View profile`}
            style={({ pressed }) => [styles.bubbleItem, pressed && styles.pressed]}
          >
            <View style={[styles.ring, { borderColor: theme.brand }]}>
              <DatingAvatar
                photoUrl={person.photoUrl}
                avatarKey={person.avatarKey}
                name={person.displayName}
                size={BUBBLE - 6}
              />
            </View>
            <ThemedText style={[TextStyles.caption, styles.bubbleName]} numberOfLines={1}>
              {person.displayName}
            </ThemedText>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function MatchList({
  items,
  matchCount,
  header,
  refreshing,
  loadingMore,
  onRefresh,
  onLoadMore,
  empty,
}: {
  items: MatchView[];
  /** Shown beside the heading once the whole list has loaded. */
  matchCount: number | null;
  header?: React.ReactElement | null;
  refreshing: boolean;
  loadingMore: boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
  empty?: React.ReactElement;
}) {
  const theme = useTheme();
  return (
    <FlatList
      style={styles.flex}
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.list}
      renderItem={({ item, index }) => (
        <MatchRow match={item} first={index === 0} last={index === items.length - 1} />
      )}
      ListHeaderComponent={
        <>
          {header}
          {items.length > 0 ? (
            <SectionOverline>
              {matchCount !== null ? `Matches · ${matchCount}` : "Matches"}
            </SectionOverline>
          ) : null}
        </>
      }
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.brand} />
      }
      onEndReached={onLoadMore}
      onEndReachedThreshold={0.35}
      ListEmptyComponent={empty}
      ListFooterComponent={
        loadingMore ? (
          <View style={styles.footer}>
            <ActivityIndicator color={theme.brand} size="small" />
          </View>
        ) : undefined
      }
      showsVerticalScrollIndicator={false}
      initialNumToRender={10}
      windowSize={7}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  list: { flexGrow: 1, paddingBottom: Spacing.four },
  rowShell: {
    marginHorizontal: Spacing.three,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  rowFirst: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
  },
  rowLast: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: BorderRadius.lg,
    borderBottomRightRadius: BorderRadius.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingLeft: Spacing.three,
  },
  rowBody: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingVertical: 14,
    paddingRight: Spacing.three,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth },
  rowCopy: { flex: 1, gap: 2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  shrink: { flexShrink: 1 },
  rowEnd: { alignItems: "flex-end", gap: 6 },
  pendingDot: { width: 9, height: 9, borderRadius: 5 },
  strip: { gap: Spacing.three, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  bubbleItem: { width: BUBBLE + 4, alignItems: "center", gap: 6 },
  bubble: {
    width: BUBBLE,
    height: BUBBLE,
    borderRadius: BUBBLE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  ring: {
    width: BUBBLE,
    height: BUBBLE,
    borderRadius: BUBBLE / 2,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  bubbleName: { maxWidth: BUBBLE + 4 },
  footer: { alignItems: "center", paddingVertical: Spacing.three },
});
