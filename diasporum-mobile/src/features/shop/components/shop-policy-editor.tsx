/**
 * Shop policy editor — one collapsible editor per policy type. Each save
 * publishes a new policy version (PUT /seller/shops/{id}/policies/{type}).
 * RETURNS is edited on the Shipping & returns screen, so it is shown here as
 * a link only (one editor per type).
 */
import React, { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { PolicyView } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

/** Mirrors SellerService.POLICY_TYPES (RETURNS handled by the shipping screen). */
export const EDITABLE_POLICY_TYPES: readonly { type: string; label: string; hint: string }[] = [
  { type: "SHIPPING", label: "Shipping policy", hint: "Dispatch times, carriers, international shipping…" },
  { type: "CANCELLATION", label: "Cancellation policy", hint: "When and how buyers can cancel an order…" },
  { type: "REFUNDS", label: "Refund policy", hint: "How and when refunds are issued…" },
  { type: "TERMS", label: "Terms of sale", hint: "Any other terms buyers agree to…" },
  { type: "PRIVACY", label: "Privacy policy", hint: "How you handle buyers' personal data…" },
];

const MAX_POLICY_LENGTH = 20000;

export function ShopPolicyEditor({
  policies,
  onSave,
  onEditReturns,
}: {
  policies: PolicyView[];
  onSave: (policyType: string, text: string) => Promise<unknown>;
  onEditReturns: () => void;
}) {
  const theme = useTheme();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const returns = policies.find((p) => p.policyType === "RETURNS");

  const open = (type: string) => {
    setEditing(type);
    setDraft(policies.find((p) => p.policyType === type)?.text ?? "");
  };

  const save = async () => {
    if (!editing || !draft.trim()) return;
    setSaving(true);
    try {
      await onSave(editing, draft.trim());
      setEditing(null);
    } catch (cause) {
      appAlert("Could not publish policy", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
    } finally {
      setSaving(false);
    }
  };

  const row = { backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12, gap: 8 } as const;

  return (
    <View style={{ gap: 10 }}>
      <ThemedText type="subtitle" style={{ color: theme.text }}>Policies</ThemedText>
      <Pressable onPress={onEditReturns} accessibilityRole="button"
        style={[row, { flexDirection: "row", alignItems: "center" }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="smallBold" style={{ color: theme.text }}>Returns policy</ThemedText>
          <ThemedText type="small" style={{ color: returns ? theme.textSecondary : theme.warning }}>
            {returns ? `Version ${returns.versionNumber} · edit on Shipping & returns`
              : "Required before publishing — set it on Shipping & returns"}
          </ThemedText>
        </View>
        <Ionicons name="chevron-forward" size={16} color={theme.textMuted} />
      </Pressable>
      {EDITABLE_POLICY_TYPES.map(({ type, label, hint }) => {
        const current = policies.find((p) => p.policyType === type);
        const isEditing = editing === type;
        return (
          <View key={type} style={row}>
            <Pressable onPress={() => (isEditing ? setEditing(null) : open(type))}
              accessibilityRole="button" accessibilityState={{ expanded: isEditing }}
              style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1, gap: 2 }}>
                <ThemedText type="smallBold" style={{ color: theme.text }}>{label}</ThemedText>
                <ThemedText type="small" style={{ color: theme.textSecondary }} numberOfLines={isEditing ? undefined : 2}>
                  {current ? `Version ${current.versionNumber} · ${current.text}` : "Not set (optional)"}
                </ThemedText>
              </View>
              <Ionicons name={isEditing ? "chevron-up" : "create-outline"} size={18} color={theme.brand} />
            </Pressable>
            {isEditing ? (
              <View style={{ gap: 8 }}>
                <TextInput value={draft} onChangeText={setDraft} multiline maxLength={MAX_POLICY_LENGTH}
                  placeholder={hint} placeholderTextColor={theme.textMuted}
                  style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                    paddingHorizontal: 12, paddingVertical: 10, color: theme.text,
                    minHeight: 120, textAlignVertical: "top" }} />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton label="Publish" loading={saving} disabled={!draft.trim()}
                      onPress={() => void save()} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton label="Cancel" variant="secondary" onPress={() => setEditing(null)} />
                  </View>
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
