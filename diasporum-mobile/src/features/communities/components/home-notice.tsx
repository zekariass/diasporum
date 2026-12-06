/**
 * For members without a home community: offers to join it once it is open, or
 * to be told when it does.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { createCommunityApi } from "../services/community-api";
import type { CommunityRef } from "../types/community-types";

type State = { open: CommunityRef | null; waiting: boolean };

export function HomeNotice({ onJoined }: { onJoined?: () => void }) {
  const theme = useTheme();
  const { apiClient, joinCommunity } = useSession();
  const api = useMemo(() => createCommunityApi(apiClient), [apiClient]);
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [move, list] = await Promise.all([api.previewMove(), api.waitlist()]);
      setState({ open: move.newHome, waiting: list.waiting });
    } catch {
      // The notice is an offer, not essential: stay out of the way.
      setState(null);
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!state) return null;
  const { open, waiting } = state;

  async function act() {
    setBusy(true);
    setError(null);
    try {
      if (open) {
        await joinCommunity(open.id);
        onJoined?.();
      } else {
        await api.setWaiting(!waiting);
        await load();
      }
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const title = open ? `Now open: ${open.name}` : "No home community yet";
  const body = open
    ? "Join it to make it your home, where posting is free."
    : waiting
      ? "We\u2019ll tell you when one opens for your countries."
      : "Nobody has opened one for your countries.";
  const action = open ? "Join" : waiting ? "Stop telling me" : "Tell me when it opens";

  return (
    <View style={[styles.card, { borderColor: theme.border }]} testID="home-notice">
      <ThemedText style={TextStyles.name}>{title}</ThemedText>
      <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
        {body}
      </ThemedText>
      <Pressable
        onPress={() => void act()}
        disabled={busy}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={action}
      >
        <ThemedText style={[TextStyles.labelSmall, { color: theme.brand }]}>{action}</ThemedText>
      </Pressable>
      {error ? (
        <ThemedText style={[TextStyles.caption, { color: theme.danger }]} accessibilityRole="alert">
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Space.xs,
    marginHorizontal: Space.lg,
    marginVertical: Space.sm,
    padding: Space.md,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
  },
});
