/**
 * A dating profile as another member sees it, in the concept's card style:
 * a summary card (name, age, place, intention), a strip of photo tiles that
 * open the full-screen viewer, the bio as a prompt card, interests as chips,
 * then grouped rows of facts with icon tiles. Only what the member filled in
 * and chose to show is rendered.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Card } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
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
import type {
  MatchmakingReferenceData,
  PublicMatchmakingProfile,
} from "../types/matchmaking-types";
import { nameWithAge, placeOf } from "../utils/person-meta";
import { DatingAvatar } from "./dating-avatar";
import { PresenceBadge } from "./presence-badge";
import { ProfileMediaViewer, visibleMedia } from "./profile-media-viewer";
import { VideoThumbnail } from "./video-thumbnail";

type IconName = keyof typeof Ionicons.glyphMap;

const TILE_GAP = Spacing.two + 2;

const visibleOption = (
  value: string | null,
  options: Parameters<typeof optionLabel>[1],
) =>
  value && value !== "PREFER_NOT_TO_SAY" ? optionLabel(value, options, "") : "";

/** Name, age, verified mark, place and what they are looking for. */
export function ProfileSummaryCard({ profile }: { profile: PublicMatchmakingProfile }) {
  const theme = useTheme();
  const place = placeOf(profile);
  const intention = visibleOption(profile.relationshipIntention, INTENTIONS);
  return (
    <Card style={styles.summary}>
      <View style={styles.nameRow}>
        <ThemedText style={[TextStyles.title, styles.shrink]} numberOfLines={2}>
          {nameWithAge(profile)}
        </ThemedText>
        {profile.verificationStatus === "VERIFIED" ? (
          <Ionicons
            name="checkmark-circle"
            size={20}
            color={theme.textBrand}
            accessibilityLabel="Verified"
          />
        ) : null}
      </View>
      {place ? (
        <View style={styles.inline}>
          <Ionicons name="location-outline" size={15} color={theme.textSecondary} />
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary" numberOfLines={1}>
            {place}
          </ThemedText>
        </View>
      ) : null}
      {intention || profile.online || profile.lastActiveAt ? (
        <View style={styles.summaryTags}>
          {intention ? (
            <View style={[styles.tag, styles.inline, { backgroundColor: theme.brandSubtle }]}>
              <Ionicons name="heart-outline" size={14} color={theme.textOnBrandSubtle} />
              <ThemedText style={TextStyles.labelSmall} themeColor="textOnBrandSubtle">
                {intention}
              </ThemedText>
            </View>
          ) : null}
          <PresenceBadge online={profile.online} lastActiveAt={profile.lastActiveAt} />
        </View>
      ) : null}
    </Card>
  );
}

/**
 * The photos and videos this viewer may see as a row of tiles. While photos
 * are private the avatar stands in, next to a tile that says so.
 */
