import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Card, RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useSession } from "@/core/session/session-provider";
import {
  DatingSectionTabs,
  EmptyState,
  ListCard,
  PillTabBar,
} from "../components/matchmaking-ui";
import { DatingHeader } from "../components/dating-header";
import {
  DatingError,
  DatingGroup,
  DatingScreen,
  PillButton,
  sentenceCase,
} from "../components/dating-kit";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { matchmakingError } from "../services/matchmaking-errors";
import type {
  MatchmakingProfile,
  MatchmakingProfilePhoto,
  MatchmakingReferenceData,
} from "../types/matchmaking-types";
import {
  ACTIVITY_LEVELS,
  EDUCATION,
  HABITS,
  INTENTIONS,
  MARITAL_STATUSES,
  MARRIAGE_TIMELINES,
  RELIGION_IMPORTANCE,
  WANTS_CHILDREN,
  optionLabel,
} from "../types/matchmaking-options";
import { DatingAvatar } from "../components/dating-avatar";
import { VideoThumbnail } from "../components/video-thumbnail";
import { StaticColors } from "@/constants/theme";
import { AppTabBar } from "@/core/navigation/app-tab-bar";

type TabKey =
  "details" | "bio" | "photos" | "lifestyle" | "status" | "preferences";

const TABS: {
  key: TabKey;
  label: string;
}[] = [
  { key: "details", label: "Details" },
  { key: "bio", label: "Bio" },
  { key: "photos", label: "Photos" },
  { key: "lifestyle", label: "Lifestyle" },
  { key: "status", label: "Status" },
  { key: "preferences", label: "Preferences" },
];

function yesNo(value: boolean | null) {
  return value == null ? null : value ? "Yes" : "No";
}

