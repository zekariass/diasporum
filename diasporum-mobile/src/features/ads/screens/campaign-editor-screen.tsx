/**
 * CampaignEditorScreen — create a campaign, or edit one in DRAFT/REJECTED.
 * Route: /(app)/ads/campaigns/new and /(app)/ads/campaigns/[id]/edit.
 * Saving keeps the campaign as a draft; submission happens on the detail
 * screen once at least one creative exists.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ErrorState } from "@/shared/components/error-state";
import { FormInput } from "@/shared/components/form-input";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { AdsShell, ChipGroup, DateField, Section } from "../components/ads-ui";
import { TargetingEditor } from "../components/targeting-editor";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { PickOption, PlacementView } from "../types/advertiser-types";
import { friendlyAdsMessage } from "../utils/ads-errors";
import { placementIcon } from "../utils/ad-labels";
import {
  emptyCampaignForm,
  formFromCampaign,
  OBJECTIVES,
  PRICING,
  toCampaignInput,
  validateCampaignForm,
  type CampaignFormErrors,
  type CampaignFormState,
} from "../utils/campaign-form";

const ME = "__me__";

const OBJECTIVE_ICONS: Record<string, React.ComponentProps<typeof Ionicons>["name"]> = {
  AWARENESS: "eye-outline",
  TRAFFIC: "navigate-outline",
  ENGAGEMENT: "heart-outline",
  LEADS: "people-outline",
  CONVERSIONS: "cart-outline",
};

export default function CampaignEditorScreen() {
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string; businessAccountId?: string }>();
  const campaignId = typeof params.id === "string" ? params.id : null;
  const editing = campaignId !== null;

  const [form, setForm] = useState<CampaignFormState | null>(null);
  const [errors, setErrors] = useState<CampaignFormErrors>({});
  const [placements, setPlacements] = useState<PlacementView[]>([]);
  const [accounts, setAccounts] = useState<PickOption[]>([]);
  const [currencies, setCurrencies] = useState<string[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [placementRes, accountList, currencyList] = await Promise.all([
        api.placements(),
        api.advertiserAccounts().catch(() => [] as PickOption[]),
        api.currencies().catch(() => [] as string[]),
      ]);
      setPlacements(placementRes.items);
      setAccounts(accountList);
      if (campaignId) {
        const campaign = await api.campaign(campaignId);
        setForm(formFromCampaign(campaign));
        setCurrencies(Array.from(new Set([campaign.currencyCode, ...currencyList])));
      } else {
        setCurrencies(currencyList);
        const preset =
          typeof params.businessAccountId === "string" &&
          accountList.some((a) => a.id === params.businessAccountId)
            ? params.businessAccountId
            : null;
        setForm(emptyCampaignForm(new Date(), currencyList[0] ?? "", preset));
      }
    } catch (e) {
      setLoadError(friendlyAdsMessage(e, "We couldn't load the campaign editor."));
    }
  }, [api, campaignId, params.businessAccountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Resolve names for existing targeting rules (ids only on the wire).
  const targetKey = form?.targets.map((t) => `${t.dimension}:${t.id}`).join(",") ?? "";
  useEffect(() => {
    if (!form || form.targets.length === 0) return;
    const missing = form.targets.filter((t) => !labels[t.id]);
    if (missing.length === 0) return;
    let cancelled = false;
    const add = (options: PickOption[]) => {
      if (cancelled) return;
      setLabels((prev) => {
        const next = { ...prev };
        for (const o of options) next[o.id] = o.label;
        return next;
      });
    };
    const dims = new Set(missing.map((t) => t.dimension));
    if (dims.has("ORIGIN_COUNTRY") || dims.has("DESTINATION_COUNTRY"))
      void api.countries().then(add).catch(() => {});
    if (dims.has("INTEREST")) void api.interests().then(add).catch(() => {});
    for (const t of missing.filter((m) => m.dimension === "COMMUNITY"))
      void api.community(t.id).then((o) => add([o])).catch(() => add([{ id: t.id, label: "Community" }]));
    return () => {
      cancelled = true;
    };
    // labels intentionally excluded: only re-run when the rule set changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, targetKey]);

  const update = useCallback((patch: Partial<CampaignFormState>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setErrors((e) => {
      const next = { ...e };
      for (const key of Object.keys(patch)) delete next[key as keyof CampaignFormState];
      return next;
    });
  }, []);

  const placementOptions = useMemo(
    () => placements.map((p) => ({ value: p.code, label: p.name, icon: placementIcon(p.code) })),
    [placements],
  );

  const save = async () => {
    if (!form) return;
    const found = validateCampaignForm(form, new Date());
    setErrors(found);
    setSaveError(null);
    if (Object.keys(found).length > 0) {
      setSaveError("Check the highlighted fields.");
      return;
    }
    setSaving(true);
    try {
      const input = toCampaignInput(form);
      const saved = campaignId
        ? await api.updateCampaign(campaignId, input)
        : await api.createCampaign(input);
      router.replace(`/(app)/ads/campaigns/${saved.id}` as never);
    } catch (e) {
      setSaveError(friendlyAdsMessage(e, "We couldn't save the campaign. Please try again."));
    } finally {
      setSaving(false);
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
        <ActivityIndicator accessibilityLabel="Loading" />
      </AdsShell>
    );
  }

  const currency = form.currencyCode;
  const moneyLabel = (label: string) => (currency ? `${label} (${currency})` : label);
  const fixed = form.pricing === "FIXED_FEE";

  return (
    <AdsShell title={title}>
      {!editing && accounts.length > 0 ? (
        <Section
          title="Advertise as"
          subtitle="This can't be changed after the campaign is created."
          icon="person-circle-outline"
        >
          <ChipGroup
            options={[
              { value: ME, label: "Myself", icon: "person-outline" as const },
              ...accounts.map((a) => ({ value: a.id, label: a.label, icon: "storefront-outline" as const })),
            ]}
            selected={[form.businessAccountId ?? ME]}
            onToggle={(v) => update({ businessAccountId: v === ME ? null : v })}
          />
        </Section>
      ) : null}

      <Section title="Basics" icon="create-outline">
        <FormInput
          label="Campaign name"
          value={form.name}
          onChangeText={(name) => update({ name })}
          error={errors.name}
          maxLength={200}
          required
        />
        <FormInput
          label="Notes (only you see these)"
          value={form.description}
          onChangeText={(description) => update({ description })}
          error={errors.description}
          multiline
        />
        <ThemedText style={styles.label}>Objective</ThemedText>
        <ChipGroup
          options={OBJECTIVES.map((o) => ({ ...o, icon: OBJECTIVE_ICONS[o.value] }))}
          selected={[form.objective]}
          onToggle={(objective) => update({ objective })}
        />
      </Section>

      <Section
        title="Where your ads appear"
        subtitle="Creatives must match the format of at least one placement."
        icon="apps-outline"
        error={errors.placements}
      >
        <ChipGroup
          options={placementOptions}
          selected={form.placements}
          onToggle={(code) =>
            update({
              placements: form.placements.includes(code)
                ? form.placements.filter((p) => p !== code)
                : [...form.placements, code],
            })
          }
        />
      </Section>

      <Section
        title="Audience"
        subtitle="Ads show to people browsing a matching community. Include at least one community or country."
        icon="people-outline"
        error={errors.targets}
      >
        <TargetingEditor
          api={api}
          targets={form.targets}
          labels={labels}
          onChange={(targets) => update({ targets })}
          onLabel={(id, label) => setLabels((l) => ({ ...l, [id]: label }))}
        />
      </Section>

      <Section title="Budget" icon="wallet-outline" error={errors.currencyCode}>
        <ChipGroup
          options={PRICING.map((p) => ({ value: p.value, label: p.label }))}
          selected={[form.pricing]}
          onToggle={(pricing) => update({ pricing })}
        />
        <ThemedText style={styles.hint} themeColor="textSecondary">
          {PRICING.find((p) => p.value === form.pricing)?.hint}
        </ThemedText>
        {currencies.length > 0 ? (
          <>
            <ThemedText style={styles.label}>Currency</ThemedText>
            <ChipGroup
              options={currencies.map((c) => ({ value: c, label: c }))}
              selected={[form.currencyCode]}
              onToggle={(currencyCode) => update({ currencyCode })}
            />
          </>
        ) : (
          <FormInput
            label="Currency code"
            value={form.currencyCode}
            onChangeText={(v) => update({ currencyCode: v.trim().toUpperCase().slice(0, 3) })}
            autoCapitalize="characters"
            placeholder="GBP"
            maxLength={3}
          />
        )}
        {fixed ? (
          <FormInput
            label={moneyLabel("Fee")}
            value={form.fixedFee}
            onChangeText={(fixedFee) => update({ fixedFee })}
            error={errors.fixedFee}
            keyboardType="decimal-pad"
            placeholder="0.00"
          />
        ) : (
          <>
            <FormInput
              label={moneyLabel(form.pricing === "CPM" ? "Price per 1,000 views" : "Price per click")}
              value={form.bid}
              onChangeText={(bid) => update({ bid })}
              error={errors.bid}
              keyboardType="decimal-pad"
              placeholder="0.00"
            />
            <FormInput
              label={moneyLabel("Total budget")}
              value={form.budget}
              onChangeText={(budget) => update({ budget })}
              error={errors.budget}
              keyboardType="decimal-pad"
              placeholder="0.00"
            />
            <FormInput
              label={moneyLabel("Daily limit (optional)")}
              value={form.dailyBudget}
              onChangeText={(dailyBudget) => update({ dailyBudget })}
              error={errors.dailyBudget}
              keyboardType="decimal-pad"
              placeholder="No limit"
            />
          </>
        )}
        <View style={[styles.note, { backgroundColor: theme.primarySurface }]}>
          <Ionicons name="shield-checkmark-outline" size={16} color={theme.primaryDark} />
          <ThemedText style={[styles.hint, styles.flex, { color: theme.primaryDark }]}>
            You pay after approval. The Diasporum team confirms your payment before the campaign
            starts.
          </ThemedText>
        </View>
      </Section>

      <Section
        title="Schedule"
        subtitle={`Dates are in your timezone (${form.timezone}).`}
        icon="calendar-outline"
      >
        <View style={styles.row}>
          <DateField
            label="Start"
            value={form.startDate}
            onChange={(startDate) => update({ startDate })}
            error={errors.startDate}
          />
          <DateField
            label="End"
            value={form.endDate}
            onChange={(endDate) => update({ endDate })}
            error={errors.endDate}
          />
        </View>
      </Section>

      <Section
        title="Frequency cap (optional)"
        subtitle="Limit how often one person is counted seeing your ad."
        icon="repeat-outline"
      >
        <View style={styles.row}>
          <View style={styles.flex}>
            <FormInput
              label="Times"
              value={form.frequencyCapCount}
              onChangeText={(frequencyCapCount) => update({ frequencyCapCount })}
              error={errors.frequencyCapCount}
              keyboardType="number-pad"
              placeholder="e.g. 3"
            />
          </View>
          <View style={styles.flex}>
            <FormInput
              label="Per hours"
              value={form.frequencyCapWindowHours}
              onChangeText={(frequencyCapWindowHours) => update({ frequencyCapWindowHours })}
              error={errors.frequencyCapWindowHours}
              keyboardType="number-pad"
              placeholder="e.g. 24"
            />
          </View>
        </View>
      </Section>

      {saveError ? (
        <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
          {saveError}
        </ThemedText>
      ) : null}
      <PrimaryButton
        label={editing ? "Save changes" : "Create draft"}
        onPress={() => void save()}
        loading={saving}
        disabled={saving}
      />
      <ThemedText style={[styles.hint, styles.center]} themeColor="textSecondary">
        {editing
          ? "Changes stay in draft until you submit the campaign."
          : "Saved as a draft. Add a creative next, then submit for review."}
      </ThemedText>
    </AdsShell>
  );
}

const styles = StyleSheet.create({
  state: { minHeight: 320 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  hint: { fontSize: 12, lineHeight: 16 },
  center: { textAlign: "center" },
  note: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.md,
    padding: Spacing.two + 2,
  },
  row: { flexDirection: "row", gap: Spacing.three },
  flex: { flex: 1 },
  error: { textAlign: "center" },
});