export function ProfilePhotoStrip({
  profile,
  reload,
}: {
  profile: PublicMatchmakingProfile;
  /** See ProfileMediaViewer. */
  reload?: () => Promise<PublicMatchmakingProfile>;
}) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  // Three tiles fit the strip's own width, which depends on the host screen's
  // padding (profile, match detail, preview sheet); measure it.
  const [stripWidth, setStripWidth] = React.useState<number | null>(null);
  const [openIndex, setOpenIndex] = React.useState<number | null>(null);
  const media = visibleMedia(profile);
  const tileCount = Math.max(media.length, 1) + (profile.hasHiddenPhotos ? 1 : 0);
  const available = stripWidth ?? Math.min(windowWidth, 560) - Spacing.three * 2;
  const tileWidth = Math.floor((available - TILE_GAP * 2) / 3);
  const tile = { width: tileWidth, height: Math.round(tileWidth * 1.27) };
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEnabled={tileCount > 3}
        contentContainerStyle={styles.strip}
        onLayout={(e) => setStripWidth(Math.round(e.nativeEvent.layout.width))}
      >
        {media.length === 0 ? (
          <View style={[styles.tile, tile, styles.center, { backgroundColor: theme.brandSubtle }]}>
            <DatingAvatar avatarKey={profile.avatarKey} name={profile.displayName} size={72} />
          </View>
        ) : (
          media.map((item, index) => {
            const kind = item.kind === "VIDEO" ? "video" : "photo";
            const label = `${profile.displayName} ${kind} ${index + 1} of ${media.length}`;
            return (
              <Pressable
                key={item.url}
                onPress={() => setOpenIndex(index)}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Open ${label}`}
                style={({ pressed }) => [
                  styles.tile,
                  tile,
                  { backgroundColor: theme.selected },
                  pressed && styles.pressed,
                ]}
              >
                {item.kind === "VIDEO" ? (
                  <VideoThumbnail uri={item.url} playSize={32} />
                ) : (
                  <Image
                    source={{ uri: item.url }}
                    style={styles.fill}
                    contentFit="cover"
                    transition={150}
                    cachePolicy="memory-disk"
                    recyclingKey={item.url}
                  />
                )}
              </Pressable>
            );
          })
        )}
        {profile.hasHiddenPhotos ? (
          <View
            style={[styles.tile, tile, styles.center, styles.hiddenTile, { borderColor: theme.borderStrong }]}
          >
            <Ionicons name="lock-closed-outline" size={22} color={theme.textSecondary} />
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              Private
            </ThemedText>
          </View>
        ) : null}
      </ScrollView>
      <ProfileMediaViewer
        profile={profile}
        index={openIndex}
        reload={reload}
        onClose={() => setOpenIndex(null)}
      />
    </>
  );
}

/** Says that photos exist and how they can be seen. */
export function HiddenPhotosNote() {
  const theme = useTheme();
  return (
    <View style={[styles.privacyNote, { backgroundColor: theme.brandSubtle }]}>
      <Ionicons name="lock-closed-outline" size={18} color={theme.textOnBrandSubtle} />
      <ThemedText style={[TextStyles.caption, styles.shrink]} themeColor="textOnBrandSubtle">
        Photos are private. Once you match, you can ask to see each other’s.
      </ThemedText>
    </View>
  );
}

type DetailRow = { label: string; icon: IconName; value: string | null };

/** An uppercase group label aligned with the cards' edge. */
function Overline({ children }: { children: string }) {
  return (
    <ThemedText
      style={[TextStyles.overline, styles.upper, styles.overline]}
      themeColor="textSecondary"
      accessibilityRole="header"
    >
      {children}
    </ThemedText>
  );
}

function DetailGroup({ title, rows }: { title: string; rows: (DetailRow & { value: string })[] }) {
  const theme = useTheme();
  return (
    <View>
      <Overline>{title}</Overline>
      <Card>
        {rows.map((row, index) => (
          <View key={row.label} style={styles.detailRow}>
            <View style={[styles.iconTile, { backgroundColor: theme.brandSubtle }]}>
              <Ionicons name={row.icon} size={18} color={theme.textBrand} />
            </View>
            <View
              style={[
                styles.detailBody,
                index < rows.length - 1 && [styles.divider, { borderBottomColor: theme.borderSubtle }],
              ]}
            >
              <ThemedText style={[TextStyles.body, styles.detailLabel]}>{row.label}</ThemedText>
              <ThemedText style={[TextStyles.secondary, styles.detailValue]} themeColor="textSecondary">
                {row.value}
              </ThemedText>
            </View>
          </View>
        ))}
      </Card>
    </View>
  );
}

export function ProfileDetails({
  profile,
  references,
  showHero = true,
  showPhotoNote = true,
  reload,
}: {
  profile: PublicMatchmakingProfile;
  references?: MatchmakingReferenceData | null;
  /** The summary card and photo strip; off where the screen shows them itself. */
  showHero?: boolean;
  /** Off where the photo reveal itself is offered. */
  showPhotoNote?: boolean;
  /** See ProfileMediaViewer. */
  reload?: () => Promise<PublicMatchmakingProfile>;
}) {
  const theme = useTheme();
  const referenceLabel = (
    id: string | null,
    options: { id: string; label: string }[] | undefined,
  ) => options?.find((option) => option.id === id)?.label ?? null;
  const yesNo = (value: boolean | null) =>
    value === null ? null : value ? "Yes" : "No";
  const groupDefinitions: { title: string; rows: DetailRow[] }[] = [
    {
      title: "The basics",
      rows: [
        {
          label: "Looking for",
          icon: "heart-outline",
          value: visibleOption(profile.relationshipIntention, INTENTIONS),
        },
        {
          label: "Gender",
          icon: "person-outline",
          value: referenceLabel(profile.genderKey, references?.genders),
        },
        {
          label: "Nationality",
          icon: "flag-outline",
          value: referenceLabel(profile.nationalityCountryId, references?.countries),
        },
        {
          label: "Languages",
          icon: "globe-outline",
          value: profile.languages?.length ? profile.languages.join(", ") : null,
        },
        {
          label: "Faith",
          icon: "star-outline",
          value: referenceLabel(profile.religionId, references?.religions),
        },
        {
          label: "Faith importance",
          icon: "sparkles-outline",
          value: visibleOption(profile.religionImportance, RELIGION_IMPORTANCE),
        },
        {
          label: "Education",
          icon: "school-outline",
          value: visibleOption(profile.educationLevel, EDUCATION),
        },
        { label: "Occupation", icon: "briefcase-outline", value: profile.occupation },
      ],
    },
    {
      title: "Relationship & future",
      rows: [
        {
          label: "Marital status",
          icon: "ribbon-outline",
          value: visibleOption(profile.maritalStatus, MARITAL_STATUSES),
        },
        {
          label: "Marriage timeline",
          icon: "calendar-outline",
          value: visibleOption(profile.marriageTimeline, MARRIAGE_TIMELINES),
        },
        {
          label: "Long distance",
          icon: "airplane-outline",
          value: yesNo(profile.longDistanceRelationship),
        },
        {
          label: "Willing to relocate",
          icon: "home-outline",
          value: yesNo(profile.willingToRelocate),
        },
      ],
    },
    {
      title: "Family",
      rows: [
        { label: "Has children", icon: "people-outline", value: yesNo(profile.hasChildren) },
        {
          label: "Wants children",
          icon: "happy-outline",
          value: visibleOption(profile.wantsChildren, WANTS_CHILDREN),
        },
      ],
    },
    {
      title: "Everyday life",
      rows: [
        { label: "Smoking", icon: "flame-outline", value: visibleOption(profile.smoking, HABITS) },
        { label: "Drinking", icon: "wine-outline", value: visibleOption(profile.drinking, HABITS) },
        {
          label: "Activity",
          icon: "bicycle-outline",
          value: visibleOption(profile.activityLevel, ACTIVITY_LEVELS),
        },
        {
          label: "Height",
          icon: "resize-outline",
          value: profile.heightCm ? `${profile.heightCm} cm` : null,
        },
      ],
    },
  ];
  const groups = groupDefinitions
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row): row is DetailRow & { value: string } => Boolean(row.value)),
    }))
    .filter((group) => group.rows.length > 0);

  return (
    <View style={styles.details}>
      {showHero ? (
        <>
          <ProfileSummaryCard profile={profile} />
          <ProfilePhotoStrip profile={profile} reload={reload} />
        </>
      ) : null}
      {showPhotoNote && profile.hasHiddenPhotos ? <HiddenPhotosNote /> : null}
      {profile.bio ? (
        <Card style={styles.prompt}>
          <ThemedText style={[TextStyles.overline, styles.upper]} themeColor="textSecondary">
            {`About ${profile.displayName}`}
          </ThemedText>
          <ThemedText style={TextStyles.postBody}>{profile.bio}</ThemedText>
        </Card>
      ) : null}
      {profile.interests?.length ? (
        <View>
          <Overline>Interests</Overline>
          <Card style={[styles.prompt, styles.tags]}>
            {profile.interests.map((interest) => (
              <View key={interest} style={[styles.tag, { backgroundColor: theme.brandSubtle }]}>
                <ThemedText style={TextStyles.labelSmall} themeColor="textOnBrandSubtle">
                  {interest}
                </ThemedText>
              </View>
            ))}
          </Card>
        </View>
      ) : null}
      {groups.map((group) => (
        <DetailGroup key={group.title} title={group.title} rows={group.rows} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  details: { gap: Spacing.three },
  shrink: { flexShrink: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.8 },
  fill: { width: "100%", height: "100%" },
  upper: { textTransform: "uppercase" },
  summary: { padding: Spacing.three, gap: Spacing.one + 2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: Spacing.one + 2 },
  inline: { flexDirection: "row", alignItems: "center", gap: 4 },
  summaryTags: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  strip: { gap: TILE_GAP },
  tile: { borderRadius: BorderRadius.lg, overflow: "hidden" },
  hiddenTile: { borderWidth: 1.5, borderStyle: "dashed", gap: 4 },
  privacyNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: BorderRadius.lg,
    padding: 14,
  },
  prompt: { padding: Spacing.three, gap: Spacing.two },
  tags: { flexDirection: "row", flexWrap: "wrap" },
  tag: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  overline: { paddingTop: Spacing.two, paddingBottom: Spacing.two },
  detailRow: { flexDirection: "row", alignItems: "center", gap: Spacing.three, paddingLeft: Spacing.three },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md - 2,
    alignItems: "center",
    justifyContent: "center",
  },
  detailBody: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    minHeight: 60,
    paddingVertical: Spacing.two,
    paddingRight: Spacing.three,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth },
  detailLabel: { flexShrink: 0 },
  detailValue: { flex: 1, textAlign: "right" },
});
