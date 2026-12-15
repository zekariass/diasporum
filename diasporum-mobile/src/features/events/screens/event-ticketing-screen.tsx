/**
 * EventTicketingScreen — organiser ticket setup for one event
 * (route: /(app)/events/ticketing/[id]).
 *
 * - Settings: sell tickets on/off, currency (locked once ticket types exist),
 *   refund policy (+ cut-off hours) and who pays the booking fee.
 * - Ticket types: add / edit / pause / delete (a type with sales is paused
 *   by the backend instead of deleted).
 * - Promo codes: add / edit / deactivate / delete.
 *
 * Manager-only: the backend answers 403 NOT_EVENT_ORGANIZER for anyone else.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ChoiceChip, Field, FormInput } from "@/shared/components/form-controls";
import { OptionSheetField } from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { useDiscardGuard } from "@/features/business-directory/hooks/use-discard-guard";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { PromoCodeEditor } from "../components/promo-code-editor";
import { StatusChip } from "../components/ticket-ui";
import { TicketTypeEditor, ToggleRow } from "../components/ticket-type-editor";
import { createEventApi } from "../services/event-api";
import { createTicketingSetupApi } from "../services/ticketing-setup-api";
import type { EventDetail } from "../types/event-types";
import type {
  FeePaidBy,
  PromoCode,
  PromoCodeInput,
  RefundPolicy,
  TicketingSettings,
  TicketType,
  TicketTypeInput,
} from "../types/ticket-types";
import {
  CANCEL_EVENT_EXPLANATION,
  COMMON_CURRENCIES,
  FEE_MODELS,
  FEE_RECEIVE_NOTE,
  isCurrencyCode,
  normaliseCurrency,
  parseCount,
  promoDiscountLabel,
  promoUsageLabel,
  REFUND_FREEZE_WARNING,
  REFUND_LOCKED_NOTICE,
  REFUND_POLICIES,
  refundPolicyLabel,
  setupErrorMessage,
  ticketTypePriceLabel,
  ticketTypeWindowLabel,
} from "../utils/ticketing-setup";

interface SettingsDraft {
  ticketed: boolean;
  currency: string;
  refundPolicy: RefundPolicy;
  cutoffHours: string;
  /** null = platform default. */
  feeModel: FeePaidBy | null;
}

function draftFromSettings(s: TicketingSettings): SettingsDraft {
  return {
    ticketed: s.ticketed,
    currency: s.currencyCode ?? "",
    refundPolicy: s.refundPolicy,
    cutoffHours: s.refundCutoffHours == null ? "" : String(s.refundCutoffHours),
    feeModel: s.feeModel,
  };
}

type Editor =
  | { kind: "type"; existing?: TicketType }
  | { kind: "promo"; existing?: PromoCode }
  | null;

