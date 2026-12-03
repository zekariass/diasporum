import React, { useCallback, useState } from "react";
import { View, StyleSheet } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { useTheme } from "@/hooks/use-theme";
import { BusinessInboxScreen } from "@/features/messaging/screens/messages-screen";
import { createBusinessApi } from "../services/business-api";
import type { BusinessWorkspace } from "../types/business-types";

/**
 * Business workspace inbox — resolves the workspace for the account name and
 * the messaging capability, then renders the shared messaging inbox scoped to
 * this Business Account. Members without the messaging capability never see
 * the entry point; the server re-checks membership either way.
 */
export default function BusinessInboxWorkspaceScreen() {
  const theme = useTheme();
  const { accountId } = useLocalSearchParams<{ accountId: string }>();
  const { apiClient } = useSession();
  const businessApi = React.useMemo(
    () => createBusinessApi(apiClient),
    [apiClient],
  );
  const [workspace, setWorkspace] = useState<BusinessWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    try {
      setWorkspace(await businessApi.workspace(accountId));
      setError(null);
    } catch (cause) {
      setWorkspace(null);
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not open this inbox.",
      );
    } finally {
      setLoading(false);
    }
  }, [accountId, businessApi]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (loading) return <LoadingScreen />;

  if (error || !workspace) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ThemedText style={styles.title}>Inbox unavailable</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.body}>
          {error ?? "This Business Account could not be found."}
        </ThemedText>
      </View>
    );
  }

  if (!workspace.capabilities.messaging) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <ThemedText style={styles.title}>Messaging not available</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.body}>
          Your role on {workspace.accountName} does not include customer
          messaging.
        </ThemedText>
      </View>
    );
  }

  return (
    <BusinessInboxScreen
      accountId={workspace.id}
      accountName={workspace.accountName}
    />
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 8,
  },
  title: { fontSize: 18, fontWeight: "700" },
  body: { fontSize: 14, textAlign: "center" },
});
