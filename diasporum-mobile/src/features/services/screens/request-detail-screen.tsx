import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type {
  ProviderResponse,
  ResponseType,
  ServiceEngagement,
  ServiceProvider,
  ServiceRequest,
} from "../types/service-marketplace-types";
import {
  ActionRow,
  LeadMarketplaceNotice,
  ScreenHeader,
  ServiceRequestImage,
  StatusBadge,
  serviceStyles,
} from "../components/service-ui";
import { LeadPurchaseCard } from "../components/lead-purchase-card";
import { formatBudget, formatServiceDate } from "../utils/service-format";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

function budgetLabel(request: ServiceRequest): string {
  return formatBudget(request.budgetMin, request.budgetMax, request.currencyCode) ?? "Open to quotes";
}

function dateLabel(value: string | null): string {
  return value ? formatServiceDate(value) : "Flexible";
}

export default function RequestDetailScreen() {
  const { id, providerId } = useLocalSearchParams<{
    id: string;
    providerId?: string;
  }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createServiceMarketplaceApi(apiClient), [apiClient]);
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [provider, setProvider] = useState<ServiceProvider | null>(null);
  const [ownResponse, setOwnResponse] = useState<ProviderResponse | null>(null);
  const [engagement, setEngagement] = useState<ServiceEngagement | null>(null);
  const [responseType, setResponseType] = useState<ResponseType>("INTEREST");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      const [detail, currentEngagement] = await Promise.all([
        api.request(id),
        api.requestEngagement(id).catch((cause) => {
          if (ApiError.isApiError(cause) && cause.isNotFound) return null;
          throw cause;
        }),
      ]);
      setRequest(detail);
      setEngagement(currentEngagement);
      if (providerId && !detail.canManage) {
        const [providerDetail, responsePage] = await Promise.all([
          api.provider(providerId),
          api.requestResponses(id).catch((cause) => {
            if (ApiError.isApiError(cause) && cause.isNotFound)
              return { items: [], nextCursor: null };
            throw cause;
          }),
        ]);
        setProvider(providerDetail);
        setOwnResponse(
          responsePage.items.find((r) => r.serviceProviderId === providerId) ?? null,
        );
      } else {
        setProvider(null);
        setOwnResponse(null);
      }
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.isNotFound
            ? "This job is no longer available."
            : cause.userMessage
          : "Could not load the job.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, id, providerId]);

  useEffect(() => {
    const task = setTimeout(() => void load(), 0);
    return () => clearTimeout(task);
  }, [load]);

  async function action(work: () => Promise<ServiceRequest>) {
    if (acting) return;
    setActing(true);
    try {
      setRequest(await work());
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "That action failed. Please try again.");
    } finally {
      setActing(false);
    }
  }

  function confirmPublish() {
    if (!request) return;
    Alert.alert(
      "Publish your request?",
      "Nearby providers in this category will be able to see it. Publishing uses one job post from your plan. If it fails, your draft is kept.",
      [
        { text: "Not yet", style: "cancel" },
        { text: "Publish", onPress: () => void action(() => api.publish(request.id)) },
      ],
    );
  }

  function confirmRepost() {
    if (!request) return;
    Alert.alert(
      "Repost as a new job?",
      "This closes the current round and opens a fresh job so new providers can respond. Existing quotes, unlocked leads and conversations stay on this request. Reposting uses one job post from your plan.",
      [
        { text: "Keep this job", style: "cancel" },
        {
          text: "Repost",
          onPress: () => {
            setActing(true);
            void api
              .repost(request.id)
              .then((reposted) => {
                setError(null);
                router.replace(`/(app)/services/requests/${reposted.id}` as never);
              })
              .catch((cause) =>
                setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not repost the job."),
              )
              .finally(() => setActing(false));
          },
        },
      ],
    );
  }

  function confirmClose() {
    if (!request) return;
    Alert.alert("Close this job?", "Providers will no longer be able to respond. You can repost it later.", [
      { text: "Keep open", style: "cancel" },
      { text: "Close job", onPress: () => void action(() => api.close(request.id)) },
    ]);
  }

  function confirmCancel() {
    if (!request) return;
    Alert.alert("Cancel this request?", "Providers will no longer be able to respond. This can't be undone.", [
      { text: "Keep request", style: "cancel" },
      { text: "Cancel request", style: "destructive", onPress: () => void action(() => api.cancel(request.id)) },
    ]);
  }

  async function submitResponse() {
    if (!request || !provider || !message.trim() || acting) return;
    setActing(true);
    try {
      setOwnResponse(await api.respond(request.id, provider.id, responseType, message.trim()));
      setMessage("");
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not send your response.");
    } finally {
      setActing(false);
    }
  }

  function report() {
    if (!request) return;
    Alert.alert("Report this job?", "Our moderators will review it.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Report",
        style: "destructive",
        onPress: () => {
          void api
            .report("SERVICE_REQUEST", request.id, "OTHER", "Reported from request details")
            .then(() => Alert.alert("Thanks — report submitted", "We'll review this job shortly."))
            .catch((cause) =>
              setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not report this job."),
            );
        },
      },
    ]);
  }

  const canRespond = Boolean(
    request?.status === "OPEN" &&
      provider?.status === "ACTIVE" &&
      provider.onboardingStatus === "APPROVED" &&
      !request?.canManage,
  );
  const go = (path: string) => router.push(path as never);

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader back menu title={request?.canManage ? "Your request" : "Job details"} />
        {loading ? (
          <LoadingScreen />
        ) : !request ? (
          <ErrorState
            message={error ?? "This job is no longer available."}
            onRetry={() => {
              setLoading(true);
              void load();
            }}
          />
        ) : (
          <KeyboardAvoidingView
            style={serviceStyles.keyboard}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  tintColor={theme.primary}
                  onRefresh={() => {
                    setRefreshing(true);
                    void load();
                  }}
                />
              }
            >
              {/* Hero */}
              <View style={[styles.hero, { backgroundColor: theme.primarySurface }]}>
                <View style={styles.heroTop}>
                  <View style={[styles.categoryPill, { backgroundColor: theme.background }]}>
                    <Ionicons name="pricetag-outline" size={13} color={theme.primary} />
                    <ThemedText type="small" style={{ color: theme.primary, fontWeight: "700" }} numberOfLines={1}>
                      {request.categoryDisplayName}
                    </ThemedText>
                  </View>
                  <StatusBadge status={request.status} />
                </View>
                <ThemedText type="title" style={styles.heroTitle}>
                  {request.title}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {request.canManage ? "Posted by you" : `Requested by ${request.customerDisplayName}`}
                  {request.publishedAt ? ` · ${new Date(request.publishedAt).toLocaleDateString()}` : ""}
                </ThemedText>
              </View>

              {error ? (
                <View accessibilityRole="alert" style={[styles.banner, { backgroundColor: theme.errorSurface }]}>
                  <Ionicons name="alert-circle-outline" size={18} color={theme.error} />
                  <ThemedText type="small" style={[styles.flex, { color: theme.error }]}>
                    {error}
                  </ThemedText>
                </View>
              ) : null}

              {/* Key facts */}
              <View style={[styles.facts, { borderColor: theme.border }]}>
                <Fact icon="cash-outline" label="Budget" value={budgetLabel(request)} />
                <Fact icon="calendar-outline" label="Preferred date" value={dateLabel(request.preferredDate)} />
                {request.distanceMeters != null && !request.canManage ? (
                  <Fact
                    icon="navigate-outline"
                    label="Distance"
                    value={`About ${Math.round(request.distanceMeters / 1000)} km away`}
                  />
                ) : null}
                {request.expiresAt ? (
                  <Fact
                    icon="time-outline"
                    label={request.status === "EXPIRED" ? "Expired" : "Open until"}
                    value={dateLabel(request.expiresAt)}
                  />
                ) : null}
                {engagement ? (
                  <Fact icon="construct-outline" label="Service progress" value={engagement.status.replace(/_/g, " ").toLowerCase()} />
                ) : null}
              </View>

              <View style={styles.section}>
                <ThemedText type="smallBold">About the job</ThemedText>
                <ThemedText style={styles.description}>{request.description}</ThemedText>
                {request.mediaIds.length ? (
                  <View style={styles.media}>
                    {request.mediaIds.map((mediaId) => (
                      <ServiceRequestImage key={mediaId} client={apiClient} requestId={request.id} mediaId={mediaId} />
                    ))}
                  </View>
                ) : null}
                {request.repostedFromRequestId ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    This is a fresh round of an earlier request. Quotes and unlocked leads from the earlier round stay there.
                  </ThemedText>
                ) : null}
              </View>

              {/* Customer (owner) */}
              {request.canManage ? (
                <View style={styles.section}>
                  {request.status === "DRAFT" ? (
                    <View style={[styles.callout, { backgroundColor: theme.warningSurface }]}>
                      <ThemedText type="smallBold" style={{ color: theme.warning }}>
                        Draft — not visible to providers yet
                      </ThemedText>
                      <PrimaryButton label="Publish request" loading={acting} onPress={confirmPublish} />
                    </View>
                  ) : (
                    <PrimaryButton
                      label="View provider responses"
                      onPress={() => go(`/(app)/services/requests/${request.id}/responses`)}
                    />
                  )}
                  <View style={[styles.list, { borderColor: theme.border }]}>
                    {["DRAFT", "OPEN", "PAUSED"].includes(request.status) ? (
                      <ActionRow
                        icon="create-outline"
                        label={request.status === "DRAFT" ? "Edit draft" : "Edit request"}
                        onPress={() => go(`/(app)/services/requests/${request.id}/edit`)}
                      />
                    ) : null}
                    <ActionRow
                      icon="people-outline"
                      label="Find matching providers"
                      detail="Providers near you in this category"
                      onPress={() => go(`/(app)/services/requests/${request.id}/providers`)}
                    />
                    <ActionRow
                      icon="document-text-outline"
                      label="Quotes and progress"
                      detail="Compare quotes and track the work"
                      onPress={() => go(`/(app)/services/requests/${request.id}/quotes`)}
                    />
                    {request.status === "OPEN" ? (
                      <ActionRow
                        icon="pause-circle-outline"
                        label="Pause request"
                        detail="Temporarily hide it from providers"
                        onPress={() => void action(() => api.pause(request.id))}
                      />
                    ) : null}
                    {request.status === "PAUSED" ? (
                      <ActionRow
                        icon="play-circle-outline"
                        label="Resume request"
                        onPress={() => void action(() => api.resume(request.id))}
                      />
                    ) : null}
                    {!engagement && ["OPEN", "PAUSED", "CLOSED", "EXPIRED"].includes(request.status) ? (
                      <ActionRow
                        icon="refresh-outline"
                        label="Repost for new providers"
                        onPress={confirmRepost}
                      />
                    ) : null}
                    {["OPEN", "PAUSED"].includes(request.status) ? (
                      <ActionRow icon="lock-closed-outline" label="Close job" onPress={confirmClose} />
                    ) : null}
                    {["DRAFT", "OPEN", "PAUSED"].includes(request.status) ? (
                      <ActionRow icon="close-circle-outline" label="Cancel request" danger onPress={confirmCancel} />
                    ) : null}
                  </View>
                </View>
              ) : null}

              {/* Provider */}
              {provider ? (
                <View style={styles.section}>
                  <ThemedText type="small" themeColor="textSecondary">
                    Working as <ThemedText type="smallBold">{provider.displayName}</ThemedText>
                  </ThemedText>
                  <LeadPurchaseCard
                    requestId={request.id}
                    customerUserId={request.customerUserId}
                    customerDisplayName={request.customerDisplayName}
                    provider={provider}
                  />

                  {ownResponse ? (
                    <View style={[styles.callout, { backgroundColor: theme.backgroundElement }]}>
                      <View style={styles.rowBetween}>
                        <ThemedText type="smallBold">Your response</ThemedText>
                        <StatusBadge status={ownResponse.status} />
                      </View>
                      <ThemedText type="small" themeColor="textSecondary" numberOfLines={3}>
                        {ownResponse.message}
                      </ThemedText>
                      <PrimaryButton
                        label="Manage response"
                        variant="secondary"
                        onPress={() => go(`/(app)/services/requests/${request.id}/responses?providerId=${provider.id}`)}
                      />
                    </View>
                  ) : canRespond ? (
                    <View style={[styles.callout, { backgroundColor: theme.backgroundElement }]}>
                      <ThemedText type="smallBold">Send a free response</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        Introduce yourself — the customer can accept and contact you. Responding doesn’t use lead credits.
                      </ThemedText>
                      <View style={[styles.segment, { backgroundColor: theme.background, borderColor: theme.border }]}>
                        {(["INTEREST", "CONTACT"] as ResponseType[]).map((type) => {
                          const selected = responseType === type;
                          return (
                            <Pressable
                              key={type}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              onPress={() => setResponseType(type)}
                              style={[styles.segmentItem, selected && { backgroundColor: theme.primary }]}
                            >
                              <ThemedText
                                type="smallBold"
                                style={{ color: selected ? theme.background : theme.textSecondary }}
                              >
                                {type === "INTEREST" ? "I'm interested" : "Please contact me"}
                              </ThemedText>
                            </Pressable>
                          );
                        })}
                      </View>
                      <TextInput
                        accessibilityLabel="Your message to the customer"
                        placeholder="Explain how you can help, your availability and experience"
                        placeholderTextColor={theme.textSecondary}
                        value={message}
                        onChangeText={setMessage}
                        multiline
                        maxLength={4000}
                        style={[
                          serviceStyles.input,
                          serviceStyles.multiline,
                          { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                        ]}
                      />
                      <ThemedText type="small" themeColor="textSecondary" style={styles.counter}>
                        {message.length}/4000
                      </ThemedText>
                      <PrimaryButton
                        label="Send response"
                        loading={acting}
                        disabled={!message.trim()}
                        onPress={() => void submitResponse()}
                      />
                    </View>
                  ) : null}

                  <View style={[styles.list, { borderColor: theme.border }]}>
                    <ActionRow
                      icon="document-text-outline"
                      label="Quotes and service progress"
                      detail="Send a quote or update the work"
                      onPress={() => go(`/(app)/services/requests/${request.id}/quotes?providerId=${provider.id}`)}
                    />
                    <ActionRow
                      icon="key-outline"
                      label="All purchased leads"
                      onPress={() => go("/(app)/services/leads")}
                    />
                  </View>
                </View>
              ) : null}

              <LeadMarketplaceNotice />
              {!request.canManage ? (
                <PrimaryButton label="Report this job" variant="ghost" onPress={report} />
              ) : null}
            </ScrollView>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function Fact({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.fact}>
      <View style={[styles.factIcon, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name={icon} size={16} color={theme.primary} />
      </View>
      <View style={styles.flex}>
        <ThemedText type="small" themeColor="textSecondary">
          {label}
        </ThemedText>
        <ThemedText type="smallBold" style={styles.capitalize}>
          {value}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
    paddingBottom: Spacing.six,
  },
  hero: { borderRadius: BorderRadius.xl, padding: Spacing.four - 4, gap: Spacing.two },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: Spacing.two },
  heroTitle: { fontSize: 26, lineHeight: 32 },
  categoryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    flexShrink: 1,
  },
  banner: {
    flexDirection: "row",
    gap: Spacing.two,
    padding: Spacing.two + 4,
    borderRadius: BorderRadius.md,
    alignItems: "flex-start",
  },
  facts: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  fact: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 4 },
  factIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  capitalize: { textTransform: "capitalize" },
  section: { gap: Spacing.three },
  description: { lineHeight: 22 },
  media: { gap: Spacing.two },
  callout: { borderRadius: BorderRadius.lg, padding: Spacing.three, gap: Spacing.two + 4 },
  list: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  segment: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    padding: 3,
  },
  segmentItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: Spacing.two,
    borderRadius: BorderRadius.full,
  },
  counter: { alignSelf: "flex-end" },
  flex: { flex: 1 },
});