export default function EventTicketingScreen() {
  
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { apiClient } = useSession();
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);
  const api = useMemo(() => createTicketingSetupApi(apiClient), [apiClient]);

  const [event, setEvent] = useState<EventDetail | null>(null);
  const [settings, setSettings] = useState<TicketingSettings | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [types, setTypes] = useState<TicketType[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<{ message: string; forbidden: boolean } | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor>(null);

  const load = useCallback(async () => {
    try {
      const [detail, s, t, p] = await Promise.all([
        eventApi.eventDetail(id),
        api.settings(id),
        api.ticketTypes(id),
        api.promoCodes(id),
      ]);
      setEvent(detail);
      setSettings(s);
      setDraft(draftFromSettings(s));
      setTypes(t.items);
      setPromos(p.items);
      setLoadError(null);
    } catch (err) {
      const forbidden = ApiError.isApiError(err) && err.httpStatus === 403;
      setLoadError({
        forbidden,
        message: forbidden
          ? "Only the event's organisers can manage tickets. If you manage this through a business account, check that the account is active."
          : setupErrorMessage(err, "Check your connection and try again."),
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, eventApi, id]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const e = event?.event;
  const cancelled = !!e?.cancelledAt || e?.status === "DELETED";
  const isDraft = e?.status === "DRAFT";
  const currencyLocked = types.length > 0 && !!settings?.currencyCode;
  const ready = !!settings?.ticketed && !!settings.currencyCode;
  const sold = types.reduce((n, t) => n + t.quantitySold, 0);
  // Buyers keep the refund terms they bought under: the backend refuses a
  // change once a ticket is sold (REFUND_POLICY_LOCKED), so the control is off.
  const refundLocked = sold > 0;

  const dirty =
    !!draft &&
    !!settings &&
    JSON.stringify(draft) !== JSON.stringify(draftFromSettings(settings));
  useDiscardGuard(dirty && !cancelled, savingSettings);

  const setD = (patch: Partial<SettingsDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const saveSettings = async () => {
    if (!draft || !settings) return;
    const currency = normaliseCurrency(draft.currency);
    if (draft.ticketed && !isCurrencyCode(currency)) {
      setSettingsError("Choose the currency tickets are sold in (a 3-letter code like GBP).");
      return;
    }
    const cutoff = parseCount(draft.cutoffHours);
    if (draft.refundPolicy === "REFUND_UNTIL_CUTOFF" && (cutoff == null || Number.isNaN(cutoff) || cutoff < 1)) {
      setSettingsError("Enter how many hours before the start refunds close.");
      return;
    }
    const doSave = async () => {
      setSavingSettings(true);
      setSettingsError(null);
      try {
        const next = await api.updateSettings(id, {
          ticketed: draft.ticketed,
          ...(currency ? { currencyCode: currency } : {}),
          feeModel: draft.feeModel,
          refundPolicy: draft.refundPolicy,
          refundCutoffHours: draft.refundPolicy === "REFUND_UNTIL_CUTOFF" ? cutoff : null,
        });
        setSettings(next);
        setDraft(draftFromSettings(next));
      } catch (err) {
        setSettingsError(setupErrorMessage(err));
      } finally {
        setSavingSettings(false);
      }
    };
    if (settings.ticketed && !draft.ticketed && sold > 0) {
      Alert.alert(
        "Stop selling tickets?",
        `${sold} ticket${sold === 1 ? " has" : "s have"} already been sold. Those stay valid, but nobody else can buy.`,
        [
          { text: "Keep selling", style: "cancel" },
          { text: "Stop sales", style: "destructive", onPress: () => void doSave() },
        ],
      );
      return;
    }
    await doSave();
  };

  const saveType = async (body: TicketTypeInput, existing?: TicketType): Promise<string | null> => {
    try {
      const saved = existing
        ? await api.updateTicketType(id, existing.id, body)
        : await api.createTicketType(id, body);
      setTypes((prev) =>
        existing ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved],
      );
      setEditor(null);
      return null;
    } catch (err) {
      return setupErrorMessage(err);
    }
  };

  const deleteType = (t: TicketType) => {
    Alert.alert(
      `Delete ${t.name}?`,
      t.quantitySold + t.quantityReserved > 0
        ? "This ticket type has sales, so it will be paused instead of deleted."
        : "Buyers will no longer see this ticket type.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await api.deleteTicketType(id, t.id);
              if (res.deleted) setTypes((prev) => prev.filter((x) => x.id !== t.id));
              else setTypes((prev) => prev.map((x) => (x.id === t.id ? { ...x, active: false } : x)));
            } catch (err) {
              Alert.alert("Couldn't delete", setupErrorMessage(err));
            }
          },
        },
      ],
    );
  };

  const savePromo = async (body: PromoCodeInput, existing?: PromoCode): Promise<string | null> => {
    try {
      const saved = existing
        ? await api.updatePromoCode(id, existing.id, body)
        : await api.createPromoCode(id, body);
      setPromos((prev) =>
        existing ? prev.map((p) => (p.id === saved.id ? saved : p)) : [...prev, saved],
      );
      setEditor(null);
      return null;
    } catch (err) {
      return setupErrorMessage(err);
    }
  };

  const deletePromo = (p: PromoCode) => {
    Alert.alert(
      `Delete ${p.code}?`,
      p.usedCount > 0
        ? "This code has been used, so it will be turned off instead of deleted."
        : "Buyers will no longer be able to use this code.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await api.deletePromoCode(id, p.id);
              if (res.deleted) setPromos((prev) => prev.filter((x) => x.id !== p.id));
              else setPromos((prev) => prev.map((x) => (x.id === p.id ? { ...x, active: false } : x)));
            } catch (err) {
              Alert.alert("Couldn't delete", setupErrorMessage(err));
            }
          },
        },
      ],
    );
  };

  // ── render ────────────────────────────────────────────────────────────────

  const header = (
    <View style={[styles.header, { borderBottomColor: theme.border }]}>
      <Pressable
        onPress={safeBack}
        hitSlop={8}
        style={[styles.backBtn, { backgroundColor: theme.backgroundElement }]}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <Ionicons name="chevron-back" size={20} color={theme.text} />
      </Pressable>
      <View style={styles.headerCopy}>
        <ThemedText style={styles.headerTitle}>Tickets</ThemedText>
        {e ? (
          <ThemedText style={styles.headerSub} themeColor="textSecondary" numberOfLines={2}>
            {e.title}
          </ThemedText>
        ) : null}
      </View>
      {e && !isDraft ? (
        <Pressable
          onPress={() => router.push(`/(app)/events/sales/${id}` as never)}
          style={[styles.backBtn, { backgroundColor: theme.backgroundElement }]}
          accessibilityRole="button"
          accessibilityLabel="Sales dashboard"
        >
          <Ionicons name="stats-chart-outline" size={20} color={theme.text} />
        </Pressable>
      ) : null}
    </View>
  );

  let body: React.ReactNode;
  if (loading) {
    body = <RowSkeleton rows={5} avatarSize={36} label="Loading ticket setup" />;
  } else if (loadError || !settings || !draft || !e) {
    body = loadError?.forbidden ? (
      <StateView icon="lock-closed-outline" title="Organisers only" body={loadError.message} />
    ) : (
      <StateView
        icon="cloud-offline-outline"
        tone="error"
        title="Couldn't load ticket setup"
        body={loadError?.message}
        actionLabel="Try again"
        actionIcon="refresh"
        onAction={() => {
          setLoading(true);
          void load();
        }}
      />
    );
  } else {
    body = (
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={theme.brand}
          />
        }
      >
        {cancelled ? (
          <Banner
            tone="error"
            icon="close-circle-outline"
            text="This event was cancelled, so its tickets can't be changed. Paid tickets are refunded to buyers automatically."
          />
        ) : isDraft ? (
          <Banner tone="info" icon="information-circle-outline" text="Tickets go on sale when you publish the event." />
        ) : null}

        {/* Settings */}
        <Section title="Ticket sales">
          <ToggleRow
            label="Sell tickets"
            hint="Attendees reserve and pay for tickets instead of just RSVPing."
            value={draft.ticketed}
            onChange={(ticketed) => setD({ ticketed })}
            disabled={cancelled}
          />
          {draft.ticketed ? (
            <>
              <Field
                label="Currency"
                hint={currencyLocked ? "Locked because ticket types already use it." : undefined}
              >
                {currencyLocked ? (
                  <ThemedText style={styles.lockedValue}>{settings.currencyCode}</ThemedText>
                ) : (
                  <>
                    <OptionSheetField
                      title="Currency"
                      options={COMMON_CURRENCIES.map((c) => ({
                        id: c,
                        label: c,
                      }))}
                      value={
                        COMMON_CURRENCIES.includes(
                          normaliseCurrency(draft.currency),
                        )
                          ? normaliseCurrency(draft.currency)
                          : null
                      }
                      onChange={(currency) => {
                        if (currency != null) setD({ currency });
                      }}
                      clearable={false}
                      placeholder="Choose currency"
                    />
                    <TextInput
                      value={COMMON_CURRENCIES.includes(normaliseCurrency(draft.currency)) ? "" : draft.currency}
                      onChangeText={(currency) => setD({ currency: currency.toUpperCase() })}
                      placeholder="Other (3-letter code)"
                      placeholderTextColor={theme.textSecondary}
                      autoCapitalize="characters"
                      maxLength={3}
                      accessibilityLabel="Other currency"
                      style={[
                        styles.otherInput,
                        { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                      ]}
                    />
                  </>
                )}
              </Field>

              <Field
                label="Refunds"
                hint={
                  refundLocked
                    ? REFUND_LOCKED_NOTICE
                    : REFUND_POLICIES.find((p) => p.value === draft.refundPolicy)?.hint
                }
              >
                {refundLocked ? (
                  <ThemedText style={styles.lockedValue} accessibilityLabel="Refund policy is locked">
                    {refundPolicyLabel(settings.refundPolicy, settings.refundCutoffHours)} (locked)
                  </ThemedText>
                ) : (
                  <>
                    <View style={styles.chips}>
                      {REFUND_POLICIES.map((p) => (
                        <ChoiceChip
                          key={p.value}
                          label={p.label}
                          selected={draft.refundPolicy === p.value}
                          onPress={() => setD({ refundPolicy: p.value })}
                        />
                      ))}
                    </View>
                    <ThemedText style={[styles.freezeNote, { backgroundColor: theme.warningSurface, color: theme.warning }]}>
                      {REFUND_FREEZE_WARNING}
                    </ThemedText>
                  </>
                )}
              </Field>
              {!refundLocked && draft.refundPolicy === "REFUND_UNTIL_CUTOFF" ? (
                <FormInput
                  label="Hours before the start"
                  value={draft.cutoffHours}
                  onChangeText={(cutoffHours) => setD({ cutoffHours })}
                  placeholder="48"
                  keyboardType="number-pad"
                />
              ) : null}

              <Field
                label="Booking fee"
                hint={FEE_RECEIVE_NOTE[draft.feeModel ?? settings.effectiveFeeModel]}
              >
                <View style={styles.chips}>
                  {FEE_MODELS.map((m) => (
                    <ChoiceChip
                      key={m.value}
                      label={
                        draft.feeModel == null && m.value === settings.effectiveFeeModel
                          ? `${m.label} (default)`
                          : m.label
                      }
                      selected={(draft.feeModel ?? settings.effectiveFeeModel) === m.value}
                      onPress={() => setD({ feeModel: m.value })}
                    />
                  ))}
                </View>
              </Field>
            </>
          ) : null}

          {settingsError ? (
            <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
              {settingsError}
            </ThemedText>
          ) : null}
          {dirty && !cancelled ? (
            <PrimaryButton label="Save settings" onPress={() => void saveSettings()} loading={savingSettings} />
          ) : null}
        </Section>

        {ready ? (
          <>
            {/* Ticket types */}
            <Section
              title="Ticket types"
              action={
                cancelled
                  ? undefined
                  : { label: "Add", icon: "add", onPress: () => setEditor({ kind: "type" }) }
              }
            >
              {types.length === 0 ? (
                <EmptyLine text="Add at least one ticket type so people can buy." />
              ) : (
                types.map((t) => (
                  <ItemRow
                    key={t.id}
                    title={t.name}
                    subtitle={`${ticketTypePriceLabel(t)} · ${t.quantitySold} sold · ${t.quantityAvailable} left of ${t.quantityTotal}${ticketTypeWindowLabel(t) ? ` · ${ticketTypeWindowLabel(t)}` : ""}`}
                    chip={!t.active ? { label: "Paused", tone: "warning" } : t.quantityAvailable === 0 ? { label: "Sold out", tone: "neutral" } : undefined}
                    disabled={cancelled}
                    onPress={() => setEditor({ kind: "type", existing: t })}
                    onDelete={() => deleteType(t)}
                    deleteLabel={`Delete ${t.name}`}
                  />
                ))
              )}
            </Section>

            {/* Promo codes */}
            <Section
              title="Promo codes"
              action={
                cancelled
                  ? undefined
                  : { label: "Add", icon: "add", onPress: () => setEditor({ kind: "promo" }) }
              }
            >
              {promos.length === 0 ? (
                <EmptyLine text="Optional: give people a discount with a code at checkout." />
              ) : (
                promos.map((p) => (
                  <ItemRow
                    key={p.id}
                    title={p.code}
                    subtitle={`${promoDiscountLabel(p, settings.currencyCode)} · ${promoUsageLabel(p)}`}
                    chip={!p.active ? { label: "Off", tone: "neutral" } : undefined}
                    disabled={cancelled}
                    onPress={() => setEditor({ kind: "promo", existing: p })}
                    onDelete={() => deletePromo(p)}
                    deleteLabel={`Delete ${p.code}`}
                  />
                ))
              )}
            </Section>

            {!cancelled && !isDraft ? (
              <View
                style={[styles.cancelCard, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}
                accessibilityLabel="About cancelling the event"
              >
                <Ionicons name="information-circle-outline" size={20} color={theme.textSecondary} />
                <View style={styles.cancelCopy}>
                  <ThemedText style={styles.cancelTitle}>If the event has to be cancelled</ThemedText>
                  <ThemedText style={styles.cancelText} themeColor="textSecondary">
                    {CANCEL_EVENT_EXPLANATION} You can cancel from the event page.
                  </ThemedText>
                </View>
              </View>
            ) : null}
          </>
        ) : settings.ticketed ? null : (
          <EmptyLine text="Turn on ticket sales and save to add ticket types and promo codes." />
        )}
      </ScrollView>
    );
  }

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        {header}
        {body}
      </SafeAreaView>
      {editor?.kind === "type" && settings?.currencyCode ? (
        <TicketTypeEditor
          key={editor.existing?.id ?? "new-type"}
          visible
          eventId={id}
          currencyCode={settings.currencyCode}
          feeModel={settings.effectiveFeeModel}
          existing={editor.existing}
          onClose={() => setEditor(null)}
          onSave={(b) => saveType(b, editor.existing)}
        />
      ) : null}
      {editor?.kind === "promo" && settings?.currencyCode ? (
        <PromoCodeEditor
          key={editor.existing?.id ?? "new-promo"}
          visible
          currencyCode={settings.currencyCode}
          ticketTypes={types}
          existing={editor.existing}
          onClose={() => setEditor(null)}
          onSave={(b) => savePromo(b, editor.existing)}
        />
      ) : null}
    </ThemedView>
  );
}

