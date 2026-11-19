import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput } from "@/shared/components/form-input";
import { DatePickerField } from "@/shared/components/date-picker-field";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type {
  EngagementAction,
  QuoteInput,
  QuoteItemInput,
  ServiceConfiguration,
  ServiceEngagement,
  ServiceProvider,
  ServiceQuote,
  ServiceRequest,
} from "../types/service-marketplace-types";
import {
  Avatar,
  ButtonRow,
  Card,
  Chip,
  EmptyState,
  InlineAlert,
  MetaItem,
  Notice,
  ScreenHeader,
  SectionLabel,
  SectionTitle,
  ServiceButton,
  StatusBadge,
  StepTracker,
  serviceStyles,
} from "../components/service-ui";
import {
  durationUnitLabel,
  endOfLocalDayIso,
  formatBudget,
  formatDuration,
  formatMoney,
  formatServiceDate,
  timeAgo,
  toLocalDateOnly,
} from "../utils/service-format";

export interface QuoteFormState {
  supersedesQuoteId?: string;
  title: string;
  scopeOfWork: string;
  amount: string;
  currencyCode: string;
  durationValue: string;
  durationUnit: "" | "HOUR" | "DAY" | "WEEK" | "MONTH";
  validUntil: string;
  inclusions: string;
  exclusions: string;
  termsAndConditions: string;
  items: QuoteItemInput[];
}

const EMPTY_FORM: QuoteFormState = {
  title: "",
  scopeOfWork: "",
  amount: "",
  currencyCode: "USD",
  durationValue: "",
  durationUnit: "",
  validUntil: "",
  inclusions: "",
  exclusions: "",
  termsAndConditions: "",
  items: [],
};

const DURATION_UNITS = ["HOUR", "DAY", "WEEK", "MONTH"] as const;
const ENGAGEMENT_STEPS = [
  "Accepted",
  "In progress",
  "Awaiting confirmation",
  "Completed",
];

export function validateQuoteForm(form: QuoteFormState): string | null {
  if (!form.title.trim() || !form.scopeOfWork.trim())
    return "Add a quote title and scope of work.";
  const amount = Number(form.amount);
  if (!Number.isFinite(amount) || amount < 0)
    return "Enter a valid quote amount.";
  if (!/^[A-Za-z]{3}$/.test(form.currencyCode))
    return "Use a three-letter quote currency.";
  if (
    form.durationValue &&
    (!Number.isInteger(Number(form.durationValue)) ||
      Number(form.durationValue) < 1 ||
      !form.durationUnit)
  ) {
    return "Add a whole-number duration and select its unit.";
  }
  if (!form.durationValue && form.durationUnit)
    return "Add an estimated duration value.";
  if (
    form.validUntil &&
    (!Number.isFinite(Date.parse(form.validUntil)) ||
      Date.parse(form.validUntil) <= Date.now())
  ) {
    return "Quote validity must be a future ISO date/time.";
  }
  if (form.items.length > 50)
    return "A quote can contain at most 50 line items.";
  for (const item of form.items) {
    if (
      !item.description.trim() ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      !Number.isFinite(item.unitAmount) ||
      item.unitAmount < 0
    )
      return "Complete every quote line item.";
  }
  if (form.items.length) {
    const itemTotal = form.items.reduce(
      (sum, item) => sum + item.quantity * item.unitAmount,
      0,
    );
    if (Math.round(itemTotal * 100) !== Math.round(amount * 100))
      return "Line items must add up to the quote amount.";
  }
  return null;
}

export function toQuoteInput(
  serviceProviderId: string,
  form: QuoteFormState,
): QuoteInput {
  return {
    serviceProviderId,
    ...(form.supersedesQuoteId
      ? { supersedesQuoteId: form.supersedesQuoteId }
      : {}),
    title: form.title.trim(),
    scopeOfWork: form.scopeOfWork.trim(),
    amount: Number(form.amount),
    currencyCode: form.currencyCode.toUpperCase(),
    ...(form.durationValue
      ? {
          estimatedDurationValue: Number(form.durationValue),
          estimatedDurationUnit: form.durationUnit || undefined,
        }
      : {}),
    ...(form.validUntil
      ? { validUntil: new Date(form.validUntil).toISOString() }
      : {}),
    ...(form.inclusions.trim() ? { inclusions: form.inclusions.trim() } : {}),
    ...(form.exclusions.trim() ? { exclusions: form.exclusions.trim() } : {}),
    ...(form.termsAndConditions.trim()
      ? { termsAndConditions: form.termsAndConditions.trim() }
      : {}),
    items: form.items,
  };
}

