/**
 * CampaignEditorScreen — multi-step campaign creation and draft-editing
 * wizard. Campaign settings are saved as a draft before creatives are added;
 * review and submission always use the backend's returned campaign status.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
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
  CHARGE_MODELS,
  emptyCampaignForm,
  formFromCampaign,
  OBJECTIVES,
  toCampaignInput,
  validateCampaignForm,
  type CampaignFormErrors,
  type CampaignFormState,
} from "../utils/campaign-form";
import { chargeModelLabel, placementLabel } from "../utils/ad-labels";

const ME = "__me__";

const STEPS = [
  { title: "Campaign details", subtitle: "Name the campaign and choose what kind it is." },
  { title: "Objective & pricing", subtitle: "Choose the goal and how the campaign is funded." },
  { title: "Audience", subtitle: "Define which communities, countries and interests to reach." },
  { title: "Placements", subtitle: "Choose where your advertisements may appear." },
  { title: "Budget & schedule", subtitle: "Set spending limits and when the campaign runs." },
  { title: "Ad creative", subtitle: "Add the content people will see." },
  { title: "Review & submit", subtitle: "Check everything before sending the campaign for review." },
] as const;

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
  icon,
  selected,
  onPress,
}: {
  title: string;
  text: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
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
          borderColor: selected ? theme.primary : theme.border,
          backgroundColor: selected ? theme.primarySurface : theme.background,
        },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.selectIcon, { backgroundColor: selected ? theme.primary : theme.backgroundElement }]}
      >
        <Ionicons name={icon} size={19} color={selected ? theme.onPrimary : theme.primary} />
      </View>
      <View style={styles.flex}>
        <ThemedText style={styles.selectTitle}>{title}</ThemedText>
        <ThemedText style={styles.selectText} themeColor="textSecondary">
          {text}
        </ThemedText>
      </View>
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={21}
        color={selected ? theme.primary : theme.textMuted}
      />
    </Pressable>
  );
}

function stepFields(step: number): (keyof CampaignFormState)[] {
  switch (step) {
    case 0:
      return ["name", "description", "campaignKind"];
    case 1:
      return ["objective"];
    case 2:
      return ["targets"];
    case 3:
      return ["placements"];
    case 4:
      return [
        "budget",
        "dailyBudget",
        "startDate",
        "endDate",
        "timezone",
        "frequencyCapCount",
        "frequencyCapWindowHours",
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
    if (step === 4) {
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

  const title = editing ? "Edit campaign" : "Create campaign";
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
  const prepaid = form.pricingModel === "PREPAID_BUDGET";
  const flatRate = rateFor("FLAT");
  const cpmRate = rateFor("CPM");
  const cpcRate = rateFor("CPC");
  const selectedRate = rateFor(fixed ? "FLAT" : form.chargeModel);
  const currency = selectedRate?.currencyCode ?? "USD";
  const days = billableDays(form);
  const feeEstimate = fixed && flatRate && days !== null ? flatRate.rateMinor * days : null;
  const moneyLabel = (label: string) => `${label} (${currency})`;
  const liveCreatives = creatives.filter((creative) => creative.status !== "ARCHIVED");
  const creativeSummaryText = liveCreatives.length
    ? `${liveCreatives.length} creative${liveCreatives.length === 1 ? "" : "s"} ready`
    : "No creative yet";

  return (
    <AdsShell title={title} subtitle={editing ? form.name : undefined}>
      <WizardProgress
        step={step + 1}
        total={STEPS.length}
        title={STEPS[step].title}
        subtitle={STEPS[step].subtitle}
      />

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
        </>
      ) : null}

      {step === 1 ? (
        <>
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

          <Section
            title="Pricing model"
            subtitle={`Prices are set by Diasporum for ${pricing?.countryName ?? "your market"} — you choose how to fund the campaign.`}
            icon="wallet-outline"
          >
            {flatRate ? (
              <SelectCard
                title="Fixed fee"
                text={`${formatMinor(flatRate.rateMinor, flatRate.currencyCode)} per day — one payment covers the whole schedule.`}
                icon="pricetag-outline"
                selected={form.pricingModel === "FIXED_FEE"}
                onPress={() => update({ pricingModel: "FIXED_FEE" })}
              />
            ) : null}
            {cpmRate || cpcRate ? (
              <SelectCard
                title="Prepaid budget"
                text="Fund delivery in advance and spend as ads are delivered."
                icon="wallet-outline"
                selected={form.pricingModel === "PREPAID_BUDGET"}
                onPress={() => update({ pricingModel: "PREPAID_BUDGET" })}
              />
            ) : null}
            {!flatRate && !cpmRate && !cpcRate ? (
              <ThemedText style={TextStyles.body} themeColor="textSecondary">
                Advertising pricing isn’t available in your market yet.
              </ThemedText>
            ) : null}
            {prepaid ? (
              <>
                <ThemedText style={styles.label}>Charged per</ThemedText>
                {CHARGE_MODELS.filter((charge) => rateFor(charge.value)).map((charge) => {
                  const rate = rateFor(charge.value);
                  return (
                    <SelectCard
                      key={charge.value}
                      title={charge.label}
                      text={rate ? `${formatMinor(rate.rateMinor, rate.currencyCode)} ${charge.value === "CPM" ? "per 1,000 impressions" : "per click"}` : charge.hint}
                      icon={charge.value === "CPM" ? "eye-outline" : "hand-left-outline"}
                      selected={form.chargeModel === charge.value}
                      onPress={() => update({ chargeModel: charge.value })}
                    />
                  );
                })}
              </>
            ) : null}
          </Section>
        </>
      ) : null}

      {step === 2 ? (
        <Section
          title="Audience targeting"
          subtitle="Rules combine with OR inside a dimension and AND across dimensions. Interest delivery only reaches viewers who opted in."
          icon="people-outline"
          error={errors.targets}
        >
          <TargetingEditor
            api={api}
            targets={form.targets}
            labels={labels}
            onChange={(targets) => update({ targets })}
            onLabel={(id, label) => setLabels((current) => ({ ...current, [id]: label }))}
          />
        </Section>
      ) : null}

      {step === 3 ? (
        <Section
          title="Placements"
          subtitle="Select every surface where this campaign may serve. A creative only serves where its format matches the placement format."
          icon="apps-outline"
        >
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
        </Section>
      ) : null}

      {step === 4 ? (
        <>
          <Section
            title="Budget"
            subtitle={fixed ? "The fee is the daily rate times each started day of the schedule." : "A total budget is required; the daily cap is optional."}
            icon="wallet-outline"
          >
            {fixed ? (
              <>
                <InfoRow label="Daily rate" value={flatRate ? formatMinor(flatRate.rateMinor, flatRate.currencyCode) : "—"} />
                <InfoRow label="Billable days" value={days !== null ? String(days) : "—"} />
                <InfoRow
                  label="Fixed fee"
                  value={feeEstimate !== null ? formatMinor(feeEstimate, currency) : "Set a valid schedule"}
                />
              </>
            ) : (
              <>
                <FormInput
                  label={moneyLabel("Total budget")}
                  value={form.budget}
                  onChangeText={(budget) => update({ budget })}
                  error={errors.budget}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  required
                />
                <FormInput
                  label={moneyLabel("Daily budget cap (optional)")}
                  value={form.dailyBudget}
                  onChangeText={(dailyBudget) => update({ dailyBudget })}
                  error={errors.dailyBudget}
                  keyboardType="decimal-pad"
                  placeholder="No daily cap"
                />
              </>
            )}
          </Section>

          <Section
            title="Schedule"
            subtitle={`Times are interpreted in ${form.timezone || "the selected timezone"}.`}
            icon="calendar-outline"
          >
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
          </Section>

          <Section
            title="Repeat views (optional)"
            subtitle="Limit how many times the same person can see this ad within a period. Most campaigns don't need this."
            icon="repeat-outline"
          >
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
          </Section>
        </>
      ) : null}

      {step === 5 && campaign ? (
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

      {step === 6 ? (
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

      <View style={styles.footer}>
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel={step === 0 ? "Cancel" : "Back"}
          style={({ pressed }) => [styles.backButton, { borderColor: theme.border }, pressed && styles.pressed]}
        >
          <Ionicons name="arrow-back" size={17} color={theme.text} />
          <ThemedText style={TextStyles.button}>{step === 0 ? "Cancel" : "Back"}</ThemedText>
        </Pressable>
        {step <= 4 ? (
          <PrimaryButton
            label="Next"
            onPress={() => void next()}
            loading={saving}
            disabled={saving}
            style={styles.nextButton}
          />
        ) : step === 5 ? (
          <PrimaryButton
            label="Review campaign"
            onPress={() => {
              if (liveCreatives.length === 0) setSaveError("Add at least one creative before reviewing.");
              else {
                setSaveError(null);
                setStep(6);
              }
            }}
            style={styles.nextButton}
          />
        ) : (
          <PrimaryButton
            label="Submit for review"
            onPress={() => void submit()}
            loading={submitting || saving}
            disabled={submitting || saving || liveCreatives.length === 0}
            style={styles.nextButton}
          />
        )}
      </View>
      {step <= 5 ? (
        <Pressable
          onPress={() => void saveAndExit()}
          accessibilityRole="button"
          accessibilityLabel="Save draft and exit"
          disabled={saving}
          style={styles.saveDraft}
        >
          <ThemedText style={[TextStyles.buttonSmall, { color: theme.primary }]}
          >
            Save draft and exit
          </ThemedText>
        </Pressable>
      ) : null}
    </AdsShell>
  );
}

const styles = StyleSheet.create({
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
    borderWidth: 1.5,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two + 2,
  },
  selectIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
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
  footer: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  backButton: {
    minHeight: 52,
    minWidth: 108,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
  },
  nextButton: { flex: 1 },
  saveDraft: { alignSelf: "center", minHeight: 36, justifyContent: "center" },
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
