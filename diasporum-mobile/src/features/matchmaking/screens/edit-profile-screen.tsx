import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { editTab, ProfileForm } from "../components/profile-form";
import { DatingHeader } from "../components/dating-header";
import { DatingError, DatingScreen } from "../components/dating-kit";
import { EmptyState } from "../components/matchmaking-ui";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { matchmakingError } from "../services/matchmaking-errors";
import type {
  MatchmakingProfile,
  MatchmakingProfileRequest,
  MatchmakingReferenceData,
} from "../types/matchmaking-types";

export default function EditProfileScreen() {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [profile, setProfile] = useState<MatchmakingProfile | null>(null);
  const [references, setReferences] = useState<MatchmakingReferenceData | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ownProfile, referenceData] = await Promise.all([
        api.profile(),
        api.referenceData(),
      ]);
      setProfile(ownProfile);
      setReferences(referenceData);
    } catch (loadError) {
      setError(
        matchmakingError(
          loadError,
          "Your Matchmaking profile could not be loaded.",
        ),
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
      safeBackOrHome();
    } catch (saveError) {
      setError(
        matchmakingError(
          saveError,
          "Your Matchmaking profile could not be saved.",
        ),
      );
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const editable =
    profile && ["DRAFT", "ACTIVE", "PAUSED"].includes(profile.status);

  return (
    <DatingScreen>
      <DatingHeader title="Edit profile" />
      <View style={styles.screenBody}>
        {loading ? (
          <ActivityIndicator style={styles.loader} color={theme.brand} />
        ) : error && (!profile || !references) ? (
          <DatingError message={error} onRetry={() => void load()} />
        ) : profile && references && editable ? (
          <>
            {error ? (
              <ThemedText
                type="small"
                accessibilityRole="alert"
                style={[styles.inlineError, { color: theme.error }]}
              >
                {error}
              </ThemedText>
            ) : null}
            <ProfileForm
              profile={profile}
              references={references}
              status={
                profile.status === "ACTIVE" || profile.status === "PAUSED"
                  ? profile.status
                  : "DRAFT"
              }
              saving={saving}
              submitLabel="Save Changes"
              initialTab={editTab(tab)}
              onSubmit={save}
            />
          </>
        ) : (
          <EmptyState
            title="Profile unavailable"
            body="This profile cannot be edited in its current state."
            icon="heart-outline"
          />
        )}
      </View>
    </DatingScreen>
  );
}

const styles = StyleSheet.create({
  screenBody: { flex: 1, width: "100%", maxWidth: 720, alignSelf: "center" },
  loader: { flex: 1 },
  inlineError: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    textAlign: "center",
  },
});
