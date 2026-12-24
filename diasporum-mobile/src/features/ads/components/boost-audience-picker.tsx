/**
 * BoostAudiencePicker — simple audience selection for the Boost flow.
 * Instead of raw taxonomy IDs, it offers plain-language choices:
 * "My community", "Ethiopians everywhere", "All communities in UK", etc.
 * Advanced targeting opens the full campaign editor.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export type AudienceChoice =
  | "MY_COMMUNITY"
  | "ALL_SAME_ORIGIN"
  | "ALL_SAME_COUNTRY"
  | "CUSTOM";

interface AudienceOption {
  key: AudienceChoice;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  subtitle: string;
}

interface Props {
  options: AudienceOption[];
  selected: AudienceChoice;
  onSelect: (choice: AudienceChoice) => void;
}

export function boostAudienceOptions(
  communityName: string | null,
  originCountryName: string | null,
  currentCountryName: string | null,
): AudienceOption[] {
  const options: AudienceOption[] = [
    {
      key: "MY_COMMUNITY",
      icon: "people-outline",
      title: communityName ?? "My community",
      subtitle: "People in your home community",
    },
  ];

  if (originCountryName) {
    options.push({
      key: "ALL_SAME_ORIGIN",
      icon: "globe-outline",
      title: `${originCountryName}ns everywhere`,
      subtitle: `All ${originCountryName} communities worldwide`,
    });
  }

  if (currentCountryName) {
    options.push({
      key: "ALL_SAME_COUNTRY",
      icon: "location-outline",
      title: `All communities in ${currentCountryName}`,
      subtitle: `Every diaspora community in ${currentCountryName}`,
    });
  }

  options.push({
    key: "CUSTOM",
    icon: "options-outline",
    title: "Pick communities",
    subtitle: "Choose specific communities and countries",
  });

  return options;
}

export function BoostAudiencePicker({ options, selected, onSelect }: Props) {
  const theme = useTheme();

  return (
    <View style={styles.root}>
      <ThemedText style={TextStyles.overline} themeColor="textSecondary">
        WHO SEES IT
      </ThemedText>

      <View style={styles.list} accessibilityRole="radiogroup">
        {options.map((option) => {
          const active = selected === option.key;
          return (
            <Pressable
              key={option.key}
              onPress={() => onSelect(option.key)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              accessibilityLabel={`${option.title}: ${option.subtitle}`}
              style={({ pressed }) => [
                styles.option,
                {
                  borderColor: active ? theme.brand : theme.borderDefault,
                  backgroundColor: active ? theme.brandSubtle : theme.background,
                },
                active && { borderWidth: 2 },
                pressed && styles.pressed,
              ]}
            >
              <View
                style={[
                  styles.iconWrap,
                  {
                    backgroundColor: active
                      ? theme.brand
                      : theme.backgroundElement,
                  },
                ]}
              >
                <Ionicons
                  name={option.icon}
                  size={20}
                  color={active ? theme.textOnBrand : theme.brand}
                />
              </View>
              <View style={styles.text}>
                <ThemedText
                  style={[TextStyles.name, active && { color: theme.brand }]}
                  numberOfLines={1}
                >
                  {option.title}
                </ThemedText>
                <ThemedText
                  style={TextStyles.caption}
                  themeColor="textSecondary"
                  numberOfLines={2}
                >
                  {option.subtitle}
                </ThemedText>
              </View>
              <View
                style={[
                  styles.radio,
                  active
                    ? { borderColor: theme.brand, borderWidth: 6 }
                    : { borderColor: theme.borderStrong },
                ]}
              />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two + 4 },
  list: { gap: Spacing.two },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    paddingVertical: Spacing.three - 2,
    paddingHorizontal: Spacing.three - 4,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
  },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  text: { flex: 1, gap: 2 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
  },
  pressed: { opacity: 0.8 },
});
