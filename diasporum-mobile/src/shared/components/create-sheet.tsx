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
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useSession } from "@/core/session/session-provider";
import { isCommunityModuleEnabled } from "@/core/session/community-capabilities";
import { blackAlpha, StaticColors } from '@/constants/theme';
import { isReduceMotionOn, motionDuration } from "@/hooks/use-reduce-motion";

type IconName = ComponentProps<typeof Ionicons>["name"];

interface CreateOption {
  key: string;
  title: string;
  description: string;
  icon: IconName;
  color: string;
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

  // One card per thing the user can create — post categories themselves are
  // picked inside the post composer, not here.
  const options: CreateOption[] = [];
  if (isCommunityModuleEnabled(session?.access, "FEED")) {
    options.push({
      key: "post",
      title: "Post",
      description: "Share an update, question or offer with your community",
      icon: "newspaper-outline",
      color: theme.info,
      route: "/(app)/posts/create",
    });
  }
  if (isCommunityModuleEnabled(session?.access, "EVENTS")) {
    options.push({
      key: "event",
      title: "Event",
      description: "Organize a gathering and sell tickets or collect RSVPs",
      icon: "calendar-outline",
      color: theme.categoryEvents,
      route: "/(app)/events/create",
    });
  }
  if (isCommunityModuleEnabled(session?.access, "BUSINESS_DIRECTORY")) {
    options.push({
      key: "business",
      title: "Business profile",
      description: "List a business in the community directory",
      icon: "storefront-outline",
      color: theme.categoryShop,
      route: "/(app)/businesses/create",
    });
  }
  options.push({
    key: "ad",
    title: "Ad",
    description: "Promote your business or event with a sponsored campaign",
    icon: "megaphone-outline",
    color: theme.warning,
    route: "/(app)/ads/campaigns/new",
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
          style={styles.backdrop}
          onPress={() => close()}
          accessibilityRole="button"
          accessibilityLabel="Close create menu"
        />
        <Animated.View
          style={[
            styles.panel,
            {
              backgroundColor: theme.background,
              borderColor: theme.border,
              paddingBottom: Spacing.four + insets.bottom,
              opacity,
              transform: [{ translateY }],
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />
          <View style={styles.header}>
            <View style={styles.headerText}>
              <ThemedText style={styles.title}>Create something</ThemedText>
              <ThemedText style={styles.subtitle} themeColor="textSecondary">
                What would you like to share?
              </ThemedText>
            </View>
            <Pressable
              onPress={() => close()}
              hitSlop={8}
              style={[
                styles.closeButton,
                { backgroundColor: theme.backgroundElement },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Close create menu"
            >
              <Ionicons name="close" size={20} color={theme.textSecondary} />
            </Pressable>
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
                accessibilityLabel={`Create ${option.title.toLowerCase()}`}
                style={({ pressed }) => [
                  styles.option,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: pressed ? option.color : theme.border,
                  },
                  pressed && styles.optionPressed,
                ]}
              >
                <View
                  style={[
                    styles.iconWrap,
                    { backgroundColor: `${option.color}18` },
                  ]}
                >
                  <Ionicons
                    name={option.icon}
                    size={25}
                    color={option.color}
                  />
                </View>
                <ThemedText style={styles.optionTitle}>
                  {option.title}
                </ThemedText>
                <ThemedText
                  style={styles.optionDescription}
                  themeColor="textSecondary"
                >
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
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: blackAlpha(0.52),
  },
  panel: {
    maxHeight: "88%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.four / 2,
    paddingTop: 10,
    shadowColor: StaticColors.black,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 18,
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
    justifyContent: "space-between",
    paddingTop: Spacing.three,
    paddingBottom: Spacing.four,
  },
  headerText: { flex: 1 },
  title: {
    fontSize: 23,
    lineHeight: 29,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  subtitle: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: Spacing.three,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: Spacing.three,
    paddingBottom: Spacing.one,
  },
  option: {
    width: "47%",
    minHeight: 144,
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.three,
  },
  optionPressed: { opacity: 0.82, transform: [{ scale: 0.98 }] },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.three,
  },
  optionTitle: { fontSize: 16, lineHeight: 20, fontWeight: "700" },
  optionDescription: { fontSize: 12, lineHeight: 17, marginTop: 4 },
});
