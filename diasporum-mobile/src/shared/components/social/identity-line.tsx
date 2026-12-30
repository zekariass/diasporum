/**
 * IdentityLine — "Display Name · @username · 2h ···" on one baseline.
 * Spec: docs/design/social/SOCIAL_COMPONENT_GUIDELINES.md §2.
 *
 * Variants:
 *  - inline  (feed rows, replies): one line; the username truncates first,
 *            the time never truncates.
 *  - stacked (post detail focus, profile): name line, then @username.
 *
 * No verification tick: the backend has no user-verification field
 * (`profileCompleted` is NOT verification — README capability matrix).
 */
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { IconSize, TextStyles } from "@/shared/theme/text-styles";
import { PremiumBadge } from "./premium-badge";

/**
 * Narrower than this, the inline handle would read as a bare "@…": it is
 * dropped instead and the time moves up beside the name.
 */
const MIN_HANDLE_WIDTH = 44;

export interface IdentityLineProps {
  displayName?: string | null;
  username?: string | null;
  /** Paying member who shows it; the server decides. */
  premium?: boolean;
  /** Pre-formatted relative time ("2h"); omitted in stacked variant. */
  time?: string | null;
  /** Trailing marker after the time, e.g. "Author". */
  suffix?: string | null;
  variant?: "inline" | "stacked";
  onPressIdentity?: () => void;
  identityLabel?: string;
  onMore?: () => void;
  moreLabel?: string;
  moreRef?: React.Ref<React.ComponentRef<typeof Pressable>>;
}

export function displayNameFor(
  displayName?: string | null,
  username?: string | null,
): string {
  return displayName?.trim() || username?.trim() || "Diasporum member";
}

export function IdentityLine({
  displayName,
  username,
  premium = false,
  time,
  suffix,
  variant = "inline",
  onPressIdentity,
  identityLabel,
  onMore,
  moreLabel = "Post options",
  moreRef,
}: IdentityLineProps) {
  const theme = useTheme();
  const name = displayNameFor(displayName, username);
  const handle = username ? `@${username}` : null;
  // Keyed to the identity, so a different name/handle gets a fresh chance to fit.
  const identityKey = `${name}|${handle ?? ""}`;
  const [squeezedFor, setSqueezedFor] = useState<string | null>(null);
  const showInlineHandle = handle != null && squeezedFor !== identityKey;

  const more = onMore ? (
    <Pressable
      ref={moreRef}
      onPress={onMore}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={moreLabel}
      style={styles.more}
    >
      <Ionicons
        name="ellipsis-horizontal"
        size={IconSize.menu}
        color={theme.textSecondary}
      />
    </Pressable>
  ) : null;

  if (variant === "stacked") {
    return (
      <View style={styles.row}>
        <Pressable
          onPress={onPressIdentity}
          disabled={!onPressIdentity}
          accessibilityRole={onPressIdentity ? "link" : undefined}
          accessibilityLabel={identityLabel}
          style={styles.stacked}
        >
          <ThemedText style={TextStyles.name} numberOfLines={1}>
            {name}
            {premium ? <> <PremiumBadge /></> : null}
          </ThemedText>
          {handle ? (
            <ThemedText
              style={TextStyles.meta}
              themeColor="textSecondary"
              numberOfLines={1}
            >
              {handle}
            </ThemedText>
          ) : null}
        </Pressable>
        {more}
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onPressIdentity}
        disabled={!onPressIdentity}
        accessibilityRole={onPressIdentity ? "link" : undefined}
        accessibilityLabel={identityLabel}
        style={styles.inline}
      >
        <ThemedText style={[TextStyles.name, styles.name]} numberOfLines={1}>
          {name}
        </ThemedText>
        {premium ? <PremiumBadge /> : null}
        {showInlineHandle ? (
          <ThemedText
            style={[TextStyles.meta, styles.handle]}
            themeColor="textSecondary"
            numberOfLines={1}
            ellipsizeMode="tail"
            onLayout={(e) => {
              if (e.nativeEvent.layout.width < MIN_HANDLE_WIDTH) setSqueezedFor(identityKey);
            }}
          >
            {handle}
          </ThemedText>
        ) : null}
        {time ? (
          <ThemedText
            style={[TextStyles.meta, styles.time]}
            themeColor="textSecondary"
            numberOfLines={1}
          >
            {`· ${time}`}
            {suffix ? ` · ${suffix}` : ""}
          </ThemedText>
        ) : null}
      </Pressable>
      {more}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", minHeight: 20 },
  inline: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
  },
  // Name keeps priority; it only shrinks after the handle is gone.
  name: { flexShrink: 1, maxWidth: "70%" },
  handle: { flexShrink: 100, minWidth: 0 },
  time: { flexShrink: 0 },
  stacked: { flex: 1, minWidth: 0 },
  more: {
    marginLeft: "auto",
    paddingLeft: 8,
    minHeight: 20,
    justifyContent: "center",
  },
});
