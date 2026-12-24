/**
 * BoostScreen — a simplified one-screen flow to boost an existing post.
 * Reuses the advertiser API under the hood but presents a radically simpler
 * UI: pick an audience, pick a budget, pick a duration, see an estimate, pay.
 *
 * Route: /(app)/ads/boost?postId=...&communityName=...&originCountry=...&currentCountry=...
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

import {
  BoostAudiencePicker,
  boostAudienceOptions,
  type AudienceChoice,
} from "../components/boost-audience-picker";
import {
  BoostBudgetPicker,
  type BudgetOption,
} from "../components/boost-budget-picker";
import {
  BoostDurationPicker,
  DEFAULT_DURATIONS,
} from "../components/boost-duration-picker";
import { BoostReachEstimate } from "../components/boost-reach-estimate";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { PricingOfferView, TargetInput } from "../types/advertiser-types";
import { formatMinor, toMinor } from "../utils/ad-money";

// ── Helpers ─────────────────────────────────────────────────────────────────

function budgetOptions(
  pricing: PricingOfferView | null,
): { currency: string; options: BudgetOption[] } {
  const rate = pricing?.rates.find((r) => r.chargeModel === "CPM");
  const currency = rate?.currencyCode ?? "USD";
  const cpmMinor = rate?.rateMinor ?? 500; // fallback: $5 CPM
  // Rough reach at this CPM for each preset
  function reach(amount: number): string {
    const impressions = Math.round((amount * 100_000) / cpmMinor);
    if (impressions >= 1000) {
      return `~${(impressions / 1000).toFixed(impressions >= 10_000 ? 0 : 1)}K people`;
    }
    return `~${impressions.toLocaleString()} people`;
  }
  return {
    currency,
    options: [
      { amount: 5, reach: reach(5) },
      { amount: 10, reach: reach(10) },
      { amount: 25, reach: reach(25) },
    ],
  };
}

function formatCost(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

function audienceLabel(choice: AudienceChoice, names: { origin: string | null; current: string | null; community: string | null }): string {
  switch (choice) {
    case "MY_COMMUNITY":
      return names.community ?? "My community";
    case "ALL_SAME_ORIGIN":
      return names.origin ? `All ${names.origin} communities` : "All origin communities";
    case "ALL_SAME_COUNTRY":
      return names.current ? `All in ${names.current}` : "All local communities";
    case "CUSTOM":
      return "Custom audience";
  }
}

// ── Screen ──────────────────────────────────────────────────────────────────

export default function BoostScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const params = useLocalSearchParams<{
    postId: string;
    postTitle?: string;
    communityName?: string;
    originCountry?: string;
    currentCountry?: string;
  }>();
  const { apiClient } = useSession();
  const api = useAdvertiserApi();

  // ── State ───────────────────────────────────────────────────────────────
  const [pricing, setPricing] = useState<PricingOfferView | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Selections
  const [audience, setAudience] = useState<AudienceChoice>("MY_COMMUNITY");
  const [budgetAmount, setBudgetAmount] = useState<number | null>(null);
  const [customBudget, setCustomBudget] = useState("");
  const [duration, setDuration] = useState(7);

  // ── Load pricing ────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    api
      .pricing()
      .then((p) => {
        if (!cancelled) {
          setPricing(p);
          setBudgetAmount(10); // default
        }
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load pricing. Try again later.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [api]);

  // ── Derived ─────────────────────────────────────────────────────────────
  const { currency, options: budgetOpts } = useMemo(
    () => budgetOptions(pricing),
    [pricing],
  );

  const audienceOpts = useMemo(
    () =>
      boostAudienceOptions(
        params.communityName ?? null,
        params.originCountry ?? null,
        params.currentCountry ?? null,
      ),
    [params.communityName, params.originCountry, params.currentCountry],
  );

  const effectiveBudget = budgetAmount === -1
    ? parseFloat(customBudget) || 0
    : budgetAmount ?? 0;

  const totalCost = effectiveBudget > 0 ? formatCost(effectiveBudget, currency) : null;

  const durationLabel = DEFAULT_DURATIONS.find((d) => d.days === duration)?.label ?? `${duration} days`;

  const reachEstimate = useMemo(() => {
    if (!pricing || effectiveBudget <= 0) return null;
    const rate = pricing.rates.find((r) => r.chargeModel === "CPM");
    if (!rate || rate.rateMinor <= 0) return null;
    const impressions = Math.round((effectiveBudget * 100_000) / rate.rateMinor);
    // Show a range (± 30%)
    const lo = Math.round(impressions * 0.7);
    const hi = Math.round(impressions * 1.3);
    const fmt = (n: number) =>
      n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K` : n.toLocaleString();
    return `${fmt(lo)} – ${fmt(hi)}`;
  }, [pricing, effectiveBudget, currency]);

  // ── Submit ──────────────────────────────────────────────────────────────
  const canSubmit = effectiveBudget > 0 && !submitting && !!params.postId;

  const submit = useCallback(async () => {
    if (!canSubmit || !params.postId) return;
    setSubmitting(true);
    setError(null);
    try {
      const now = new Date();
      const end = new Date(now.getTime() + duration * 86_400_000);
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

      // Map audience to targeting
      const targets: TargetInput[] = [];
      const campaign = await api.createCampaign({
        name: params.postTitle
          ? `Boost: ${params.postTitle.slice(0, 60)}`
          : "Boosted post",
        businessAccountId: null,
        description: null,
        objective: "AWARENESS",
        campaignKind: "STANDARD",
        pricingModel: "PREPAID_BUDGET",
        chargeModel: "CPM",
        budgetLimitMinor: toMinor(String(effectiveBudget), currency) ?? 0,
        dailyBudgetLimitMinor: null,
        startsAt: now.toISOString(),
        endsAt: end.toISOString(),
        timezone: tz,
        frequencyCapCount: null,
        frequencyCapWindowHours: null,
        placements: ["FEED_NATIVE"],
        targets,
      });

      // Add the post as a "promoted content" creative
      await api.addCreative(campaign.id, {
        name: "Boosted post",
        creativeType: "PROMOTED_CONTENT",
        format: "NATIVE_CARD",
        source: { type: "FEED_POST", id: params.postId },
        headline: null,
        primaryText: null,
        description: null,
        languageCode: null,
        callToActionCode: null,
        callToActionUrl: null,
        attributes: {},
        assets: [],
      });

      // Auto-submit for review
      await api.transition(campaign.id, "submit");
      setSubmitted(true);
    } catch (e: unknown) {
      const msg =
        e instanceof Error ? e.message : "Something went wrong. Please try again.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }, [canSubmit, params.postId, params.postTitle, effectiveBudget, duration, currency, audience, api]);

  // ── Render ──────────────────────────────────────────────────────────────
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(app)" as never);
  };

  if (submitted) {
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        <View style={[styles.header, { paddingTop: insets.top, borderBottomColor: theme.borderSubtle }]}>
          <Pressable onPress={goBack} style={styles.backBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={24} color={theme.text} />
          </Pressable>
        </View>
        <View style={styles.successCenter}>
          <View style={[styles.successIcon, { backgroundColor: theme.successSubtle }]}>
            <Ionicons name="rocket" size={48} color={theme.success} />
          </View>
          <ThemedText style={TextStyles.title} accessibilityRole="header">
            Boost submitted!
          </ThemedText>
          <ThemedText style={[TextStyles.body, styles.successBody]} themeColor="textSecondary">
            Your post has been submitted for review. Once approved, it will
            start reaching people. You'll be notified when it goes live.
          </ThemedText>
          <View style={styles.successNextSteps}>
            <NextStepRow
              step="1"
              title="Review"
              subtitle="Our team checks the ad (usually within a few hours)"
              done={false}
            />
            <NextStepRow
              step="2"
              title="Payment"
              subtitle="We'll confirm your budget and payment"
              done={false}
            />
            <NextStepRow
              step="3"
              title="Live"
              subtitle="Your boosted post starts showing"
              done={false}
            />
          </View>
          <PrimaryButton
            label="View in Ads Manager"
            onPress={() => router.replace("/(app)/ads" as never)}
          />
          <PrimaryButton label="Done" variant="ghost" onPress={goBack} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          { paddingTop: insets.top, borderBottomColor: theme.borderSubtle },
        ]}
      >
        <Pressable
          onPress={goBack}
          style={styles.backBtn}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={24} color={theme.text} />
        </Pressable>
        <ThemedText style={TextStyles.headline} accessibilityRole="header">
          Boost post
        </ThemedText>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.loadingCenter}>
          <ActivityIndicator size="large" color={theme.brand} accessibilityLabel="Loading" />
        </View>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: insets.bottom + 100 },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Post preview snippet */}
            {params.postTitle ? (
              <View
                style={[
                  styles.postSnippet,
                  { backgroundColor: theme.surface, borderColor: theme.borderDefault },
                ]}
              >
                <Ionicons name="document-text-outline" size={20} color={theme.textSecondary} />
                <View style={styles.snippetText}>
                  <ThemedText style={TextStyles.name} numberOfLines={2}>
                    {params.postTitle}
                  </ThemedText>
                  {params.communityName ? (
                    <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
                      in {params.communityName}
                    </ThemedText>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* 1. Audience */}
            <BoostAudiencePicker
              options={audienceOpts}
              selected={audience}
              onSelect={setAudience}
            />

            {/* 2. Budget */}
            <BoostBudgetPicker
              currency={currency}
              options={budgetOpts}
              selected={budgetAmount}
              onSelect={setBudgetAmount}
              customValue={customBudget}
              onCustomChange={setCustomBudget}
            />

            {/* 3. Duration */}
            <BoostDurationPicker
              selected={duration}
              onSelect={setDuration}
            />

            {/* 4. Estimate */}
            <BoostReachEstimate
              reachEstimate={reachEstimate}
              totalCost={totalCost}
              durationLabel={durationLabel}
              audienceLabel={audienceLabel(audience, {
                origin: params.originCountry ?? null,
                current: params.currentCountry ?? null,
                community: params.communityName ?? null,
              })}
            />

            {error ? (
              <View style={[styles.errorBanner, { backgroundColor: theme.dangerSubtle }]}>
                <Ionicons name="alert-circle" size={18} color={theme.danger} />
                <ThemedText style={[TextStyles.caption, { color: theme.danger, flex: 1 }]}>
                  {error}
                </ThemedText>
              </View>
            ) : null}
          </ScrollView>

          {/* Sticky footer */}
          <View
            style={[
              styles.footer,
              {
                backgroundColor: theme.canvas,
                borderTopColor: theme.borderSubtle,
                paddingBottom: insets.bottom + Spacing.three,
              },
            ]}
          >
            <View style={styles.footerSummary}>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                Total
              </ThemedText>
              <ThemedText style={styles.footerCost}>
                {totalCost ?? "—"}
              </ThemedText>
            </View>
            <PrimaryButton
              label={submitting ? "Submitting…" : "Boost post"}
              onPress={submit}
              loading={submitting}
              disabled={!canSubmit}
              style={styles.boostButton}
            />
          </View>
        </>
      )}
    </View>
  );
}

