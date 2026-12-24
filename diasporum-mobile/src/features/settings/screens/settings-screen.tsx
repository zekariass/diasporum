/**
 * Settings (Figma "Settings"): appearance, account, subscription and dating,
 * business tools and the account actions. Every control reads and writes the
 * server; push notifications have no row because the app cannot deliver them.
 */
import React, { useCallback, useMemo, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { createApiClient } from "@/core/api/api-client";
import { ApiError } from "@/core/api/api-error";
import { useAuth } from "@/core/auth/auth-provider";
import { useSession } from "@/core/session/session-provider";
import { createAuthApi } from "@/features/authentication/services/auth-api";
import { useSubscriptionSummary } from "@/features/billing/hooks/use-subscription-summary";
import { setPreferredTranslationLanguage } from "@/features/feed/hooks/use-post-translation";
import { createTranslationApi } from "@/features/feed/services/translation-api";
import type { LanguageView } from "@/features/communities/types/community-types";
import { useMatchmakingApi } from "@/features/matchmaking/hooks/use-matchmaking-api";
import { createProfileApi } from "@/features/profile/services/profile-api";
import { useTheme } from "@/hooks/use-theme";
import { AppearanceSetting } from "@/shared/components/appearance-setting";
import { OptionSheet } from "@/shared/components/option-sheet";
import { GroupLabel, ScreenBar, SettingsRow } from "@/shared/components/settings-row";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { Toggle } from "@/shared/components/toggle";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

import { accountDeletionErrorMessage } from "../utils/account-deletion-errors";
import { appAlert } from "@/shared/components/alert-host";

export default function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const { session, apiClient, updatePreferredLanguage } = useSession();
  const matchmaking = useMatchmakingApi();
  const authApi = useMemo(() => createAuthApi(createApiClient({ authContext: auth })), [auth]);
  const profileApi = useMemo(() => createProfileApi(apiClient), [apiClient]);
  const translationApi = useMemo(() => createTranslationApi(apiClient), [apiClient]);
  const subscription = useSubscriptionSummary();

  const [visible, setVisible] = useState<boolean | null>(null);
  const [languages, setLanguages] = useState<LanguageView[]>([]);
  const [language, setLanguage] = useState<string | null>(null);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const message = (cause: unknown, fallback: string) =>
    ApiError.isApiError(cause) ? cause.userMessage : fallback;

  // Re-read on focus: dating preferences can change visibility while this is mounted.
  useFocusEffect(
    useCallback(() => {
      matchmaking.privacy()
        .then((p) => setVisible(!!p.allowMatchmakingDiscovery))
        .catch(() => {});
      profileApi.settings()
        .then((s) => setLanguage(s.preferredLanguageCode))
        .catch(() => {});
      translationApi.languages()
        .then((r) => setLanguages(r.items))
        .catch(() => {});
    }, [matchmaking, profileApi, translationApi]),
  );

  const defaultCommunity = session?.access?.communities.find(
    (c) => c.communityId === session.access?.defaultCommunityId,
  );
  const languageName = languages.find((l) => l.languageCode === language)?.displayName;

  const changeVisibility = async (next: boolean) => {
    setVisible(next);
    setError(null);
    try {
      await matchmaking.setDiscoveryOptIn(next);
    } catch (cause) {
      setVisible(!next);
      setError(message(cause, "Could not change your dating visibility."));
    }
  };

  const changeLanguage = async (code: string) => {
    const before = language;
    setLanguage(code);
    setError(null);
    try {
      await updatePreferredLanguage(code);
      setPreferredTranslationLanguage(code, session?.me?.id ?? null);
    } catch (cause) {
      setLanguage(before);
      setError(message(cause, "Could not change your language."));
    }
  };

  const logOut = () =>
    appAlert("Log out", "Log out of Diasporum on this device?", [
      { text: "Cancel", style: "cancel" },
      { text: "Log out", style: "destructive", onPress: () => void auth.logout() },
    ]);

  const logOutEverywhere = async () => {
    setError(null);
    try {
      await authApi.logoutAll();
      void auth.logout();
    } catch (cause) {
      setError(message(cause, "Could not sign out everywhere."));
    }
  };

  const deleteAccount = () =>
    appAlert(
      "Delete your account?",
      "You will be signed out everywhere. Your profile, posts, dating profile and messages "
        + "will be permanently erased after 30 days. Sign in again before then to cancel. "
        + "Orders and tickets are kept anonymised where the law requires it.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusy(true);
              setError(null);
              try {
                await authApi.requestAccountDeletion();
                // The server has already revoked every session, this one included.
                void auth.logout();
              } catch (cause) {
                setError(accountDeletionErrorMessage(cause, "Could not delete your account. Please try again."));
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    );

  const go = (route: string) => () => router.push(route as never);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <ScreenBar title="Settings" onMore={() => setMenuOpen(true)} />
        <ScrollView contentContainerStyle={styles.content}>
          {error ? (
            <ThemedText accessibilityRole="alert" style={[TextStyles.caption, styles.pad, { color: theme.danger }]}>
              {error}
            </ThemedText>
          ) : null}

          <AppearanceSetting />

          <GroupLabel>ACCOUNT</GroupLabel>
          <SettingsRow
            icon="home-outline"
            title="Home community"
            value={defaultCommunity?.communityName ?? "Not set"}
            onPress={defaultCommunity ? go(`/(app)/community/${defaultCommunity.communityId}`) : undefined}
          />
          <SettingsRow
            icon="globe-outline"
            title="Language"
            subtitle="Preselected when you translate a post"
            value={languageName ?? "Not set"}
            onPress={() => setLanguageOpen(true)}
          />
          <SettingsRow icon="shield-checkmark-outline" title="Privacy & safety" onPress={go("/(app)/settings/security")} />

          <GroupLabel>SUBSCRIPTION & DATING</GroupLabel>
          <SettingsRow
            icon="diamond-outline"
            title="Premium"
            value={subscription ? (subscription.active ? "Active" : "Free") : undefined}
            onPress={go("/(app)/billing")}
          />
          <SettingsRow
            icon="heart-outline"
            title="Visible in dating"
            subtitle="Only people in communities you choose"
            trailing={
              <Toggle
                value={!!visible}
                disabled={visible === null}
                onValueChange={(v) => void changeVisibility(v)}
                accessibilityLabel="Visible in dating"
              />
            }
          />

          <GroupLabel>BUSINESS</GroupLabel>
          <SettingsRow icon="briefcase-outline" title="Business workspace" onPress={go("/(app)/business")} />
          <SettingsRow icon="megaphone-outline" title="Advertising" onPress={go("/(app)/ads")} />

          <GroupLabel>ACCOUNT ACTIONS</GroupLabel>
          <SettingsRow icon="log-out-outline" title="Log out" destructive onPress={logOut} />
          <SettingsRow
            icon="trash-outline"
            title="Delete account"
            subtitle="Permanently remove your profile and data"
            destructive
            onPress={busy ? undefined : deleteAccount}
          />
        </ScrollView>
      </SafeAreaView>

      <OptionSheet
        visible={languageOpen}
        title="Language"
        searchable
        options={languages.map((l) => ({ id: l.languageCode, label: l.displayName }))}
        value={language}
        onSelect={(id) => {
          setLanguageOpen(false);
          if (id) void changeLanguage(id);
        }}
        onClose={() => setLanguageOpen(false)}
      />
      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        groups={[[
          {
            key: "logout-all",
            label: "Log out of all devices",
            icon: "log-out-outline",
            destructive: true,
            confirm: { message: "Every session is ended, this one included.", confirmLabel: "Log out all" },
            onPress: () => void logOutEverywhere(),
          },
        ]]}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: Spacing.five },
  pad: { paddingHorizontal: Spacing.three },
});