function birthDateLabel(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Read-only owner view — edit and settings are separate screens. */
export default function OwnProfileScreen() {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { session } = useSession();
  const [profile, setProfile] = useState<MatchmakingProfile | null>(null);
  const [references, setReferences] = useState<MatchmakingReferenceData | null>(
    null,
  );
  const [optIn, setOptIn] = useState(false);
  const [age, setAge] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("details");

  const dob = session?.profile?.dateOfBirth;
  const load = useCallback(async () => {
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
      setAge(
        dob
          ? Math.floor(
              (Date.now() - new Date(dob).getTime()) /
                (365.25 * 24 * 3600 * 1000),
            )
          : null,
      );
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
  }, [api, dob]);

  // Reload on focus so edits and settings changes appear immediately.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const countryLabel = (id: string | null) =>
    id ? (references?.countries.find((c) => c.id === id)?.label ?? null) : null;
  const religionLabel = (id: string | null) =>
    id ? (references?.religions.find((r) => r.id === id)?.label ?? null) : null;
  const genderLabel = (id: string | null) =>
    id ? (references?.genders.find((g) => g.id === id)?.label ?? id) : null;

  const photos = profile?.photos ?? [];
  const primary = photos.find((photo) => photo.isPrimary);
  const editable =
    profile && ["DRAFT", "ACTIVE", "PAUSED"].includes(profile.status);
  // As others see it: the nickname, unless the real name is shown.
  const displayName =
    (profile?.showRealName && session?.profile?.displayName) ||
    profile?.anonymousAlias ||
    "You";
  const location = [
    session?.profile?.city,
    countryLabel(session?.profile?.currentCountryId ?? null),
  ]
    .filter(Boolean)
    .join(", ");

  const photoCell = (photo: MatchmakingProfilePhoto, key: string) => (
    <View
      key={key}
      style={[
        styles.photoCell,
        {
          borderColor: theme.borderSubtle,
          backgroundColor: theme.surfaceRaised,
        },
      ]}
    >
      {photo.url && photo.kind === "VIDEO" ? (
        <VideoThumbnail uri={photo.url} label="Profile video" playSize={34} />
      ) : photo.url ? (
        <Image
          source={{ uri: photo.url }}
          style={styles.photoImage}
          contentFit="cover"
          accessibilityLabel={
            photo.isPrimary ? "Main profile photo" : "Profile photo"
          }
        />
      ) : (
        <View style={[styles.photoImage, styles.photoPending]}>
          <Ionicons name="hourglass" size={24} color={theme.textSecondary} />
        </View>
      )}
      {photo.isPrimary ? (
        <View style={[styles.primaryBadge, { backgroundColor: theme.brand }]}>
          <ThemedText style={styles.primaryBadgeText}>Main</ThemedText>
        </View>
      ) : null}
    </View>
  );

  const routeCta = (label: string, route: string) => (
    <PillButton
      label={label}
      onPress={() => router.push(route as never)}
      style={styles.routeCta}
    />
  );

  const detailItems = profile
    ? [
        {
          icon: "mail-outline" as const,
          label: "Email · only you see this",
          value: session?.me.email,
        },
        {
          icon: "location-outline" as const,
          label: "Address",
          value: location || null,
        },
        {
          icon: "person-outline" as const,
          label: "Gender",
          value: genderLabel(profile.genderKey),
        },
        {
          icon: "calendar-outline" as const,
          label: "Date of birth · others see your age",
          value: birthDateLabel(dob)
            ? `${birthDateLabel(dob)}${age != null ? ` (${age})` : ""}`
            : null,
        },
        {
          icon: "flag-outline" as const,
          label: "Nationality",
          value: countryLabel(profile.nationalityCountryId),
        },
        {
          icon: "moon-outline" as const,
          label: "Religion",
          value: religionLabel(profile.religionId),
        },
        {
          icon: "sparkles-outline" as const,
          label: "Religion importance",
          value: optionLabel(
            profile.religionImportance,
            RELIGION_IMPORTANCE,
            "",
          ),
        },
        {
          icon: "school-outline" as const,
          label: "Education",
          value: optionLabel(profile.educationLevel, EDUCATION, ""),
        },
        {
          icon: "briefcase-outline" as const,
          label: "Occupation",
          value: profile.occupation,
        },
        {
          icon: "resize-outline" as const,
          label: "Height",
          value: profile.heightCm ? `${profile.heightCm} cm` : null,
        },
      ].flatMap((item) => (item.value ? [{ ...item, value: item.value }] : []))
    : [];

  const relationshipItems = profile
    ? [
        {
          icon: "heart-outline" as const,
          label: "Intention",
          value: optionLabel(profile.relationshipIntention, INTENTIONS, ""),
        },
        {
          icon: "people-outline" as const,
          label: "Marital status",
          value: optionLabel(profile.maritalStatus, MARITAL_STATUSES, ""),
        },
        {
          icon: "time-outline" as const,
          label: "Marriage timeline",
          value: optionLabel(profile.marriageTimeline, MARRIAGE_TIMELINES, ""),
        },
        {
          icon: "happy-outline" as const,
          label: "Has children",
          value: yesNo(profile.hasChildren),
        },
        {
          icon: "heart-circle-outline" as const,
          label: "Wants children",
          value: optionLabel(profile.wantsChildren, WANTS_CHILDREN, ""),
        },
        {
          icon: "airplane-outline" as const,
          label: "Long-distance relationship",
          value: yesNo(profile.longDistanceRelationship),
        },
        {
          icon: "map-outline" as const,
          label: "Willing to relocate",
          value: yesNo(profile.willingToRelocate),
        },
      ].flatMap((item) => (item.value ? [{ ...item, value: item.value }] : []))
    : [];

  const lifestyleItems = profile
    ? [
        {
          icon: "bonfire-outline" as const,
          label: "Smoking",
          value: optionLabel(profile.smoking, HABITS, ""),
        },
        {
          icon: "wine-outline" as const,
          label: "Drinking",
          value: optionLabel(profile.drinking, HABITS, ""),
        },
        {
          icon: "fitness-outline" as const,
          label: "Activity level",
          value: optionLabel(profile.activityLevel, ACTIVITY_LEVELS, ""),
        },
      ].flatMap((item) => (item.value ? [{ ...item, value: item.value }] : []))
    : [];

  const privacyItems = profile
    ? [
        {
          icon: "images-outline" as const,
          label: "Photos",
          value: profile.photosPublic
            ? "Shown to everyone"
            : "Private, swap with matches",
        },
        {
          icon: "person-outline" as const,
          label: "Name",
          value: profile.showRealName ? "Real name" : "Nickname",
        },
        {
          icon: "location-outline" as const,
          label: "City",
          value: profile.showCity ? "Shown" : "Hidden",
        },
        {
          icon: "compass-outline" as const,
          label: "Discovery",
          value: optIn ? "Allowed" : "Off",
        },
        {
          icon: "shield-checkmark-outline" as const,
          label: "Verification",
          value: sentenceCase(profile.verificationStatus),
        },
        {
          icon: "pulse-outline" as const,
          label: "Profile status",
          value: sentenceCase(profile.status),
        },
      ]
    : [];

  return (
    <DatingScreen edges={["top"]} footer={<AppTabBar active="discover" />}>
      <DatingHeader
        title="Dating"
        actions={
          <RoundIconButton
            variant="raised"
            icon="settings-outline"
            label="Dating settings"
            onPress={() => router.push("/(app)/matchmaking/settings" as never)}
          />
        }
      />
      <DatingSectionTabs active="profile" />
      <View style={styles.screenBody}>
        {loading ? (
          <ActivityIndicator style={styles.loader} color={theme.brand} />
        ) : error && (!profile || !references) ? (
          <DatingError message={error} onRetry={() => void load()} />
        ) : profile && references ? (
          <ScrollView
            style={styles.contentScroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            <Card style={styles.hero}>
              <View style={styles.heroTop}>
                {/* What discovery shows, so the privacy choice is visible. */}
                <DatingAvatar
                  photoUrl={profile.photosPublic ? primary?.url : null}
                  avatarKey={profile.avatarKey}
                  name="Your"
                  size={84}
                />
                <View style={styles.heroCopy}>
                  <ThemedText style={TextStyles.title} numberOfLines={2}>
                    {displayName}
                    {age != null ? `, ${age}` : ""}
                  </ThemedText>
                  <ThemedText
                    style={TextStyles.caption}
                    themeColor="textSecondary"
                  >
                    {profile.photosPublic
                      ? "Your photos are public"
                      : "People see your avatar"}
                  </ThemedText>
                </View>
              </View>
              <View style={styles.actionRow}>
                {editable ? (
                  <PillButton
                    label="Edit"
                    onPress={() =>
                      router.push("/(app)/matchmaking/edit-profile" as never)
                    }
                    style={styles.action}
                  />
                ) : null}
                <PillButton
                  label="Settings"
                  tone="outline"
                  onPress={() =>
                    router.push("/(app)/matchmaking/settings" as never)
                  }
                  style={styles.action}
                />
              </View>
            </Card>

            <View style={styles.tabs}>
              <PillTabBar
                tabs={TABS}
                active={tab}
                onChange={(key) => setTab(key as TabKey)}
              />
            </View>

            {error ? (
              <ThemedText type="small" themeColor="error">
                {error}
              </ThemedText>
            ) : null}

            {tab === "details" ? (
              <>
                <ListCard items={detailItems} />
                {relationshipItems.length ? (
                  <DatingGroup title="Marriage & relationship">
                    <ListCard items={relationshipItems} />
                  </DatingGroup>
                ) : null}
              </>
            ) : null}

            {tab === "bio" ? (
              profile.bio ? (
                <DatingGroup title="About me">
                  <Card style={styles.bioCard}>
                    <ThemedText style={TextStyles.body}>
                      {profile.bio}
                    </ThemedText>
                  </Card>
                </DatingGroup>
              ) : (
                <EmptyState
                  title="No bio yet"
                  body="Tell members a little about yourself."
                  icon="reader-outline"
                  action={routeCta(
                    "Add bio",
                    "/(app)/matchmaking/edit-profile?tab=identity",
                  )}
                />
              )
            ) : null}

            {tab === "photos" ? (
              photos.length ? (
                <View style={styles.photoGrid}>
                  {photos.map((photo) => photoCell(photo, photo.id))}
                </View>
              ) : (
                <EmptyState
                  title="No photos yet"
                  body="Photos are optional. They stay private until you show them or swap with a match."
                  icon="images-outline"
                  action={routeCta(
                    "Add photos",
                    "/(app)/matchmaking/edit-profile?tab=photos",
                  )}
                />
              )
            ) : null}

            {tab === "lifestyle" ? (
              lifestyleItems.length ? (
                <ListCard items={lifestyleItems} />
              ) : (
                <EmptyState
                  title="Add your lifestyle"
                  body="Share the habits that help members understand your everyday life."
                  icon="sparkles-outline"
                  action={routeCta(
                    "Edit lifestyle",
                    "/(app)/matchmaking/edit-profile?tab=lifestyle",
                  )}
                />
              )
            ) : null}

            {tab === "status" ? (
              <>
                <ThemedText type="small" themeColor="textSecondary">
                  This is what people in Dating see. Matches can ask to swap
                  photos with you.
                </ThemedText>
                <ListCard items={privacyItems} />
                {routeCta(
                  "Open dating settings",
                  "/(app)/matchmaking/settings",
                )}
              </>
            ) : null}

            {tab === "preferences" ? (
              <EmptyState
                title="Make discovery yours"
                body="Adjust age range, distance, verification, family, religion, and language preferences."
                icon="options-outline"
                action={routeCta(
                  "Edit preferences",
                  "/(app)/matchmaking/preferences",
                )}
              />
            ) : null}
          </ScrollView>
        ) : (
          <EmptyState
            title="No dating profile"
            body="Your dating profile could not be loaded. Create one from Dating setup."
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
  contentScroll: { flex: 1 },
  content: {
    padding: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
  },
  hero: { padding: Spacing.three, gap: Spacing.three },
  heroTop: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  heroCopy: { flex: 1, minWidth: 0, gap: 2 },
  actionRow: { flexDirection: "row", gap: 10 },
  action: { flex: 1 },
  // The chips scroll to the screen's edges, past the content's own padding.
  tabs: { marginHorizontal: -Spacing.three },
  routeCta: { alignSelf: "center", paddingHorizontal: Spacing.four },
  bioCard: { padding: Spacing.three },
  photoCell: {
    width: 104,
    aspectRatio: 0.78,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
  },
  photoImage: { width: "100%", height: "100%" },
  photoPending: { alignItems: "center", justifyContent: "center" },
  primaryBadge: {
    position: "absolute",
    top: 5,
    left: 5,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  primaryBadgeText: {
    color: StaticColors.white,
    fontSize: 10,
    fontWeight: "700",
  },
  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
});
