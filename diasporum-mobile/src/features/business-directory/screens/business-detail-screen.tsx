/**
 * BusinessDetailScreen — four-tab business profile: edge-to-edge cover
 * gallery with floating back / more controls, overlapping identity panel
 * (logo, sponsored badge, name + verification, rating, opening status), one
 * row of action tiles (Call / Message / Directions / Save / Share), then
 * Overview / Locations / Reviews / Photos. Overview carries the description,
 * address, hours and every contact row.
 *
 * Missing model capabilities: category "services" pills (no field exists), a
 * booking flow (no Book tile) and per-branch distances (listing-level
 * aggregate only).
 */
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { createURL } from "expo-linking";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { BusinessBranchCard } from "../components/business-branch-card";
import { BusinessDetailCover } from "../components/business-detail-cover";
import { BusinessPhotoGrid } from "../components/business-photo-grid";
import { BusinessImage } from "../components/business-image";
import { HoursRow, OpenStatusLine, WeeklyHours } from "../components/business-hours";
import { BusinessRatingSummary } from "../components/business-rating-summary";
import { BusinessReviews } from "../components/business-reviews";
import {
  DirectoryHeader,
  EmptyState,
  ErrorView,
  Notice,
  SectionTitle,
  SkeletonCards,
  cardShadow,
  type Feedback,
} from "../components/directory-ui";
import { ReportSheet } from "../components/report-form";
import { createDirectoryApi } from "../services/directory-api";
import type { BusinessBranch, BusinessDetail } from "../types/directory-types";
import { directoryErrorMessage } from "../utils/directory-errors";
import {
  formatAddress,
  formatDistance,
  mapsUrl,
  plural,
  telUrl,
} from "../utils/directory-format";
import { StaticColors } from '@/constants/theme';

type Tab = "overview" | "branches" | "reviews" | "photos";
type IconName = React.ComponentProps<typeof Ionicons>["name"];

const GUTTER = Spacing.two;

