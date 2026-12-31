import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ThemedText } from "@/components/themed-text";
import { Card } from "@/shared/components/concept-kit";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Toggle } from "@/shared/components/toggle";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { DatingExtrasSection } from "../components/dating-extras-section";
import { DatingHeader } from "../components/dating-header";
import {
  DatingError,
  DatingGroup,
  DatingRow,
  DatingScreen,
  PillButton,
  RowCard,
  sentenceCase,
} from "../components/dating-kit";
import { profileRequestFrom } from "../components/profile-form";
import { EmptyState } from "../components/matchmaking-ui";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { matchmakingError } from "../services/matchmaking-errors";
import { clearWizardDraft } from "../utils/wizard-progress";
import type {
  MatchmakingProfile,
  MatchmakingProfileRequest,
  MatchmakingReferenceData,
} from "../types/matchmaking-types";

export default function MatchmakingSettingsScreen() {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { session } = useSession();
  const [profile, setProfile] = useState<MatchmakingProfile | null>(null);
  const [references, setReferences] = useState<MatchmakingReferenceData | null>(
    null,
  );
  const [optIn, setOptIn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const busy = useRef(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ownProfile, referenceData, privacy] = await Promise.all([
        api.profile(),
        api.referenceData(),
        api.privacy(),
      ]);
      setProfile(ownProfile);
      setReferences(referenceData);
      setOptIn(privacy.allowMatchmakingDiscovery);
    } catch (loadError) {
      setError(
        matchmakingError(loadError, "Dating settings could not be loaded."),
      );
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = async (request: MatchmakingProfileRequest) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      setProfile(await api.saveProfile(request));
    } catch (saveError) {
      setError(
        matchmakingError(saveError, "The profile could not be updated."),
      );
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const changeStatus = (status: "ACTIVE" | "PAUSED") => {
    if (!profile || !references || saving) return;
    void save({ ...profileRequestFrom(profile, references), status });
  };

  const changeOptIn = async (value: boolean) => {
    if (privacySaving) return;
    setPrivacySaving(true);
    setError(null);
    try {
      setOptIn((await api.setDiscoveryOptIn(value)).allowMatchmakingDiscovery);
    } catch (privacyError) {
      setError(
        matchmakingError(
          privacyError,
          "Discovery privacy could not be updated.",
        ),
      );
    } finally {
      setPrivacySaving(false);
    }
  };

  const remove = async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      await api.deleteProfile();
      // The stored setup draft holds pre-delete answers — wipe it with the
      // profile so re-onboarding starts blank.
      await clearWizardDraft(session?.me?.id);
      router.replace("/(app)/matchmaking" as never);
    } catch (cause) {
      setError(matchmakingError(cause, "The profile could not be deleted."));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const editable =
    profile && ["DRAFT", "ACTIVE", "PAUSED"].includes(profile.status);
  const active = profile?.status === "ACTIVE";
  const paused = profile?.status === "PAUSED";

  const badge = active
    ? { color: theme.success, backgroundColor: theme.successSubtle }
    : paused
      ? { color: theme.warning, backgroundColor: theme.warningSubtle }
      : { color: theme.textOnBrandSubtle, backgroundColor: theme.brandSubtle };

  return (
    <DatingScreen>
      <DatingHeader
        title="Dating settings"
        subtitle="Visibility, discovery and account"
      />
      <View style={styles.screenBody}>
        {loading ? (
          <ActivityIndicator style={styles.loader} color={theme.brand} />
        ) : error && (!profile || !references) ? (
          <DatingError message={error} onRetry={() => void load()} />
        ) : profile && references ? (
          <ScrollView
            ref={scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            {error ? (
              <View
                style={[
                  styles.errorBanner,
                  { backgroundColor: theme.dangerSubtle },
                ]}
              >
                <Ionicons name="alert-circle" size={20} color={theme.danger} />
                <ThemedText
                  accessibilityRole="alert"
                  style={[TextStyles.secondary, styles.flex]}
                  themeColor="danger"
                >
                  {error}
                </ThemedText>
              </View>
            ) : null}

            <DatingGroup title="Profile status">
              <Card style={styles.status}>
                <View style={styles.statusHeader}>
                  <View
                    style={[
                      styles.statusIcon,
                      { backgroundColor: theme.brandSubtle },
                    ]}
                  >
                    <Ionicons
                      name={
                        active
                          ? "heart-outline"
                          : paused
                            ? "pause"
                            : "create-outline"
                      }
                      size={22}
                      color={theme.brand}
                    />
                  </View>
                  <View style={styles.statusCopy}>
                    <ThemedText style={TextStyles.name}>
                      Your dating profile
                    </ThemedText>
                    <ThemedText
                      style={TextStyles.caption}
                      themeColor="textSecondary"
                    >
                      {active
                        ? "Your profile is live and ready to be discovered."
                        : paused
                          ? "Your profile is hidden until you resume it."
                          : "Finish setup to make your profile visible."}
                    </ThemedText>
                  </View>
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: badge.backgroundColor },
                    ]}
                  >
                    <ThemedText
                      style={[TextStyles.badge, { color: badge.color }]}
                    >
                      {sentenceCase(profile.status)}
                    </ThemedText>
                  </View>
                </View>
                {active ? (
                  <PillButton
                    label="Pause profile"
                    tone="outline"
                    loading={saving}
                    onPress={() => changeStatus("PAUSED")}
                  />
                ) : paused ? (
                  <PillButton
                    label="Resume profile"
                    loading={saving}
                    onPress={() => changeStatus("ACTIVE")}
                  />
                ) : null}
              </Card>
            </DatingGroup>

            <DatingGroup title="Discovery & privacy">
              <RowCard>
                <DatingRow
                  icon="compass-outline"
                  title="Allow discovery"
                  subtitle="Show your profile to other members in matchmaking discovery."
                  trailing={
                    <Toggle
                      value={optIn}
                      disabled={privacySaving}
                      onValueChange={(value) => void changeOptIn(value)}
                      accessibilityLabel="Allow discovery"
                    />
                  }
                />
                <DatingRow
                  icon="options-outline"
                  title="Dating preferences"
                  subtitle="Age range, distance and compatibility filters"
                  onPress={() =>
                    router.push("/(app)/matchmaking/preferences" as never)
                  }
                />
                <DatingRow
                  icon="eye-outline"
                  title="Photos and name"
                  subtitle={[
                    profile.photosPublic ? "Photos public" : "Photos private",
                    profile.showRealName
                      ? "real name shown"
                      : `shown as ${profile.anonymousAlias}`,
                  ].join(", ")}
                  onPress={() =>
                    router.push(
                      "/(app)/matchmaking/edit-profile?tab=privacy" as never,
                    )
                  }
                />
                <DatingRow
                  icon="ban-outline"
                  title="Blocked members"
                  subtitle="Review people you have blocked in dating"
                  onPress={() =>
                    router.push("/(app)/matchmaking/blocked" as never)
                  }
                />
              </RowCard>
            </DatingGroup>

            <DatingExtrasSection />

            {editable ? (
              <DatingGroup title="Account">
                <RowCard dividerInset={0}>
                  <DatingRow
                    icon="trash-outline"
                    title="Delete dating profile"
                    subtitle="Remove your dating profile and photos. This cannot be undone."
                    destructive
                    onPress={() => setConfirmDelete(true)}
                  />
                  {confirmDelete ? (
                    // Opens below the last row, so bring it into view.
                    <View
                      style={styles.confirm}
                      onLayout={() => scroll.current?.scrollToEnd()}
                    >
                      <ThemedText
                        style={TextStyles.caption}
                        themeColor="textSecondary"
                      >
                        Existing matches and conversations follow your account
                        rules. Delete your dating profile?
                      </ThemedText>
                      <View style={styles.confirmActions}>
                        <PrimaryButton
                          label="Cancel"
                          variant="outline"
                          onPress={() => setConfirmDelete(false)}
                          style={styles.confirmButton}
                        />
                        <PrimaryButton
                          label="Delete profile"
                          variant="danger"
                          loading={saving}
                          onPress={() => void remove()}
                          style={styles.confirmButton}
                        />
                      </View>
                    </View>
                  ) : null}
                </RowCard>
              </DatingGroup>
            ) : null}
          </ScrollView>
        ) : (
          <EmptyState
            title="No dating profile"
            body="Create your dating profile first."
            icon="heart-outline"
          />
        )}
      </View>
    </DatingScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenBody: { flex: 1, width: "100%", maxWidth: 680, alignSelf: "center" },
  loader: { flex: 1 },
  content: {
    padding: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.five,
    gap: 20,
  },
  status: { padding: Spacing.three, gap: Spacing.three },
  statusHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  statusIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  statusCopy: { flex: 1, minWidth: 0, gap: 2 },
  badge: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  confirm: { padding: Spacing.three, gap: Spacing.three },
  confirmActions: { flexDirection: "row", gap: Spacing.two },
  confirmButton: { flex: 1, minWidth: 0, paddingHorizontal: Spacing.two },
  errorBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
  },
});
