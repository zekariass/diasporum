import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { ThemedText } from "@/components/themed-text";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { Card, RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { ProfileDetails } from "../components/candidate-profile";
import { DatingHeader } from "../components/dating-header";
import { MatchOverlay } from "../components/match-overlay";
import { SafetySheet } from "../components/matchmaking-ui";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { matchmakingError } from "../services/matchmaking-errors";
import type {
  MatchmakingReferenceData,
  PublicMatchmakingProfile,
  SwipeAction,
  SwipeResult,
} from "../types/matchmaking-types";
import { recordDecision } from "../utils/profile-decisions";

/** A round decision button, as on the discovery card in the concept. */
function DecisionButton({
  icon,
  accessibilityLabel,
  onPress,
  disabled,
  loading = false,
  variant,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  accessibilityLabel: string;
  onPress: () => void;
  disabled: boolean;
  loading?: boolean;
  variant: "pass" | "like";
}) {
  const theme = useTheme();
  const isLike = variant === "like";
  const color = isLike ? theme.textOnBrand : theme.textSecondary;
  const size = isLike ? 76 : 60;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.decisionButton,
        { width: size, height: size, borderRadius: size / 2 },
        { backgroundColor: isLike ? theme.brand : theme.surfaceRaised },
        Elevation[2],
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={color} size="small" />
      ) : (
        <Ionicons name={icon} size={isLike ? 34 : 28} color={color} />
      )}
    </Pressable>
  );
}

