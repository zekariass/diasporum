import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { twoInitials } from "@/shared/utils/identity-accent";
import { DatingHeader } from "../components/dating-header";
import {
  DatingError,
  DatingScreen,
  PillButton,
  RowCard,
} from "../components/dating-kit";
import { EmptyState } from "../components/matchmaking-ui";
import type { BlockedUser } from "../types/matchmaking-types";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { matchmakingError } from "../services/matchmaking-errors";

const ABOUT =
  "Members you block disappear from discovery, Likes and matches. Unblocking does not restore a previous match.";

/**
 * Blocked members management — blocks live in the shared social graph, so
 * this screen manages them rather than duplicating a dating-specific list.
 * Unblocking does not restore any previous match; discovery only resumes
 * when both members still have active profiles.
 */
export default function BlockedUsersScreen() {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const [users, setUsers] = useState<BlockedUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await api.blockedUsers();
      setUsers(result.items);
    } catch (cause) {
      setError(matchmakingError(cause, "Blocked members could not be loaded."));
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const unblock = async (user: BlockedUser) => {
    if (busyId) return;
    setBusyId(user.id);
    setError(null);
    try {
      await api.unblock(user.id);
      setUsers((current) =>
        (current ?? []).filter((item) => item.id !== user.id),
      );
    } catch (cause) {
      setError(matchmakingError(cause, "The member could not be unblocked."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <DatingScreen>
      <DatingHeader title="Blocked members" />
      {users === null && !error ? (
        <ActivityIndicator style={styles.loader} color={theme.brand} />
      ) : error && users === null ? (
        <DatingError message={error} onRetry={() => void load()} />
      ) : !users?.length ? (
        <EmptyState
          title="No blocked members"
          body={ABOUT}
          icon="ban-outline"
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
            {ABOUT}
          </ThemedText>
          {error ? (
            <ThemedText
              style={TextStyles.caption}
              themeColor="danger"
              accessibilityRole="alert"
            >
              {error}
            </ThemedText>
          ) : null}
          <RowCard dividerInset={Spacing.three + AVATAR + 12}>
            {users.map((user) => (
              <View key={user.id} style={styles.row}>
                <View
                  style={[
                    styles.avatar,
                    { backgroundColor: theme.brandSubtle },
                  ]}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <ThemedText
                    style={TextStyles.headline}
                    themeColor="textOnBrandSubtle"
                  >
                    {twoInitials(user.displayName ?? user.username)}
                  </ThemedText>
                </View>
                <View style={styles.copy}>
                  <ThemedText style={TextStyles.name}>
                    {user.displayName ?? "Diasporum member"}
                  </ThemedText>
                  {user.username ? (
                    <ThemedText
                      style={TextStyles.caption}
                      themeColor="textSecondary"
                    >
                      @{user.username}
                    </ThemedText>
                  ) : null}
                </View>
                <PillButton
                  label="Unblock"
                  tone="outline"
                  accessibilityLabel={`Unblock ${user.displayName ?? user.username ?? "member"}`}
                  loading={busyId === user.id}
                  onPress={() => void unblock(user)}
                  style={styles.unblock}
                />
              </View>
            ))}
          </RowCard>
        </ScrollView>
      )}
    </DatingScreen>
  );
}

const AVATAR = 52;

const styles = StyleSheet.create({
  loader: { flex: 1 },
  content: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  unblock: { minWidth: 86 },
});
