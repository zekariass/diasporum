/**
 * Settings (Figma "Settings"): appearance, account, subscription and dating,
 * business tools and the account actions. Every control reads and writes the
 * server except Appearance and App language, which are kept on this device;
 * push notifications have no row because the app cannot deliver them.
 *
 * Two language rows, on purpose: "App language" is the interface language
 * (this device), "Translate posts into" is the server-side language posts are
 * translated into.
 */
import React, { useCallback, useMemo, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { createApiClient } from "@/core/api/api-client";
import { ApiError } from "@/core/api/api-error";
import { APP_LANGUAGES, deviceLanguages, nativeLanguageName, resolveAppLanguage, t } from "@/core/i18n";
import { useAppLanguage } from "@/core/i18n/language-provider";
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
  const [appLanguageOpen, setAppLanguageOpen] = useState(false);
  const appLanguage = useAppLanguage();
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
  const appLanguageValue =
    appLanguage.preference === "system"
      ? t("settings.systemDefaultWith", {
          language: nativeLanguageName(resolveAppLanguage("system", deviceLanguages())),
        })
      : nativeLanguageName(appLanguage.preference);
  const appLanguageOptions = [
    { id: "system", label: t("settings.systemDefault") },
    ...APP_LANGUAGES.map((l) => ({ id: l.code, label: l.nativeName })),
  ];

  const changeVisibility = async (next: boolean) => {
    setVisible(next);
    setError(null);
    try {
      await matchmaking.setDiscoveryOptIn(next);
    } catch (cause) {
      setVisible(!next);
      setError(message(cause, t("settings.datingVisibilityFailed")));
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
      setError(message(cause, t("settings.languageFailed")));
    }
  };

  const logOut = () =>
    appAlert(t("settings.logOut"), t("settings.logOutConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("settings.logOut"), style: "destructive", onPress: () => void auth.logout() },
    ]);

  const logOutEverywhere = async () => {
    setError(null);
    try {
      await authApi.logoutAll();
      void auth.logout();
    } catch (cause) {
      setError(message(cause, t("settings.logOutAllFailed")));
    }
  };

  const deleteAccount = () =>
    appAlert(
      t("settings.deleteAccountTitle"),
      t("settings.deleteAccountBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("settings.deleteAccount"),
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
                setError(accountDeletionErrorMessage(cause, t("settings.deleteFailed")));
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
        <ScreenBar title={t("settings.title")} onMore={() => setMenuOpen(true)} />
        <ScrollView contentContainerStyle={styles.content}>
          {error ? (
            <ThemedText accessibilityRole="alert" style={[TextStyles.caption, styles.pad, { color: theme.danger }]}>
              {error}
            </ThemedText>
          ) : null}

          <AppearanceSetting />

          <GroupLabel>{t("settings.groupAccount")}</GroupLabel>
          <SettingsRow
            icon="home-outline"
            title={t("settings.homeCommunity")}
            value={defaultCommunity?.communityName ?? t("settings.notSet")}
            onPress={defaultCommunity ? go(`/(app)/community/${defaultCommunity.communityId}`) : undefined}
          />
          <SettingsRow
            icon="language-outline"
            title={t("settings.appLanguage")}
            subtitle={t("settings.appLanguageSubtitle")}
            value={appLanguageValue}
            onPress={() => setAppLanguageOpen(true)}
          />
          <SettingsRow
            icon="globe-outline"
            title={t("settings.translateInto")}
            subtitle={t("settings.translateIntoSubtitle")}
            value={languageName ?? t("settings.notSet")}
            onPress={() => setLanguageOpen(true)}
          />
          <SettingsRow
            icon="shield-checkmark-outline"
            title={t("settings.privacySafety")}
            onPress={go("/(app)/settings/security")}
          />

          <GroupLabel>{t("settings.groupSubscription")}</GroupLabel>
          <SettingsRow
            icon="diamond-outline"
            title={t("settings.premium")}
            value={subscription ? (subscription.active ? t("settings.active") : t("settings.free")) : undefined}
            onPress={go("/(app)/billing")}
          />
          <SettingsRow
            icon="heart-outline"
            title={t("settings.visibleInDating")}
            subtitle={t("settings.visibleInDatingSubtitle")}
            trailing={
              <Toggle
                value={!!visible}
                disabled={visible === null}
                onValueChange={(v) => void changeVisibility(v)}
                accessibilityLabel={t("settings.visibleInDating")}
              />
            }
          />

          <GroupLabel>{t("settings.groupBusiness")}</GroupLabel>
          <SettingsRow
            icon="briefcase-outline"
            title={t("settings.businessWorkspace")}
            onPress={go("/(app)/business")}
          />
          <SettingsRow icon="megaphone-outline" title={t("settings.advertising")} onPress={go("/(app)/ads")} />

          <GroupLabel>{t("settings.groupAccountActions")}</GroupLabel>
          <SettingsRow icon="log-out-outline" title={t("settings.logOut")} destructive onPress={logOut} />
          <SettingsRow
            icon="trash-outline"
            title={t("settings.deleteAccount")}
            subtitle={t("settings.deleteAccountSubtitle")}
            destructive
            onPress={busy ? undefined : deleteAccount}
          />
        </ScrollView>
      </SafeAreaView>

      <OptionSheet
        visible={appLanguageOpen}
        title={t("settings.appLanguage")}
        options={appLanguageOptions}
        value={appLanguage.preference}
        onSelect={(id) => {
          setAppLanguageOpen(false);
          if (id) appLanguage.setPreference(id);
        }}
        onClose={() => setAppLanguageOpen(false)}
      />
      <OptionSheet
        visible={languageOpen}
        title={t("settings.translateInto")}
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
            label: t("settings.logOutAll"),
            icon: "log-out-outline",
            destructive: true,
            confirm: { message: t("settings.logOutAllConfirm"), confirmLabel: t("settings.logOutAllAction") },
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
