/**
 * BusinessDetailScreen — four-tab business profile: a rounded, inset cover
 * gallery with floating back / share / save / more controls, the identity row
 * (logo tile, sponsored badge, name + verification, rating, opening status),
 * one row of action tiles (Call / Directions / Message / Website), then
 * Overview / Locations / Reviews / Photos. Overview carries the About card and
 * an info card with the address, hours and every contact row. A bottom bar
 * holds the main next step: writing a review, or managing for managers.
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
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { createURL } from "expo-linking";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { Card } from "@/shared/components/concept-kit";
import { PrimaryButton } from "@/shared/components/primary-button";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { BusinessBranchCard } from "../components/business-branch-card";
import { BusinessDetailCover } from "../components/business-detail-cover";
import { BusinessPhotoGrid } from "../components/business-photo-grid";
import { BusinessImage } from "../components/business-image";
import { HoursRow, OpenStatusLine, WeeklyHours } from "../components/business-hours";
import { InfoDivider, InfoRow } from "../components/business-info-row";
import { BusinessRatingSummary } from "../components/business-rating-summary";
import { BusinessReviews } from "../components/business-reviews";
import {
  DirectoryHeader,
  EmptyState,
  ErrorView,
  Notice,
  SectionTitle,
  SkeletonCards,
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

type Tab = "overview" | "branches" | "reviews" | "photos";
type IconName = React.ComponentProps<typeof Ionicons>["name"];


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
      <View style={[styles.root, { backgroundColor: theme.surface }]}>
        <SafeAreaView style={styles.root} edges={["top"]}>
          <DirectoryHeader title="Business" />
          <View style={styles.padded}>
            <SkeletonCards count={3} label="Loading business" />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  if (!detail) {
    return (
      <View style={[styles.root, { backgroundColor: theme.surface }]}>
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
      </View>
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

  // The Reviews tab offers writing a review itself.
  const showBottomBar = business.canManage || (published && tab !== "reviews");
  const infoRows: React.ReactNode[] = [
    branch && branchAddress ? (
      <InfoRow
        key="address"
        icon="location-outline"
        label={branchAddress}
        detail={distance ? `${distance} from you` : null}
        accessibilityLabel={`${branchAddress}. Get directions`}
        onPress={directions}
      />
    ) : null,
    branch ? (
      <HoursRow
        key="hours"
        branch={branch}
        expanded={hoursExpanded}
        onToggle={() => setHoursExpanded((value) => !value)}
      />
    ) : null,
    branchPhone ? (
      <InfoRow
        key="phone"
        icon="call-outline"
        label={branchPhone}
        accessibilityLabel={`Call ${branchPhone}`}
        onPress={() => open(telUrl(branchPhone), "the phone app")}
      />
    ) : null,
    business.email ? (
      <InfoRow
        key="email"
        icon="mail-outline"
        label={business.email}
        accessibilityLabel={`Email ${business.email}`}
        onPress={() => open(`mailto:${business.email}`, "your email app")}
      />
    ) : null,
    website && websiteLabel ? (
      <InfoRow
        key="website"
        icon="globe-outline"
        label={websiteLabel}
        brand
        trailing="open-outline"
        accessibilityLabel={`Open ${websiteLabel}`}
        onPress={() => open(website, "the website")}
      />
    ) : null,
  ].filter(Boolean);

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["bottom"]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          stickyHeaderIndices={[3]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load("refresh")}
              tintColor={theme.brand}
              colors={[theme.brand]}
            />
          }
        >
          <BusinessDetailCover
            businessId={businessId}
            name={business.name}
            coverMediaId={business.coverMediaId}
            media={media}
            saved={business.saved}
            saveBusy={busy === "save"}
            onToggleSave={toggleSave}
            onShare={shareBusiness}
            onMore={() => setMenuOpen(true)}
          />

          <View style={styles.identity}>
            <View style={styles.identityRow}>
              <View
                style={[
                  styles.logo,
                  { borderColor: theme.borderSubtle, backgroundColor: theme.surfaceRaised },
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
                  <ThemedText style={TextStyles.badge} themeColor="warning">
                    SPONSORED
                  </ThemedText>
                ) : null}
                <View style={styles.nameRow}>
                  <ThemedText style={[TextStyles.title, styles.shrink]} accessibilityRole="header">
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
                <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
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
                        <Ionicons name="star-outline" size={14} color={theme.warning} />
                        <ThemedText style={TextStyles.labelSmall}>
                          {Number(business.averageRating ?? 0).toFixed(1)}
                        </ThemedText>
                        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                          {plural(reviewCount, "review")}
                        </ThemedText>
                      </>
                    ) : null}
                    {hasReviews && distance ? (
                      <ThemedText style={TextStyles.caption} themeColor="textMuted">·</ThemedText>
                    ) : null}
                    {distance ? (
                      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                        {distance}
                      </ThemedText>
                    ) : null}
                  </Pressable>
                ) : null}
                {branch ? (
                  <OpenStatusLine
                    branch={branch}
                    expanded={statusExpanded}
                    onToggle={() => setStatusExpanded((value) => !value)}
                  />
                ) : null}
              </View>
            </View>
            {branch && statusExpanded ? <WeeklyHours branch={branch} /> : null}
          </View>

          <View style={styles.actionsRow}>
            {branchPhone ? (
              <ActionTile icon="call-outline" label="Call" onPress={() => open(telUrl(branchPhone), "the phone app")} />
            ) : null}
            {branch ? (
              <ActionTile icon="navigate-outline" label="Directions" onPress={directions} />
            ) : null}
            <ActionTile icon="chatbubble-outline" label="Message" busy={busy === "contact"} onPress={contact} />
            {website ? (
              <ActionTile
                icon="link-outline"
                label="Website"
                accessibilityLabel={`Website, ${websiteLabel}`}
                onPress={() => open(website, "the website")}
              />
            ) : null}
          </View>

          {/* Sticky tab track. */}
          <View style={[styles.tabBar, { backgroundColor: theme.surface }]}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={[styles.tabTrack, { backgroundColor: theme.selected }]}
              contentContainerStyle={styles.tabRow}
            >
              {TABS.map((item) => {
                const active = tab === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="tab"
                    accessibilityLabel={`${item.label} tab`}
                    accessibilityState={{ selected: active }}
                    onPress={() => setTab(item.key)}
                    style={[styles.tab, active && [{ backgroundColor: theme.surfaceRaised }, Elevation[1]]]}
                  >
                    <ThemedText
                      style={TextStyles.labelSmall}
                      themeColor={active ? "textPrimary" : "textSecondary"}
                      numberOfLines={1}
                    >
                      {item.label}
                    </ThemedText>
                  </Pressable>
                );
              })}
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
                <Card style={styles.cardPadded}>
                  <ThemedText style={TextStyles.headline} accessibilityRole="header">About</ThemedText>
                  {business.description ? (
                    <>
                      <ThemedText
                        style={TextStyles.secondary}
                        themeColor="textSecondary"
                        numberOfLines={aboutExpanded ? undefined : 4}
                      >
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
                          <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">
                            {aboutExpanded ? "Show less" : "Read more"}
                          </ThemedText>
                        </Pressable>
                      ) : null}
                    </>
                  ) : (
                    <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                      No description yet.
                    </ThemedText>
                  )}
                </Card>

                {infoRows.length > 0 ? (
                  <Card>
                    {infoRows.map((row, index) => (
                      <React.Fragment key={index}>
                        {index > 0 ? <InfoDivider /> : null}
                        {row}
                      </React.Fragment>
                    ))}
                  </Card>
                ) : null}

                <View>
                  <SectionTitle
                    title="Ratings & Reviews"
                    actionLabel={hasReviews ? `See all (${reviewCount})` : undefined}
                    onAction={() => setTab("reviews")}
                  />
                  <Card style={styles.cardPadded}>
                    <BusinessRatingSummary businessId={businessId} refreshKey={reviewsKey} />
                  </Card>
                </View>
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
                <Card style={styles.cardPadded}>
                  <BusinessRatingSummary businessId={businessId} refreshKey={reviewsKey} />
                </Card>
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

        {showBottomBar ? (
          <View style={[styles.bottomBar, { backgroundColor: theme.surfaceRaised, borderTopColor: theme.borderSubtle }]}>
            {business.canManage ? (
              <PrimaryButton
                label="Manage business"
                onPress={() => router.push(`/(app)/businesses/${businessId}/manage` as never)}
              />
            ) : (
              <PrimaryButton label="Write a review" onPress={writeReview} />
            )}
          </View>
        ) : null}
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
    </View>
  );
}

function ActionTile({
  icon,
  label,
  onPress,
  busy = false,
  accessibilityLabel,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  busy?: boolean;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionTile,
        { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
        (pressed || busy) && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={22} color={theme.textBrand} />
      <ThemedText style={TextStyles.labelSmall} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  padded: { padding: Spacing.three },
  pressed: { opacity: 0.7 },
  shrink: { flexShrink: 1 },
  identity: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, gap: Spacing.two },
  identityRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.three },
  logo: {
    width: 64,
    height: 64,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  logoImage: { width: "100%", height: "100%" },
  identityCopy: { flex: 1, gap: 2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" },
  actionsRow: {
    flexDirection: "row",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  actionTile: {
    flex: 1,
    minHeight: 68,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    paddingVertical: 12,
  },
  tabBar: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  tabTrack: { flexGrow: 0, borderRadius: BorderRadius.full },
  tabRow: { flexGrow: 1, padding: 4, gap: 2 },
  tab: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: BorderRadius.full,
  },
  tabContent: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.six, gap: Spacing.three },
  tabBody: { gap: Spacing.three },
  cardPadded: { padding: Spacing.three, gap: Spacing.two },
  bottomBar: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
