/**
 * Onboarding for a pair of countries that has no community yet: pick some to
 * read in the meantime, and optionally be told when yours opens.
 */
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { GlobePalette } from "@/constants/colors";
import { ApiError } from "@/core/api/api-error";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { createCommunityApi } from "@/features/communities/services/community-api";
import type { CommunityView } from "@/features/communities/types/community-types";
import { GlobeButton, GlobeNote, globeTextStyles } from "@/features/globe/components/globe-controls";
import { GlobeText } from "@/features/globe/components/globe-text";
import { Rise } from "@/features/globe/components/motion";
import { useGlobeFrame } from "@/features/globe/hooks/use-globe-frame";
import { screenLayout, waitingLayout } from "@/features/globe/layout";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Toggle } from "@/shared/components/toggle";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useCountriesById } from "../hooks/use-countries-by-id";
import { MAX_STARTING_COMMUNITIES, byRelevance, listedCommunities, toggleChoice } from "../utils/starting-communities";
import { CommunityChoiceList } from "./community-choice-list";
import { CommunitySearchField } from "./community-search-field";

/** Rows shown before searching. */
const PREVIEW = 6;

export function NoCommunityYet({ onStarted, onEditDetails }: { onStarted: () => void; onEditDetails: () => void }) {
  const theme = useTheme();
  const frame = useGlobeFrame();
  const { apiClient, session, refresh } = useSession();
  const origin = session?.profile?.originCountryId;
  const current = session?.profile?.currentCountryId;
  const [items, setItems] = useState<CommunityView[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [notifyMe, setNotifyMe] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const countries = useCountriesById(apiClient);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await createCommunityApi(apiClient).availableCommunities();
      setItems(byRelevance(res.items.filter((c) => c.active), origin, current));
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : t("onboarding.communitiesLoadFailed"));
    }
  }, [apiClient, origin, current]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const shown = listedCommunities(items ?? [], chosen, query, session?.profile, PREVIEW);

  async function start() {
    setSaving(true);
    setError(null);
    try {
      await createCommunityApi(apiClient).startWithoutHome(chosen, notifyMe);
      await refresh();
      onStarted();
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : t("common.somethingWentWrong"));
      setSaving(false);
    }
  }

  return (
    <Rise delay={300} style={[styles.panel, { top: waitingLayout(frame).contentTop }]}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View>
          <GlobeText style={globeTextStyles.title} accessibilityRole="header">
            {t("onboarding.notOpenTitle")}
          </GlobeText>
          <GlobeText style={styles.subtitle}>
            {t("onboarding.pickUpTo", { count: MAX_STARTING_COMMUNITIES })}
          </GlobeText>
        </View>
        <CommunitySearchField value={query} onChange={setQuery} />
        {items === null && !error ? (
          <ActivityIndicator color={theme.brand} />
        ) : (
          <>
            <CommunityChoiceList
              items={shown}
              chosen={chosen}
              onToggle={(id) => setChosen((c) => toggleChoice(c, id))}
              countries={countries}
              member={session?.profile}
            />
            {items && shown.length === 0 ? (
              <GlobeText style={styles.subtitle}>
                {query.trim() ? t("onboarding.noCommunityMatch") : t("onboarding.noneShareCountries")}
              </GlobeText>
            ) : null}
          </>
        )}
        <View style={[styles.notify, { backgroundColor: theme.selected }]}>
          <ThemedText style={styles.notifyText}>{t("onboarding.notifyWhenOpen")}</ThemedText>
          <Toggle value={notifyMe} onValueChange={setNotifyMe} accessibilityLabel={t("onboarding.notifyWhenOpen")} />
        </View>
        {error ? (
          <View style={styles.error}>
            <ThemedText style={{ color: theme.error }} accessibilityRole="alert">{error}</ThemedText>
            {items === null ? <PrimaryButton label={t("common.retry")} variant="secondary" onPress={() => void load()} /> : null}
          </View>
        ) : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: screenLayout(frame).bottom }]}>
        <GlobeButton
          label={t("onboarding.startReading")}
          onPress={() => void start()}
          loading={saving}
          disabled={saving || chosen.length === 0}
        />
        <GlobeButton label={t("onboarding.changeCountries")} variant="plain" onPress={onEditDetails} />
        <GlobeNote>{t("onboarding.waitingNote")}</GlobeNote>
      </View>
    </Rise>
  );
}

const styles = StyleSheet.create({
  panel: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: GlobePalette.body },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: Spacing.three,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  subtitle: { marginTop: Spacing.two, fontSize: 15, lineHeight: 22, color: GlobePalette.mutedText },
  notify: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.three,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
  },
  notifyText: { flex: 1, fontSize: 15, fontWeight: "700" },
  error: { gap: Spacing.two },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
});
