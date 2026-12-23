/**
 * ManageBranchesScreen — dedicated branch/location management reached from
 * Manage Business rows and quick actions. Lists branches with address, map
 * pin and weekly-hours state plus edit/remove/add actions — the behaviour
 * that used to live inline on the Manage Business screen.
 */

import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "@/core/session/session-provider";
import { createDirectoryApi } from "../services/directory-api";
import type {
  BusinessBranch,
  BusinessDetail,
} from "../types/directory-types";
import { directoryErrorMessage } from "../utils/directory-errors";
import {
  formatAddress,
  formatHour,
  weekdayName,
} from "../utils/directory-format";
import {
  Card,
  DIRECTORY_GUTTER,
  DirectoryButton,
  DirectoryHeader,
  ErrorView,
  FeedbackBanner,
  SkeletonCards,
  type Feedback,
  StatusBadge,
} from "../components/directory-ui";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { appAlert } from "@/shared/components/alert-host";
import { Fonts } from "@/constants/theme";

export default function ManageBranchesScreen() {
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const { businessId } = useLocalSearchParams<{ businessId: string }>();
  const [detail, setDetail] = useState<BusinessDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api.detail(businessId!);
      if (!result.business.canManage) {
        setForbidden(true);
      } else {
        setDetail(result);
      }
      setError(null);
    } catch (loadError) {
      setError(directoryErrorMessage(loadError, "Branches unavailable."));
    } finally {
      setLoading(false);
    }
  }, [api, businessId]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load]),
  );

  const editBranchRoute = (locationId?: string) =>
    `/businesses/${businessId}/branch${locationId ? `?locationId=${locationId}` : ""}`;

  const deactivate = (branch: BusinessBranch) => {
    appAlert(
      "Remove branch",
      `Remove ${branch.locationName ?? formatAddress(branch.address) ?? "this branch"}? Customers will no longer see it.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            void (async () => {
              setBusy(true);
              try {
                await api.deactivateBranch(businessId!, branch.id);
                setFeedback({ tone: "success", message: "Branch removed." });
                await load();
              } catch (deactivateError) {
                setFeedback({
                  tone: "error",
                  message: directoryErrorMessage(deactivateError, "Couldn't remove the branch."),
                });
              } finally {
                setBusy(false);
              }
            })(),
        },
      ],
    );
  };

  if (loading && !detail) {
    return (
      <SafeAreaView
        style={[styles.screen, { backgroundColor: theme.background }]}
      >
        <DirectoryHeader
          title="Branches"
          onBack={() => router.back()}
        />
        <SkeletonCards />
      </SafeAreaView>
    );
  }
  if (error || !detail) {
    return (
      <SafeAreaView
        style={[styles.screen, { backgroundColor: theme.background }]}
      >
        <ErrorView
          title={forbidden ? "Restricted" : "Couldn't load branches"}
          message={forbidden
            ? "You don't have permission to manage this business."
            : error ?? "Business unavailable."}
          onRetry={forbidden ? undefined : () => void load()}
        />
      </SafeAreaView>
    );
  }

  const business = detail.business;
  const locations = detail.locations;
  return (
    <SafeAreaView
      style={[styles.screen, { backgroundColor: theme.background }]}
      edges={["top", "bottom"]}
    >
      <DirectoryHeader
        title="Branches & locations"
        subtitle={business.name}
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {feedback ? (
          <FeedbackBanner
            feedback={feedback}
            onDismiss={() => setFeedback(null)}
          />
        ) : null}
        {locations.map((location) => (
          <LocationCard
            key={location.id}
            location={location}
            busy={busy}
            onEdit={() => router.push(editBranchRoute(location.id) as never)}
            onRemove={() => deactivate(location)}
          />
        ))}
        {locations.length === 0 ? (
          <Card>
            <Text style={[styles.empty, { color: theme.textSecondary }]}>
              No branches yet — add the address customers should visit.
            </Text>
          </Card>
        ) : null}
        <DirectoryButton
          label="Add branch"
          icon="add"
          onPress={() => router.push(editBranchRoute() as never)}
          disabled={busy}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function LocationCard({
  location,
  busy,
  onEdit,
  onRemove,
}: {
  location: BusinessBranch;
  busy: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const theme = useTheme();
  const address = formatAddress(location.address);
  const subtitle = [
    address,
    location.address?.latitude == null
      ? "No map pin — add coordinates in edit"
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card>
      <View style={styles.locationHeader}>
        <View style={styles.locationInfo}>
          <Text style={[styles.locationTitle, { color: theme.text }]}>
            {location.locationName ?? address ?? "Branch"}
            {location.primary ? "  •  Primary" : ""}
          </Text>
          <Text style={[styles.meta, { color: theme.textSecondary }]}>
            {subtitle || "No address"}
          </Text>
          <Text style={[styles.meta, { color: theme.textSecondary }]}>
            {location.hours.length
              ? `${location.hours.filter((hour) => !hour.closed).length} days · ${hourSummary(location)}`
              : "No hours published"}
          </Text>
        </View>
        <StatusBadge
          status={location.active ? "ACTIVE" : "HIDDEN"}
          tone={location.active ? "success" : "neutral"}
          label={location.active ? "Active" : "Hidden"}
        />
      </View>
      <View style={styles.locationActions}>
        <Pressable
          accessibilityLabel={`Edit ${location.locationName ?? "branch"}`}
          disabled={busy}
          onPress={onEdit}
          style={styles.locationAction}
        >
          <Ionicons name="create-outline" size={18} color={theme.brand} />
          <Text style={[styles.locationActionText, { color: theme.brand }]}>
            Edit
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel={`Remove ${location.locationName ?? "branch"}`}
          disabled={busy}
          onPress={onRemove}
          style={styles.locationAction}
        >
          <Ionicons name="trash-outline" size={18} color={theme.error} />
          <Text style={[styles.locationActionText, { color: theme.error }]}>
            Remove
          </Text>
        </Pressable>
      </View>
    </Card>
  );
}

function hourSummary(location: BusinessBranch): string {
  const open = location.hours.filter((hour) => !hour.closed);
  if (!open.length) return "no open days";
  const first = open[0];
  return `${weekdayName(first.dayOfWeek).slice(0, 3)} ${formatHour(first)}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    paddingHorizontal: DIRECTORY_GUTTER,
    paddingBottom: Spacing.six,
    gap: Spacing.two,
  },
  empty: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 19, textAlign: "center" },
  locationHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: Spacing.two,
  },
  locationInfo: { flex: 1, gap: 2 },
  locationTitle: { fontSize: 15, fontFamily: Fonts.semiBold },
  meta: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 17 },
  locationActions: {
    flexDirection: "row",
    gap: Spacing.four,
    marginTop: Spacing.two,
  },
  locationAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 6,
  },
  locationActionText: { fontSize: 13, fontFamily: Fonts.semiBold },
});
