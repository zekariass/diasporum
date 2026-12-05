/**
 * AdPreferencesSection — the viewer's personalised-ads opt-in.
 * Off by default (server-side); when on, interest-targeted ads may be shown.
 * The switch is optimistic and reverts if the save fails.
 */

import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { createAdsApi } from "../services/ads-api";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { TextStyles } from '@/shared/theme/text-styles';

export function AdPreferencesSection() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createAdsApi(apiClient), [apiClient]);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .preferences()
      .then((p) => {
        if (!cancelled) setEnabled(p.interestTargeting);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load your ad preferences.");
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const toggle = async (value: boolean) => {
    const previous = enabled;
    setEnabled(value);
    setSaving(true);
    setError(null);
    try {
      const saved = await api.setPreferences({ interestTargeting: value });
      setEnabled(saved.interestTargeting);
    } catch {
      setEnabled(previous);
      setError("Could not save your ad preference. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.section}>
      <ThemedText style={TextStyles.headline} accessibilityRole="header">Ads</ThemedText>
      <View style={[styles.row, { borderColor: theme.border }]}>
        <View style={styles.text}>
          <ThemedText style={styles.title}>Personalised ads</ThemedText>
          <ThemedText style={[styles.note, { color: theme.textSecondary }]}>
            Use your interests to choose sponsored content. When off, ads are
            based only on the community you are browsing.
          </ThemedText>
        </View>
        <Switch
          value={enabled ?? false}
          onValueChange={(v) => void toggle(v)}
          disabled={enabled === null || saving}
          trackColor={{ true: theme.primary }}
          accessibilityLabel="Personalised ads"
        />
      </View>
      {error ? <ThemedText style={styles.error}>{error}</ThemedText> : null}
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  section: { gap: Spacing.two },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    padding: Spacing.three,
  },
  text: { flex: 1, gap: 2 },
  title: { fontWeight: "600" },
  note: { fontSize: 12, lineHeight: 16 },
  error: { color: theme.danger, fontSize: 13, lineHeight: 18 },
});
