/**
 * Create menu — the bottom sheet the tab bar's Create button opens. Concept
 * layout: "Create" with the community it creates in, a round close button and
 * a two-column grid of soft tiles (tinted icon, title, one-line description),
 * one per thing the user can create here; module gating comes from the
 * active community's capabilities.
 */
import React, { useEffect, useState, type ComponentProps } from "react";
import {
  Animated,
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import type { ThemeTokens } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { useSession } from "@/core/session/session-provider";
import {
  activeCommunityContext,
  isCommunityModuleEnabled,
} from "@/core/session/community-capabilities";
import { isReduceMotionOn, motionDuration } from "@/hooks/use-reduce-motion";

type IconName = ComponentProps<typeof Ionicons>["name"];

interface CreateOption {
  key: string;
  title: string;
  /** Screen-reader label, when "Create <title>" would not read well. */
  label?: string;
  description: string;
  icon: IconName;
  /** Theme tokens for the icon and its tile tint. */
  color: keyof ThemeTokens;
  tint: keyof ThemeTokens;
  route: string;
}

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function CreateSheet({ visible, onClose }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const communityName = activeCommunityContext(session?.access)?.communityName;

  // One card per thing the user can create — post categories themselves are
  // picked inside the post composer, not here.
  const options: CreateOption[] = [];
  if (isCommunityModuleEnabled(session?.access, "FEED")) {
    options.push({
      key: "post",
      title: "Post",
      description: "Share news, ask or offer",
      icon: "chatbubble-outline",
      color: "brand",
      tint: "brandSubtle",
      route: "/(app)/posts/create",
    });
  }
  if (isCommunityModuleEnabled(session?.access, "EVENTS")) {
    options.push({
      key: "event",
      title: "Event",
      description: "Host a gathering",
      icon: "calendar-outline",
      color: "categoryEvents",
      tint: "categoryEventsSubtle",
      route: "/(app)/events/create",
    });
  }
  if (isCommunityModuleEnabled(session?.access, "BUSINESS_DIRECTORY")) {
    options.push({
      key: "business",
      title: "Business profile",
      description: "List your business",
      icon: "storefront-outline",
      color: "categoryShop",
      tint: "categoryShopSubtle",
      route: "/(app)/businesses/create",
    });
  }
  options.push({
    key: "ad",
    title: "Promote",
    label: "Promote",
    description: "Boost a post or run an ad",
    icon: "rocket-outline",
    color: "brand",
    tint: "brandSubtle",
    route: "/(app)/ads",
  });

  const [translateY] = useState(
    () => new Animated.Value(Dimensions.get("window").height),
  );
  const [opacity] = useState(() => new Animated.Value(0));
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (!visible) return;
    translateY.setValue(Dimensions.get("window").height);
    opacity.setValue(0);
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: 0,
        duration: motionDuration(280, isReduceMotionOn()),
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, translateY, opacity]);

  function close(afterClose?: () => void) {
    if (closing) return;
    setClosing(true);
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: Dimensions.get("window").height,
        duration: motionDuration(220, isReduceMotionOn()),
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setClosing(false);
      onClose();
      afterClose?.();
    });
  }

  function select(option: CreateOption) {
    close(() => router.push(option.route as never));
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={() => close()}
    >
      <View style={styles.root}>
        <Pressable
          style={[styles.backdrop, { backgroundColor: theme.scrim }]}
          onPress={() => close()}
          accessibilityRole="button"
          accessibilityLabel="Close create menu"
        />
        <Animated.View
          style={[
            styles.panel,
            {
              backgroundColor: theme.surfaceRaised,
              paddingBottom: Spacing.four + insets.bottom,
              opacity,
              transform: [{ translateY }],
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.borderDefault }]} />
          <View style={styles.header}>
            <View style={styles.headerText}>
              <ThemedText style={TextStyles.title} accessibilityRole="header">Create</ThemedText>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
                {communityName ? `In ${communityName}` : "What would you like to share?"}
              </ThemedText>
            </View>
            <RoundIconButton icon="close" label="Close create menu" onPress={() => close()} />
          </View>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.grid}
          >
            {options.map((option) => (
              <Pressable
                key={option.key}
                onPress={() => select(option)}
                accessibilityRole="button"
                accessibilityLabel={option.label ?? `Create ${option.title.toLowerCase()}`}
                accessibilityHint={option.description}
                style={({ pressed }) => [
                  styles.option,
                  { backgroundColor: theme.surface },
                  pressed && styles.optionPressed,
                ]}
              >
                <View style={[styles.iconWrap, { backgroundColor: theme[option.tint] }]}>
                  <Ionicons name={option.icon} size={22} color={theme[option.color]} />
                </View>
                <ThemedText style={TextStyles.headline}>{option.title}</ThemedText>
                <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                  {option.description}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill },
  panel: {
    maxHeight: "88%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: Spacing.three,
    paddingTop: 10,
    ...Elevation[3],
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: BorderRadius.full,
    alignSelf: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
  },
  headerText: { flex: 1, gap: 2 },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: Spacing.two + 4,
    paddingBottom: Spacing.one,
  },
  option: {
    width: "48.5%",
    minHeight: 124,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: 2,
  },
  optionPressed: { opacity: 0.82, transform: [{ scale: 0.98 }] },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.three,
  },
});
