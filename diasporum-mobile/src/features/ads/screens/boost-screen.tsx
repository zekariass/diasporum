/**
 * Boosting one of your own posts on one screen: how to pay (a free Premium
 * boost, your own budget, or a pack of views from the app store), who sees it, and what that gets you. The server
 * decides which of those are on offer and turns the choice into a campaign.
 *
 * Route: /(app)/ads/boost?postId=...&postTitle=...
 */

import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { t } from "@/core/i18n";
import { PremiumTeaser } from "@/features/billing/components/premium-teaser";
import { useStoreProducts } from "@/features/billing/hooks/use-store-products";
import { storeName } from "@/features/billing/utils/store";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { StateView } from "@/shared/components/screen-states";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

import { BoostAudiencePicker } from "../components/boost-audience-picker";
import { BoostBudgetPicker } from "../components/boost-budget-picker";
import { BoostDurationPicker } from "../components/boost-duration-picker";
import { BoostPackPicker } from "../components/boost-pack-picker";
import { ChoiceRow } from "../components/choice-row";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { BoostAudienceKey, BoostOptions } from "../types/advertiser-types";
import { formatMinor, toMinor } from "../utils/ad-money";
import { friendlyAdsMessage } from "../utils/ads-errors";
import {
  boostAudiences,
  boostPayments,
  budgetPresets,
  viewsFor,
  type BoostPayment,
} from "../utils/boost-plan";

