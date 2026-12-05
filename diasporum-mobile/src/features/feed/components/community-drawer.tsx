/**
 * CommunityDrawer — Figma "Community Switcher": a bottom sheet listing the
 * communities the viewer belongs to ("Default · 24.1k members"), the browsed
 * one ticked, with a way on to Discover. Opened via openCommunity().
 */
import React, { useEffect, useState } from "react";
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
import { activeCommunityContext } from "@/core/session/community-capabilities";
import { useSession } from "@/core/session/session-provider";
import { useCommunityOverviews } from "@/features/communities/hooks/use-community-overviews";
import { membersLabel } from "@/features/communities/utils/community-format";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Elevation, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

interface Props {
  visible: boolean;
  onClose: () => void;
}

const PANEL_HEIGHT = 520;

export function CommunityDrawer({ visible, onClose }: Props) {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, setActiveCommunity } = useSession();
  const activeId = session?.activeCommunityId;
  const defaultId = session?.access?.defaultCommunityId ?? null;

  const [mounted, setMounted] = useState(visible);
  const [slide] = useState(() => new Animated.Value(PANEL_HEIGHT));
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // The browsed community first, then the rest in membership order.
  const ids = (session?.memberships ?? [])
    .map((m) => m.communityId)
    .sort((a, b) => Number(b === activeId) - Number(a === activeId));
  const { byId, reload } = useCommunityOverviews(ids, visible);

  useEffect(() => {
    if (visible) reload();
  }, [visible, reload]);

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

  const pick = async (id: string) => {
    onClose();
    if (id === activeId) return;
    setSwitchingId(id);
    try {
      await setActiveCommunity(id);
    } finally {
      setSwitchingId(null);
    }
  };

  const nameFor = (id: string) =>
    byId.get(id)?.name ??
    session?.access?.communities.find((c) => c.communityId === id)?.communityName ??
    (id === activeId ? activeCommunityContext(session?.access)?.communityName : undefined) ??
    "Community";

  const backdropOpacity = slide.interpolate({
    inputRange: [0, PANEL_HEIGHT],
    outputRange: [1, 0],
  });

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
            {ids.map((id) => {
              const name = nameFor(id);
              const current = id === activeId;
              const overview = byId.get(id);
              const sub = [
                id === defaultId ? "Default" : "Joined",
                overview ? membersLabel(overview.memberCount) : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <Pressable
                  key={id}
                  onPress={() => void pick(id)}
                  style={styles.option}
                  accessibilityRole="button"
                  accessibilityLabel={current ? `${name}, current community` : `Switch to ${name}`}
                >
                  <Avatar name={name} userId={id} size={40} shape="rounded" />
                  <View style={styles.optionText}>
                    <ThemedText style={TextStyles.name} numberOfLines={1}>
                      {name}
                    </ThemedText>
                    <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
                      {sub}
                    </ThemedText>
                  </View>
                  {switchingId === id ? (
                    <ActivityIndicator size="small" color={theme.brand} />
                  ) : current ? (
                    <Ionicons name="checkmark-circle" size={22} color={theme.brand} />
                  ) : null}
                </Pressable>
              );
            })}
            {ids.length === 0 ? (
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
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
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
