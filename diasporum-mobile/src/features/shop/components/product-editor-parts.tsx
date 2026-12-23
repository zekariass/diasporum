/**
 * Building blocks for the seller product editor: draft models, conversion
 * from/to the backend SellerProduct/VariantInput shapes, and the variant card.
 */
import React from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { Chip } from "./shop-ui";
import type { AttributeDefinition } from "../types/shop-types";
import type { PhotoDraft, VariantDraft } from "../utils/product-drafts";
import { amountStepHint, amountStepProblem } from "../utils/money-input";
import { StaticColors, blackAlpha } from '@/constants/theme';

export {
  newVariant,
  nextDraftKey,
  publishIssueLabel,
  variantDraftFrom,
  variantInputFrom,
  variantPriceStepProblem,
  type PhotoDraft,
  type VariantDraft,
} from "../utils/product-drafts";

export function PhotoStrip({
  photos,
  max,
  onAdd,
  onRemove,
}: {
  photos: PhotoDraft[];
  max: number;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) {
  const theme = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {photos.map((p) => (
        <View key={p.key} style={{ width: 84, height: 84, borderRadius: 10, overflow: "hidden",
          backgroundColor: theme.backgroundElement, alignItems: "center", justifyContent: "center" }}>
          {p.uri ? (
            <Image transition={150} source={{ uri: p.uri }} style={{ width: 84, height: 84 }} />
          ) : (
            <Ionicons name="image-outline" size={22} color={theme.textMuted} />
          )}
          {p.uploading ? (
            <View style={{ position: "absolute", inset: 0, backgroundColor: blackAlpha(0.53),
              alignItems: "center", justifyContent: "center" }}>
              <ThemedText type="small" style={{ color: StaticColors.white }}>…</ThemedText>
            </View>
          ) : null}
          <Pressable accessibilityLabel="Remove photo" onPress={() => onRemove(p.key)}
            style={{ position: "absolute", top: 2, right: 2, backgroundColor: blackAlpha(0.67),
              borderRadius: 10, padding: 2 }}>
            <Ionicons name="close" size={14} color={StaticColors.white} />
          </Pressable>
        </View>
      ))}
      {photos.length < max ? (
        <Pressable onPress={onAdd} accessibilityLabel="Add photos"
          style={{ width: 84, height: 84, borderRadius: 10, borderWidth: 1,
            borderColor: theme.border, borderStyle: "dashed",
            alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="camera-outline" size={24} color={theme.textMuted} />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

export function VariantCard({
  variant: v,
  index,
  variantDefs,
  currencyCode,
  canRemove,
  priceLocked = false,
  onChange,
  onRemove,
}: {
  variant: VariantDraft;
  index: number;
  variantDefs: AttributeDefinition[];
  currencyCode: string | null;
  canRemove: boolean;
  /** Roles without SHOP_ADMIN see prices but cannot change them. */
  priceLocked?: boolean;
  onChange: (patch: Partial<VariantDraft>) => void;
  onRemove: () => void;
}) {
  const theme = useTheme();
  const input = { borderWidth: 1, borderColor: theme.border, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, color: theme.text } as const;
  // Three-decimal currencies only take prices in steps of 0.010 (the card provider's limit).
  const stepHint = amountStepHint(currencyCode);
  const stepProblem = amountStepProblem(v.price, currencyCode) ?? amountStepProblem(v.compareAt, currencyCode);
  return (
    <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12, gap: 8 }}>
      {/* Variant-level attributes (Color, Size…) — these name the variant */}
      {variantDefs.map((d) => (
        <View key={d.id} style={{ gap: 4 }}>
          <ThemedText type="small" style={{ color: theme.textMuted, fontSize: 11 }}>
            {d.displayName}{d.required ? " *" : ""}
          </ThemedText>
          {d.dataType === "ENUM" ? (
            needsOptionSheet(d.options.length) ? (
              <OptionSheetField
                title={d.displayName}
                options={d.options.map((o) => ({
                  id: o.id,
                  label: o.displayValue,
                }))}
                value={v.attrs[d.id] || null}
                onChange={(id) =>
                  onChange({ attrs: { ...v.attrs, [d.id]: id ?? "" } })
                }
                inputStyle={{ backgroundColor: theme.background }}
              />
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {d.options.map((o) => (
                  <Chip key={o.id} label={o.displayValue}
                    selected={v.attrs[d.id] === o.id}
                    onPress={() => onChange({
                      attrs: { ...v.attrs, [d.id]: v.attrs[d.id] === o.id ? "" : o.id },
                    })} />
                ))}
              </View>
            )
          ) : (
            <TextInput value={v.attrs[d.id] ?? ""}
              onChangeText={(t) => onChange({ attrs: { ...v.attrs, [d.id]: t } })}
              placeholder={d.dataType === "DATE" ? "YYYY-MM-DD" : d.displayName}
              keyboardType={d.dataType === "NUMBER" ? "decimal-pad" : "default"}
              autoCapitalize="none"
              placeholderTextColor={theme.textMuted} style={input} />
          )}
        </View>
      ))}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <TextInput value={v.label} onChangeText={(t) => onChange({ label: t })}
          placeholder={variantDefs.length
            ? "Variant name (optional — auto from options)"
            : index === 0 ? "Variant label (e.g. Default)" : `Variant ${index + 1} label`}
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
        {canRemove ? (
          <Pressable accessibilityLabel="Remove variant" onPress={onRemove}>
            <Ionicons name="trash-outline" size={18} color={theme.error} />
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput value={v.price} onChangeText={(t) => onChange({ price: t })}
          placeholder={`Price (${currencyCode ?? ""})`} keyboardType="decimal-pad"
          editable={!priceLocked} accessibilityState={{ disabled: priceLocked }}
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }, priceLocked && { opacity: 0.5 }]} />
        <TextInput value={v.compareAt} onChangeText={(t) => onChange({ compareAt: t })}
          placeholder="Compare-at (optional)" keyboardType="decimal-pad"
          editable={!priceLocked} accessibilityState={{ disabled: priceLocked }}
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }, priceLocked && { opacity: 0.5 }]} />
      </View>
      {stepHint ? (
        <ThemedText type="small" accessibilityRole={stepProblem ? "alert" : undefined}
          style={{ color: stepProblem ? theme.error : theme.textSecondary }}>
          {stepProblem ?? `${stepHint}.`}
        </ThemedText>
      ) : null}
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        {v.id ? (
          <ThemedText type="small" style={{ color: theme.textSecondary, flex: 1 }}>
            {v.onHand ?? 0} on hand · adjust in Inventory
          </ThemedText>
        ) : (
          <TextInput value={v.stock} onChangeText={(t) => onChange({ stock: t })}
            placeholder="Initial stock" keyboardType="number-pad"
            placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
        )}
        <TextInput value={v.weightGrams} onChangeText={(t) => onChange({ weightGrams: t })}
          placeholder="Weight g (optional)" keyboardType="number-pad"
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput value={v.sku} onChangeText={(t) => onChange({ sku: t })}
          placeholder="SKU (optional)" autoCapitalize="characters"
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
        <TextInput value={v.barcode} onChangeText={(t) => onChange({ barcode: t })}
          placeholder="Barcode (optional)" autoCapitalize="none"
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
      </View>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <ThemedText type="small" style={{ color: theme.textMuted, fontSize: 11 }}>Parcel mm</ThemedText>
        <TextInput value={v.lengthMm} onChangeText={(t) => onChange({ lengthMm: t })}
          placeholder="L" keyboardType="number-pad"
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
        <TextInput value={v.widthMm} onChangeText={(t) => onChange({ widthMm: t })}
          placeholder="W" keyboardType="number-pad"
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
        <TextInput value={v.heightMm} onChangeText={(t) => onChange({ heightMm: t })}
          placeholder="H" keyboardType="number-pad"
          placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
      </View>
    </View>
  );
}