// ── pieces ──────────────────────────────────────────────────────────────────

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; icon: React.ComponentProps<typeof Ionicons>["name"]; onPress: () => void };
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.section, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <View style={styles.sectionHead}>
        <ThemedText style={styles.sectionTitle} accessibilityRole="header">
          {title}
        </ThemedText>
        {action ? (
          <Pressable
            onPress={action.onPress}
            style={({ pressed }) => [styles.addBtn, { backgroundColor: theme.primarySurface }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${action.label} ${title.toLowerCase().replace(/s$/, "")}`}
          >
            <Ionicons name={action.icon} size={16} color={theme.primary} />
            <ThemedText style={[styles.addText, { color: theme.primary }]}>{action.label}</ThemedText>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function ItemRow({
  title,
  subtitle,
  chip,
  disabled,
  onPress,
  onDelete,
  deleteLabel,
}: {
  title: string;
  subtitle: string;
  chip?: { label: string; tone: "warning" | "neutral" };
  disabled?: boolean;
  onPress: () => void;
  onDelete: () => void;
  deleteLabel: string;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.itemRow, { borderTopColor: theme.border }]}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        style={({ pressed }) => [styles.itemMain, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${title}`}
      >
        <View style={styles.itemTitleRow}>
          <ThemedText style={styles.itemTitle}>{title}</ThemedText>
          {chip ? <StatusChip label={chip.label} tone={chip.tone} /> : null}
        </View>
        <ThemedText style={styles.itemSub} themeColor="textSecondary">
          {subtitle}
        </ThemedText>
      </Pressable>
      {!disabled ? (
        <Pressable
          onPress={onDelete}
          hitSlop={8}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={deleteLabel}
        >
          <Ionicons name="trash-outline" size={18} color={theme.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

function Banner({
  tone,
  icon,
  text,
}: {
  tone: "info" | "error";
  icon: React.ComponentProps<typeof Ionicons>["name"];
  text: string;
}) {
  const theme = useTheme();
  const bg = tone === "error" ? theme.errorSurface : theme.primarySurface;
  const fg = tone === "error" ? theme.error : theme.primary;
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={18} color={fg} />
      <ThemedText style={[styles.bannerText, { color: fg }]}>{text}</ThemedText>
    </View>
  );
}

function EmptyLine({ text }: { text: string }) {
  return (
    <ThemedText style={styles.emptyLine} themeColor="textSecondary">
      {text}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 17, fontWeight: "700" },
  headerSub: { fontSize: 13, lineHeight: 18 },
  content: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: BorderRadius.lg,
  },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  section: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 36 },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 36,
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.full,
  },
  addText: { fontSize: 13, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  otherInput: {
    marginTop: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
    fontSize: 15,
  },
  lockedValue: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  freezeNote: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    padding: Spacing.three,
    borderRadius: BorderRadius.md,
    overflow: "hidden",
  },
  cancelCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cancelCopy: { flex: 1, gap: 2 },
  cancelTitle: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  cancelText: { fontSize: 13, lineHeight: 19 },
  error: { fontSize: 13, lineHeight: 18 },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
  itemMain: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: "center", gap: 2, paddingVertical: Spacing.one },
  itemTitleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Spacing.two },
  itemTitle: { fontSize: 15, lineHeight: 21, fontWeight: "700", flexShrink: 1 },
  itemSub: { fontSize: 13, lineHeight: 18 },
  deleteBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  emptyLine: { fontSize: 14, lineHeight: 20 },
  pressed: { opacity: 0.6 },
});
