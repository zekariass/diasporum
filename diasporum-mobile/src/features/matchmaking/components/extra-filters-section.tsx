/** The dating filters that come with Premium. Each choice saves straight away. */
import React, { useCallback, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Slider from "@react-native-community/slider";
import type { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { t, type TranslationKey } from "@/core/i18n";
import { PremiumTeaser } from "@/features/billing/components/premium-teaser";
import { useTheme } from "@/hooks/use-theme";
import { OptionSheet } from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { SettingsRow } from "@/shared/components/settings-row";
import { Sheet } from "@/shared/components/sheet";
import { Toggle } from "@/shared/components/toggle";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { matchmakingError } from "../services/matchmaking-errors";
import type { ExtraFilters, ExtraFiltersView, MatchmakingReferenceData } from "../types/matchmaking-types";

const MIN_CM = 130;
const MAX_CM = 220;

type ListKey = "intentions" | "timelines" | "education" | "smoking" | "drinking";

const LISTS: { key: ListKey; options: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { key: "intentions", options: "intentions", icon: "heart-circle-outline" },
  { key: "timelines", options: "timeline", icon: "calendar-outline" },
  { key: "education", options: "education", icon: "school-outline" },
  { key: "smoking", options: "habits", icon: "cloud-outline" },
  { key: "drinking", options: "habits", icon: "wine-outline" },
];

/** Not answers anyone would look for. */
const NOT_CHOICES = ["PREFER_NOT_TO_SAY", "NOT_APPLICABLE"];

const title = (key: ListKey) => t(`datingExtras.${key}` as TranslationKey);

export function ExtraFiltersSection({ references }: { references: MatchmakingReferenceData | null }) {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const [view, setView] = useState<ExtraFiltersView | null>(null);
  const [picking, setPicking] = useState<ListKey | "height" | null>(null);
  const [height, setHeight] = useState({ on: false, min: MIN_CM, max: MAX_CM });
  const [error, setError] = useState<string | null>(null);
  // Saves run one after another so a quick second change is never overtaken.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useFocusEffect(
    useCallback(() => {
      let current = true;
      api
        .extraFilters()
        .then((v) => current && setView(v))
        .catch(() => {});
      return () => {
        current = false;
      };
    }, [api]),
  );

  if (!view) return null;
  if (!view.included) {
    return (
      <View style={styles.teaser}>
        <PremiumTeaser title={t("datingExtras.filtersTeaserTitle")} body={t("datingExtras.filtersTeaserBody")} />
      </View>
    );
  }

  const { filters } = view;
  const save = (changes: Partial<ExtraFilters>) => {
    const next = { ...filters, ...changes };
    setView({ ...view, filters: next });
    setError(null);
    queue.current = queue.current.then(() =>
      api.saveExtraFilters(next).catch((cause) => {
        setView(view);
        setError(matchmakingError(cause, t("datingExtras.filtersFailed")));
      }),
    );
  };

  const openHeight = () => {
    setHeight({
      on: filters.minHeightCm != null || filters.maxHeightCm != null,
      min: filters.minHeightCm ?? MIN_CM,
      max: filters.maxHeightCm ?? MAX_CM,
    });
    setPicking("height");
  };
  const saveHeight = () => {
    save({ minHeightCm: height.on ? height.min : null, maxHeightCm: height.on ? height.max : null });
    setPicking(null);
  };

  const range = (min: number, max: number) => t("datingExtras.heightRange", { min, max });
  const list = LISTS.find((l) => l.key === picking);
  const any = LISTS.some((l) => filters[l.key].length > 0) || filters.minHeightCm != null || filters.maxHeightCm != null;

  return (
    <>
      <ThemedText style={[TextStyles.overline, styles.heading]} themeColor="textSecondary" accessibilityRole="header">
        {t("datingExtras.filters")}
      </ThemedText>
      {error ? (
        <ThemedText accessibilityRole="alert" style={[TextStyles.caption, styles.pad, { color: theme.danger }]}>
          {error}
        </ThemedText>
      ) : null}
      {LISTS.map(({ key, icon }) => (
        <SettingsRow
          key={key}
          icon={icon}
          title={title(key)}
          value={
            filters[key].length === 0
              ? t("datingExtras.any")
              : t("datingExtras.chosen", { count: filters[key].length })
          }
          onPress={() => setPicking(key)}
        />
      ))}
      <SettingsRow
        icon="resize-outline"
        title={t("datingExtras.height")}
        value={
          filters.minHeightCm == null && filters.maxHeightCm == null
            ? t("datingExtras.any")
            : range(filters.minHeightCm ?? MIN_CM, filters.maxHeightCm ?? MAX_CM)
        }
        onPress={openHeight}
      />
      {any ? (
        <ThemedText style={[TextStyles.caption, styles.pad]} themeColor="textSecondary">
          {t("datingExtras.filtersNote")}
        </ThemedText>
      ) : null}

      <OptionSheet
        visible={!!list}
        title={list ? title(list.key) : ""}
        multi
        onClose={() => setPicking(null)}
        options={(list ? (references?.profileOptions?.[list.options] ?? []) : []).filter(
          (o) => !NOT_CHOICES.includes(o.id),
        )}
        values={list ? filters[list.key] : []}
        onChange={(ids) => list && save({ [list.key]: ids })}
      />

      <Sheet
        visible={picking === "height"}
        title={t("datingExtras.height")}
        onClose={() => setPicking(null)}
        footer={<PrimaryButton label={t("datingExtras.saveHeight")} onPress={saveHeight} />}
      >
        <View style={styles.sheetRow}>
          <ThemedText style={[TextStyles.name, styles.flex]}>{t("datingExtras.heightLimit")}</ThemedText>
          <Toggle
            value={height.on}
            accessibilityLabel={t("datingExtras.heightLimit")}
            onValueChange={(on) => setHeight((h) => ({ ...h, on }))}
          />
        </View>
        {height.on ? (
          <>
            <ThemedText style={[TextStyles.title, styles.centred]}>{range(height.min, height.max)}</ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">{t("datingExtras.minHeight")}</ThemedText>
            <Slider
              value={height.min}
              minimumValue={MIN_CM}
              maximumValue={height.max}
              step={1}
              onValueChange={(min) => setHeight((h) => ({ ...h, min }))}
              minimumTrackTintColor={theme.brand}
              maximumTrackTintColor={theme.textMuted}
              thumbTintColor={theme.brand}
              accessibilityLabel={t("datingExtras.minHeight")}
            />
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">{t("datingExtras.maxHeight")}</ThemedText>
            <Slider
              value={height.max}
              minimumValue={height.min}
              maximumValue={MAX_CM}
              step={1}
              onValueChange={(max) => setHeight((h) => ({ ...h, max }))}
              minimumTrackTintColor={theme.brand}
              maximumTrackTintColor={theme.textMuted}
              thumbTintColor={theme.brand}
              accessibilityLabel={t("datingExtras.maxHeight")}
            />
          </>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  heading: { paddingHorizontal: Spacing.three, paddingTop: 20, paddingBottom: 4 },
  pad: { paddingHorizontal: Spacing.three },
  teaser: { padding: Spacing.three },
  centred: { textAlign: "center" },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
