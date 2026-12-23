/**
 * PremiumPostingBanner (Figma "Community Feed" restriction + reply-only row).
 * Shown while viewing a community other than home without an active
 * subscription: reading and replying are free, posting needs Premium.
 */
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useSession } from "@/core/session/session-provider";
import { isExtendedCommunity } from "@/core/session/community-capabilities";
import { useBillingApi } from "@/features/billing/hooks/use-billing-api";
import { Avatar } from "@/shared/components/social/avatar";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

const ACTIVE = new Set(["ACTIVE", "TRIALING", "PAST_DUE"]);

/** True once we know the member has no active subscription. */
export function useLacksPremium(enabled: boolean): boolean {
  const billing = useBillingApi();
  const [lacks, setLacks] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    billing
      .subscription()
      .then((s) => {
        if (!cancelled) setLacks(!s || !ACTIVE.has(String(s.status).toUpperCase()));
      })
      .catch(() => {
        if (!cancelled) setLacks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, billing]);
  return enabled && lacks;
}

/** @param extended overrides "is the viewed community not home" on a community page. */
export function PremiumPostingBanner({ extended: forThisCommunity }: { extended?: boolean } = {}) {
  const theme = useTheme();
  const router = useRouter();
  const { session } = useSession();
  const extended = forThisCommunity ?? isExtendedCommunity(session?.access);
  const show = useLacksPremium(extended);
  if (!show) return null;

  return (
    <View testID="premium-posting-banner">
      <View style={[styles.card, { backgroundColor: theme.premiumSubtle }]}>
        <Ionicons name="lock-closed-outline" size={20} color={theme.premium} />
        <View style={styles.copy}>
          <ThemedText style={TextStyles.name}>Posting here needs Premium</ThemedText>
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
            You can read and reply in every community you join. Posting is free in
            your home community; elsewhere it is included with Premium.
          </ThemedText>
          <Pressable
            onPress={() => router.push("/(app)/billing/plans" as never)}
            accessibilityRole="button"
            accessibilityLabel="Get Premium"
            hitSlop={8}
          >
            <ThemedText style={[TextStyles.labelSmall, { color: theme.premium }]}>
              Get Premium
            </ThemedText>
          </Pressable>
        </View>
      </View>
      <View style={[styles.reply, { borderBottomColor: theme.divider }]}>
        <Avatar name={session?.profile?.displayName} mediaId={session?.profile?.avatarMediaId} userId={session?.me?.id} size={32} />
        <Ionicons name="lock-closed-outline" size={16} color={theme.textMuted} />
        <ThemedText style={[TextStyles.secondary, styles.replyText]} themeColor="textMuted">
          Replying is free · posting needs Premium
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    gap: Space.md,
    margin: Space.lg,
    padding: Space.lg,
    borderRadius: BorderRadius.lg,
  },
  copy: { flex: 1, gap: Space.xs },
  replyText: { flex: 1 },
  reply: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    paddingBottom: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
