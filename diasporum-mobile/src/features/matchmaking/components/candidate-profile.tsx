import React from "react";
import { AccentColors, StaticColors, blackAlpha, whiteAlpha } from '@/constants/theme';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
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
import { placeOf } from "../utils/person-meta";
import { DatingAvatar } from "./dating-avatar";
import { ProfileMediaViewer, visibleMedia } from "./profile-media-viewer";
import { VideoThumbnail } from "./video-thumbnail";

const visibleOption = (
  value: string | null,
  options: Parameters<typeof optionLabel>[1],
) =>
  value && value !== "PREFER_NOT_TO_SAY" ? optionLabel(value, options, "") : "";

/** Name, age and verified mark, shared by both heroes. */
function HeroName({
  profile,
  color,
  badgeColor,
}: {
  profile: PublicMatchmakingProfile;
  color?: string;
  badgeColor: string;
}) {
  return (
    <View style={styles.nameRow}>
      <ThemedText style={[styles.heroName, color ? { color } : null]} numberOfLines={1}>
        {profile.displayName}
        {profile.age ? `, ${profile.age}` : ""}
      </ThemedText>
      {profile.verificationStatus === "VERIFIED" ? (
        <Ionicons
          name="checkmark-circle"
          size={24}
          color={badgeColor}
          accessibilityLabel="Verified"
        />
      ) : null}
    </View>
  );
}