export default function BusinessDetailScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { businessId } = useLocalSearchParams<{ businessId: string }>();
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const [detail, setDetail] = useState<BusinessDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [reporting, setReporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("overview");
  const [statusExpanded, setStatusExpanded] = useState(false);
  const [hoursExpanded, setHoursExpanded] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [composerSignal, setComposerSignal] = useState(0);
  const [reviewsKey, setReviewsKey] = useState(0);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const sequenceRef = useRef(0);
  const hasDetailRef = useRef(false);

  const load = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (!businessId) return;
      const sequence = ++sequenceRef.current;
      if (mode === "refresh") setRefreshing(true);
      try {
        const result = await api.detail(businessId);
        if (sequence !== sequenceRef.current) return;
        setDetail(result);
        hasDetailRef.current = true;
        setLoadError(null);
      } catch (cause) {
        if (sequence !== sequenceRef.current) return;
        const message = directoryErrorMessage(cause, "This business couldn't be loaded.");
        if (hasDetailRef.current) setFeedback({ tone: "error", message });
        else setLoadError(message);
      } finally {
        if (sequence === sequenceRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [api, businessId],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** One action at a time; failures become friendly feedback. */
  const run = async (key: string, operation: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    setFeedback(null);
    try {
      await operation();
    } catch (cause) {
      setFeedback({ tone: "error", message: directoryErrorMessage(cause, "That didn't work. Please try again.") });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const open = (url: string, what: string) => {
    Linking.openURL(url).catch(() =>
      setFeedback({ tone: "error", message: `Couldn't open ${what} on this device.` }),
    );
  };

  if (loading && !detail) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={["top"]}>
          <DirectoryHeader title="Business" />
          <View style={styles.padded}>
            <SkeletonCards count={3} label="Loading business" />
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  if (!detail) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={["top"]}>
          <DirectoryHeader title="Business" />
          <ErrorView
            icon="storefront-outline"
            title="Business unavailable"
            message={loadError ?? "This profile could not be found. It may have been unpublished."}
            onRetry={() => {
              setLoading(true);
              void load();
            }}
          />
        </SafeAreaView>
      </ThemedView>
    );
  }

  const { business, media } = detail;
  const locations = [...detail.locations]
    .filter((branch) => branch.active || business.canManage)
    .sort((a, b) => Number(b.primary) - Number(a.primary));
  const branch: BusinessBranch | null =
    locations.find((item) => item.id === selectedBranchId) ?? locations[0] ?? null;
  const published = business.status === "PUBLISHED";
  const verified = business.verificationStatus === "VERIFIED";
  const distance = formatDistance(business.distanceMeters);
  const branchPhone = branch?.phone ?? business.phone;
  const branchMaps = branch ? mapsUrl(branch.address) : null;
  const branchAddress = branch ? formatAddress(branch.address) : null;
  const website = business.websiteUrl && /^https?:\/\//i.test(business.websiteUrl)
    ? business.websiteUrl
    : null;
  const websiteLabel = website
    ? website.replace(/^https?:\/\//i, "").replace(/\/$/, "")
    : null;
  const reviewCount = business.reviewCount;
  const hasReviews = reviewCount > 0;

  const toggleSave = () =>
    void run("save", async () => {
      const next = !business.saved;
      if (next) await api.save(businessId);
      else await api.unsave(businessId);
      setDetail((previous) =>
        previous ? { ...previous, business: { ...previous.business, saved: next } } : previous,
      );
      setFeedback({
        tone: "success",
        message: next ? "Saved. Find it any time under Saved businesses." : "Removed from your saved businesses.",
      });
    });

  const shareBusiness = () => {
    Share.share({
      message: `${business.name}\n${createURL(`/businesses/${businessId}`)}`,
    }).catch(() => setFeedback({ tone: "error", message: "Couldn't share this business." }));
  };

  const contact = () =>
    void run("contact", async () => {
      const result = await api.contact(businessId);
      router.push(`/(app)/messages/${result.conversationId}` as never);
    });

  const directions = () => {
    if (branchMaps) open(branchMaps, "maps");
    else if (branchAddress) setFeedback({ tone: "info", message: "This branch has no map location yet." });
    else setFeedback({ tone: "info", message: "This business hasn't added an address yet." });
  };

  const writeReview = () => {
    setTab("reviews");
    setComposerSignal((value) => value + 1);
  };

  const afterReviewChange = () => {
    setReviewsKey((value) => value + 1);
    void load("refresh");
  };

  const TABS: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "branches", label: "Locations" },
    { key: "reviews", label: hasReviews ? `Reviews (${reviewCount})` : "Reviews" },
    { key: "photos", label: "Photos" },
  ];

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.root} edges={["bottom"]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          stickyHeaderIndices={[3]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load("refresh")}
              tintColor={theme.primary}
              colors={[theme.primary]}
            />
          }
        >
          <BusinessDetailCover
            businessId={businessId}
            name={business.name}
            coverMediaId={business.coverMediaId}
            media={media}
            onMore={() => setMenuOpen(true)}
          />

          {/* White panel overlapping the cover bottom. */}
          <View style={[styles.panel, { backgroundColor: theme.background }]}>
            <View style={styles.identity}>
              <View
                style={[
                  styles.logo,
                  { borderColor: theme.border, backgroundColor: theme.backgroundElement },
                  cardShadow,
                ]}
              >
                <BusinessImage
                  businessId={businessId}
                  mediaId={business.logoMediaId}
                  label={`${business.name} logo`}
                  iconSize={26}
                  style={styles.logoImage}
                />
              </View>
              <View style={styles.identityCopy}>
                {business.sponsored ? (
                  <View style={[styles.sponsored, { backgroundColor: theme.warningSurface }]}>
                    <Ionicons name="ribbon" size={11} color={theme.warning} />
                    <ThemedText style={[styles.sponsoredText, { color: theme.warning }]}>
                      Sponsored
                    </ThemedText>
                  </View>
                ) : null}
                <View style={styles.nameRow}>
                  <ThemedText style={styles.name} accessibilityRole="header">
                    {business.name}
                  </ThemedText>
                  {verified ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={theme.info}
                      accessibilityLabel="Verified business"
                    />
                  ) : null}
                </View>
              </View>
            </View>

            <ThemedText style={styles.categories} themeColor="textSecondary">
              {business.category?.name ?? "Uncategorised"}
              {business.businessAccountName ? ` · ${business.businessAccountName}` : ""}
            </ThemedText>

            {hasReviews || distance ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="See ratings and reviews"
                onPress={() => setTab("reviews")}
                style={({ pressed }) => [styles.metaRow, pressed && styles.pressed]}
              >
                {hasReviews ? (
                  <>
                    <Ionicons name="star" size={14} color={theme.warning} />
                    <ThemedText style={styles.metaText}>
                      {Number(business.averageRating ?? 0).toFixed(1)} ({plural(reviewCount, "review")})
                    </ThemedText>
                  </>
                ) : null}
                {hasReviews && distance ? (
                  <ThemedText style={styles.metaSep} themeColor="textMuted">·</ThemedText>
                ) : null}
                {distance ? (
                  <>
                    <Ionicons name="location-outline" size={14} color={theme.textSecondary} />
                    <ThemedText style={styles.metaText} themeColor="textSecondary">
                      {distance}
                    </ThemedText>
                  </>
                ) : null}
              </Pressable>
            ) : null}

            {branch ? (
              <>
                <OpenStatusLine
                  branch={branch}
                  expanded={statusExpanded}
                  onToggle={() => setStatusExpanded((value) => !value)}
                />
                {statusExpanded ? <WeeklyHours branch={branch} /> : null}
              </>
            ) : null}
          </View>

          <View style={styles.actionsRow}>
            {branchPhone ? (
              <ActionTile icon="call-outline" label="Call" onPress={() => open(telUrl(branchPhone), "the phone app")} />
            ) : null}
            <ActionTile icon="chatbubble-ellipses-outline" label="Message" busy={busy === "contact"} onPress={contact} />
            {branch ? (
              <ActionTile icon="navigate-outline" label="Directions" onPress={directions} />
            ) : null}
            <ActionTile
              icon={business.saved ? "bookmark" : "bookmark-outline"}
              label={business.saved ? "Saved" : "Save"}
              accessibilityLabel={business.saved ? `Unsave ${business.name}` : `Save ${business.name}`}
              active={business.saved}
              busy={busy === "save"}
              onPress={toggleSave}
            />
            <ActionTile icon="share-social-outline" label="Share" onPress={shareBusiness} />
          </View>

          {/* Sticky tab bar. */}
          <View style={[styles.tabBar, { backgroundColor: theme.background, borderBottomColor: theme.border }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.tabRow}>
                {TABS.map((item) => {
                  const active = tab === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      accessibilityRole="tab"
                      accessibilityLabel={`${item.label} tab`}
                      accessibilityState={{ selected: active }}
                      onPress={() => setTab(item.key)}
                      style={styles.tab}
                    >
                      <ThemedText
                        style={[
                          styles.tabLabel,
                          { color: active ? theme.primary : theme.text },
                          active && styles.tabLabelActive,
                        ]}
                      >
                        {item.label}
                      </ThemedText>
                      <View
                        style={[
                          styles.tabUnderline,
                          { backgroundColor: active ? theme.primary : "transparent" },
                        ]}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>

          <View style={styles.tabContent}>
            {feedback ? (
              <Notice tone={feedback.tone} body={feedback.message} onDismiss={() => setFeedback(null)} />
            ) : null}
            {!published && business.canManage ? (
              <Notice
                tone="warning"
                title="Only managers can see this draft"
                body="Publish the profile to show it in the directory."
                actionLabel="Go to management"
                onAction={() => router.push(`/(app)/businesses/${businessId}/manage` as never)}
              />
            ) : null}

            {tab === "overview" ? (
              <View style={styles.tabBody}>
                <View>
                  <ThemedText style={styles.heading} accessibilityRole="header">About</ThemedText>
                  {business.description ? (
                    <>
                      <ThemedText style={styles.body} numberOfLines={aboutExpanded ? undefined : 3}>
                        {business.description}
                      </ThemedText>
                      {business.description.length > 160 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={aboutExpanded ? "Show less description" : "Read full description"}
                          onPress={() => setAboutExpanded((value) => !value)}
                          hitSlop={6}
                          style={({ pressed }) => pressed && styles.pressed}
                        >
                          <ThemedText style={[styles.readMore, { color: theme.primary }]}>
                            {aboutExpanded ? "Show less" : "Read more"}
                          </ThemedText>
                        </Pressable>
                      ) : null}
                    </>
                  ) : (
                    <ThemedText type="small" themeColor="textSecondary">
                      No description yet.
                    </ThemedText>
                  )}
                </View>

                {branch && branchAddress ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${branchAddress}. Get directions`}
                    onPress={directions}
                    style={({ pressed }) => [styles.infoRow, pressed && { backgroundColor: theme.backgroundElement }]}
                  >
                    <Ionicons name="location-outline" size={20} color={theme.primary} style={styles.infoLeading} />
                    <View style={styles.infoCopy}>
                      <ThemedText style={styles.infoLabel} numberOfLines={2}>{branchAddress}</ThemedText>
                      {distance ? (
                        <ThemedText type="small" themeColor="textSecondary">{`${distance} from you`}</ThemedText>
                      ) : null}
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
                  </Pressable>
                ) : null}

                {branch ? (
                  <HoursRow
                    branch={branch}
                    expanded={hoursExpanded}
                    onToggle={() => setHoursExpanded((value) => !value)}
                  />
                ) : null}

                {branchPhone ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Call ${branchPhone}`}
                    onPress={() => open(telUrl(branchPhone), "the phone app")}
                    style={({ pressed }) => [styles.infoRow, pressed && { backgroundColor: theme.backgroundElement }]}
                  >
                    <Ionicons name="call-outline" size={20} color={theme.primary} style={styles.infoLeading} />
                    <ThemedText style={styles.infoLabel}>{branchPhone}</ThemedText>
                    <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
                  </Pressable>
                ) : null}

                {business.email ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Email ${business.email}`}
                    onPress={() => open(`mailto:${business.email}`, "your email app")}
                    style={({ pressed }) => [styles.infoRow, pressed && { backgroundColor: theme.backgroundElement }]}
                  >
                    <Ionicons name="mail-outline" size={20} color={theme.primary} style={styles.infoLeading} />
                    <ThemedText style={styles.infoLabel} numberOfLines={1}>{business.email}</ThemedText>
                    <Ionicons name="chevron-forward" size={16} color={theme.textSecondary} />
                  </Pressable>
                ) : null}

                {website ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${websiteLabel}`}
                    onPress={() => open(website, "the website")}
                    style={({ pressed }) => [styles.infoRow, pressed && { backgroundColor: theme.backgroundElement }]}
                  >
                    <Ionicons name="globe-outline" size={20} color={theme.primary} style={styles.infoLeading} />
                    <ThemedText style={[styles.infoLabel, { color: theme.primary }]} numberOfLines={1}>
                      {websiteLabel}
                    </ThemedText>
                    <Ionicons name="open-outline" size={16} color={theme.primary} />
                  </Pressable>
                ) : null}

                <View>
                  <SectionTitle
                    title="Ratings & Reviews"
                    actionLabel={hasReviews ? `See all (${reviewCount})` : undefined}
                    onAction={() => setTab("reviews")}
                  />
                  <BusinessRatingSummary businessId={businessId} refreshKey={reviewsKey} />
                </View>
                {published && !business.canManage ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Write a review"
                    onPress={writeReview}
                    style={({ pressed }) => [
                      styles.reviewButton,
                      { backgroundColor: theme.primary },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name="create-outline" size={17} color={StaticColors.white} />
                    <ThemedText style={styles.reviewButtonText}>Write a Review</ThemedText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {tab === "branches" ? (
              <View style={styles.tabBody}>
                {locations.length === 0 ? (
                  <EmptyState
                    compact
                    icon="location-outline"
                    title="No branches yet"
                    hint="This business hasn't added a public address."
                  />
                ) : (
                  locations.map((item) => (
                    <BusinessBranchCard
                      key={item.id}
                      branch={item}
                      selected={branch?.id === item.id}
                      onSelect={() => setSelectedBranchId(item.id)}
                      onDirections={() => {
                        const url = mapsUrl(item.address);
                        if (url) open(url, "maps");
                      }}
                      onCall={(phone) => open(telUrl(phone), "the phone app")}
                    />
                  ))
                )}
              </View>
            ) : null}

            {tab === "reviews" ? (
              <View style={styles.tabBody}>
                <BusinessRatingSummary businessId={businessId} refreshKey={reviewsKey} />
                <BusinessReviews
                  businessId={businessId}
                  canManage={business.canManage}
                  averageRating={business.averageRating}
                  reviewCount={business.reviewCount}
                  showHeader={false}
                  composerSignal={composerSignal}
                  onComposerConsumed={() => setComposerSignal(0)}
                  onChanged={afterReviewChange}
                />
              </View>
            ) : null}

            {tab === "photos" ? (
              <View style={styles.tabBody}>
                {media.filter((item) => item.role !== "LOGO").length === 0 ? (
                  <EmptyState
                    compact
                    icon="images-outline"
                    title="No photos yet"
                    hint="Business photos will appear here."
                  />
                ) : (
                  <BusinessPhotoGrid
                    businessId={businessId}
                    name={business.name}
                    coverMediaId={business.coverMediaId}
                    media={media}
                  />
                )}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>

      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={business.name}
        groups={[
          [
            {
              key: "share",
              label: "Share business",
              icon: "share-social-outline",
              onPress: shareBusiness,
            },
            ...(published && !business.canManage
              ? [{
                  key: "report",
                  label: "Report business",
                  icon: "flag-outline" as IconName,
                  destructive: true,
                  onPress: () => setReporting(true),
                }]
              : []),
            ...(business.canManage
              ? [{
                  key: "manage",
                  label: "Manage business",
                  icon: "settings-outline" as IconName,
                  onPress: () => router.push(`/(app)/businesses/${businessId}/manage` as never),
                }]
              : []),
          ],
        ]}
      />

      <ReportSheet
        visible={reporting}
        title="Report business"
        subject="this business"
        busy={busy === "report"}
        onClose={() => setReporting(false)}
        onSubmit={async (reason, details) => {
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy("report");
          try {
            await api.reportBusiness(businessId, reason, details);
            setReporting(false);
            setFeedback({ tone: "success", message: "Thanks. Our moderators will review this business." });
          } finally {
            busyRef.current = false;
            setBusy(null);
          }
        }}
      />
    </ThemedView>
  );
}

function ActionTile({
  icon,
  label,
  onPress,
  busy = false,
  active = false,
  accessibilityLabel,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  busy?: boolean;
  active?: boolean;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ busy, selected: active }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionTile,
        {
          backgroundColor: active ? theme.primarySurface : theme.elevated,
          borderColor: active ? theme.primary : theme.border,
        },
        cardShadow,
        (pressed || busy) && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={21} color={theme.primary} />
      <ThemedText style={styles.actionLabel} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  padded: { padding: Spacing.three },
  panel: {
    marginTop: -26,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingHorizontal: GUTTER + Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    gap: 6,
  },
  identity: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.three },
  logo: {
    width: 72,
    height: 84,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    overflow: "hidden",
  },
  logoImage: { width: "100%", height: "100%" },
  identityCopy: { flex: 1, gap: 2 },
  sponsored: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  sponsoredText: { fontSize: 10, lineHeight: 14, fontWeight: "800" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  name: { fontSize: 20, lineHeight: 26, fontWeight: "800", flexShrink: 1 },
  categories: { fontSize: 13, lineHeight: 18 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" },
  metaText: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  metaSep: { fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.7 },
  actionsRow: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: GUTTER + Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  actionTile: {
    flex: 1,
    minHeight: 64,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingVertical: 12,
  },
  actionLabel: { fontSize: 11, lineHeight: 14, fontWeight: "600" },
  tabBar: { borderBottomWidth: StyleSheet.hairlineWidth },
  tabRow: { flexDirection: "row", paddingHorizontal: GUTTER + Spacing.three, gap: Spacing.four },
  tab: { alignItems: "center", justifyContent: "flex-end", minHeight: 44, paddingTop: Spacing.two },
  tabLabel: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  tabLabelActive: { fontWeight: "800" },
  tabUnderline: { height: 3, borderRadius: 2, marginTop: 5, alignSelf: "stretch" },
  tabContent: { paddingHorizontal: GUTTER + Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.six, gap: Spacing.three },
  tabBody: { gap: Spacing.four },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: "800", marginBottom: Spacing.two },
  body: { fontSize: 14, lineHeight: 21 },
  readMore: { fontSize: 13, lineHeight: 18, fontWeight: "700", marginTop: 3 },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    borderRadius: BorderRadius.md,
  },
  infoLeading: { marginRight: Spacing.three },
  infoCopy: { flex: 1, gap: 1 },
  infoLabel: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: "600" },
  reviewButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: BorderRadius.md,
    paddingVertical: 14,
  },
  reviewButtonText: { color: StaticColors.white, fontSize: 15, fontWeight: "800" },
});
