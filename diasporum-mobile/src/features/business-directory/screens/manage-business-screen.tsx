/**
 * ManageBusinessScreen — rebuilt to screen-designs/manage_business.png:
 * header (back, "Manage Business" + business name, outlined View Listing
 * pill), business summary card, five tab cards (Overview / Listings /
 * Reviews / Media / Settings), Business Performance with a reporting-period
 * selector and four real metrics, Quick Actions, and the "Manage Your
 * Business" row list.
 *
 * Analytics: GET /businesses/{id}/metrics?days=N returns real aggregates —
 * inquiries (BUSINESS_PROFILE conversations started), new published reviews
 * and new saves, each with the previous period for trends. Listing views are
 * not tracked anywhere yet: the Views tile renders "—" rather than a
 * fabricated number.
 *
 * Promotions → the ads manager (the only supported promotion surface);
 * Business Account → the business workspace (member management lives there);
 * Branches → ./manage-branches-screen (extracted from this screen); media →
 * ./components/manage-media-section.
 */

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { BusinessImage } from "../components/business-image";
import { BusinessRatingSummary } from "../components/business-rating-summary";
import { BusinessReviews } from "../components/business-reviews";
import { ManageMediaSection } from "../components/manage-media-section";
import {
  ActionRow,
  Card,
  CardHeader,
  DIRECTORY_GUTTER,
  DirectoryButton,
  Divider,
  ErrorView,
  FeedbackBanner,
  Notice,
  SkeletonCards,
  StatusBadge,
  type DirectoryIconName,
  type Feedback,
} from "../components/directory-ui";
import { createDirectoryApi } from "../services/directory-api";
import type { BusinessDetail, BusinessMetrics } from "../types/directory-types";
import { directoryErrorMessage } from "../utils/directory-errors";
import { cardOpenStatus, plural } from "../utils/directory-format";
import { appAlert } from "@/shared/components/alert-host";

type ManageTab = "overview" | "listings" | "reviews" | "media" | "settings";

const TABS: { key: ManageTab; icon: DirectoryIconName; label: string }[] = [
  { key: "overview", icon: "stats-chart-outline", label: "Overview" },
  { key: "listings", icon: "storefront-outline", label: "Listings" },
  { key: "reviews", icon: "star-outline", label: "Reviews" },
  { key: "media", icon: "images-outline", label: "Media" },
  { key: "settings", icon: "settings-outline", label: "Settings" },
];

const PERIODS = [7, 30, 90] as const;
const periodLabel = (days: number) => `Last ${days} days`;

