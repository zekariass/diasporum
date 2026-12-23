/** Grid of platform avatars to stand in for a photo. */
import React, { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { AvatarOption } from "../types/matchmaking-types";
import { avatarUrl } from "./dating-avatar";

const SIZE = 68;

export function AvatarPicker({
  avatars,
  value,
  genderKey,
  onChange,
  disabled = false,
}: {
  avatars: AvatarOption[];
  value: string | null;
  /** Avatars drawn for this gender come first; all stay available. */
  genderKey?: string | null;
  onChange: (key: string) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const ordered = useMemo(() => {
    const other = (avatar: AvatarOption) =>
      Number(Boolean(avatar.genderKey && genderKey && avatar.genderKey !== genderKey));
    return [...avatars].sort((a, b) => other(a) - other(b));
  }, [avatars, genderKey]);
  if (!avatars.length) {
    return (
      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
        Avatars could not be loaded. You can choose one later in your dating
        profile.
      </ThemedText>
    );
  }
  return (
    <View
      style={styles.grid}
      accessibilityRole="radiogroup"
      accessibilityLabel="Avatar"
    >
      {ordered.map((avatar) => {
        const selected = avatar.key === value;
        return (
          <Pressable
            key={avatar.key}
            onPress={() => onChange(avatar.key)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityLabel={`Avatar: ${avatar.label}`}
            accessibilityState={{ checked: selected, selected, disabled }}
            style={({ pressed }) => [
              styles.option,
              { borderColor: selected ? theme.brand : "transparent" },
              pressed && styles.pressed,
            ]}
          >
            <Image
              source={{ uri: avatarUrl(avatar.key) }}
              style={[styles.image, { backgroundColor: theme.brandSubtle }]}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={120}
            />
            {selected ? (
              <View
                style={[
                  styles.check,
                  { backgroundColor: theme.brand, borderColor: theme.background },
                ]}
              >
                <Ionicons name="checkmark" size={13} color={theme.textOnBrand} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: Spacing.two,
  },
  option: { padding: 3, borderWidth: 2.5, borderRadius: (SIZE + 12) / 2 },
  image: { width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
  pressed: { opacity: 0.7 },
  check: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