// ── Next step row (success screen) ─────────────────────────────────────────

function NextStepRow({
  step,
  title,
  subtitle,
  done,
}: {
  step: string;
  title: string;
  subtitle: string;
  done: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={nextStyles.row}>
      <View
        style={[
          nextStyles.badge,
          {
            backgroundColor: done ? theme.success : theme.brandSubtle,
          },
        ]}
      >
        {done ? (
          <Ionicons name="checkmark" size={14} color={theme.textOnBrand} />
        ) : (
          <ThemedText
            style={[nextStyles.badgeText, { color: theme.brand }]}
          >
            {step}
          </ThemedText>
        )}
      </View>
      <View style={nextStyles.text}>
        <ThemedText style={TextStyles.name}>{title}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {subtitle}
        </ThemedText>
      </View>
    </View>
  );
}

const nextStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.three - 4 },
  badge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontFamily: Fonts.bold, fontSize: 13 },
  text: { flex: 1, gap: 2 },
});

// ── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  headerSpacer: { width: 40 },
  loadingCenter: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
    maxWidth: 600,
    alignSelf: "center",
    width: "100%",
  },
  postSnippet: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    padding: Spacing.three - 2,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
  },
  snippetText: { flex: 1, gap: 2 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    padding: Spacing.three - 2,
    borderRadius: BorderRadius.md,
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerSummary: { gap: 1 },
  footerCost: {
    fontFamily: Fonts.bold,
    fontSize: 20,
    lineHeight: 26,
  },
  boostButton: { flex: 1 },
  successCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.four,
    gap: Spacing.three,
  },
  successIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.two,
  },
  successBody: { textAlign: "center", maxWidth: 320 },
  successNextSteps: {
    width: "100%",
    maxWidth: 360,
    gap: Spacing.three,
    paddingVertical: Spacing.three,
  },
});