export default function CandidateProfileScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const api = useMatchmakingApi();
  const params = useLocalSearchParams<{ userId: string; liked?: string }>();
  const userId = String(params.userId);
  const [profile, setProfile] = useState<PublicMatchmakingProfile | null>(null);
  const [references, setReferences] = useState<MatchmakingReferenceData | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const actingRef = useRef(false);
  // Opened from a list where this member is already liked.
  const [liked, setLiked] = useState(params.liked === "1");
  const [blocked, setBlocked] = useState(false);
  const [match, setMatch] = useState<SwipeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [safetyOpen, setSafetyOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [candidate, referenceData] = await Promise.all([
        api.candidate(userId),
        api.referenceData().catch(() => null),
      ]);
      setProfile(candidate);
      setReferences(referenceData);
    } catch (loadError) {
      if (ApiError.isApiError(loadError) && loadError.isForbidden) {
        router.replace("/(app)/matchmaking" as never);
        return;
      }
      setError(
        matchmakingError(loadError, "This Matchmaking profile is unavailable."),
      );
    } finally {
      setLoading(false);
    }
  }, [api, userId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  const swipe = async (action: SwipeAction) => {
    if (!profile || actingRef.current) return;
    actingRef.current = true;
    setActing(true);
    setError(null);
    try {
      const result = await api.swipe(profile.userId, action);
      recordDecision(
        profile.userId,
        action === "LIKE" && !result.matched ? "LIKED" : "GONE",
      );
      if (result.matched) setMatch(result);
      else if (action === "LIKE") setLiked(true);
      else safeBackOrHome();
    } catch (swipeError) {
      setError(
        matchmakingError(swipeError, "Your decision could not be recorded."),
      );
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  };

  const cancel = async () => {
    if (!profile || actingRef.current) return;
    actingRef.current = true;
    setActing(true);
    setError(null);
    try {
      await api.cancelLike(profile.userId);
      recordDecision(profile.userId, "LIKE_CANCELLED");
      setLiked(false);
    } catch (cancelError) {
      setError(
        matchmakingError(cancelError, "The like could not be cancelled."),
      );
    } finally {
      actingRef.current = false;
      setActing(false);
    }
  };

  const showDecisionBar = Boolean(profile) && !blocked && !match;

  if (loading || (error && !profile) || !profile) {
    return (
      <View style={[styles.root, { backgroundColor: theme.surface }]}>
        <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
          <DatingHeader title="Dating profile" />
          {loading ? (
            <View style={styles.loadingState}>
              <View
                style={[
                  styles.loadingIcon,
                  { backgroundColor: theme.brandSubtle },
                ]}
              >
                <Ionicons
                  name="heart-outline"
                  size={32}
                  color={theme.brand}
                />
              </View>
              <ActivityIndicator color={theme.brand} />
              <ThemedText themeColor="textSecondary">
                Opening this profile…
              </ThemedText>
            </View>
          ) : error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : null}
        </SafeAreaView>
      </View>
    );
  }

  const safetyButton = (
    <RoundIconButton
      variant="raised"
      icon="ellipsis-horizontal"
      label="Profile safety options"
      onPress={() => setSafetyOpen(true)}
    />
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <DatingHeader title="Dating profile" actions={blocked ? undefined : safetyButton} />
        <ScrollView
          contentContainerStyle={[styles.content, showDecisionBar && styles.contentWithBar]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {!blocked ? (
            <>
              <ProfileDetails
                profile={profile}
                references={references}
                reload={() => api.candidate(userId)}
              />
              <Card
                onPress={() => setSafetyOpen(true)}
                accessibilityLabel="Report or block this member"
                style={styles.safetyLink}
              >
                <View style={[styles.safetyIcon, { backgroundColor: theme.selected }]}>
                  <Ionicons name="shield-checkmark-outline" size={18} color={theme.textSecondary} />
                </View>
                <View style={styles.safetyLinkCopy}>
                  <ThemedText style={TextStyles.name}>Safety & privacy</ThemedText>
                  <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                    Report or block this member privately
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
              </Card>
              {error ? (
                <ThemedText
                  themeColor="danger"
                  accessibilityRole="alert"
                  style={[TextStyles.secondary, styles.errorText]}
                >
                  {error}
                </ThemedText>
              ) : null}
            </>
          ) : (
            <View style={styles.blockedState}>
              <View
                style={[
                  styles.blockedIcon,
                  { backgroundColor: theme.brandSubtle },
                ]}
              >
                <Ionicons
                  name="shield-checkmark"
                  size={40}
                  color={theme.brand}
                />
              </View>
              <ThemedText type="subtitle" style={styles.centerText}>
                Member blocked
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.centerText}>
                This profile and any linked conversation are no longer
                available.
              </ThemedText>
              <PrimaryButton
                label="Back to discovery"
                onPress={safeBackOrHome}
              />
            </View>
          )}
        </ScrollView>

        {showDecisionBar ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.decisionBar,
              { paddingBottom: Math.max(insets.bottom, Spacing.three) },
            ]}
          >
            {liked ? (
              <Card style={styles.likedBar} elevated>
                <View
                  style={[
                    styles.likedIcon,
                    { backgroundColor: theme.brandSubtle },
                  ]}
                >
                  <Ionicons name="heart" size={22} color={theme.brand} />
                </View>
                <View style={styles.likedCopy}>
                  <ThemedText style={TextStyles.name}>Like sent</ThemedText>
                  <ThemedText
                    style={TextStyles.caption}
                    themeColor="textSecondary"
                    numberOfLines={1}
                  >
                    We&apos;ll let you know if it&apos;s mutual
                  </ThemedText>
                </View>
                <Pressable
                  onPress={() => void cancel()}
                  disabled={acting}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel like"
                  style={({ pressed }) => [
                    styles.cancelButton,
                    { borderColor: theme.borderDefault },
                    (pressed || acting) && { opacity: 0.55 },
                  ]}
                >
                  {acting ? (
                    <ActivityIndicator size="small" color={theme.brand} />
                  ) : (
                    <ThemedText style={TextStyles.buttonSmall} themeColor="textBrand">
                      Undo
                    </ThemedText>
                  )}
                </Pressable>
              </Card>
            ) : (
              <View style={styles.decisionRow}>
                <DecisionButton
                  icon="close"
                  accessibilityLabel="Pass"
                  variant="pass"
                  disabled={acting}
                  loading={acting}
                  onPress={() => void swipe("PASS")}
                />
                <DecisionButton
                  icon="heart-outline"
                  accessibilityLabel="Like"
                  variant="like"
                  disabled={acting}
                  loading={acting}
                  onPress={() => void swipe("LIKE")}
                />
              </View>
            )}
          </View>
        ) : null}

        <SafetySheet
          visible={safetyOpen}
          onClose={() => setSafetyOpen(false)}
          blocked={blocked}
          disabled={acting}
          onReport={(reason, details) =>
            api.reportProfile(userId, reason, details)
          }
          onBlock={async () => {
            await api.block(userId);
            recordDecision(userId, "GONE");
            setBlocked(true);
            setMatch(null);
            setSafetyOpen(false);
          }}
        />

        <MatchOverlay
          match={match}
          profile={profile}
          onOpenChat={(conversationId) =>
            router.replace(`/(app)/messages/${conversationId}` as never)
          }
          onViewMatch={(matchId) =>
            router.replace(`/(app)/matchmaking/matches/${matchId}` as never)
          }
          onDismiss={safeBackOrHome}
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loadingState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.three,
    padding: Spacing.four,
  },
  loadingIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    flexGrow: 1,
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
  },
  contentWithBar: { paddingBottom: 132 },
  safetyLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
  },
  safetyIcon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md - 2,
    alignItems: "center",
    justifyContent: "center",
  },
  safetyLinkCopy: { flex: 1, gap: 2 },
  errorText: { textAlign: "center" },
  decisionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
  },
  decisionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.four,
  },
  decisionButton: { alignItems: "center", justifyContent: "center" },
  likedBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  likedIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  likedCopy: { flex: 1, gap: 2 },
  cancelButton: {
    minWidth: 66,
    minHeight: 40,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  blockedState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.three,
    padding: Spacing.four,
  },
  blockedIcon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  centerText: { textAlign: "center" },
});