/** Engagement status → StepTracker position (+ whether it is blocked). */
function engagementProgress(engagement: ServiceEngagement): {
  current: number;
  failed: boolean;
} {
  switch (engagement.status) {
    case "ACCEPTED":
      return { current: 0, failed: false };
    case "IN_PROGRESS":
      return { current: 1, failed: false };
    case "COMPLETION_SUBMITTED":
      return { current: 2, failed: false };
    case "COMPLETED":
      return { current: 3, failed: false };
    case "ISSUE_RAISED":
      return {
        current: engagement.completionSubmittedAt ? 2 : 1,
        failed: true,
      };
    default:
      return {
        current: engagement.completionSubmittedAt
          ? 2
          : engagement.startedAt
            ? 1
            : 0,
        failed: true,
      };
  }
}

type ActingKey = string | null;

export default function QuoteCollectionScreen() {
  const { id, providerId } = useLocalSearchParams<{
    id: string;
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
  const [provider, setProvider] = useState<ServiceProvider | null>(null);
  const [configuration, setConfiguration] =
    useState<ServiceConfiguration | null>(null);
  const [quotes, setQuotes] = useState<ServiceQuote[]>([]);
  const [engagement, setEngagement] = useState<ServiceEngagement | null>(null);
  const [form, setForm] = useState<QuoteFormState>(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [itemDraft, setItemDraft] = useState({
    description: "",
    quantity: "1",
    unitLabel: "",
    unitAmount: "",
  });
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [issueOpen, setIssueOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [acting, setActing] = useState<ActingKey>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [itemError, setItemError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [detail, quoteItems, currentEngagement, config, currentProvider] =
        await Promise.all([
          api.request(id),
          api.requestQuotes(id),
          api.requestEngagement(id).catch((cause) => {
            if (ApiError.isApiError(cause) && cause.isNotFound) return null;
            throw cause;
          }),
          api.configuration(),
          providerId ? api.provider(providerId) : Promise.resolve(null),
        ]);
      setRequest(detail);
      setQuotes(quoteItems);
      setEngagement(currentEngagement);
      setConfiguration(config);
      setProvider(currentProvider);
      setForm((current) =>
        current === EMPTY_FORM
          ? { ...EMPTY_FORM, currencyCode: detail.currencyCode ?? "USD" }
          : current,
      );
      setError(null);
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not load quotes and service progress.",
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

  function patch(value: Partial<QuoteFormState>) {
    setForm((current) => ({ ...current, ...value }));
  }

  function closeForm() {
    setShowForm(false);
    setFormError(null);
    setItemError(null);
    if (form.supersedesQuoteId) {
      setForm({ ...EMPTY_FORM, currencyCode: request?.currencyCode ?? "USD" });
    }
  }

  async function submitQuote() {
    if (!request || !provider || acting) return;
    const validation = validateQuoteForm(form);
    if (validation) {
      setFormError(validation);
      return;
    }
    setActing("submit");
    setFormError(null);
    try {
      await api.submitQuote(request.id, toQuoteInput(provider.id, form));
      setForm({ ...EMPTY_FORM, currencyCode: form.currencyCode });
      setShowForm(false);
      setShowMore(false);
      await load();
    } catch (cause) {
      setFormError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not send the quote.",
      );
    } finally {
      setActing(null);
    }
  }

  function revise(quote: ServiceQuote) {
    setForm({
      supersedesQuoteId: quote.id,
      title: quote.title,
      scopeOfWork: quote.scopeOfWork,
      amount: String(quote.amount),
      currencyCode: quote.currencyCode,
      durationValue: String(quote.estimatedDurationValue ?? ""),
      durationUnit: quote.estimatedDurationUnit ?? "",
      validUntil: quote.validUntil ?? "",
      inclusions: quote.inclusions ?? "",
      exclusions: quote.exclusions ?? "",
      termsAndConditions: quote.termsAndConditions ?? "",
      items: quote.items.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        ...(item.unitLabel ? { unitLabel: item.unitLabel } : {}),
        unitAmount: item.unitAmount,
      })),
    });
    setShowMore(
      Boolean(quote.inclusions || quote.exclusions || quote.termsAndConditions),
    );
    setFormError(null);
    setShowForm(true);
  }

  function addItem() {
    const item = {
      description: itemDraft.description.trim(),
      quantity: Number(itemDraft.quantity),
      ...(itemDraft.unitLabel.trim()
        ? { unitLabel: itemDraft.unitLabel.trim() }
        : {}),
      unitAmount: Number(itemDraft.unitAmount),
    };
    if (
      !item.description ||
      !itemDraft.unitAmount.trim() ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      !Number.isFinite(item.unitAmount) ||
      item.unitAmount < 0
    ) {
      setItemError(
        "Add a description, a positive quantity, and a valid unit price.",
      );
      return;
    }
    patch({ items: [...form.items, item] });
    setItemDraft({
      description: "",
      quantity: "1",
      unitLabel: "",
      unitAmount: "",
    });
    setItemError(null);
  }

  async function quoteAction(
    key: string,
    work: () => Promise<ServiceQuote | ServiceEngagement>,
  ): Promise<boolean> {
    if (acting) return false;
    setActing(key);
    try {
      const result = await work();
      if ("acceptedQuoteId" in result) setEngagement(result);
      setError(null);
      await load();
      return true;
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "The quote action failed.",
      );
      return false;
    } finally {
      setActing(null);
    }
  }

  function accept(quote: ServiceQuote) {
    Alert.alert(
      "Accept this quote?",
      "This closes the request and starts service coordination. The service itself is delivered and paid outside DIASPORUM.",
      [
        { text: "Keep comparing", style: "cancel" },
        {
          text: "Accept quote",
          onPress: () =>
            void quoteAction(`accept-${quote.id}`, () =>
              api.acceptQuote(quote.id),
            ),
        },
      ],
    );
  }

  function decline(quote: ServiceQuote) {
    Alert.alert(
      "Decline this quote?",
      `${quote.providerDisplayName} will be told you declined. They can still send a revised quote while the request is open.`,
      [
        { text: "Keep quote", style: "cancel" },
        {
          text: "Decline",
          style: "destructive",
          onPress: () =>
            void quoteAction(`decline-${quote.id}`, () =>
              api.declineQuote(quote.id),
            ),
        },
      ],
    );
  }

  function withdraw(quote: ServiceQuote) {
    Alert.alert(
      "Withdraw your quote?",
      "The customer will no longer be able to accept it.",
      [
        { text: "Keep quote", style: "cancel" },
        {
          text: "Withdraw",
          style: "destructive",
          onPress: () =>
            void quoteAction(`withdraw-${quote.id}`, () =>
              api.withdrawQuote(quote.id),
            ),
        },
      ],
    );
  }

  async function transition(action: EngagementAction) {
    if (!engagement) return;
    if (action === "RAISE_ISSUE" && !reason.trim()) {
      setError("Describe the issue before raising it.");
      return;
    }
    const ok = await quoteAction(action, () =>
      api.transitionEngagement(
        engagement.id,
        action,
        action === "SUBMIT_COMPLETION" || action === "COMPLETE"
          ? note.trim() || undefined
          : undefined,
        action === "RAISE_ISSUE" || action === "CANCEL"
          ? reason.trim() || undefined
          : undefined,
      ),
    );
    if (ok) {
      setNote("");
      setReason("");
      setIssueOpen(false);
    }
  }

  function confirmCancel() {
    Alert.alert(
      "Cancel this engagement?",
      "Both sides will see the engagement as cancelled. This cannot be undone.",
      [
        { text: "Keep engagement", style: "cancel" },
        {
          text: "Cancel engagement",
          style: "destructive",
          onPress: () => void transition("CANCEL"),
        },
      ],
    );
  }

  const customer = Boolean(request?.canManage);
  const canQuote = Boolean(
    provider &&
    provider.onboardingStatus === "APPROVED" &&
    provider.status === "ACTIVE" &&
    request?.status === "OPEN" &&
    !engagement,
  );
  const itemTotal = form.items.reduce(
    (sum, item) => sum + item.quantity * item.unitAmount,
    0,
  );
  const currency = form.currencyCode.trim().toUpperCase();
  const busy = acting !== null;

  function renderEngagement(current: ServiceEngagement) {
    const progress = engagementProgress(current);
    const status = current.status;
    const open = !["COMPLETED", "CANCELLED"].includes(status);
    const providerCanStart = !customer && status === "ACCEPTED";
    const providerCanSubmit =
      !customer && ["IN_PROGRESS", "ISSUE_RAISED"].includes(status);
    const customerCanConfirm =
      customer && ["COMPLETION_SUBMITTED", "ISSUE_RAISED"].includes(status);
    const canRaise = ["IN_PROGRESS", "COMPLETION_SUBMITTED"].includes(status);
    const canCancel = ["ACCEPTED", "IN_PROGRESS", "ISSUE_RAISED"].includes(
      status,
    );
    return (
      <Card>
        <View style={styles.rowBetween}>
          <View style={styles.flex}>
            <ThemedText style={styles.cardHeading}>Service progress</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {customer
                ? `With ${current.providerDisplayName}`
                : "Your accepted quote"}
            </ThemedText>
          </View>
          <StatusBadge status={status} />
        </View>
        <StepTracker
          steps={ENGAGEMENT_STEPS}
          current={progress.current}
          failed={progress.failed}
        />
        <View style={styles.metaWrap}>
          <MetaItem
            icon="checkmark-done-outline"
            label={`Accepted ${formatServiceDate(current.acceptedAt)}`}
          />
          {current.startedAt ? (
            <MetaItem
              icon="play-outline"
              label={`Started ${formatServiceDate(current.startedAt)}`}
            />
          ) : null}
          {current.completedAt ? (
            <MetaItem
              icon="flag-outline"
              label={`Completed ${formatServiceDate(current.completedAt)}`}
            />
          ) : null}
          {current.cancelledAt ? (
            <MetaItem
              icon="close-circle-outline"
              label={`Cancelled ${formatServiceDate(current.cancelledAt)}`}
            />
          ) : null}
        </View>
        {current.issueReason ? (
          <Notice tone="warning" title="Issue raised" body={current.issueReason} />
        ) : null}
        {current.providerCompletionNote ? (
          <Notice
            icon="chatbox-ellipses-outline"
            title="Provider's completion note"
            body={current.providerCompletionNote}
          />
        ) : null}
        {current.customerCompletionNote ? (
          <Notice
            icon="chatbox-ellipses-outline"
            title="Customer's completion note"
            body={current.customerCompletionNote}
          />
        ) : null}

        {open ? (
          <View style={styles.stack}>
            {providerCanStart ? (
              <ServiceButton
                label="Start work"
                icon="play"
                loading={acting === "START"}
                disabled={busy}
                onPress={() => void transition("START")}
              />
            ) : null}
            {providerCanSubmit || customerCanConfirm ? (
              <>
                <FormInput
                  label={
                    customerCanConfirm ? "Confirmation note" : "Completion note"
                  }
                  placeholder="Optional — anything the other side should know"
                  value={note}
                  onChangeText={setNote}
                  multiline
                  maxLength={4000}
                />
                {providerCanSubmit ? (
                  <ServiceButton
                    label="Mark work as complete"
                    icon="checkmark-done"
                    loading={acting === "SUBMIT_COMPLETION"}
                    disabled={busy}
                    onPress={() => void transition("SUBMIT_COMPLETION")}
                  />
                ) : null}
                {customerCanConfirm ? (
                  <ServiceButton
                    label="Confirm completion"
                    icon="checkmark-circle"
                    loading={acting === "COMPLETE"}
                    disabled={busy}
                    onPress={() => void transition("COMPLETE")}
                  />
                ) : null}
              </>
            ) : null}
            {canRaise && issueOpen ? (
              <View style={[styles.issueBox, { borderColor: theme.border }]}>
                <FormInput
                  label="What went wrong?"
                  placeholder="Describe the issue so it can be resolved"
                  value={reason}
                  onChangeText={setReason}
                  multiline
                  maxLength={4000}
                  required
                />
                <ButtonRow>
                  <ServiceButton
                    label="Submit issue"
                    variant="danger"
                    size="sm"
                    loading={acting === "RAISE_ISSUE"}
                    disabled={busy || !reason.trim()}
                    onPress={() => void transition("RAISE_ISSUE")}
                    style={styles.rowButton}
                  />
                  <ServiceButton
                    label="Never mind"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onPress={() => {
                      setIssueOpen(false);
                      setReason("");
                    }}
                    style={styles.rowButton}
                  />
                </ButtonRow>
              </View>
            ) : null}
            {(canRaise && !issueOpen) || canCancel ? (
              <ButtonRow>
                {canRaise && !issueOpen ? (
                  <ServiceButton
                    label="Raise an issue"
                    variant="outline"
                    size="sm"
                    icon="alert-circle-outline"
                    disabled={busy}
                    onPress={() => setIssueOpen(true)}
                    style={styles.rowButton}
                  />
                ) : null}
                {canCancel ? (
                  <ServiceButton
                    label="Cancel engagement"
                    variant="danger"
                    size="sm"
                    loading={acting === "CANCEL"}
                    disabled={busy}
                    onPress={confirmCancel}
                    style={styles.rowButton}
                  />
                ) : null}
              </ButtonRow>
            ) : null}
          </View>
        ) : null}
        {customer && status === "COMPLETED" ? (
          <ServiceButton
            label="Review completed service"
            icon="star-outline"
            variant="secondary"
            onPress={() =>
              router.push(
                `/(app)/services/requests/${current.serviceRequestId}/review?providerId=${current.serviceProviderId}` as never,
              )
            }
          />
        ) : null}
      </Card>
    );
  }

  function renderQuoteForm() {
    return (
      <Card>
        <View style={styles.rowBetween}>
          <ThemedText style={styles.cardHeading}>
            {form.supersedesQuoteId ? "Revise your quote" : "New quote"}
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close quote editor"
            onPress={closeForm}
            hitSlop={10}
          >
            <Ionicons name="close" size={22} color={theme.textSecondary} />
          </Pressable>
        </View>
        {form.supersedesQuoteId ? (
          <Notice
            tone="info"
            body="Sending a revision replaces your current quote. The customer sees the newest revision."
          />
        ) : null}

        <SectionLabel label="Basics" />
        <FormInput
          label="Quote title"
          value={form.title}
          onChangeText={(title) => patch({ title })}
          placeholder="e.g. Complete bathroom repair"
          maxLength={160}
        />
        <FormInput
          label="Scope of work"
          value={form.scopeOfWork}
          onChangeText={(scopeOfWork) => patch({ scopeOfWork })}
          placeholder="Describe exactly what is included"
          multiline
          maxLength={6000}
        />

        <SectionLabel label="Price" />
        <View style={styles.pair}>
          <View style={styles.pairWide}>
            <FormInput
              label="Quote amount"
              value={form.amount}
              onChangeText={(amount) => patch({ amount })}
              placeholder="Total"
              keyboardType="decimal-pad"
            />
          </View>
          <View style={styles.pairNarrow}>
            <FormInput
              label="Currency"
              value={form.currencyCode}
              onChangeText={(currencyCode) =>
                patch({ currencyCode: currencyCode.toUpperCase() })
              }
              placeholder="USD"
              autoCapitalize="characters"
              maxLength={3}
            />
          </View>
        </View>
        {form.amount && Number.isFinite(Number(form.amount)) ? (
          <ThemedText type="small" themeColor="textSecondary">
            Customer sees: {formatMoney(Number(form.amount), currency)}
          </ThemedText>
        ) : null}

        <View style={[styles.itemsBox, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">Line items (optional)</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Break the price down. Line items must add up to the quote amount.
          </ThemedText>
          {form.items.map((item, index) => (
            <View
              key={`${item.description}-${index}`}
              style={[styles.itemRow, { borderBottomColor: theme.border }]}
            >
              <View style={styles.flex}>
                <ThemedText type="smallBold" numberOfLines={2}>
                  {item.description}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {item.quantity}
                  {item.unitLabel ? ` ${item.unitLabel}` : ""} ×{" "}
                  {formatMoney(item.unitAmount, currency)}
                </ThemedText>
              </View>
              <ThemedText type="smallBold">
                {formatMoney(item.quantity * item.unitAmount, currency)}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove line item ${index + 1}`}
                hitSlop={8}
                onPress={() =>
                  patch({
                    items: form.items.filter(
                      (_, itemIndex) => itemIndex !== index,
                    ),
                  })
                }
              >
                <Ionicons name="trash-outline" size={18} color={theme.error} />
              </Pressable>
            </View>
          ))}
          {form.items.length ? (
            <View style={styles.rowBetween}>
              <ThemedText type="smallBold">Items total</ThemedText>
              <ThemedText type="smallBold">
                {formatMoney(itemTotal, currency)}
              </ThemedText>
            </View>
          ) : null}
          {form.items.length &&
          Math.round(itemTotal * 100) !== Math.round(Number(form.amount) * 100) ? (
            <ServiceButton
              label={`Use ${formatMoney(itemTotal, currency)} as quote amount`}
              variant="ghost"
              size="sm"
              onPress={() => patch({ amount: itemTotal.toFixed(2) })}
            />
          ) : null}
          <FormInput
            label="Line item description"
            value={itemDraft.description}
            onChangeText={(description) =>
              setItemDraft((current) => ({ ...current, description }))
            }
            placeholder="Work or material"
          />
          <View style={styles.pair}>
            <View style={styles.flex}>
              <FormInput
                label="Line item quantity"
                value={itemDraft.quantity}
                onChangeText={(quantity) =>
                  setItemDraft((current) => ({ ...current, quantity }))
                }
                placeholder="1"
                keyboardType="decimal-pad"
              />
            </View>
            <View style={styles.flex}>
              <FormInput
                label="Line item unit label"
                value={itemDraft.unitLabel}
                onChangeText={(unitLabel) =>
                  setItemDraft((current) => ({ ...current, unitLabel }))
                }
                placeholder="e.g. hour"
              />
            </View>
          </View>
          <FormInput
            label="Line item unit amount"
            value={itemDraft.unitAmount}
            onChangeText={(unitAmount) =>
              setItemDraft((current) => ({ ...current, unitAmount }))
            }
            placeholder="Price per unit"
            keyboardType="decimal-pad"
            error={itemError}
          />
          <ServiceButton
            label="Add line item"
            icon="add"
            variant="outline"
            size="sm"
            onPress={addItem}
          />
        </View>

        <SectionLabel label="Timing" />
        <FormInput
          label="Estimated duration"
          value={form.durationValue}
          onChangeText={(durationValue) => patch({ durationValue })}
          placeholder="Optional, e.g. 2"
          keyboardType="number-pad"
        />
        <View style={styles.chips}>
          {DURATION_UNITS.map((unit) => (
            <Chip
              key={unit}
              label={durationUnitLabel(unit)}
              selected={form.durationUnit === unit}
              onPress={() =>
                patch({ durationUnit: form.durationUnit === unit ? "" : unit })
              }
            />
          ))}
        </View>
        <DatePickerField
          label="Quote valid until"
          value={toLocalDateOnly(form.validUntil)}
          onChange={(date) =>
            patch({ validUntil: date ? endOfLocalDayIso(date) : "" })
          }
          minimumDate={new Date()}
          placeholder="Optional"
          hint="After this date the customer can no longer accept the quote."
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={showMore ? "Hide more details" : "Add more details"}
          accessibilityState={{ expanded: showMore }}
          onPress={() => setShowMore((current) => !current)}
          style={styles.moreToggle}
        >
          <ThemedText type="smallBold" style={{ color: theme.primary }}>
            {showMore
              ? "Hide inclusions, exclusions & terms"
              : "Add inclusions, exclusions & terms"}
          </ThemedText>
          <Ionicons
            name={showMore ? "chevron-up" : "chevron-down"}
            size={16}
            color={theme.primary}
          />
        </Pressable>
        {showMore ? (
          <>
            <FormInput
              label="Quote inclusions"
              value={form.inclusions}
              onChangeText={(inclusions) => patch({ inclusions })}
              placeholder="What the price includes"
              multiline
            />
            <FormInput
              label="Quote exclusions"
              value={form.exclusions}
              onChangeText={(exclusions) => patch({ exclusions })}
              placeholder="What is not included"
              multiline
            />
            <FormInput
              label="Quote terms"
              value={form.termsAndConditions}
              onChangeText={(termsAndConditions) =>
                patch({ termsAndConditions })
              }
              placeholder="Payment terms, guarantees, cancellation"
              multiline
            />
          </>
        ) : null}

        <InlineAlert message={formError} />
        <ServiceButton
          label={form.supersedesQuoteId ? "Send revised quote" : "Send quote"}
          icon="send"
          loading={acting === "submit"}
          disabled={busy}
          onPress={() => void submitQuote()}
        />
      </Card>
    );
  }

  const budget = request
    ? formatBudget(request.budgetMin, request.budgetMax, request.currencyCode)
    : null;

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader
          back
          menu
          title="Quotes & progress"
          subtitle={request?.title}
        />
        {loading ? (
          <LoadingScreen />
        ) : !request ? (
          <ErrorState
            message={error ?? "Request not found."}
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
            <FlatList
              data={quotes}
              keyExtractor={(item) => item.id}
              contentContainerStyle={serviceStyles.content}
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
              ListHeaderComponent={
                <View style={serviceStyles.actions}>
                  <Card
                    tone="muted"
                    accessibilityLabel={`Open request ${request.title}`}
                    onPress={() =>
                      router.push(
                        `/(app)/services/requests/${request.id}${providerId ? `?providerId=${providerId}` : ""}` as never,
                      )
                    }
                  >
                    <View style={styles.rowBetween}>
                      <View
                        style={[
                          styles.tag,
                          { backgroundColor: theme.primarySurface },
                        ]}
                      >
                        <Ionicons
                          name="construct-outline"
                          size={12}
                          color={theme.primary}
                        />
                        <ThemedText
                          style={[styles.tagText, { color: theme.primary }]}
                          numberOfLines={1}
                        >
                          {request.categoryDisplayName}
                        </ThemedText>
                      </View>
                      <StatusBadge status={request.status} />
                    </View>
                    <ThemedText style={styles.requestTitle} numberOfLines={2}>
                      {request.title}
                    </ThemedText>
                    <View style={styles.metaWrap}>
                      <MetaItem
                        icon="wallet-outline"
                        label={budget ?? "Budget open"}
                      />
                      <MetaItem
                        icon="calendar-outline"
                        label={
                          request.preferredDate
                            ? formatServiceDate(request.preferredDate)
                            : "Flexible date"
                        }
                      />
                    </View>
                    {configuration ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        Up to {configuration.maxProvidersPerRequest} providers
                        can respond, quote, or unlock this job.
                      </ThemedText>
                    ) : null}
                  </Card>

                  <InlineAlert message={error} />

                  {engagement ? renderEngagement(engagement) : null}

                  {canQuote ? (
                    showForm ? (
                      renderQuoteForm()
                    ) : (
                      <ServiceButton
                        label="Send a structured quote"
                        icon="document-text-outline"
                        onPress={() => {
                          setFormError(null);
                          setShowForm(true);
                        }}
                      />
                    )
                  ) : null}

                  <SectionTitle
                    title="Quotes"
                    detail={
                      quotes.length
                        ? `${quotes.length} quote${quotes.length === 1 ? "" : "s"} received`
                        : undefined
                    }
                  />
                </View>
              }
              ListEmptyComponent={
                <EmptyState
                  icon="document-text-outline"
                  title="No quotes yet"
                  hint={
                    customer
                      ? "Providers who respond to your request can send a structured quote. Pull down to refresh."
                      : canQuote
                        ? "Be the first to send a clear, itemised quote."
                        : "Quotes for this request will appear here."
                  }
                />
              }
              renderItem={({ item }) => (
                <QuoteCard
                  quote={item}
                  customer={customer}
                  provider={provider}
                  requestOpen={request.status === "OPEN" && !engagement}
                  acting={acting}
                  onAccept={() => accept(item)}
                  onDecline={() => decline(item)}
                  onWithdraw={() => withdraw(item)}
                  onRevise={() => revise(item)}
                />
              )}
            />
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function QuoteCard({
  quote,
  customer,
  provider,
  requestOpen,
  acting,
  onAccept,
  onDecline,
  onWithdraw,
  onRevise,
}: {
  quote: ServiceQuote;
  customer: boolean;
  provider: ServiceProvider | null;
  requestOpen: boolean;
  acting: ActingKey;
  onAccept: () => void;
  onDecline: () => void;
  onWithdraw: () => void;
  onRevise: () => void;
}) {
  const theme = useTheme();
  const ownsQuote = provider?.id === quote.serviceProviderId;
  const busy = acting !== null;
  const duration = formatDuration(
    quote.estimatedDurationValue,
    quote.estimatedDurationUnit,
  );
  const inactive = quote.status !== "SENT" && quote.status !== "ACCEPTED";
  return (
    <Card style={inactive ? styles.inactive : undefined}>
      <View style={styles.quoteHeader}>
        <Avatar name={quote.providerDisplayName} size={40} />
        <View style={styles.flex}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {quote.providerDisplayName}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            Revision {quote.revisionNo} · {timeAgo(quote.sentAt)}
          </ThemedText>
        </View>
        <StatusBadge status={quote.status} />
      </View>
      <View style={styles.amountRow}>
        <ThemedText style={styles.amount}>
          {formatMoney(quote.amount, quote.currencyCode)}
        </ThemedText>
      </View>
      <ThemedText style={styles.quoteTitle}>{quote.title}</ThemedText>
      <View style={styles.metaWrap}>
        {duration ? (
          <MetaItem icon="time-outline" label={`About ${duration}`} />
        ) : null}
        {quote.validUntil ? (
          <MetaItem
            icon="hourglass-outline"
            label={`Valid until ${formatServiceDate(quote.validUntil)}`}
          />
        ) : null}
      </View>
      <ThemedText type="small">{quote.scopeOfWork}</ThemedText>
      {quote.items.length ? (
        <View style={[styles.table, { borderColor: theme.border }]}>
          {quote.items.map((item) => (
            <View
              key={item.id}
              style={[styles.tableRow, { borderBottomColor: theme.border }]}
            >
              <View style={styles.flex}>
                <ThemedText type="small" numberOfLines={2}>
                  {item.description}
                </ThemedText>
                <ThemedText style={styles.tableSub} themeColor="textSecondary">
                  {item.quantity}
                  {item.unitLabel ? ` ${item.unitLabel}` : ""} ×{" "}
                  {formatMoney(item.unitAmount, quote.currencyCode)}
                </ThemedText>
              </View>
              <ThemedText type="smallBold">
                {formatMoney(item.lineAmount, quote.currencyCode)}
              </ThemedText>
            </View>
          ))}
          <View style={styles.tableTotal}>
            <ThemedText type="smallBold">Total</ThemedText>
            <ThemedText type="smallBold">
              {formatMoney(quote.amount, quote.currencyCode)}
            </ThemedText>
          </View>
        </View>
      ) : null}
      {quote.inclusions ? (
        <DetailBlock icon="checkmark-circle-outline" label="Includes" value={quote.inclusions} />
      ) : null}
      {quote.exclusions ? (
        <DetailBlock icon="remove-circle-outline" label="Excludes" value={quote.exclusions} />
      ) : null}
      {quote.termsAndConditions ? (
        <DetailBlock icon="document-outline" label="Terms" value={quote.termsAndConditions} />
      ) : null}
      {customer && requestOpen && quote.status === "SENT" ? (
        <ButtonRow>
          <ServiceButton
            label="Accept quote"
            loading={acting === `accept-${quote.id}`}
            disabled={busy}
            onPress={onAccept}
            style={styles.rowButton}
          />
          <ServiceButton
            label="Decline"
            variant="outline"
            loading={acting === `decline-${quote.id}`}
            disabled={busy}
            onPress={onDecline}
            accessibilityLabel="Decline quote"
            style={styles.rowButton}
          />
        </ButtonRow>
      ) : null}
      {ownsQuote && requestOpen && quote.status === "SENT" ? (
        <ButtonRow>
          <ServiceButton
            label="Revise quote"
            variant="secondary"
            icon="create-outline"
            disabled={busy}
            onPress={onRevise}
            style={styles.rowButton}
          />
          <ServiceButton
            label="Withdraw"
            variant="danger"
            loading={acting === `withdraw-${quote.id}`}
            disabled={busy}
            onPress={onWithdraw}
            accessibilityLabel="Withdraw quote"
            style={styles.rowButton}
          />
        </ButtonRow>
      ) : null}
    </Card>
  );
}

function DetailBlock({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.detailBlock}>
      <Ionicons name={icon} size={16} color={theme.textSecondary} />
      <View style={styles.flex}>
        <ThemedText type="smallBold">{label}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {value}
        </ThemedText>
      </View>
    </View>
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
  metaWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: Spacing.three,
    rowGap: Spacing.one,
  },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    flexShrink: 1,
  },
  tagText: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
  pair: { flexDirection: "row", gap: Spacing.two },
  pairWide: { flex: 2 },
  pairNarrow: { flex: 1, minWidth: 90 },
  itemsBox: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  moreToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingVertical: Spacing.one,
  },
  issueBox: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  rowButton: { flexGrow: 1, flexBasis: 140 },
  inactive: { opacity: 0.7 },
  quoteHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two + 4 },
  amountRow: { flexDirection: "row", alignItems: "baseline" },
  amount: { fontSize: 28, lineHeight: 34, fontWeight: "800" },
  quoteTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  table: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tableSub: { fontSize: 12, lineHeight: 16 },
  tableTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: Spacing.two,
  },
  detailBlock: { flexDirection: "row", gap: Spacing.two, alignItems: "flex-start" },
});