export default function ManageBusinessScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { businessId } = useLocalSearchParams<{ businessId: string }>();
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);

  const [detail, setDetail] = useState<BusinessDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [tab, setTab] = useState<ManageTab>("overview");
  const [metrics, setMetrics] = useState<{
    days: number;
    data: BusinessMetrics | null;
    loading: boolean;
    error: boolean;
  }>({ days: 30, data: null, loading: true, error: false });
  const busyRef = useRef(false);
  const deletedRef = useRef(false);
  const requestSeq = useRef(0);

  const loadMetrics = useCallback(
    async (days: number) => {
      setMetrics((state) => ({ ...state, days, loading: true, error: false }));
      try {
        const data = await api.metrics(businessId!, days);
        setMetrics({ days, data, loading: false, error: false });
      } catch {
        setMetrics((state) => ({ ...state, loading: false, error: true }));
      }
    },
    [api, businessId],
  );
  const metricsRequested = useRef(false);

  const load = useCallback(
    async (mode: "initial" | "refresh" | "silent" = "initial") => {
      const seq = ++requestSeq.current;
      if (mode === "refresh") setRefreshing(true);
      try {
        const result = await api.detail(businessId!);
        if (seq !== requestSeq.current) return;
        if (!result.business.canManage) setForbidden(true);
        else {
          setForbidden(false);
          setDetail(result);
          if (!metricsRequested.current) {
            metricsRequested.current = true;
            void loadMetrics(30);
          }
        }
        setLoadError(null);
      } catch (cause) {
        if (seq !== requestSeq.current) return;
        setLoadError(directoryErrorMessage(cause, "This business profile is unavailable."));
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [api, businessId, loadMetrics],
  );

  useFocusEffect(
    useCallback(() => {
      if (deletedRef.current) return;
      void load();
    }, [load]),
  );

  const run = async (
    key: string,
    operation: () => Promise<string | null>,
    reload = true,
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    setFeedback(null);
    try {
      const message = await operation();
      if (reload) await load("silent");
      if (message) setFeedback({ tone: "success", message });
    } catch (cause) {
      setFeedback({
        tone: "error",
        message: directoryErrorMessage(cause, "That change didn't save. Please try again."),
      });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const confirm = (
    title: string,
    message: string,
    action: string,
    onConfirm: () => void,
    destructive = true,
  ) =>
    appAlert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: action, style: destructive ? "destructive" : "default", onPress: onConfirm },
    ]);

  if (loading || forbidden || !detail) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={["top"]}>
          <ManageHeader title="Manage Business" onBack={() => router.back()} />
          {loading ? (
            <View style={styles.padded}>
              <SkeletonCards count={3} label="Loading business" />
            </View>
          ) : forbidden ? (
            <ErrorView
              icon="lock-closed-outline"
              title="You can't manage this business"
              message="Only owners, administrators and editors can change this profile."
            />
          ) : (
            <ErrorView
              message={loadError ?? "This business profile is unavailable."}
              onRetry={() => {
                setLoading(true);
                void load();
              }}
            />
          )}
        </SafeAreaView>
      </ThemedView>
    );
  }

  const { business, locations } = detail;
  const activeBranches = locations.filter((branch) => branch.active);
  const published = business.status === "PUBLISHED";
  const canRequestVerification = ["UNVERIFIED", "REJECTED", "REVOKED"].includes(
    business.verificationStatus,
  );
  const checklist = [
    { label: "Category chosen", done: Boolean(business.category), required: true },
    { label: "At least one active location", done: activeBranches.length > 0, required: false },
    { label: "Logo added", done: Boolean(business.logoMediaId), required: false },
    {
      label: "Contact details added",
      done: Boolean(business.phone || business.email || business.websiteUrl),
      required: false,
    },
  ];
  const anyBusy = busy !== null;

  const editRoute = `/(app)/businesses/${businessId}/edit` as never;
  const viewRoute = `/(app)/businesses/${businessId}` as never;
  const branchesRoute = `/(app)/businesses/${businessId}/branches` as never;
  const confirmDelete = () =>
    confirm(
      `Delete “${business.name}”?`,
      "The profile disappears from the directory, saved lists and search. Reviews and listings links go with it. This can't be undone.",
      "Delete profile",
      () =>
        void run(
          "delete",
          async () => {
            await api.remove(businessId);
            deletedRef.current = true;
            router.replace("/(app)/businesses/manage" as never);
            return null;
          },
          false,
        ),
    );

  const choosePeriod = () =>
    appAlert("Reporting period", "Metrics cover the selected number of days.", [
      ...PERIODS.map((days) => ({
        text: periodLabel(days),
        onPress: () => void loadMetrics(days),
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <ManageHeader
          title="Manage Business"
          subtitle={business.name}
          onBack={() => router.back()}
          action={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View Listing"
              onPress={() => router.push(viewRoute)}
              style={({ pressed }) => [
                styles.viewListing,
                { borderColor: theme.brand },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="open-outline" size={14} color={theme.brand} />
              <ThemedText style={[styles.viewListingText, { color: theme.brand }]}>
                View Listing
              </ThemedText>
            </Pressable>
          }
        />
        <FeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void load("refresh");
                void loadMetrics(metrics.days);
              }}
              tintColor={theme.brand}
              colors={[theme.brand]}
            />
          }
        >
          <SummaryCard detail={detail} onEdit={() => router.push(editRoute)} onStatus={() => router.push(branchesRoute)} />

          <ManageTabs active={tab} onSelect={setTab} />

          {tab === "overview" ? (
            <>
              <PerformanceCard
                metrics={metrics}
                onChoosePeriod={choosePeriod}
                onRetry={() => void loadMetrics(metrics.days)}
              />
              <QuickActions
                onEdit={() => router.push(editRoute)}
                onPhotos={() => setTab("media")}
                onHours={() => router.push(branchesRoute)}
                onBranches={() => router.push(branchesRoute)}
                onPromote={() => router.push(
                  (business.businessAccountId
                    ? `/(app)/ads/campaigns/new?businessAccountId=${encodeURIComponent(business.businessAccountId)}`
                    : "/(app)/ads/campaigns/new") as never,
                )}
              />
              <ManageRows
                newReviews={metrics.data?.newReviews ?? null}
                showAccount={Boolean(business.businessAccountId)}
                onInfo={() => router.push(editRoute)}
                onBranches={() => router.push(branchesRoute)}
                onMedia={() => setTab("media")}
                onReviews={() => setTab("reviews")}
                onPromotions={() => router.push("/(app)/ads" as never)}
                onAccount={() =>
                  router.push(
                    `/(app)/business/workspace/${business.businessAccountId}` as never,
                  )
                }
              />
            </>
          ) : null}

          {tab === "listings" ? (
            <ListingsTab
              detail={detail}
              onView={() => router.push(viewRoute)}
              onEdit={() => router.push(editRoute)}
            />
          ) : null}

          {tab === "reviews" ? (
            <View style={styles.tabBody}>
              <Card>
                <BusinessRatingSummary businessId={businessId!} />
              </Card>
              <Card>
                <BusinessReviews
                  businessId={businessId!}
                  canManage
                  averageRating={business.averageRating}
                  reviewCount={business.reviewCount}
                  onChanged={() => void load("silent")}
                />
              </Card>
            </View>
          ) : null}

          {tab === "media" ? (
            <View style={styles.tabBody}>
              <Card>
                <ManageMediaSection
                  businessId={businessId!}
                  detail={detail}
                  client={apiClient}
                  onChanged={() => void load("silent")}
                />
              </Card>
            </View>
          ) : null}

          {tab === "settings" ? (
            <View style={styles.tabBody}>
              <Card>
                <CardHeader
                  icon="megaphone-outline"
                  title="Publishing"
                  detail={
                    published
                      ? "Your profile is live for the audience you chose."
                      : "Draft. Only people who manage it can see it."
                  }
                />
                {!published ? (
                  <View style={styles.checklist}>
                    {checklist.map((item) => (
                      <View key={item.label} style={styles.checkRow}>
                        <Ionicons
                          name={item.done ? "checkmark-circle" : "ellipse-outline"}
                          size={18}
                          color={
                            item.done
                              ? theme.success
                              : item.required
                                ? theme.warning
                                : theme.textMuted
                          }
                        />
                        <ThemedText type="small" style={styles.flex}>
                          {item.label}
                          {!item.done && item.required
                            ? " (required)"
                            : !item.done
                              ? " (recommended)"
                              : ""}
                        </ThemedText>
                      </View>
                    ))}
                  </View>
                ) : null}
                {!published && !business.category ? (
                  <Notice
                    tone="warning"
                    body="Choose a category before publishing."
                    actionLabel="Add a category"
                    onAction={() => router.push(editRoute)}
                  />
                ) : null}
                {published ? (
                  <DirectoryButton
                    label="Unpublish profile"
                    icon="eye-off-outline"
                    variant="outline"
                    loading={busy === "unpublish"}
                    disabled={anyBusy}
                    onPress={() =>
                      confirm(
                        "Unpublish this profile?",
                        "It will leave the directory and go back to being a draft. Reviews and saves are kept, and you can publish again any time.",
                        "Unpublish",
                        () =>
                          void run("unpublish", async () => {
                            await api.unpublish(businessId!);
                            return "Your profile is now a draft.";
                          }),
                        false,
                      )
                    }
                  />
                ) : (
                  <DirectoryButton
                    label="Publish profile"
                    icon="rocket-outline"
                    loading={busy === "publish"}
                    disabled={anyBusy || !business.category}
                    onPress={() =>
                      void run("publish", async () => {
                        await api.publish(businessId!);
                        return "Published! Your profile is now in the directory.";
                      })
                    }
                  />
                )}
              </Card>

              <Card>
                <CardHeader
                  icon="shield-checkmark-outline"
                  title="Verification"
                  detail={
                    business.verificationStatus === "VERIFIED"
                      ? "Your business is verified."
                      : business.verificationStatus === "PENDING"
                        ? "Verification is under review."
                        : "Verified profiles earn a blue badge in the directory."
                  }
                  right={<StatusBadge status={business.verificationStatus} />}
                />
                {canRequestVerification ? (
                  <DirectoryButton
                    label={
                      business.verificationStatus === "UNVERIFIED"
                        ? "Request verification"
                        : "Request verification again"
                    }
                    icon="shield-checkmark-outline"
                    variant="outline"
                    loading={busy === "verification"}
                    disabled={anyBusy}
                    onPress={() =>
                      void run("verification", async () => {
                        await api.requestVerification(businessId!);
                        return "Verification requested. We'll review your profile.";
                      })
                    }
                  />
                ) : null}
              </Card>


              {business.businessAccountId ? (
                <Card>
                  <CardHeader
                    icon="people-outline"
                    title="Business account"
                    detail={business.businessAccountName ?? "Your business account"}
                  />
                  <ActionRow
                    icon="people-circle-outline"
                    label="Members and permissions"
                    detail="View the team and manage access"
                    onPress={() =>
                      router.push(
                        `/(app)/business/workspace/${business.businessAccountId}` as never,
                      )
                    }
                  />
                </Card>
              ) : null}

              <Card>
                <CardHeader
                  icon="trash-outline"
                  title="Delete profile"
                  detail="Removes the profile from the directory permanently."
                />
                <DirectoryButton
                  label="Delete business profile"
                  icon="trash-outline"
                  variant="danger"
                  loading={busy === "delete"}
                  disabled={anyBusy}
                  onPress={confirmDelete}
                />
              </Card>
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

// ------------------------------------------------------------------ header

function ManageHeader({
  title,
  subtitle,
  onBack,
  action,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  action?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={onBack}
        hitSlop={10}
        style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
      >
        <Ionicons name="arrow-back" size={22} color={theme.text} />
      </Pressable>
      <View style={styles.headerText}>
        <ThemedText style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {action}
    </View>
  );
}

// ------------------------------------------------------------------ summary

function SummaryCard({
  detail,
  onEdit,
  onStatus,
}: {
  detail: BusinessDetail;
  onEdit: () => void;
  onStatus: () => void;
}) {
  const theme = useTheme();
  const { business } = detail;
  const status = cardOpenStatus(business);
  const verified = business.verificationStatus === "VERIFIED";
  return (
    <Card>
      <View style={styles.summaryRow}>
        <BusinessImage
          businessId={business.id}
          mediaId={business.logoMediaId}
          label={`${business.name} logo`}
          iconSize={28}
          style={styles.summaryLogo}
        />
        <View style={styles.summaryInfo}>
          <View style={styles.summaryNameRow}>
            <ThemedText style={styles.summaryName} numberOfLines={2}>
              {business.name}
            </ThemedText>
            {verified ? (
              <Ionicons name="checkmark-circle" size={16} color={theme.brand} />
            ) : null}
          </View>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {business.category?.name ?? "No category yet"}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Opening hours — manage branches"
            onPress={onStatus}
            style={({ pressed }) => [styles.statusRow, pressed && styles.pressed]}
          >
            {status ? (
              <>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: status.open ? theme.success : theme.error },
                  ]}
                />
                <ThemedText
                  type="small"
                  style={{ color: status.open ? theme.success : theme.error }}
                  numberOfLines={1}
                >
                  {status.label}
                </ThemedText>
              </>
            ) : (
              <ThemedText type="small" themeColor="textMuted" numberOfLines={1}>
                Hours not published
              </ThemedText>
            )}
            <Ionicons name="chevron-down" size={13} color={theme.textMuted} />
          </Pressable>
          {business.sponsored ? (
            <View style={[styles.sponsored, { backgroundColor: theme.warningSurface }]}>
              <Ionicons name="ribbon-outline" size={11} color={theme.warning} />
              <ThemedText style={[styles.sponsoredText, { color: theme.warning }]}>
                Sponsored
              </ThemedText>
            </View>
          ) : null}
        </View>
        <DirectoryButton
          label="Edit Profile"
          icon="create-outline"
          variant="secondary"
          size="sm"
          onPress={onEdit}
          accessibilityLabel="Edit Profile"
          style={styles.summaryEdit}
        />
      </View>
    </Card>
  );
}

// ------------------------------------------------------------------ tabs

function ManageTabs({
  active,
  onSelect,
}: {
  active: ManageTab;
  onSelect: (tab: ManageTab) => void;
}) {
  const theme = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.tabsRow}
    >
      {TABS.map((item) => {
        const selected = item.key === active;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityLabel={`${item.label} tab`}
            accessibilityState={{ selected }}
            onPress={() => onSelect(item.key)}
            style={[
              styles.tabCard,
              {
                backgroundColor: selected ? theme.brandSubtle : theme.elevated,
                borderColor: selected ? theme.brand : theme.border,
              },
            ]}
          >
            <Ionicons
              name={item.icon}
              size={18}
              color={selected ? theme.brand : theme.textMuted}
            />
            <ThemedText
              style={[styles.tabLabel, { color: selected ? theme.brand : theme.text }]}
              numberOfLines={1}
            >
              {item.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

// ------------------------------------------------------------------ performance

function PerformanceCard({
  metrics,
  onChoosePeriod,
  onRetry,
}: {
  metrics: { days: number; data: BusinessMetrics | null; loading: boolean; error: boolean };
  onChoosePeriod: () => void;
  onRetry: () => void;
}) {
  const theme = useTheme();
  return (
    <Card>
      <View style={styles.performanceHead}>
        <View style={styles.performanceTitle}>
          <ThemedText style={styles.sectionTitle} accessibilityRole="header">
            Business Performance
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            ({periodLabel(metrics.days)})
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reporting period: ${periodLabel(metrics.days)}. Change`}
          onPress={onChoosePeriod}
          style={[styles.periodPicker, { borderColor: theme.border }]}
        >
          <ThemedText type="smallBold" style={{ color: theme.text }}>
            {periodLabel(metrics.days)}
          </ThemedText>
          <Ionicons name="chevron-down" size={13} color={theme.textMuted} />
        </Pressable>
      </View>
      {metrics.error ? (
        <Notice
          tone="warning"
          body="Performance metrics aren't available right now."
          actionLabel="Retry"
          onAction={onRetry}
        />
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.growFill}
        >
          <View style={styles.metricRow}>
            <MetricTile
            icon="eye-outline"
            label="Views"
            value={metrics.loading ? null : metrics.data?.views ?? null}
            current={metrics.data?.views ?? null}
            previous={null}
            unavailable={!metrics.loading && metrics.data?.views == null}
            unavailableHint="Not tracked yet"
          />
          <MetricTile
            icon="chatbubble-ellipses-outline"
            label="Inquiries"
            value={metrics.loading ? null : metrics.data?.inquiries ?? null}
            current={metrics.data?.inquiries ?? null}
            previous={metrics.data?.previousInquiries ?? null}
          />
          <MetricTile
            icon="star-outline"
            label="New reviews"
            value={metrics.loading ? null : metrics.data?.newReviews ?? null}
            current={metrics.data?.newReviews ?? null}
            previous={metrics.data?.previousNewReviews ?? null}
          />
          <MetricTile
            icon="bookmark-outline"
            label="Saves"
            value={metrics.loading ? null : metrics.data?.saves ?? null}
            current={metrics.data?.saves ?? null}
            previous={metrics.data?.previousSaves ?? null}
          />
          </View>
        </ScrollView>
      )}
    </Card>
  );
}

function MetricTile({
  icon,
  label,
  value,
  current,
  previous,
  unavailable = false,
  unavailableHint,
}: {
  icon: DirectoryIconName;
  label: string;
  value: number | null;
  current: number | null;
  previous: number | null;
  unavailable?: boolean;
  unavailableHint?: string;
}) {
  const theme = useTheme();
  const trend =
    current != null && previous != null && previous > 0
      ? Math.round(((current - previous) / previous) * 100)
      : null;
  return (
    <View style={[styles.metric, { backgroundColor: theme.brandSubtle }]}>
      <Ionicons name={icon} size={16} color={theme.brand} />
      {value == null && !unavailable ? (
        <View style={[styles.metricSkeleton, { backgroundColor: theme.border }]} />
      ) : (
        <ThemedText style={styles.metricValue} numberOfLines={1}>
          {unavailable ? "—" : value!.toLocaleString()}
        </ThemedText>
      )}
      <ThemedText style={styles.metricLabel} numberOfLines={1}>
        {label}
      </ThemedText>
      {unavailable ? (
        <ThemedText style={styles.metricTrend} themeColor="textMuted" numberOfLines={1}>
          {unavailableHint}
        </ThemedText>
      ) : trend != null ? (
        <View style={styles.metricTrendRow}>
          <Ionicons
            name={trend > 0 ? "trending-up" : trend < 0 ? "trending-down" : "remove"}
            size={11}
            color={trend > 0 ? theme.success : trend < 0 ? theme.error : theme.textMuted}
          />
          <ThemedText
            style={[
              styles.metricTrend,
              { color: trend > 0 ? theme.success : trend < 0 ? theme.error : theme.textMuted },
            ]}
          >
            {trend > 0 ? `+${trend}%` : `${trend}%`}
          </ThemedText>
        </View>
      ) : (
        <ThemedText style={styles.metricTrend} themeColor="textMuted">
          {" "}
        </ThemedText>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ quick actions

function QuickActions({
  onEdit,
  onPhotos,
  onHours,
  onBranches,
  onPromote,
}: {
  onEdit: () => void;
  onPhotos: () => void;
  onHours: () => void;
  onBranches: () => void;
  onPromote: () => void;
}) {
  const actions: { icon: DirectoryIconName; label: string; onPress: () => void }[] = [
    { icon: "create-outline", label: "Edit Profile", onPress: onEdit },
    { icon: "camera-outline", label: "Add Photos", onPress: onPhotos },
    { icon: "time-outline", label: "Update Hours", onPress: onHours },
    { icon: "location-outline", label: "Branches", onPress: onBranches },
    { icon: "megaphone-outline", label: "Promotion", onPress: onPromote },
  ];
  const theme = useTheme();
  return (
    <Card>
      <ThemedText style={styles.sectionTitle} accessibilityRole="header">
        Quick Actions
      </ThemedText>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.growFill}
      >
        <View style={styles.actionsRow}>
          {actions.map((action) => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={action.onPress}
              style={({ pressed }) => [
                styles.actionTile,
                { backgroundColor: theme.brandSubtle },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name={action.icon} size={19} color={theme.brand} />
              <ThemedText style={[styles.actionLabel, { color: theme.text }]} numberOfLines={2}>
                {action.label}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </Card>
  );
}

// ------------------------------------------------------------------ manage rows

function ManageRows({
  newReviews,
  showAccount,
  onInfo,
  onBranches,
  onMedia,
  onReviews,
  onPromotions,
  onAccount,
}: {
  newReviews: number | null;
  showAccount: boolean;
  onInfo: () => void;
  onBranches: () => void;
  onMedia: () => void;
  onReviews: () => void;
  onPromotions: () => void;
  onAccount: () => void;
}) {
  const rows: {
    icon: DirectoryIconName;
    title: string;
    subtitle: string;
    badge?: string | null;
    onPress: () => void;
  }[] = [
    {
      icon: "storefront-outline",
      title: "Business Information",
      subtitle: "Update your business details, description and categories",
      onPress: onInfo,
    },
    {
      icon: "location-outline",
      title: "Branches & Locations",
      subtitle: "Manage branches, addresses and opening hours",
      onPress: onBranches,
    },
    {
      icon: "images-outline",
      title: "Media & Gallery",
      subtitle: "Add and manage your logo, cover and business photos",
      onPress: onMedia,
    },
    {
      icon: "star-outline",
      title: "Reviews",
      subtitle: "View and respond to customer reviews",
      badge: newReviews && newReviews > 0 ? `(${newReviews} new)` : null,
      onPress: onReviews,
    },
    {
      icon: "megaphone-outline",
      title: "Promotions",
      subtitle: "Create and manage special offers and promotions",
      onPress: onPromotions,
    },
  ];
  if (showAccount) {
    rows.push({
      icon: "people-outline",
      title: "Business Account",
      subtitle: "Manage team members and access permissions",
      onPress: onAccount,
    });
  }
  return (
    <Card>
      <ThemedText style={styles.sectionTitle} accessibilityRole="header">
        Manage Your Business
      </ThemedText>
      <View style={styles.rowsList}>
        {rows.map((row, index) => (
          <React.Fragment key={row.title}>
            {index > 0 ? <Divider /> : null}
            <ManageRow {...row} />
          </React.Fragment>
        ))}
      </View>
    </Card>
  );
}

function ManageRow({
  icon,
  title,
  subtitle,
  badge,
  onPress,
}: {
  icon: DirectoryIconName;
  title: string;
  subtitle: string;
  badge?: string | null;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [styles.manageRow, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={theme.brand} />
      <View style={styles.flexGap}>
        <View style={styles.manageTitleRow}>
          <ThemedText type="smallBold" style={styles.manageTitle} numberOfLines={1}>
            {title}
          </ThemedText>
          {badge ? (
            <ThemedText type="small" style={{ color: theme.brand }}>
              {badge}
            </ThemedText>
          ) : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
          {subtitle}
        </ThemedText>
      </View>
      <Ionicons name="chevron-forward" size={16} color={theme.textMuted} />
    </Pressable>
  );
}

// ------------------------------------------------------------------ listings tab

function ListingsTab({
  detail,
  onView,
  onEdit,
}: {
  detail: BusinessDetail;
  onView: () => void;
  onEdit: () => void;
}) {
  const theme = useTheme();
  const { business } = detail;
  return (
    <View style={styles.tabBody}>
      <Card>
        <View style={styles.listingHead}>
          <BusinessImage
            businessId={business.id}
            mediaId={business.logoMediaId}
            label={`${business.name} logo`}
            iconSize={22}
            style={styles.listingLogo}
          />
          <View style={styles.flexGap}>
            <View style={styles.summaryNameRow}>
              <ThemedText style={styles.listingName} numberOfLines={1}>
                {business.name}
              </ThemedText>
              {business.verificationStatus === "VERIFIED" ? (
                <Ionicons name="checkmark-circle" size={14} color={theme.brand} />
              ) : null}
            </View>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {business.category?.name ?? "No category"} ·{" "}
              {plural(business.locationCount, "branch")}
            </ThemedText>
            <View style={styles.listingBadges}>
              <StatusBadge
                status={business.status}
                icon={business.status === "PUBLISHED" ? "globe-outline" : "eye-off-outline"}
              />
              {business.sponsored ? (
                <View style={[styles.sponsored, { backgroundColor: theme.warningSurface }]}>
                  <Ionicons name="ribbon-outline" size={11} color={theme.warning} />
                  <ThemedText style={[styles.sponsoredText, { color: theme.warning }]}>
                    Sponsored
                  </ThemedText>
                </View>
              ) : null}
            </View>
          </View>
        </View>
        <View style={styles.listingActions}>
          <DirectoryButton
            label="View listing"
            icon="open-outline"
            variant="outline"
            size="sm"
            onPress={onView}
          />
          <DirectoryButton
            label="Edit listing"
            icon="create-outline"
            variant="secondary"
            size="sm"
            onPress={onEdit}
          />
        </View>
      </Card>
    </View>
  );
}

// ------------------------------------------------------------------ styles

const styles = StyleSheet.create({
  root: { flex: 1 },
  padded: { paddingHorizontal: DIRECTORY_GUTTER / 2, paddingTop: Spacing.three },
  content: {
    paddingHorizontal: DIRECTORY_GUTTER / 2,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: DIRECTORY_GUTTER / 2,
    paddingVertical: Spacing.two,
    gap: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: { padding: 2 },
  headerText: { flex: 1 },
  headerTitle: { fontSize: 20, fontWeight: "700" },
  viewListing: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
  },
  viewListingText: { fontSize: 12, fontWeight: "600" },
  summaryRow: { flexDirection: "row", gap: Spacing.two + 2, alignItems: "center" },
  summaryLogo: { width: 76, height: 76, borderRadius: BorderRadius.lg },
  summaryInfo: { flex: 1, gap: 3 },
  summaryNameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  summaryName: { fontSize: 16, fontWeight: "700", flexShrink: 1 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  sponsored: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    marginTop: 2,
  },
  sponsoredText: { fontSize: 10, fontWeight: "700" },
  summaryEdit: { alignSelf: "center" },
  tabsRow: { flexDirection: "row", gap: Spacing.two, paddingRight: DIRECTORY_GUTTER / 2 },
  tabCard: {
    minWidth: 84,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    alignItems: "center",
    gap: 4,
  },
  tabLabel: { fontSize: 11, fontWeight: "600" },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  performanceHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  performanceTitle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
    flexWrap: "wrap",
  },
  periodPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.two,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.full,
  },
  growFill: { flexGrow: 1 },
  metricRow: { flexDirection: "row", gap: Spacing.two, flexGrow: 1 },
  metric: {
    flex: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.two,
    gap: 3,
    minWidth: 92,
  },
  metricValue: { fontSize: 17, fontWeight: "800" },
  metricLabel: { fontSize: 11 },
  metricTrend: { fontSize: 10, fontWeight: "600" },
  metricTrendRow: { flexDirection: "row", alignItems: "center", gap: 2 },
  metricSkeleton: { height: 20, width: "70%", borderRadius: 4 },
  actionsRow: { flexDirection: "row", gap: Spacing.two, flexGrow: 1 },
  actionTile: {
    flex: 1,
    minWidth: 78,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.two,
    paddingHorizontal: 4,
    alignItems: "center",
    gap: 5,
  },
  actionLabel: { fontSize: 10, fontWeight: "600", textAlign: "center" },
  rowsList: { gap: 0 },
  manageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  manageTitleRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  manageTitle: { fontSize: 14 },
  flex: { flex: 1 },
  flexGap: { flex: 1, gap: 2 },
  tabBody: { gap: Spacing.three },
  checklist: { gap: Spacing.two },
  checkRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  pressed: { opacity: 0.7 },
  listingHead: { flexDirection: "row", gap: Spacing.two, alignItems: "center" },
  listingLogo: { width: 56, height: 56, borderRadius: BorderRadius.md },
  listingName: { fontSize: 15, fontWeight: "700", flexShrink: 1 },
  listingBadges: { flexDirection: "row", gap: Spacing.two, marginTop: 2 },
  listingActions: { flexDirection: "row", gap: Spacing.two, marginTop: Spacing.two },
});
