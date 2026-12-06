/**
 * Onboarding for a pair of countries that has no community yet: pick some to
 * read in the meantime, and optionally be told when yours opens.
 */
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { authStyles } from "@/features/authentication/components/auth-screen";
import { createCommunityApi } from "@/features/communities/services/community-api";
import type { CommunityView } from "@/features/communities/types/community-types";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Toggle } from "@/shared/components/toggle";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useCountriesById } from "../hooks/use-countries-by-id";
import { MAX_STARTING_COMMUNITIES, byRelevance, listedCommunities, toggleChoice } from "../utils/starting-communities";
import { CommunityChoiceList } from "./community-choice-list";
import { CommunitySearchField } from "./community-search-field";
import { StepHeading } from "./onboarding-ui";

/** Rows shown before searching. */
const PREVIEW = 6;

export function NoCommunityYet({ onStarted, onEditDetails }: { onStarted: () => void; onEditDetails: () => void }) {
  const theme = useTheme();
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
      setError(ApiError.isApiError(e) ? e.userMessage : "Could not load communities.");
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
      setError(ApiError.isApiError(e) ? e.userMessage : "Something went wrong. Please try again.");
      setSaving(false);
    }
  }

  return (
    <>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <StepHeading
          title="Yours isn’t open yet"
          subtitle={`Pick up to ${MAX_STARTING_COMMUNITIES} to read until it opens.`}
        />
        <CommunitySearchField value={query} onChange={setQuery} />
        {items === null && !error ? (
          <ActivityIndicator color={theme.primary} />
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
              <ThemedText style={styles.subtitle} themeColor="textSecondary">
                {query.trim() ? "No community matches that." : "None share your countries. Search to find others."}
              </ThemedText>
            ) : null}
          </>
        )}
        <View style={[styles.notify, { backgroundColor: theme.surface }]}>
          <ThemedText style={styles.notifyText}>Tell me when mine opens</ThemedText>
          <Toggle value={notifyMe} onValueChange={setNotifyMe} accessibilityLabel="Tell me when mine opens" />
        </View>
        {error ? (
          <View style={styles.error}>
            <ThemedText style={{ color: theme.error }} accessibilityRole="alert">{error}</ThemedText>
            {items === null ? <PrimaryButton label="Try again" variant="secondary" onPress={() => void load()} /> : null}
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <ThemedText style={styles.note} themeColor="textTertiary">
          Reading and replying are free. Posting needs Premium until yours opens.
        </ThemedText>
        <PrimaryButton
          label="Start reading"
          onPress={() => void start()}
          loading={saving}
          disabled={saving || chosen.length === 0}
          style={authStyles.cta}
        />
        <PrimaryButton label="Change my countries" variant="ghost" onPress={onEditDetails} style={authStyles.cta} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 1,
    padding: Spacing.four,
    gap: Spacing.three,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  subtitle: { fontSize: 15, lineHeight: 22 },
  note: { fontSize: 12, lineHeight: 16, textAlign: "center" },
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
    paddingBottom: Spacing.three,
    gap: Spacing.two,
    alignItems: "center",
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
});
