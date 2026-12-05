/**
 * Onboarding for a pair of countries that has no community yet: pick some to
 * read in the meantime, and optionally be told when yours opens.
 */
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from "react-native";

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
import { MAX_STARTING_COMMUNITIES, byRelevance, toggleChoice } from "../utils/starting-communities";
import { CommunityChoiceList } from "./community-choice-list";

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

  const q = query.trim().toLowerCase();
  // Ticked rows stay listed whatever is searched for.
  const shown = (items ?? []).filter(
    (c, index) => chosen.includes(c.id) || (q ? c.name.toLowerCase().includes(q) : index < PREVIEW),
  );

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
        <ThemedText style={styles.title} accessibilityRole="header">
          No community for you here yet
        </ThemedText>
        <ThemedText style={styles.subtitle} themeColor="textSecondary">
          Nobody has opened one for your two countries. Choose up to {MAX_STARTING_COMMUNITIES} to
          read in the meantime. Reading and replying are free; posting needs Premium until yours opens.
        </ThemedText>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search communities"
          placeholderTextColor={theme.textSecondary}
          accessibilityLabel="Search communities"
          style={[styles.search, { borderColor: theme.border, color: theme.text }]}
        />
        {items === null && !error ? (
          <ActivityIndicator color={theme.primary} />
        ) : (
          <CommunityChoiceList items={shown} chosen={chosen} onToggle={(id) => setChosen((c) => toggleChoice(c, id))} />
        )}
        <View style={[styles.notify, { borderColor: theme.border }]}>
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
        <PrimaryButton
          label="Start reading"
          onPress={() => void start()}
          loading={saving}
          disabled={saving || chosen.length === 0}
          style={authStyles.cta}
        />
        <PrimaryButton label="Edit my details" variant="ghost" onPress={onEditDetails} style={authStyles.cta} />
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
  title: { fontSize: 28, lineHeight: 34, fontWeight: "800", letterSpacing: -0.6 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  search: { borderWidth: 1, borderRadius: BorderRadius.full, paddingHorizontal: Spacing.three, minHeight: 44, fontSize: 15 },
  notify: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three - 4,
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
