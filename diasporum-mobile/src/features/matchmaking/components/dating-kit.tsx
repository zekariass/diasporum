/**
 * Shared pieces of the dating screens (Figma "Dating components"): the warm
 * page, an overline-headed group, the white card of icon rows, and the small
 * pill button used inside those cards.
 */
import React, { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Card } from "@/shared/components/concept-kit";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput, type FormInputProps } from "@/shared/components/form-input";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

type IconName = keyof typeof Ionicons.glyphMap;

const TILE = 36;
const ROW_GAP = 12;

/** The warm page every dating screen sits on, so its white cards stand out. */
export function DatingScreen({
  children,
  edges = ["top", "bottom"],
  footer,
}: {
  children: React.ReactNode;
  edges?: Edge[];
  /** Drawn under the safe area, e.g. the app tab bar. */
  footer?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.flex, { backgroundColor: theme.surface }]}>
      <SafeAreaView style={styles.flex} edges={edges}>
        {children}
      </SafeAreaView>
      {footer}
    </View>
  );
}

/** The shared error state, without its white panel so the warm page shows. */
export function DatingError(props: React.ComponentProps<typeof ErrorState>) {
  return <ErrorState {...props} style={styles.clear} />;
}

/** The shared loading screen on the warm page. */
export function DatingLoading({ message }: { message?: string }) {
  const theme = useTheme();
  return (
    <LoadingScreen
      message={message}
      style={{ backgroundColor: theme.surface }}
    />
  );
}

/** Overline heading, an optional hint, and the group's content. */
export function DatingGroup({
  title,
  hint,
  children,
}: {
  title?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.group}>
      {title ? (
        // Uppercased by style, so screen readers get the words, not letters.
        <ThemedText
          style={[TextStyles.overline, styles.upper]}
          themeColor="textSecondary"
          accessibilityRole="header"
        >
          {title}
        </ThemedText>
      ) : null}
      {hint ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
      {children}
    </View>
  );
}

/** White card that draws an inset divider between the rows it is given. */
export function RowCard({
  children,
  dividerInset = Spacing.three + TILE + ROW_GAP,
}: {
  children: React.ReactNode;
  dividerInset?: number;
}) {
  const theme = useTheme();
  return (
    <Card>
      {React.Children.toArray(children).map((row, index) => (
        <View key={index}>
          {index > 0 ? (
            <View
              style={[
                styles.divider,
                {
                  marginLeft: dividerInset,
                  backgroundColor: theme.borderSubtle,
                },
              ]}
            />
          ) : null}
          {row}
        </View>
      ))}
    </Card>
  );
}

export function IconTile({ icon }: { icon: IconName }) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.brandSubtle }]}>
      <Ionicons name={icon} size={20} color={theme.brand} />
    </View>
  );
}

/** One row of a RowCard: icon tile, title, and a subtitle, value or control. */
export function DatingRow({
  icon,
  title,
  subtitle,
  value,
  trailing,
  onPress,
  destructive = false,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  value?: string;
  /** A control such as a toggle; the row itself is then not pressable. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  destructive?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessible={!!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={
        onPress ? (value ? `${title}, ${value}` : title) : undefined
      }
      accessibilityHint={onPress ? subtitle : undefined}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {destructive ? (
        <View style={styles.tile}>
          <Ionicons name={icon} size={22} color={theme.danger} />
        </View>
      ) : (
        <IconTile icon={icon} />
      )}
      {/* A value too wide for the line drops below its title. */}
      <View style={styles.body}>
        <View style={styles.copy}>
          <ThemedText
            style={value == null ? TextStyles.name : TextStyles.body}
            themeColor={destructive ? "danger" : "textPrimary"}
          >
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {value ? (
          <ThemedText
            style={[TextStyles.secondary, styles.value]}
            themeColor="textSecondary"
            numberOfLines={2}
          >
            {value}
          </ThemedText>
        ) : null}
      </View>
      {onPress ? (
        <Ionicons
          name="chevron-forward"
          size={18}
          color={theme.textSecondary}
        />
      ) : null}
      {trailing}
    </Pressable>
  );
}

/** Small button used inside cards. */
export function PillButton({
  label,
  onPress,
  tone = "tonal",
  loading = false,
  disabled = false,
  accessibilityLabel = label,
  style,
}: {
  label: string;
  onPress: () => void;
  tone?: "tonal" | "outline";
  loading?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const tonal = tone === "tonal";
  const inactive = loading || disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: loading, disabled: inactive }}
      style={({ pressed }) => [
        styles.pill,
        tonal
          ? {
              backgroundColor: theme.brandSubtle,
              borderColor: theme.brandSubtle,
            }
          : {
              backgroundColor: theme.surfaceRaised,
              borderColor: theme.borderDefault,
            },
        pressed && styles.pressed,
        disabled && !loading && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={theme.brand} />
      ) : (
        <ThemedText
          style={[TextStyles.labelSmall, styles.pillLabel]}
          themeColor={tonal ? "textOnBrandSubtle" : "textPrimary"}
        >
          {label}
        </ThemedText>
      )}
    </Pressable>
  );
}

/** Text field on the warm page: white, with a violet border while focused. */
export function DatingInput({
  onFocus,
  onBlur,
  style,
  ...props
}: FormInputProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <FormInput
      {...props}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={[
        { backgroundColor: theme.surfaceRaised },
        focused && !props.error && { borderColor: theme.brand },
        style,
      ]}
    />
  );
}

/** "NOT_STARTED" → "Not started". */
export function sentenceCase(code: string): string {
  const words = code.replaceAll("_", " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const styles = StyleSheet.create({
  clear: { backgroundColor: "transparent" },
  flex: { flex: 1 },
  group: { gap: Spacing.two },
  upper: { textTransform: "uppercase" },
  divider: { height: StyleSheet.hairlineWidth },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: ROW_GAP,
    paddingHorizontal: Spacing.three,
    paddingVertical: ROW_GAP,
    minHeight: 60,
  },
  body: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: ROW_GAP,
    rowGap: 2,
  },
  copy: { flexShrink: 1, gap: 2 },
  value: { flexShrink: 1 },
  pill: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  pillLabel: { textAlign: "center" },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
});