/** The member's avatar and nickname while this viewer may not see photos. */
function AvatarHero({
  profile,
  immersive,
}: {
  profile: PublicMatchmakingProfile;
  immersive: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const place = placeOf(profile);
  return (
    <View
      style={[
        styles.avatarHero,
        { backgroundColor: theme.brandSubtle },
        immersive
          ? [styles.heroImmersive, { paddingTop: insets.top + 56 }]
          : { borderRadius: BorderRadius.xl },
      ]}
    >
      <DatingAvatar
        avatarKey={profile.avatarKey}
        name={profile.displayName}
        size={148}
        online={profile.online}
      />
      <HeroName profile={profile} badgeColor={theme.brand} />
      {place ? (
        <View style={styles.heroLocation}>
          <Ionicons name="location-outline" size={15} color={theme.textSecondary} />
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary" numberOfLines={1}>
            {place}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

/** The photos and videos this viewer may see, as the server resolved them. */
export function ProfileHero({
  profile,
  immersive = false,
  reload,
}: {
  profile: PublicMatchmakingProfile;
  immersive?: boolean;
  /** See ProfileMediaViewer. */
  reload?: () => Promise<PublicMatchmakingProfile>;
}) {
  const theme = useTheme();
  const window = useWindowDimensions();
  const [containedWidth, setContainedWidth] = React.useState(0);
  const [activePhoto, setActivePhoto] = React.useState(0);
  const [openIndex, setOpenIndex] = React.useState<number | null>(null);
  const media = visibleMedia(profile);
  if (media.length === 0)
    return <AvatarHero profile={profile} immersive={immersive} />;

  const intention = visibleOption(profile.relationshipIntention, INTENTIONS);
  const place = placeOf(profile);
  const heroHeight = Math.min(650, Math.max(470, window.width * 1.2));
  const pageWidth = immersive ? window.width : containedWidth;
  return (
    <View
      onLayout={(event) => setContainedWidth(event.nativeEvent.layout.width)}
      style={[
        styles.heroCard,
        immersive
          ? [styles.heroImmersive, { height: heroHeight }]
          : styles.heroContained,
      ]}
    >
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={media.length > 1}
        onMomentumScrollEnd={(event) =>
          setActivePhoto(
            Math.round(
              event.nativeEvent.contentOffset.x / Math.max(1, pageWidth),
            ),
          )
        }
        style={styles.heroImage}
      >
        {media.map((item, index) => {
          const kind = item.kind === "VIDEO" ? "video" : "photo";
          const label = `${profile.displayName} ${kind} ${index + 1} of ${media.length}`;
          return (
            <Pressable
              key={item.url}
              onPress={() => setOpenIndex(index)}
              accessibilityRole="button"
              accessibilityLabel={`Open ${label}`}
              style={{ width: pageWidth || window.width, height: "100%" }}
            >
              {item.kind === "VIDEO" ? (
                <VideoThumbnail uri={item.url} label={label} playSize={64} />
              ) : (
                <Image
                  source={{ uri: item.url }}
                  style={styles.heroImage}
                  contentFit="cover"
                  transition={180}
                  cachePolicy="memory-disk"
                  accessibilityLabel={label}
                />
              )}
            </Pressable>
          );
        })}
      </ScrollView>
      {media.length > 1 ? (
        <View style={styles.photoDots} pointerEvents="none">
          {media.map((item, index) => (
            <View
              key={item.url}
              style={[
                styles.photoDot,
                index === activePhoto && styles.photoDotActive,
              ]}
            />
          ))}
        </View>
      ) : null}
      <LinearGradient
        colors={[StaticColors.transparent, blackAlpha(0.3), blackAlpha(0.9)]}
        locations={[0.35, 0.62, 1]}
        style={styles.heroScrim}
        pointerEvents="none"
      />
      <View style={styles.heroInfo} pointerEvents="none">
        {intention ? (
          <View style={styles.heroIntention}>
            <Ionicons name="heart-outline" size={14} color={StaticColors.white} />
            <ThemedText style={styles.heroIntentionText}>
              {intention}
            </ThemedText>
          </View>
        ) : null}
        <HeroName
          profile={profile}
          color={StaticColors.white}
          badgeColor={theme.categoryServices}
        />
        {place ? (
          <View style={styles.heroLocation}>
            <Ionicons
              name="location-sharp"
              size={15}
              color={whiteAlpha(0.88)}
            />
            <ThemedText style={styles.heroMeta} numberOfLines={1}>
              {place}
            </ThemedText>
          </View>
        ) : null}
      </View>
      <ProfileMediaViewer
        profile={profile}
        index={openIndex}
        reload={reload}
        onClose={() => setOpenIndex(null)}
      />
    </View>
  );
}

/** Says that photos exist and how they can be seen. */
export function HiddenPhotosNote() {
  const theme = useTheme();
  return (
    <View style={[styles.privacyNote, { backgroundColor: theme.surface }]}>
      <Ionicons name="lock-closed-outline" size={18} color={theme.brand} />
      <ThemedText
        style={[TextStyles.caption, styles.privacyText]}
        themeColor="textSecondary"
      >
        Photos are private. Once you match, you can ask to see each other’s.
      </ThemedText>
    </View>
  );
}

function DetailSection({
  title,
  icon,
  children,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.detailSection,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}
    >
      <View style={styles.detailSectionHeader}>
        <View
          style={[
            styles.detailSectionIcon,
            { backgroundColor: theme.primarySurface },
          ]}
        >
          <Ionicons name={icon} size={18} color={theme.primary} />
        </View>
        <ThemedText style={styles.detailSectionTitle}>{title}</ThemedText>
      </View>
      {children}
    </View>
  );
}

type DetailRow = { label: string; value: string | null };

export function ProfileDetails({
  profile,
  references,
  showHero = true,
  showPhotoNote = true,
  reload,
}: {
  profile: PublicMatchmakingProfile;
  references?: MatchmakingReferenceData | null;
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
  const intention = visibleOption(profile.relationshipIntention, INTENTIONS);
  const quickFacts = [
    { icon: "heart-outline" as const, value: intention },
    { icon: "briefcase-outline" as const, value: profile.occupation },
    {
      icon: "school-outline" as const,
      value: visibleOption(profile.educationLevel, EDUCATION),
    },
    {
      icon: "resize-outline" as const,
      value: profile.heightCm ? `${profile.heightCm} cm` : null,
    },
  ].filter((fact) => Boolean(fact.value));
  const groupDefinitions: {
    title: string;
    icon: keyof typeof Ionicons.glyphMap;
    rows: DetailRow[];
  }[] = [
    {
      title: "The basics",
      icon: "person-outline",
      rows: [
        {
          label: "Gender",
          value: referenceLabel(profile.genderKey, references?.genders),
        },
        {
          label: "Nationality",
          value: referenceLabel(
            profile.nationalityCountryId,
            references?.countries,
          ),
        },
        {
          label: "Religion",
          value: referenceLabel(profile.religionId, references?.religions),
        },
        {
          label: "Religion importance",
          value: visibleOption(profile.religionImportance, RELIGION_IMPORTANCE),
        },
        {
          label: "Education",
          value: visibleOption(profile.educationLevel, EDUCATION),
        },
        { label: "Occupation", value: profile.occupation },
      ],
    },
    {
      title: "Relationship & future",
      icon: "heart-outline",
      rows: [
        { label: "Relationship intention", value: intention },
        {
          label: "Marital status",
          value: visibleOption(profile.maritalStatus, MARITAL_STATUSES),
        },
        {
          label: "Marriage timeline",
          value: visibleOption(profile.marriageTimeline, MARRIAGE_TIMELINES),
        },
        {
          label: "Long-distance relationship",
          value: yesNo(profile.longDistanceRelationship),
        },
        {
          label: "Willing to relocate",
          value: yesNo(profile.willingToRelocate),
        },
      ],
    },
    {
      title: "Family",
      icon: "people-outline",
      rows: [
        { label: "Has children", value: yesNo(profile.hasChildren) },
        {
          label: "Wants children",
          value: visibleOption(profile.wantsChildren, WANTS_CHILDREN),
        },
      ],
    },
    {
      title: "Everyday life",
      icon: "sunny-outline",
      rows: [
        { label: "Smoking", value: visibleOption(profile.smoking, HABITS) },
        { label: "Drinking", value: visibleOption(profile.drinking, HABITS) },
        {
          label: "Activity level",
          value: visibleOption(profile.activityLevel, ACTIVITY_LEVELS),
        },
        {
          label: "Height",
          value: profile.heightCm ? `${profile.heightCm} cm` : null,
        },
      ],
    },
  ];
  const groups = groupDefinitions
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row): row is DetailRow & { value: string } =>
        Boolean(row.value),
      ),
    }))
    .filter((group) => group.rows.length > 0);

  return (
    <View style={styles.details}>
      {showHero ? (
        <View style={styles.hero}>
          <ProfileHero profile={profile} reload={reload} />
        </View>
      ) : null}
      {showPhotoNote && profile.hasHiddenPhotos ? <HiddenPhotosNote /> : null}
      {quickFacts.length ? (
        <DetailSection title="At a glance" icon="sparkles-outline">
          <View style={styles.tags}>
            {quickFacts.map((fact) => (
              <View
                key={`${fact.icon}-${fact.value}`}
                style={[styles.factTag, { backgroundColor: theme.background }]}
              >
                <Ionicons name={fact.icon} size={15} color={theme.primary} />
                <ThemedText type="small" style={styles.factText}>
                  {fact.value}
                </ThemedText>
              </View>
            ))}
          </View>
        </DetailSection>
      ) : null}
      {profile.bio ? (
        <DetailSection
          title={`About ${profile.displayName}`}
          icon="chatbubble-ellipses-outline"
        >
          <ThemedText style={styles.bio}>{profile.bio}</ThemedText>
        </DetailSection>
      ) : null}
      {profile.interests?.length || profile.languages?.length ? (
        <DetailSection title="Things we can connect over" icon="planet-outline">
          {profile.interests?.length ? (
            <View style={styles.tags}>
              {profile.interests.map((interest) => (
                <View
                  key={interest}
                  style={[
                    styles.tag,
                    { backgroundColor: theme.primarySurface },
                  ]}
                >
                  <ThemedText type="small" style={{ color: theme.primary }}>
                    {interest}
                  </ThemedText>
                </View>
              ))}
            </View>
          ) : null}
          {profile.languages?.length ? (
            <View style={styles.languageRow}>
              <Ionicons
                name="language-outline"
                size={18}
                color={theme.textSecondary}
              />
              <ThemedText
                themeColor="textSecondary"
                style={styles.languageText}
              >
                Speaks {profile.languages.join(", ")}
              </ThemedText>
            </View>
          ) : null}
        </DetailSection>
      ) : null}
      {groups.map((group) => (
        <DetailSection key={group.title} title={group.title} icon={group.icon}>
          <View>
            {group.rows.map((row, index) => (
              <View
                key={row.label}
                style={[
                  styles.detailRow,
                  { borderBottomColor: theme.border },
                  index === group.rows.length - 1 && styles.detailRowLast,
                ]}
              >
                <ThemedText
                  themeColor="textSecondary"
                  style={styles.detailLabel}
                >
                  {row.label}
                </ThemedText>
                <ThemedText style={styles.detailValue}>{row.value}</ThemedText>
              </View>
            ))}
          </View>
        </DetailSection>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  nameRow: { flexDirection: "row", alignItems: "center", gap: Spacing.one },
  details: { gap: Spacing.three },
  hero: { gap: Spacing.two },
  heroCard: {
    width: "100%",
    overflow: "hidden",
    backgroundColor: AccentColors.mediaBlackWarm,
  },
  heroContained: {
    aspectRatio: 4 / 5,
    maxHeight: 520,
    borderRadius: BorderRadius.xl,
  },
  heroImmersive: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  heroImage: { width: "100%", height: "100%" },
  heroScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "52%",
  },
  heroInfo: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  heroIntention: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: whiteAlpha(0.18),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: whiteAlpha(0.3),
  },
  heroIntentionText: { color: StaticColors.white, fontSize: 12, fontWeight: "700" },
  heroName: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "800",
    flexShrink: 1,
  },
  heroLocation: { flexDirection: "row", alignItems: "center", gap: 4 },
  heroMeta: { color: whiteAlpha(0.9), fontSize: 14, fontWeight: "500" },
  avatarHero: {
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
  },
  photoDots: {
    position: "absolute",
    top: Spacing.three,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  photoDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: whiteAlpha(0.45),
  },
  photoDotActive: { backgroundColor: StaticColors.white, width: 18 },
  privacyNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: BorderRadius.lg,
    padding: 14,
  },
  privacyText: { flexShrink: 1 },
  detailSection: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  detailSectionHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  detailSectionIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  detailSectionTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "800",
    flex: 1,
  },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  factTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  factText: { fontWeight: "600" },
  bio: { fontSize: 15, lineHeight: 24 },
  tag: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  languageRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  languageText: { flex: 1, lineHeight: 20 },
  detailRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.three,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  detailRowLast: { borderBottomWidth: 0, paddingBottom: 0 },
  detailLabel: { flex: 1, fontSize: 14, lineHeight: 20 },
  detailValue: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
    textAlign: "right",
  },
});
