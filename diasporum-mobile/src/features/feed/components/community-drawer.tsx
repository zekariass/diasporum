/**
 * CommunityDrawer — community switching (bottom sheet). Opened
 * via openCommunity() from the FeatureDrawer footer and the feed header swap
 * button; the right edge swipe never opens it (that belongs to features).
 * Slides in/out with an animated panel + fading backdrop.
 * Bottom sheet (Figma Community Switcher): current · joined · joinable,
 * with a Discover footer.
 */
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";

import { BorderRadius, Elevation, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { ThemeTokens } from "@/constants/theme";
import { createFeedApi } from "../services/feed-api";
import { useSession } from "@/core/session/session-provider";
import type { CommunityDetail } from "../types/feed-types";
import { enabledModuleSummary } from "@/core/session/community-capabilities";

interface Props {
  visible: boolean;
  onClose: () => void;
}

const PANEL_HEIGHT = 520;
const ACCENTS = ['SpareBag', 'Events', 'Jobs', 'Services', 'Shop', 'Polls'] as const;

export function CommunityDrawer({ visible, onClose }: Props) {
  
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, apiClient, setActiveCommunity, joinCommunity } =
    useSession();
  const api = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const activeId = session?.activeCommunityId;
  const accessContexts = new Map(
    (session?.access?.communities ?? []).map((context) => [
      context.communityId,
      context,
    ]),
  );
  const currentAccess = activeId ? accessContexts.get(activeId) : null;

  const [mounted, setMounted] = useState(visible);
  const [slide] = useState(() => new Animated.Value(PANEL_HEIGHT));

  const [current, setCurrent] = useState<CommunityDetail | null>(null);
  const [currentCount, setCurrentCount] = useState<number | null>(null);
  const [mine, setMine] = useState<CommunityDetail[]>([]);
  const [joinable, setJoinable] = useState<CommunityDetail[]>([]);
  const [loading, setLoading] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // Slide in / out
  useEffect(() => {
    if (visible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMounted(true);
      Animated.timing(slide, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(slide, {
        toValue: PANEL_HEIGHT,
        duration: 220,
        useNativeDriver: true,
      }).start(() => setMounted(false));
    }
  }, [visible, slide]);

  // Data — reload when opened or membership/community changes
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    void (async () => {
      const joined = new Set(
        (session?.memberships ?? []).map((m) => m.communityId),
      );
      const [detail, count, avail] = await Promise.all([
        activeId
          ? api.communityDetail(activeId).catch(() => null)
          : Promise.resolve(null),
        activeId
          ? api.memberCount(activeId).catch(() => null)
          : Promise.resolve(null),
        api
          .availableCommunities()
          .catch(() => ({ items: [] as CommunityDetail[] })),
      ]);
      if (cancelled) return;
      setCurrent(detail);
      setCurrentCount(count?.total ?? null);
      setJoinable(
        avail.items.filter((c) => !joined.has(c.id) && c.id !== activeId),
      );
      // Joined memberships get their own section — otherwise a community you
      // already joined vanishes from the drawer once it stops being current.
      const mineList = avail.items.filter(
        (c) => joined.has(c.id) && c.id !== activeId,
      );
      const missing = [...joined].filter(
        (id) => id !== activeId && !avail.items.some((c) => c.id === id),
      );
      const extra = await Promise.all(
        missing.map((id) => api.communityDetail(id).catch(() => null)),
      );
      if (cancelled) return;
      setMine([
        ...mineList,
        ...extra.filter((c): c is CommunityDetail => c != null),
      ]);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, activeId, session?.memberships, api]);

  const pick = async (c: CommunityDetail) => {
    onClose();
    if (c.id === activeId) return;
    setJoiningId(c.id);
    try {
      const joined = (session?.memberships ?? []).some(
        (m) => m.communityId === c.id,
      );
      if (!joined) await joinCommunity(c.id);
      await setActiveCommunity(c.id);
    } finally {
      setJoiningId(null);
    }
  };

  const backdropOpacity = slide.interpolate({
    inputRange: [0, PANEL_HEIGHT],
    outputRange: [1, 0],
  });
  const membersLabel =
    currentCount != null
      ? `${currentCount >= 1000 ? `${(currentCount / 1000).toFixed(1)}K` : currentCount} members`
      : "";

  const accentFor = (index: number) => {
    const key = ACCENTS[index % ACCENTS.length];
    return {
      fg: theme[`category${key}` as keyof ThemeTokens] as string,
      bg: theme[`category${key}Subtle` as keyof ThemeTokens] as string,
    };
  };

  const renderOption = (
    c: CommunityDetail,
    index: number,
    kind: "current" | "mine" | "join",
  ) => {
    const { fg, bg } = accentFor(index);
    const access = accessContexts.get(c.id);
    const kindLabel =
      kind === "join"
        ? "Extended"
        : access?.accessType === "ORIGIN_EXTENDED"
          ? "Extended"
          : "Default";
    const sub =
      kind === "current"
        ? [kindLabel, membersLabel].filter(Boolean).join(" · ")
        : kind === "mine"
          ? `Joined${access ? ` · ${enabledModuleSummary(access)}` : ""}`
          : `Extended community${c.description ? ` · ${c.description}` : ""}`;
    const busy = joiningId === c.id;
    return (
      <Pressable
        key={c.id}
        onPress={() => void pick(c)}
        style={styles.option}
        accessibilityRole="button"
        accessibilityLabel={
          kind === "current"
            ? `${c.name}, current community`
            : kind === "mine"
              ? `Switch to ${c.name}`
              : `Join ${c.name}`
        }
      >
        <View style={[styles.avatar, { backgroundColor: bg }]}>
          <ThemedText style={[TextStyles.name, { color: fg }]}>
            {initials(c.name)}
          </ThemedText>
        </View>
        <View style={styles.optionText}>
          <ThemedText style={TextStyles.name} numberOfLines={1}>
            {c.name}
          </ThemedText>
          {sub ? (
            <ThemedText
              style={TextStyles.caption}
              themeColor="textSecondary"
              numberOfLines={1}
            >
              {sub}
            </ThemedText>
          ) : null}
        </View>
        {busy ? (
          <ActivityIndicator size="small" color={theme.brand} />
        ) : kind === "current" ? (
          <Ionicons name="checkmark-circle" size={22} color={theme.brand} />
        ) : kind === "join" ? (
          <Ionicons name="add-circle-outline" size={22} color={theme.brand} />
        ) : null}
      </Pressable>
    );
  };

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Animated.View
          style={[
            styles.backdropTouch,
            { backgroundColor: theme.scrim, opacity: backdropOpacity },
          ]}
        >
          <Pressable
            style={styles.backdropInner}
            onPress={onClose}
            accessibilityLabel="Close drawer"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            Elevation[3],
            {
              backgroundColor: theme.surfaceRaised,
              paddingBottom: Space.xxxl + insets.bottom,
              transform: [{ translateY: slide }],
            },
          ]}
        >
          <View style={styles.handleArea}>
            <View
              style={[styles.handle, { backgroundColor: theme.borderStrong }]}
            />
          </View>
          <View style={styles.head}>
            <ThemedText style={TextStyles.headline}>Browse community</ThemedText>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityLabel="Close drawer"
            >
              <Ionicons name="close" size={22} color={theme.textSecondary} />
            </Pressable>
          </View>

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {loading ? (
              <ActivityIndicator
                style={styles.loader}
                color={theme.textSecondary}
              />
            ) : null}
            {current ? renderOption(current, 0, "current") : null}
            {mine.map((c, i) => renderOption(c, i + 1, "mine"))}
            {joinable.map((c, i) => renderOption(c, i + 1 + mine.length, "join"))}
            {!loading &&
            !current &&
            mine.length === 0 &&
            joinable.length === 0 ? (
              <ThemedText style={styles.none} themeColor="textSecondary">
                No communities yet.
              </ThemedText>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              onPress={() => {
                onClose();
                router.navigate("/(app)/(tabs)/discover" as never);
              }}
              style={[
                styles.discover,
                {
                  backgroundColor: theme.surfaceRaised,
                  borderColor: theme.borderDefault,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Discover more communities"
            >
              <Ionicons name="compass-outline" size={18} color={theme.text} />
              <ThemedText style={TextStyles.button}>
                Discover more communities
              </ThemedText>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
  const caps = words.filter((w) => /^[A-Z]/.test(w));
  const pick = (caps.length >= 2 ? caps : words).slice(0, 2);
  return pick.map((w) => w[0]!.toUpperCase()).join("") || name.slice(0, 2).toUpperCase();
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  backdropTouch: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdropInner: { flex: 1 },
  sheet: {
    maxHeight: "80%",
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
  },
  handleArea: { height: 20, alignItems: "center", justifyContent: "center" },
  handle: { width: 36, height: 5, borderRadius: 3 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Space.lg,
    paddingTop: Space.xs,
    paddingBottom: Space.sm,
  },
  list: { flexGrow: 0 },
  loader: { marginVertical: Space.lg },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  optionText: { flex: 1, gap: Space.xxs },
  none: { paddingHorizontal: Space.lg, paddingVertical: Space.lg },
  footer: { paddingHorizontal: Space.lg, paddingTop: Space.sm },
  discover: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Space.sm,
    paddingHorizontal: Space.xl,
    paddingVertical: Space.md,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
});
