/**
 * "Report a problem" — the buyer opens a case with the marketplace about one
 * seller order: a reason plus a statement. The seller gets a few days to
 * respond, then a marketplace moderator reviews it.
 */
import React, { useMemo, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { createShopApi } from "../services/shop-api";
import { buildOpenCaseInput, CASE_REASONS, caseErrorMessage, MAX_CASE_TEXT } from "../utils/cases";
import type { CaseReasonCode } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

export default function OpenCaseScreen() {
  const { sellerOrderId, orderNumber, shopName } =
    useLocalSearchParams<{ sellerOrderId: string; orderNumber?: string; shopName?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [reason, setReason] = useState<CaseReasonCode | null>(null);
  const [statement, setStatement] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const body = buildOpenCaseInput(reason, statement);

  const submit = async () => {
    if (!sellerOrderId) return;
    if (!body) {
      appAlert("Report a problem", reason
        ? "Describe what went wrong." : "Choose what the problem is.");
      return;
    }
    setSubmitting(true);
    try {
      const opened = await api.openCase(sellerOrderId, body);
      router.replace(`/(app)/shop/cases/${opened.id}` as never);
    } catch (cause) {
      appAlert("Could not open a case", caseErrorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>Report a problem</ThemedText>
        </View>
        <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
          <View style={{ backgroundColor: theme.infoSurface, borderRadius: 14, padding: 14, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="shield-checkmark-outline" size={18} color={theme.info} />
              <ThemedText type="smallBold" style={{ color: theme.info, flex: 1 }}>
                {shopName ? `Order ${orderNumber ?? ""} from ${shopName}` : "Ask the marketplace to step in"}
              </ThemedText>
            </View>
            <ThemedText type="small" style={{ color: theme.text }}>
              The seller is asked to respond within a few days, then our team reviews the case and
              can refund you. Try messaging the seller first — many problems are solved faster that way.
            </ThemedText>
          </View>

          <ThemedText type="subtitle" style={{ color: theme.text }}>What went wrong?</ThemedText>
          {needsOptionSheet(CASE_REASONS.length) ? (
            <OptionSheetField
              title="What went wrong?"
              options={CASE_REASONS.map((r) => ({
                id: r.code,
                label: r.label,
                sublabel: r.hint,
              }))}
              value={reason}
              onChange={(code) => setReason(code as CaseReasonCode | null)}
              clearLabel="No reason selected"
            />
          ) : (
            <View style={{ gap: 4 }}>
              {CASE_REASONS.map((r) => {
                const selected = reason === r.code;
                return (
                  <Pressable key={r.code} onPress={() => setReason(r.code)}
                    accessibilityRole="radio" accessibilityState={{ selected }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
                    <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20}
                      color={selected ? theme.brand : theme.textMuted} />
                    <View style={{ flex: 1 }}>
                      <ThemedText style={{ color: theme.text }}>{r.label}</ThemedText>
                      <ThemedText type="small" style={{ color: theme.textSecondary }}>{r.hint}</ThemedText>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}

          <ThemedText type="subtitle" style={{ color: theme.text }}>Your statement</ThemedText>
          <TextInput value={statement} onChangeText={setStatement} multiline maxLength={MAX_CASE_TEXT}
            placeholder="Explain what happened and what you'd like (e.g. a refund)."
            placeholderTextColor={theme.textMuted}
            style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10, minHeight: 140,
              paddingHorizontal: 12, paddingVertical: 10, color: theme.text, textAlignVertical: "top" }} />
          <ThemedText type="small" style={{ color: theme.textMuted, alignSelf: "flex-end" }}>
            {statement.length}/{MAX_CASE_TEXT}
          </ThemedText>

          <PrimaryButton label="Open case" loading={submitting} disabled={!body}
            onPress={() => void submit()} />
        </KeyboardAwareScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}
