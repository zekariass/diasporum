import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { FormInput } from "@/shared/components/form-input";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { createMessagingApi } from "@/features/messaging/services/messaging-api";
import {
  createServiceMarketplaceApi,
  type ServiceMarketplaceApi,
} from "../services/service-marketplace-api";
import type {
  LeadAccess,
  ProviderResponse,
  ResponseType,
  ServiceRequest,
} from "../types/service-marketplace-types";
import {
  ActionRow,
  Avatar,
  ButtonRow,
  Card,
  Chip,
  CollectionState,
  InlineAlert,
  ListFooterLoader,
  MetaItem,
  ScreenHeader,
  ServiceButton,
  StatusBadge,
  serviceStyles,
} from "../components/service-ui";
import { formatMoney, statusLabel, timeAgo } from "../utils/service-format";

export default function ResponseCollectionScreen() {
  const { id, providerId } = useLocalSearchParams<{
    id?: string;
    providerId?: string;
  }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(
    () => createServiceMarketplaceApi(apiClient),
    [apiClient],
  );
  const [request, setRequest] = useState<ServiceRequest | null>(null);
  const [items, setItems] = useState<ProviderResponse[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  const load = useCallback(
    async (nextCursor?: string) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      if (nextCursor) setLoadingMore(true);
      try {
        if (id) {
          const [detail, page] = await Promise.all([
            nextCursor ? Promise.resolve(null) : api.request(id),
            api.requestResponses(id, nextCursor),
          ]);
          if (detail) setRequest(detail);
          setItems((current) =>
            nextCursor ? mergeResponses(current, page.items) : page.items,
          );
          setCursor(page.nextCursor);
        } else {
          const page = await api.myResponses(providerId, nextCursor);
          setItems((current) =>
            nextCursor ? mergeResponses(current, page.items) : page.items,
          );
          setCursor(page.nextCursor);
        }
        setError(null);
      } catch (cause) {
        setError(
          ApiError.isApiError(cause)
            ? cause.userMessage
            : "Could not load provider responses.",
        );
      } finally {
        loadingRef.current = false;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [api, id, providerId],
  );

  useEffect(() => {
    const task = setTimeout(() => {
      setLoading(true);
      void load();
    }, 0);
    return () => clearTimeout(task);
  }, [load]);

  const workspace = !id && Boolean(providerId);
  const title = id
    ? "Responses"
    : workspace
      ? "Provider workspace"
      : "My responses";
  const subtitle = id
    ? request?.title
    : workspace
      ? "Your responses and next jobs"
      : "Responses from all your provider profiles";

  const header = workspace ? (
    <Card>
      <ThemedText style={styles.cardHeading}>Your workspace</ThemedText>
      <View>
        <ActionRow
          icon="megaphone-outline"
          label="Find open requests"
          detail="Jobs matching your services and area"
          onPress={() =>
            router.push(
              `/(app)/services/requests/discover?providerId=${providerId}` as never,
            )
          }
        />
        <ActionRow
          icon="storefront-outline"
          label="Provider profile"
          detail="Status, services and reviews"
          onPress={() =>
            router.push(`/(app)/services/providers/${providerId}` as never)
          }
        />
        <ActionRow
          icon="key-outline"
          label="Purchased leads"
          detail="Requests you unlocked contact details for"
          onPress={() => router.push("/(app)/services/leads" as never)}
        />
      </View>
    </Card>
  ) : id && request ? (
    <Card tone="muted">
      <View style={styles.rowBetween}>
        <ThemedText type="smallBold" style={[styles.flex, { color: theme.primary }]} numberOfLines={1}>
          {request.categoryDisplayName}
        </ThemedText>
        <StatusBadge status={request.status} />
      </View>
      <ThemedText style={styles.requestTitle} numberOfLines={2}>
        {request.title}
      </ThemedText>
      {request.canManage ? (
        <ThemedText type="small" themeColor="textSecondary">
          Accept the responses you want to continue with. Compare quotes
          before you commit.
        </ThemedText>
      ) : null}
    </Card>
  ) : null;

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader back menu title={title} subtitle={subtitle} />
        <KeyboardAvoidingView
          style={serviceStyles.keyboard}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <ResponseItem
                response={item}
                api={api}
                request={request}
                providerId={providerId}
                onUpdated={(updated) =>
                  setItems((current) =>
                    current.map((entry) =>
                      entry.id === updated.id ? updated : entry,
                    ),
                  )
                }
              />
            )}
            contentContainerStyle={serviceStyles.content}
            ListHeaderComponent={
              header ? <View style={serviceStyles.actions}>{header}</View> : undefined
            }
            ListEmptyComponent={
              <CollectionState
                loading={loading}
                error={error}
                empty={!loading && !error}
                emptyIcon="chatbubbles-outline"
                emptyText={
                  id
                    ? "No responses yet"
                    : workspace
                      ? "No responses sent yet"
                      : "You haven't responded to any requests"
                }
                emptyHint={
                  id
                    ? "Approved providers near you will respond here. You'll get a notification when they do."
                    : "Find open requests that match your services and send your first response."
                }
                actionLabel={id ? undefined : "Find open requests"}
                actionIcon="megaphone-outline"
                onAction={
                  id
                    ? undefined
                    : () =>
                        router.push(
                          `/(app)/services/requests/discover${providerId ? `?providerId=${providerId}` : ""}` as never,
                        )
                }
                onRetry={() => {
                  setLoading(true);
                  void load();
                }}
              />
            }
            ListFooterComponent={
              <>
                {items.length && error ? <InlineAlert message={error} /> : null}
                <ListFooterLoader visible={loadingMore} />
              </>
            }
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
            onEndReachedThreshold={0.4}
            onEndReached={() => {
              if (cursor && !loadingRef.current) void load(cursor);
            }}
          />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

export function mergeResponses(
  current: ProviderResponse[],
  incoming: ProviderResponse[],
) {
  const ids = new Set(current.map((item) => item.id));
  return [...current, ...incoming.filter((item) => !ids.has(item.id))];
}

type ResponseAction = "accept" | "decline" | "withdraw" | "save" | "chat";

function ResponseItem({
  response,
  api,
  request,
  providerId,
  onUpdated,
}: {
  response: ProviderResponse;
  api: ServiceMarketplaceApi;
  request: ServiceRequest | null;
  providerId?: string;
  onUpdated: (response: ProviderResponse) => void;
}) {
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const messaging = useMemo(() => createMessagingApi(apiClient), [apiClient]);
  const [editing, setEditing] = useState(false);
  const [responseType, setResponseType] = useState<ResponseType>(
    response.responseType,
  );
  const [message, setMessage] = useState(response.message);
  const [lead, setLead] = useState<LeadAccess | null>(null);
  const [acting, setActing] = useState<ResponseAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const customer = Boolean(request?.canManage);
  const provider = Boolean(request && providerId && !request.canManage);

  useEffect(() => {
    let active = true;
    if (customer && request) {
      api
        .requestLead(request.id, response.serviceProviderId)
        .then((value) => {
          if (active) setLead(value);
        })
        .catch(() => {
          if (active) setLead(null);
        });
    }
    return () => {
      active = false;
    };
  }, [api, customer, request, response.serviceProviderId]);

  async function action(
    key: ResponseAction,
    work: () => Promise<ProviderResponse>,
  ) {
    if (acting) return;
    setActing(key);
    try {
      const updated = await work();
      onUpdated(updated);
      setMessage(updated.message);
      setResponseType(updated.responseType);
      setEditing(false);
      setError(null);
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "The response action failed.",
      );
    } finally {
      setActing(null);
    }
  }

  function confirmWithdraw() {
    Alert.alert(
      "Withdraw this response?",
      "The customer will no longer see your response.",
      [
        { text: "Keep response", style: "cancel" },
        {
          text: "Withdraw",
          style: "destructive",
          onPress: () =>
            void action("withdraw", () => api.withdrawResponse(response.id)),
        },
      ],
    );
  }

  async function openCustomerChat() {
    if (!request || !lead?.chatEnabled || lead.status !== "ACTIVE" || acting)
      return;
    setActing("chat");
    try {
      const providerDetail = await api.provider(response.serviceProviderId);
      const conversation = await messaging.createConversation({
        contextType: "SERVICE_REQUEST",
        contextId: request.id,
        ...(providerDetail.businessAccountId
          ? { recipientBusinessAccountId: providerDetail.businessAccountId }
          : { recipientUserId: response.respondedByUserId }),
      });
      router.push(`/(app)/messages/${conversation.id}` as never);
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not open the service conversation.",
      );
    } finally {
      setActing(null);
    }
  }

  const busy = acting !== null;
  const requestRoute = `/(app)/services/requests/${response.serviceRequestId}?providerId=${response.serviceProviderId}`;
  const edited = response.updatedAt !== response.createdAt;

  return (
    <Card>
      <View style={styles.header}>
        <Avatar name={response.providerDisplayName} size={42} />
        <View style={styles.flex}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {response.providerDisplayName}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {timeAgo(response.createdAt)}
            {edited ? " · edited" : ""}
          </ThemedText>
        </View>
        <StatusBadge status={response.status} />
      </View>
      <View style={styles.badges}>
        <StatusBadge
          status={response.responseType}
          icon={
            response.responseType === "CONTACT"
              ? "call-outline"
              : "hand-right-outline"
          }
        />
      </View>

      {editing ? (
        <View style={styles.stack}>
          <View style={styles.chips}>
            {(["INTEREST", "CONTACT"] as const).map((type) => (
              <Chip
                key={type}
                label={statusLabel(type)}
                selected={responseType === type}
                onPress={() => setResponseType(type)}
              />
            ))}
          </View>
          <FormInput
            label={`Edit response to ${response.providerDisplayName}`}
            value={message}
            onChangeText={setMessage}
            multiline
            maxLength={4000}
            hint={`${message.length}/4000`}
          />
          <ButtonRow>
            <ServiceButton
              label="Save response"
              size="sm"
              loading={acting === "save"}
              disabled={busy || !message.trim()}
              onPress={() =>
                void action("save", () =>
                  api.updateResponse(
                    response.id,
                    response.serviceProviderId,
                    responseType,
                    message.trim(),
                  ),
                )
              }
              style={styles.rowButton}
            />
            <ServiceButton
              label="Cancel"
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() => {
                setEditing(false);
                setMessage(response.message);
                setResponseType(response.responseType);
              }}
              style={styles.rowButton}
            />
          </ButtonRow>
        </View>
      ) : (
        <ThemedText style={styles.message}>{response.message}</ThemedText>
      )}

      {response.quotedAmount != null ? (
        <MetaItem
          icon="pricetag-outline"
          label={`Indicative price ${formatMoney(response.quotedAmount, response.currencyCode)}`}
        />
      ) : null}

      <InlineAlert message={error} />

      {customer && response.status === "SENT" ? (
        <ButtonRow>
          <ServiceButton
            label="Accept response"
            loading={acting === "accept"}
            disabled={busy}
            onPress={() =>
              void action("accept", () => api.acceptResponse(response.id))
            }
            style={styles.rowButton}
          />
          <ServiceButton
            label="Decline response"
            variant="outline"
            loading={acting === "decline"}
            disabled={busy}
            onPress={() =>
              void action("decline", () => api.declineResponse(response.id))
            }
            style={styles.rowButton}
          />
        </ButtonRow>
      ) : null}

      {provider && request?.status === "OPEN" && !editing ? (
        <ButtonRow>
          <ServiceButton
            label="Revise response"
            size="sm"
            variant="secondary"
            icon="create-outline"
            disabled={busy}
            onPress={() => setEditing(true)}
            style={styles.rowButton}
          />
          {response.status === "SENT" ? (
            <ServiceButton
              label="Withdraw"
              size="sm"
              variant="danger"
              loading={acting === "withdraw"}
              disabled={busy}
              accessibilityLabel="Withdraw response"
              onPress={confirmWithdraw}
              style={styles.rowButton}
            />
          ) : null}
        </ButtonRow>
      ) : null}

      <View style={[styles.links, { borderTopColor: theme.border }]}>
        {customer && lead?.status === "ACTIVE" && lead.chatEnabled ? (
          <ServiceButton
            label="Message provider"
            size="sm"
            variant="secondary"
            icon="chatbubble-ellipses-outline"
            loading={acting === "chat"}
            disabled={busy}
            onPress={() => void openCustomerChat()}
          />
        ) : null}
        <ServiceButton
          label="View profile"
          size="sm"
          variant="ghost"
          icon="person-outline"
          onPress={() =>
            router.push(
              `/(app)/services/providers/${response.serviceProviderId}` as never,
            )
          }
        />
        {customer ? (
          <ServiceButton
            label="Compare quotes"
            size="sm"
            variant="ghost"
            icon="git-compare-outline"
            onPress={() =>
              router.push(
                `/(app)/services/requests/${response.serviceRequestId}/quotes` as never,
              )
            }
          />
        ) : null}
        {provider ? (
          <ServiceButton
            label="Manage lead access and contact"
            size="sm"
            variant="ghost"
            icon="key-outline"
            onPress={() => router.push(requestRoute as never)}
          />
        ) : null}
        {!request ? (
          <ServiceButton
            label="Open request"
            size="sm"
            variant="ghost"
            icon="document-text-outline"
            accessibilityLabel="Open service request"
            onPress={() => router.push(requestRoute as never)}
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stack: { gap: Spacing.three },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  cardHeading: { fontSize: 17, lineHeight: 23, fontWeight: "800" },
  requestTitle: { fontSize: 18, lineHeight: 24, fontWeight: "800" },
  header: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 4 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  message: { fontSize: 15, lineHeight: 22 },
  rowButton: { flexGrow: 1, flexBasis: 140 },
  links: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: Spacing.one,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    marginHorizontal: -Spacing.two,
  },
});