export default function BoostScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { postId, postTitle } = useLocalSearchParams<{ postId: string; postTitle?: string }>();
  const api = useAdvertiserApi();

  const [options, setOptions] = useState<BoostOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [payment, setPayment] = useState<BoostPayment | null>(null);
  const [audience, setAudience] = useState<BoostAudienceKey>("COMMUNITY");
  const [budget, setBudget] = useState<number | "custom">("custom");
  const [customBudget, setCustomBudget] = useState("");
  const [days, setDays] = useState(7);
  const [packId, setPackId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<BoostPayment | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const o = await api.boostOptions(postId);
      setOptions(o);
      setPayment(boostPayments(o)[0] ?? null);
      setBudget(budgetPresets(o)[1]?.minor ?? "custom");
    } catch (e) {
      setLoadError(friendlyAdsMessage(e, t("boost.failed")));
    }
  }, [api, postId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(app)" as never);
  };

  const currency = options?.currencyCode ?? "USD";
  const free = payment === "FREE";
  const fromStore = options?.payWith === "STORE";
  const store = useStoreProducts(fromStore ? options.packs.map((p) => p.storeProductId) : []);
  const packs = fromStore ? options.packs.filter((p) => store.products[p.storeProductId]) : [];
  const pack = packs.find((p) => p.id === packId) ?? packs[0] ?? null;
  const budgetMinor = budget === "custom" ? (toMinor(customBudget, currency) ?? 0) : budget;
  const views = free ? (options?.free.views ?? 0)
    : fromStore ? (pack?.views ?? 0) : viewsFor(budgetMinor, options?.rateMinor ?? null);
  const runDays = free ? (options?.free.days ?? 0) : fromStore ? (pack?.days ?? 0) : days;
  const canSubmit = !!payment && (free || (fromStore ? !!pack : budgetMinor > 0)) && !submitting;

  const submit = async () => {
    if (!canSubmit || !payment) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.boost({ postId, audience, free, ...(free ? {} : fromStore ? { packId: pack?.id } : { budgetMinor, days }) });
      setSubmitted(payment);
    } catch (e) {
      setError(friendlyAdsMessage(e, t("boost.submitFailed")));
    } finally {
      setSubmitting(false);
    }
  };

  const header = (title: string | null) => (
    <View style={[styles.header, { paddingTop: insets.top, borderBottomColor: theme.borderSubtle }]}>
      <Pressable
        onPress={goBack}
        style={styles.backBtn}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={t("boost.close")}
      >
        <Ionicons name="close" size={24} color={theme.text} />
      </Pressable>
      {title ? (
        <ThemedText style={TextStyles.headline} accessibilityRole="header">{title}</ThemedText>
      ) : null}
    </View>
  );

  if (submitted) {
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        {header(null)}
        <View style={styles.sent}>
          <Ionicons name="rocket-outline" size={48} color={theme.brand} />
          <ThemedText style={TextStyles.title} accessibilityRole="header">{t("boost.sentTitle")}</ThemedText>
          <ThemedText style={[TextStyles.body, styles.sentBody]} themeColor="textSecondary">
            {submitted === "FREE"
              ? t("boost.sentBody")
              : fromStore ? t("boost.sentBodyStore", { store: storeName() }) : t("boost.sentBodyPaid")}
          </ThemedText>
          <View style={styles.sentActions}>
            <PrimaryButton label={t("boost.done")} onPress={goBack} />
            <PrimaryButton
              label={t("boost.seeProgress")}
              variant="ghost"
              onPress={() => router.replace("/(app)/ads" as never)}
            />
          </View>
        </View>
      </View>
    );
  }

  if (!options) {
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        {header(t("boost.title"))}
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void load()} />
        ) : (
          <ActivityIndicator style={styles.root} size="large" color={theme.brand} accessibilityLabel={t("common.loading")} />
        )}
      </View>
    );
  }

  if (options.runningCampaignId) {
    return (
      <View style={[styles.root, { backgroundColor: theme.canvas }]}>
        {header(t("boost.title"))}
        <StateView
          icon="rocket-outline"
          title={t("boost.runningTitle")}
          body={t("boost.runningBody")}
          actionLabel={t("boost.seeProgress")}
          onAction={() => router.replace(`/(app)/ads/campaigns/${options.runningCampaignId}` as never)}
        />
      </View>
    );
  }

  const payments = boostPayments(options);
  const usedUp = options.free.included && options.free.remaining === 0;

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      {header(t("boost.title"))}
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.post}>
          {postTitle ? <ThemedText style={TextStyles.name} numberOfLines={2}>{postTitle}</ThemedText> : null}
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
            {t("boost.in", { name: options.communityName })}
          </ThemedText>
        </View>

        {payments.length > 0 ? (
          <View style={styles.section}>
            <ThemedText style={TextStyles.overline} themeColor="textSecondary">{t("boost.howToPay")}</ThemedText>
            <View style={styles.list} accessibilityRole="radiogroup">
              {payments.includes("FREE") ? (
                <ChoiceRow
                  icon="diamond-outline"
                  title={t("boost.free")}
                  detail={t("boost.freeDetail", {
                    views: options.free.views.toLocaleString(),
                    days: options.free.days,
                  })}
                  note={
                    options.free.remaining == null
                      ? t("boost.freeUnlimited")
                      : t("boost.freeLeft", { count: options.free.remaining })
                  }
                  selected={free}
                  onPress={() => setPayment("FREE")}
                />
              ) : null}
              {payments.includes("PAID") ? (
                <ChoiceRow
                  icon="wallet-outline"
                  title={t(fromStore ? "boost.buyViews" : "boost.ownBudget")}
                  detail={fromStore ? t("boost.buyViewsDetail", { store: storeName() }) : t("boost.ownBudgetDetail")}
                  selected={payment === "PAID"}
                  onPress={() => setPayment("PAID")}
                />
              ) : null}
            </View>
          </View>
        ) : null}

        {usedUp ? (
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary">{t("boost.freeUsed")}</ThemedText>
        ) : null}
        {!options.free.included ? (
          <PremiumTeaser title={t("boost.teaserTitle")} body={t("boost.teaserBody")} />
        ) : null}
        {!options.paidAvailable && !payments.length ? (
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary">{t("boost.paidUnavailable")}</ThemedText>
        ) : null}

        {payment ? (
          <>
            <BoostAudiencePicker
              audiences={boostAudiences(options)}
              selected={audience}
              onSelect={setAudience}
            />
            {audience !== "COMMUNITY" ? (
              <View style={styles.note}>
                <Ionicons name="eye-outline" size={18} color={theme.textSecondary} />
                <ThemedText style={[TextStyles.caption, styles.noteText]} themeColor="textSecondary">
                  {t("boost.outsiders", { name: options.communityName })}
                </ThemedText>
              </View>
            ) : null}
            {payment === "PAID" && fromStore ? (
              store.loading ? (
                <ActivityIndicator color={theme.brand} accessibilityLabel={t("common.loading")} />
              ) : pack ? (
                <BoostPackPicker packs={packs} products={store.products} selected={pack.id} onSelect={setPackId} />
              ) : (
                <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                  {t("boost.storeUnavailable", { store: storeName() })}
                </ThemedText>
              )
            ) : payment === "PAID" ? (
              <>
                <BoostBudgetPicker
                  currency={currency}
                  options={budgetPresets(options)}
                  selected={budget}
                  onSelect={setBudget}
                  customValue={customBudget}
                  onCustomChange={setCustomBudget}
                />
                <BoostDurationPicker selected={days} onSelect={setDays} />
              </>
            ) : null}
            {views > 0 ? (
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                {t("boost.estimate", { views: views.toLocaleString(), days: runDays })}
              </ThemedText>
            ) : null}
          </>
        ) : null}

        {error ? (
          <View style={[styles.errorBanner, { backgroundColor: theme.dangerSubtle }]}>
            <Ionicons name="alert-circle" size={18} color={theme.danger} />
            <ThemedText
              accessibilityRole="alert"
              style={[TextStyles.caption, styles.noteText, { color: theme.danger }]}
            >
              {error}
            </ThemedText>
          </View>
        ) : null}
      </ScrollView>

      {payment ? (
        <View
          style={[
            styles.footer,
            { borderTopColor: theme.borderSubtle, paddingBottom: insets.bottom + Spacing.three },
          ]}
        >
          <View>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">{t("boost.total")}</ThemedText>
            <ThemedText style={styles.total}>
              {free
                ? t("boost.freeTotal")
                : fromStore
                  ? (pack && store.products[pack.storeProductId]?.priceString) || "—"
                  : budgetMinor > 0 ? formatMinor(budgetMinor, currency) : "—"}
            </ThemedText>
          </View>
          <PrimaryButton
            label={t("boost.submit")}
            onPress={() => void submit()}
            loading={submitting}
            disabled={!canSubmit}
            style={styles.submit}
          />
        </View>
      ) : null}
    </View>
  );
}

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
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
    maxWidth: 600,
    alignSelf: "center",
    width: "100%",
  },
  post: { gap: 2 },
  section: { gap: Spacing.two + 4 },
  list: { gap: Spacing.two },
  note: { flexDirection: "row", gap: Spacing.two, marginTop: -Spacing.two },
  noteText: { flex: 1 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    padding: Spacing.three - 2,
    borderRadius: BorderRadius.md,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  total: { fontFamily: Fonts.bold, fontSize: 20, lineHeight: 26 },
  submit: { flex: 1 },
  sent: { flex: 1, alignItems: "center", justifyContent: "center", padding: Spacing.four, gap: Spacing.three },
  sentBody: { textAlign: "center", maxWidth: 320 },
  sentActions: { width: "100%", maxWidth: 360, gap: Spacing.two, marginTop: Spacing.two },
});
