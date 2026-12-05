/**
 * CampaignEditorScreen — campaign creation and draft editing in four steps
 * (Figma "Ads — New campaign"): campaign, budget and pricing, creative, review.
 * Campaign settings are saved as a draft before creatives are added; review and
 * submission always use the backend's returned campaign status.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import { ScreenBar } from "@/shared/components/settings-row";
import { Sheet } from "@/shared/components/sheet";
import { ActionSheet } from "@/shared/components/social/action-sheet";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput } from "@/shared/components/form-input";
import { SelectField } from "@/shared/components/select-field";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { timeZoneOptions } from "@/shared/utils/time-zones";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { AdsShell, ChipGroup, DateField, InfoRow, Section, TimeField } from "../components/ads-ui";
import { CreativeStatusBadge } from "../components/ad-manager-cards";
import { CreativeEditorForm } from "../components/creative-editor-form";
import { PlacementSelector } from "../components/placement-selector";
import { PricingStep, type SummaryRow } from "../components/pricing-step";
import { TargetingEditor } from "../components/targeting-editor";
import { WizardProgress } from "../components/wizard-progress";
import { useAdsAccountFilter, ALL_AD_ACCOUNTS, PERSONAL_AD_ACCOUNT } from "../hooks/ads-account-context";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type {
  CampaignView,
  CreativeView,
  PickOption,
  PlacementView,
  PricingOfferView,
} from "../types/advertiser-types";
import { formatMinor } from "../utils/ad-money";
import { friendlyAdsMessage } from "../utils/ads-errors";
import {
  billableDays,
  CAMPAIGN_KINDS,
  deviceTimezone,
  emptyCampaignForm,
  formFromCampaign,
  OBJECTIVES,
  parseDateInput,
  toCampaignInput,
  validateCampaignForm,
  type CampaignFormErrors,
  type CampaignFormState,
} from "../utils/campaign-form";
import { chargeModelLabel, placementLabel } from "../utils/ad-labels";

const ME = "__me__";

const STEPS = ["Campaign", "Budget & pricing", "Creative", "Review"] as const;
const CREATIVE_STEP = 2;
const REVIEW_STEP = 3;

type SheetKind = "audience" | "schedule" | "placements" | "limit" | null;

const shortDate = (value: string) => {
  const date = parseDateInput(value);
  return date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short" }) : value;
};

const OBJECTIVE_ICONS: Record<string, React.ComponentProps<typeof Ionicons>["name"]> = {
  AWARENESS: "megaphone-outline",
  TRAFFIC: "navigate-outline",
  ENGAGEMENT: "heart-outline",
  LEADS: "people-outline",
  CONVERSIONS: "cart-outline",
};

const OBJECTIVE_HINTS: Record<string, string> = {
  AWARENESS: "Increase exposure and visibility.",
  TRAFFIC: "Encourage people to visit a destination.",
  ENGAGEMENT: "Encourage interactions with promoted content.",
  LEADS: "Encourage prospective customers to contact or enquire.",
  CONVERSIONS: "Encourage a defined conversion action.",
};

function SelectCard({
  title,
  text,
  selected,
  onPress,
}: {
  title: string;
  text: string;
  /** Kept for call-site compatibility; the Figma pricing card shows a radio instead. */
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={title}
      style={({ pressed }) => [
        styles.selectCard,
        {
          borderColor: selected ? theme.brand : theme.borderDefault,
          backgroundColor: selected ? theme.brandSubtle : theme.surface,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={22}
        color={selected ? theme.brand : theme.textMuted}
      />
      <View style={styles.flex}>
        <ThemedText style={styles.selectTitle}>{title}</ThemedText>
        <ThemedText style={styles.selectText} themeColor="textSecondary">
          {text}
        </ThemedText>
      </View>
    </Pressable>
  );
}

function stepFields(step: number): (keyof CampaignFormState)[] {
  switch (step) {
    case 0:
      return ["name", "description", "campaignKind", "objective"];
    case 1:
      return [
        "targets", "placements", "budget", "dailyBudget", "startDate", "endDate",
        "timezone", "frequencyCapCount", "frequencyCapWindowHours",
      ];
    default:
      return [];
  }
}

export default function CampaignEditorScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string; businessAccountId?: string }>();
  const campaignId = typeof params.id === "string" ? params.id : null;
  const editing = campaignId !== null;
  const { accountFilter } = useAdsAccountFilter();

  const [step, setStep] = useState(0);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [form, setForm] = useState<CampaignFormState | null>(null);
  const [campaign, setCampaign] = useState<CampaignView | null>(null);
  const [creatives, setCreatives] = useState<CreativeView[]>([]);
  const [creativeEditorOpen, setCreativeEditorOpen] = useState(false);
  const [editingCreative, setEditingCreative] = useState<CreativeView | null>(null);
  const [creativeResetKey, setCreativeResetKey] = useState(0);
  const [errors, setErrors] = useState<CampaignFormErrors>({});
  const [placements, setPlacements] = useState<PlacementView[]>([]);
  const [accounts, setAccounts] = useState<PickOption[]>([]);
  const [pricing, setPricing] = useState<PricingOfferView | null>(null);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<CampaignView | null>(null);

  const zoneOptions = useMemo(() => timeZoneOptions([deviceTimezone(), form?.timezone ?? ""]), [form?.timezone]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [placementRes, accountList, pricingOffer] = await Promise.all([
        api.placements(),
        api.advertiserAccounts().catch(() => [] as PickOption[]),
        api.pricing(),
      ]);
      setPlacements(placementRes.items);
      setAccounts(accountList);
      setPricing(pricingOffer);
      if (campaignId) {
        const existing = await api.campaign(campaignId);
        setCampaign(existing);
        setCreatives(existing.creatives.filter((creative) => creative.status !== "ARCHIVED"));
        setForm(formFromCampaign(existing));
      } else {
        const requested =
          typeof params.businessAccountId === "string" &&
          accountList.some((account) => account.id === params.businessAccountId)
            ? params.businessAccountId
            : null;
        const selectedAccount =
          accountFilter !== ALL_AD_ACCOUNTS &&
          accountFilter !== PERSONAL_AD_ACCOUNT &&
          accountList.some((account) => account.id === accountFilter)
            ? accountFilter
            : null;
        const fresh = emptyCampaignForm(new Date(), requested ?? selectedAccount);
        // Default to an available pricing option when fixed fee isn't offered in this market.
        const models = pricingOffer.rates.map((rate) => rate.chargeModel);
        if (!models.includes("FLAT") && (models.includes("CPM") || models.includes("CPC"))) {
          fresh.pricingModel = "PREPAID_BUDGET";
          fresh.chargeModel = models.includes("CPM") ? "CPM" : "CPC";
        }
        setForm(fresh);
      }
    } catch (e) {
      setLoadError(friendlyAdsMessage(e, "We couldn't load the campaign editor."));
    }
  }, [api, campaignId, params.businessAccountId, accountFilter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Resolve names for existing targeting rules (ids only on the wire).
  const targetKey = form?.targets.map((target) => `${target.dimension}:${target.id}`).join(",") ?? "";
  useEffect(() => {
    if (!form || form.targets.length === 0) return;
    const missing = form.targets.filter((target) => !labels[target.id]);
    if (missing.length === 0) return;
    let cancelled = false;
    const add = (options: PickOption[]) => {
      if (cancelled) return;
      setLabels((previous) => {
        const next = { ...previous };
        for (const option of options) next[option.id] = option.label;
        return next;
      });
    };
    const dimensions = new Set(missing.map((target) => target.dimension));
    if (dimensions.has("ORIGIN_COUNTRY") || dimensions.has("DESTINATION_COUNTRY"))
      void api.countries().then(add).catch(() => {});
    if (dimensions.has("INTEREST")) void api.interests().then(add).catch(() => {});
    for (const target of missing.filter((item) => item.dimension === "COMMUNITY"))
      void api
        .community(target.id)
        .then((option) => add([option]))
        .catch(() => add([{ id: target.id, label: "Community" }]));
    return () => {
      cancelled = true;
    };
    // labels intentionally excluded: only re-run when the rule set changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, targetKey]);

  const update = useCallback((patch: Partial<CampaignFormState>) => {
    setForm((current) => {
      if (!current) return current;
      const next = { ...current, ...patch };
      if (patch.pricingModel === "FIXED_FEE") next.chargeModel = "FLAT";
      if (patch.pricingModel === "PREPAID_BUDGET" && next.chargeModel === "FLAT") next.chargeModel = "CPM";
      return next;
    });
    setErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key as keyof CampaignFormState];
      return next;
    });
  }, []);

  const placementNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const placement of placements) map[placement.code] = placement.name;
    return map;
  }, [placements]);

  // Platform rate-card pricing for this market: which models are offered, at what
  // price, in which currency. The server re-resolves authoritatively on save.
  const rateFor = useCallback(
    (model: string) => pricing?.rates.find((rate) => rate.chargeModel === model) ?? null,
    [pricing],
  );

  const validateCurrentStep = useCallback(() => {
    if (!form) return false;
    const fixed = form.pricingModel === "FIXED_FEE";
    const currency = rateFor(fixed ? "FLAT" : form.chargeModel)?.currencyCode ?? "USD";
    const all = validateCampaignForm(form, new Date(), currency);
    const relevant = stepFields(step);
    const found: CampaignFormErrors = {};
    for (const key of relevant) {
      if (all[key]) found[key] = all[key];
    }
    // Fields validated here may be invalid even when they belong to a later
    // step; surface them only when their step is reached.
    setErrors((current) => ({ ...current, ...found }));
    if (Object.keys(found).length > 0) {
      setSaveError("Check the highlighted fields.");
      return false;
    }
    setSaveError(null);
    return true;
  }, [form, step, rateFor]);

  const saveDraft = useCallback(async (): Promise<CampaignView | null> => {
    if (!form) return null;
    const found = validateCampaignForm(form, new Date());
    setErrors(found);
    setSaveError(null);
    if (Object.keys(found).length > 0) {
      setSaveError("Complete the campaign details before saving the draft.");
      return null;
    }
    setSaving(true);
    try {
      const fixed = form.pricingModel === "FIXED_FEE";
      const currency = rateFor(fixed ? "FLAT" : form.chargeModel)?.currencyCode ?? "USD";
      const input = toCampaignInput(form, currency);
      const saved = campaign
        ? await api.updateCampaign(campaign.id, input)
        : await api.createCampaign(input);
      setCampaign(saved);
      setCreatives(saved.creatives.filter((creative) => creative.status !== "ARCHIVED"));
      return saved;
    } catch (e) {
      setSaveError(friendlyAdsMessage(e, "We couldn't save the campaign. Please try again."));
      return null;
    } finally {
      setSaving(false);
    }
  }, [api, campaign, form, rateFor]);

  const next = async () => {
    if (!form || !validateCurrentStep()) return;
    if (step === CREATIVE_STEP) {
      if (creatives.every((creative) => creative.status === "ARCHIVED")) {
        setSaveError("Add at least one creative before reviewing.");
        return;
      }
    }
    if (step === 1) {
      const saved = await saveDraft();
      if (!saved) return;
      if (creatives.length === 0) setCreativeEditorOpen(true);
    }
    setStep((current) => Math.min(STEPS.length - 1, current + 1));
  };

  const back = () => {
    if (step === 0) {
      if (router.canGoBack()) router.back();
      else router.replace("/(app)/ads" as never);
      return;
    }
    setSaveError(null);
    setStep((current) => Math.max(0, current - 1));
  };

  const saveAndExit = async () => {
    const saved = await saveDraft();
    if (saved) router.replace(`/(app)/ads/campaigns/${saved.id}` as never);
  };

  const creativeSaved = (saved: CreativeView) => {
    setCreatives((current) => {
      const rest = current.filter((creative) => creative.id !== saved.id);
      return [...rest, saved];
    });
    setEditingCreative(null);
    setCreativeEditorOpen(false);
  };

  const submit = async () => {
    if (!campaign) return;
    setSubmitting(true);
    setSaveError(null);
    try {
      // Save any final campaign edits first; submission itself is a separate
      // backend transition and remains the authority for the resulting status.
      const fresh = await saveDraft();
      if (!fresh) return;
      const result = await api.transition(fresh.id, "submit");
      setSubmitted(result);
    } catch (e) {
      setSaveError(friendlyAdsMessage(e, "We couldn't submit this campaign."));
    } finally {
      setSubmitting(false);
    }
  };

  const title = editing ? "Edit campaign" : "New campaign";
  if (loadError) {
    return (
      <AdsShell title={title}>
        <View style={styles.state}>
          <ErrorState message={loadError} onRetry={load} />
        </View>
      </AdsShell>
    );
  }
  if (!form) {
    return (
      <AdsShell title={title}>
        <ActivityIndicator accessibilityLabel="Loading campaign editor" color={theme.primary} />
      </AdsShell>
    );
  }

  if (submitted) {
    const status = submitted.status.replace(/_/g, " ").toLowerCase();
    return (
      <AdsShell title="Campaign submitted" backFallback="/(app)/ads">
        <View style={[styles.confirmation, { backgroundColor: theme.background, borderColor: theme.border }]}
        >
          <View style={[styles.confirmIcon, { backgroundColor: theme.primarySurface }]}
          >
            <Ionicons name="checkmark-circle" size={44} color={theme.primary} />
          </View>
          <ThemedText style={TextStyles.title}>{submitted.name}</ThemedText>
          <ThemedText style={TextStyles.body} themeColor="textSecondary">
            Submitted successfully. Current status: {status}.
          </ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            The campaign is not shown as active until the backend moves it through review,
            payment and delivery eligibility.
          </ThemedText>
          <PrimaryButton
            label="View campaign"
            onPress={() => router.replace(`/(app)/ads/campaigns/${submitted.id}` as never)}
          />
          <PrimaryButton
            label="Back to Ad Manager"
            variant="secondary"
            onPress={() => router.replace("/(app)/ads" as never)}
          />
        </View>
      </AdsShell>
    );
  }

  const fixed = form.pricingModel === "FIXED_FEE";
  const flatRate = rateFor("FLAT");
  const selectedRate = rateFor(fixed ? "FLAT" : form.chargeModel);
  const currency = selectedRate?.currencyCode ?? "USD";
  const days = billableDays(form);
  const feeEstimate = fixed && flatRate && days !== null ? flatRate.rateMinor * days : null;
  const liveCreatives = creatives.filter((creative) => creative.status !== "ARCHIVED");
  const creativeSummaryText = liveCreatives.length
    ? `${liveCreatives.length} creative${liveCreatives.length === 1 ? "" : "s"} ready`
    : "No creative yet";

  const targetSummary = (...dimensions: string[]) => {
    const rules = form.targets.filter((t) => dimensions.includes(t.dimension) && t.mode === "INCLUDE");
    const excluded = form.targets.filter((t) => dimensions.includes(t.dimension) && t.mode === "EXCLUDE").length;
    const first = rules.length ? (labels[rules[0].id] ?? "1 chosen") : "None";
    const included = rules.length > 1 ? `${first} +${rules.length - 1}` : first;
    return excluded ? `${included} · ${excluded} excluded` : included;
  };
  const rows: SummaryRow[] = [
    { key: "communities", icon: "people-outline", title: "Communities", value: targetSummary("COMMUNITY"), onPress: () => setSheet("audience") },
    { key: "countries", icon: "globe-outline", title: "Countries", value: targetSummary("ORIGIN_COUNTRY", "DESTINATION_COUNTRY"), onPress: () => setSheet("audience") },
    { key: "schedule", icon: "calendar-outline", title: "Schedule", value: `${shortDate(form.startDate)} – ${shortDate(form.endDate)}`, onPress: () => setSheet("schedule") },
    {
      key: "placements", icon: "apps-outline", title: "Placements",
      value: form.placements.map((code) => placementNames[code] ?? placementLabel(code)).join(", ") || "None",
      onPress: () => setSheet("placements"),
    },
    {
      key: "limit", icon: "repeat-outline", title: "Viewer limit",
      value: form.frequencyCapCount.trim() ? `${form.frequencyCapCount} per ${form.frequencyCapWindowHours || "?"} h` : "None",
      onPress: () => setSheet("limit"),
    },
  ];
  const done = <PrimaryButton label="Done" onPress={() => setSheet(null)} />;
  const primary =
    step === REVIEW_STEP
      ? { label: "Submit for review", run: submit, busy: submitting || saving, off: submitting || saving || liveCreatives.length === 0 }
      : { label: "Continue", run: next, busy: saving, off: saving };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <ScreenBar title={title} onBack={back} onMore={step <= CREATIVE_STEP ? () => setMenuOpen(true) : undefined} />
        <KeyboardAwareScrollView style={styles.root} contentContainerStyle={styles.content}>
          <WizardProgress step={step + 1} total={STEPS.length} title={STEPS[step]} />

          {step === 0 ? (
            <>
          {!editing && accounts.length > 0 ? (
            <Section
              title="Advertise as"
              subtitle="This can't be changed after the campaign is created."
              icon="person-circle-outline"
            >
              <ChipGroup
                accessibilityLabel="Advertise as"
                options={[
                  { value: ME, label: "Myself", icon: "person-outline" as const },
                  ...accounts.map((account) => ({
                    value: account.id,
                    label: account.label,
                    icon: "storefront-outline" as const,
                  })),
                ]}
                selected={[form.businessAccountId ?? ME]}
                onToggle={(value) => update({ businessAccountId: value === ME ? null : value })}
              />
            </Section>
          ) : null}
          <Section title="Campaign details" icon="create-outline">
            <FormInput
              label="Campaign name"
              value={form.name}
              onChangeText={(name) => update({ name })}
              error={errors.name}
              maxLength={200}
              required
            />
            <FormInput
              label="Description"
              value={form.description}
              onChangeText={(description) => update({ description })}
              error={errors.description}
              multiline
              hint="Internal notes and context for this campaign."
            />
            <ThemedText style={styles.label}>Campaign kind</ThemedText>
            {CAMPAIGN_KINDS.map((kind) => (
              <SelectCard
                key={kind.value}
                title={kind.label}
                text={kind.hint}
                icon={kind.value === "MARKETPLACE_AD" ? "bag-handle-outline" : "megaphone-outline"}
                selected={form.campaignKind === kind.value}
                onPress={() => update({ campaignKind: kind.value })}
              />
            ))}
          </Section>
          <Section title="Objective" subtitle="Choose the goal for your campaign." icon="flag-outline">
            {OBJECTIVES.map((objective) => (
              <SelectCard
                key={objective.value}
                title={objective.label}
                text={OBJECTIVE_HINTS[objective.value]}
                icon={OBJECTIVE_ICONS[objective.value]}
                selected={form.objective === objective.value}
                onPress={() => update({ objective: objective.value })}
              />
            ))}
          </Section>
            </>
          ) : null}

          {step === 1 ? (
            <PricingStep form={form} pricing={pricing} errors={errors} update={update} rows={rows} />
          ) : null}

          {step === CREATIVE_STEP && campaign ? (
            <>
          <Section
            title="Creatives"
            subtitle="At least one compatible creative is required before submission."
            icon="images-outline"
            right={
              liveCreatives.length > 0 && !creativeEditorOpen ? (
                <Pressable
                  onPress={() => {
                    setEditingCreative(null);
                    setCreativeResetKey((key) => key + 1);
                    setCreativeEditorOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Add another creative"
                  style={styles.inlineAction}
                >
                  <Ionicons name="add" size={16} color={theme.primary} />
                  <ThemedText style={[styles.inlineActionText, { color: theme.primary }]}>Add</ThemedText>
                </Pressable>
              ) : undefined
            }
          >
            {liveCreatives.length > 0 ? (
              <View style={styles.creativeList}>
                {liveCreatives.map((creative) => (
                  <View key={creative.id} style={[styles.creativeRow, { borderColor: theme.border }]}
                  >
                    <View style={styles.flex}>
                      <ThemedText style={TextStyles.name} numberOfLines={1}>{creative.name}</ThemedText>
                      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                        {creative.format.replace(/_/g, " ").toLowerCase()} · {creative.creativeType === "PROMOTED_CONTENT" ? "Promoted content" : "Dedicated"}
                      </ThemedText>
                    </View>
                    <CreativeStatusBadge status={creative.status} />
                    <Pressable
                      onPress={() => {
                        setEditingCreative(creative);
                        setCreativeResetKey((key) => key + 1);
                        setCreativeEditorOpen(true);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${creative.name}`}
                      hitSlop={8}
                    >
                      <Ionicons name="create-outline" size={19} color={theme.primary} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : (
              <ThemedText style={TextStyles.body} themeColor="textSecondary">
                Create your first creative below. You can add more after saving it.
              </ThemedText>
            )}
          </Section>

          {creativeEditorOpen || liveCreatives.length === 0 ? (
            <CreativeEditorForm
              key={`${editingCreative?.id ?? "new"}:${creativeResetKey}`}
              campaign={{ ...campaign, creatives: liveCreatives }}
              creative={editingCreative}
              submitLabel={editingCreative ? "Save creative" : "Save creative"}
              onSaved={creativeSaved}
            />
          ) : null}
            </>
          ) : null}

          {step === REVIEW_STEP ? (
            <>
          <Section title="Campaign summary" icon="document-text-outline">
            <InfoRow label="Name" value={form.name.trim() || "—"} />
            {form.description.trim() ? <InfoRow label="Description" value={form.description.trim()} /> : null}
            <InfoRow label="Kind" value={CAMPAIGN_KINDS.find((kind) => kind.value === form.campaignKind)?.label ?? form.campaignKind} />
            <InfoRow label="Objective" value={OBJECTIVES.find((objective) => objective.value === form.objective)?.label ?? form.objective} />
            <InfoRow label="Pricing" value={fixed ? "Fixed fee" : "Prepaid budget"} />
            <InfoRow label="How you pay" value={chargeModelLabel(fixed ? "FLAT" : form.chargeModel)} />
            <InfoRow label="Currency" value={campaign?.currencyCode ?? currency} />
            {fixed ? (
              <InfoRow
                label="Fixed fee"
                value={campaign ? formatMinor(campaign.fixedFeeAmountMinor, campaign.currencyCode) : feeEstimate !== null ? `~${formatMinor(feeEstimate, currency)}` : "—"}
              />
            ) : (
              <>
                <InfoRow
                  label="Price"
                  value={campaign ? `${formatMinor(campaign.bidAmountMinor, campaign.currencyCode)} ${campaign.chargeModel === "CPC" ? "per click" : "per 1,000 impressions"}` : selectedRate ? `${formatMinor(selectedRate.rateMinor, selectedRate.currencyCode)} ${form.chargeModel === "CPC" ? "per click" : "per 1,000 impressions"}` : "—"}
                />
                <InfoRow label="Total budget" value={form.budget ? `${form.budget} ${currency}` : "—"} />
                {form.dailyBudget.trim() ? <InfoRow label="Daily cap" value={`${form.dailyBudget} ${currency}`} /> : null}
              </>
            )}
            <InfoRow label="Schedule" value={`${form.startDate} ${form.startTime} – ${form.endDate} ${form.endTime}`} />
            <InfoRow label="Timezone" value={form.timezone} />
            {form.frequencyCapCount.trim() ? (
              <InfoRow label="Viewer limit" value={`at most ${form.frequencyCapCount} times per ${form.frequencyCapWindowHours} hours per person`} />
            ) : null}
          </Section>

          <Section title="Audience" icon="people-outline">
            {form.targets.length === 0 ? <InfoRow label="Rules" value="None" /> : null}
            {form.targets.map((target) => (
              <InfoRow
                key={`${target.dimension}:${target.id}`}
                label={`${target.mode === "INCLUDE" ? "Include" : "Exclude"} · ${target.dimension.replace(/_/g, " ").toLowerCase()}`}
                value={labels[target.id] ?? "Loading…"}
              />
            ))}
          </Section>

          <Section title="Placements" icon="apps-outline">
            {form.placements.map((code) => (
              <InfoRow key={code} label={placementNames[code] ?? placementLabel(code)} value={code} />
            ))}
          </Section>

          <Section title="Creatives" icon="images-outline">
            <InfoRow label="Ready" value={creativeSummaryText} />
            {liveCreatives.map((creative) => (
              <InfoRow key={creative.id} label={creative.name} value={creative.format.replace(/_/g, " ").toLowerCase()} />
            ))}
            {liveCreatives.length === 0 ? (
              <ThemedText style={[styles.errorText, { color: theme.error }]} accessibilityRole="alert">
                Add at least one creative before submitting.
              </ThemedText>
            ) : null}
          </Section>
            </>
          ) : null}

          {saveError ? (
            <ThemedText style={[styles.errorText, { color: theme.error }]} accessibilityRole="alert">
              {saveError}
            </ThemedText>
          ) : null}
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { borderTopColor: theme.divider }]}>
          <View style={styles.footerButton}>
            <Pressable
              onPress={back}
              accessibilityRole="button"
              accessibilityLabel={step === 0 ? "Cancel" : "Back"}
              style={({ pressed }) => [
                styles.backButton,
                { backgroundColor: theme.surfaceRaised, borderColor: theme.borderDefault },
                pressed && styles.pressed,
              ]}
            >
              <ThemedText style={TextStyles.button}>{step === 0 ? "Cancel" : "Back"}</ThemedText>
            </Pressable>
          </View>
          <View style={styles.footerButton}>
            <PrimaryButton label={primary.label} onPress={() => void primary.run()} loading={primary.busy}
              disabled={primary.off} />
          </View>
        </View>
      </SafeAreaView>

      <Sheet visible={sheet === "audience"} title="Audience" onClose={() => setSheet(null)} footer={done}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          Rules combine with OR inside a group and AND across groups. Interest delivery only reaches viewers who opted in.
        </ThemedText>
        <TargetingEditor
          api={api}
          targets={form.targets}
          labels={labels}
          onChange={(targets) => update({ targets })}
          onLabel={(id, label) => setLabels((current) => ({ ...current, [id]: label }))}
        />
      </Sheet>
      <Sheet visible={sheet === "schedule"} title="Schedule" onClose={() => setSheet(null)} footer={done}>
            <View style={styles.row}>
              <DateField
                label="Start date"
                value={form.startDate}
                onChange={(startDate) => update({ startDate })}
                error={errors.startDate}
              />
              <TimeField
                label="Start time"
                value={form.startTime}
                onChange={(startTime) => update({ startTime })}
              />
            </View>
            <View style={styles.row}>
              <DateField
                label="End date"
                value={form.endDate}
                onChange={(endDate) => update({ endDate })}
                error={errors.endDate}
              />
              <TimeField
                label="End time"
                value={form.endTime}
                onChange={(endTime) => update({ endTime })}
              />
            </View>
            <SelectField
              label="Timezone"
              value={form.timezone}
              options={zoneOptions}
              onChange={(timezone) => update({ timezone })}
              placeholder="Choose a time zone"
              modalTitle="Timezone"
              searchPlaceholder="Search city, region or GMT offset"
              leadingIcon="globe-outline"
              hint="Schedule times are interpreted in this timezone. Your device timezone is selected by default."
              error={errors.timezone}
            />
      </Sheet>
      <Sheet visible={sheet === "placements"} title="Placements" onClose={() => setSheet(null)} footer={done}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          A creative only serves where its format matches the placement.
        </ThemedText>
        <PlacementSelector
          placements={placements}
          selected={form.placements}
          error={errors.placements}
          onToggle={(code) =>
            update({
              placements: form.placements.includes(code)
                ? form.placements.filter((placement) => placement !== code)
                : [...form.placements, code],
            })
          }
        />
      </Sheet>
      <Sheet visible={sheet === "limit"} title="Viewer limit" onClose={() => setSheet(null)} footer={done}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          Limit how many times the same person can see this ad within a period. Most campaigns don’t need this.
        </ThemedText>
            <View style={styles.row}>
              <View style={styles.flex}>
                <FormInput
                  label="Maximum views per person"
                  value={form.frequencyCapCount}
                  onChangeText={(frequencyCapCount) => update({ frequencyCapCount })}
                  error={errors.frequencyCapCount}
                  keyboardType="number-pad"
                  placeholder="e.g. 3"
                />
              </View>
              <View style={styles.flex}>
                <FormInput
                  label="Within how many hours"
                  value={form.frequencyCapWindowHours}
                  onChangeText={(frequencyCapWindowHours) => update({ frequencyCapWindowHours })}
                  error={errors.frequencyCapWindowHours}
                  keyboardType="number-pad"
                  placeholder="e.g. 24"
                />
              </View>
            </View>
      </Sheet>
      <ActionSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        groups={[[{ key: "save", label: "Save draft and exit", icon: "save-outline", onPress: () => void saveAndExit() }]]}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.four, gap: Spacing.three },
  state: { minHeight: 320 },
  flex: { flex: 1 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  row: { flexDirection: "row", gap: Spacing.three },
  pressed: { opacity: 0.78 },
  selectCard: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two + 2,
  },
  selectTitle: { fontSize: 15, lineHeight: 20, fontWeight: "700" },
  selectText: { fontSize: 12, lineHeight: 16 },
  creativeList: { gap: Spacing.two },
  creativeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    padding: Spacing.two + 2,
  },
  inlineAction: { flexDirection: "row", alignItems: "center", gap: 3, minHeight: 32 },
  inlineActionText: { fontSize: 13, lineHeight: 18, fontWeight: "800" },
  errorText: { textAlign: "center", fontSize: 13, lineHeight: 18 },
  footer: { flexDirection: "row", gap: 12, borderTopWidth: 1, paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: Spacing.two },
  footerButton: { flex: 1 },
  backButton: { minHeight: 52, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: BorderRadius.full },
  confirmation: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.xl,
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.four,
  },
  confirmIcon: {
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: "center",
    justifyContent: "center",
  },
});
