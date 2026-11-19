/**
 * TargetingEditor — audience rules grouped by dimension. Each rule is a chip
 * that toggles INCLUDE/EXCLUDE on tap and can be removed. Rules combine with
 * OR inside a dimension and AND across dimensions (evaluated server-side).
 */

import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { AdvertiserApi } from "../services/advertiser-api";
import type { PickOption, TargetDimension, TargetInput } from "../types/advertiser-types";
import { removeTarget, upsertTarget } from "../utils/campaign-form";
import { OptionPickerModal } from "./option-picker-modal";

const DIMENSIONS: { key: TargetDimension; title: string; hint: string }[] = [
  { key: "COMMUNITY", title: "Communities", hint: "Specific diaspora communities." },
  { key: "ORIGIN_COUNTRY", title: "Origin countries", hint: "Where people are from." },
  { key: "DESTINATION_COUNTRY", title: "Countries of residence", hint: "Where people live now." },
  {
    key: "INTEREST",
    title: "Interests",
    hint: "Only reaches people who turned on personalised ads.",
  },
];

interface Props {
  api: AdvertiserApi;
  targets: TargetInput[];
  labels: Record<string, string>;
  onChange: (targets: TargetInput[]) => void;
  onLabel: (id: string, label: string) => void;
}

export function TargetingEditor({ api, targets, labels, onChange, onLabel }: Props) {
  const theme = useTheme();
  const [picking, setPicking] = useState<TargetDimension | null>(null);

  const loader = useCallback(
    (search?: string): Promise<PickOption[]> => {
      switch (picking) {
        case "COMMUNITY":
          return api.communities(search);
        case "ORIGIN_COUNTRY":
        case "DESTINATION_COUNTRY":
          return api.countries();
        case "INTEREST":
          return api.interests();
        default:
          return Promise.resolve([]);
      }
    },
    [api, picking],
  );

  const pick = (option: PickOption) => {
    if (!picking) return;
    onLabel(option.id, option.label);
    const existing = targets.find((t) => t.dimension === picking && t.id === option.id);
    onChange(
      existing
        ? removeTarget(targets, picking, option.id)
        : upsertTarget(targets, { dimension: picking, mode: "INCLUDE", id: option.id }),
    );
  };

  return (
    <View style={styles.root}>
      {DIMENSIONS.map((d) => {
        const rules = targets.filter((t) => t.dimension === d.key);
        return (
          <View key={d.key} style={styles.group}>
            <View style={styles.groupHeader}>
              <View style={styles.groupText}>
                <ThemedText style={styles.groupTitle}>{d.title}</ThemedText>
                <ThemedText style={styles.hint} themeColor="textSecondary">
                  {d.hint}
                </ThemedText>
              </View>
              <Pressable
                onPress={() => setPicking(d.key)}
                accessibilityRole="button"
                accessibilityLabel={`Add ${d.title.toLowerCase()}`}
                style={[styles.add, { borderColor: theme.primary }]}
              >
                <Ionicons name="add" size={16} color={theme.primary} />
                <ThemedText style={[styles.addText, { color: theme.primary }]}>Add</ThemedText>
              </Pressable>
            </View>
            {rules.length > 0 ? (
              <View style={styles.rules}>
                {rules.map((t) => {
                  const excluded = t.mode === "EXCLUDE";
                  const label = labels[t.id] ?? "Loading…";
                  return (
                    <View
                      key={`${t.dimension}:${t.id}`}
                      style={[
                        styles.rule,
                        {
                          backgroundColor: excluded ? theme.errorSurface : theme.primarySurface,
                        },
                      ]}
                    >
                      <Pressable
                        onPress={() =>
                          onChange(
                            upsertTarget(targets, { ...t, mode: excluded ? "INCLUDE" : "EXCLUDE" }),
                          )
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`${excluded ? "Excluding" : "Including"} ${label}. Tap to ${
                          excluded ? "include" : "exclude"
                        }.`}
                        style={styles.ruleBody}
                      >
                        <ThemedText
                          style={[
                            styles.ruleMode,
                            { color: excluded ? theme.error : theme.primaryDark },
                          ]}
                        >
                          {excluded ? "Exclude" : "Include"}
                        </ThemedText>
                        <ThemedText style={styles.ruleLabel} numberOfLines={1}>
                          {label}
                        </ThemedText>
                      </Pressable>
                      <Pressable
                        onPress={() => onChange(removeTarget(targets, t.dimension, t.id))}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${label}`}
                        hitSlop={8}
                      >
                        <Ionicons name="close" size={16} color={theme.textSecondary} />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        );
      })}
      <ThemedText style={styles.hint} themeColor="textSecondary">
        Tap a rule to switch between include and exclude.
      </ThemedText>

      <OptionPickerModal
        visible={picking !== null}
        title={DIMENSIONS.find((d) => d.key === picking)?.title ?? ""}
        load={loader}
        serverSearch={picking === "COMMUNITY"}
        selectedIds={targets.filter((t) => t.dimension === picking).map((t) => t.id)}
        onPick={pick}
        onClose={() => setPicking(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.three },
  group: { gap: Spacing.two },
  groupHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  groupText: { flex: 1, gap: 2 },
  groupTitle: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  hint: { fontSize: 12, lineHeight: 16 },
  add: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: Spacing.one,
  },
  addText: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
  rules: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  rule: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.full,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.one + 2,
    maxWidth: "100%",
  },
  ruleBody: { flexDirection: "row", alignItems: "center", gap: Spacing.one, flexShrink: 1 },
  ruleMode: { fontSize: 12, lineHeight: 16, fontWeight: "800" },
  ruleLabel: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
});
