/**
 * Seller Manage → Inventory tab: locations, stock rows with adjustments,
 * a low-stock-only filter and per-row stock movement history.
 */
import React, { useState } from "react";
import { ActivityIndicator, Pressable, Switch, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { CountryView } from "@/features/communities/types/community-types";
import { Chip } from "./shop-ui";
import {
  AddressFields,
  FieldCell,
  FieldRow,
  FormInput,
  addressDraftToInput,
  emptyAddressDraft,
  type AddressDraft,
} from "./shop-forms";
import type { ShopApi } from "../services/shop-api";
import type { InventoryLocation, InventoryMovement, InventoryRow } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";
import { shownVariantLabel } from "../utils/variant-label";

type MovementState = { loading: true } | { loading: false; error: string | null; items: InventoryMovement[] };

export function SellerInventoryPanel({
  api,
  shopId,
  rows,
  locations,
  countries,
  lowOnly,
  onLowOnlyChange,
  onChanged,
}: {
  api: ShopApi;
  shopId: string;
  rows: InventoryRow[];
  locations: InventoryLocation[];
  countries: CountryView[];
  lowOnly: boolean;
  onLowOnlyChange: (value: boolean) => void;
  /** Reload rows/locations after a change. */
  onChanged: () => Promise<void>;
}) {
  const theme = useTheme();
  const [saving, setSaving] = useState(false);
  // Stock adjustment state — the row whose editor is open.
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [adjustType, setAdjustType] = useState("RECEIPT");
  const [adjustDelta, setAdjustDelta] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustThreshold, setAdjustThreshold] = useState("");
  // Movement history per inventory item.
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [movements, setMovements] = useState<Record<string, MovementState>>({});
  // New-location form state.
  const [locationFormOpen, setLocationFormOpen] = useState(false);
  const [locationName, setLocationName] = useState("");
  const [locationAddress, setLocationAddress] = useState<AddressDraft>(emptyAddressDraft());

  const card = { backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12, gap: 6 };

  const openAdjust = (row: InventoryRow) => {
    setAdjustingId(row.inventoryItemId);
    setAdjustType("RECEIPT");
    setAdjustDelta("");
    setAdjustReason("");
    setAdjustThreshold(String(row.lowStockThreshold ?? ""));
  };

  const loadHistory = async (inventoryItemId: string) => {
    setMovements((m) => ({ ...m, [inventoryItemId]: { loading: true } }));
    try {
      const items = await api.inventoryMovements(shopId, inventoryItemId);
      setMovements((m) => ({ ...m, [inventoryItemId]: { loading: false, error: null, items } }));
    } catch (cause) {
      setMovements((m) => ({ ...m, [inventoryItemId]: { loading: false, items: [],
        error: ApiError.isApiError(cause) ? cause.userMessage : "Could not load stock history." } }));
    }
  };

  const toggleHistory = (row: InventoryRow) => {
    if (historyId === row.inventoryItemId) {
      setHistoryId(null);
      return;
    }
    setHistoryId(row.inventoryItemId);
    void loadHistory(row.inventoryItemId);
  };

  const saveAdjust = async (row: InventoryRow) => {
    const delta = parseInt(adjustDelta, 10);
    const threshold = adjustThreshold.trim() ? parseInt(adjustThreshold, 10) : null;
    const hasDelta = Number.isFinite(delta) && delta !== 0;
    if (!hasDelta && threshold == null) {
      appAlert("Adjustment", "Enter a quantity change (+/-) or a low-stock threshold.");
      return;
    }
    if (hasDelta && !adjustReason.trim()) {
      appAlert("Adjustment", "A reason is required for stock changes.");
      return;
    }
    if ((adjustType === "DAMAGE" || adjustType === "WRITE_OFF") && hasDelta && delta > 0) {
      appAlert("Adjustment", "Damage and write-offs must decrease stock.");
      return;
    }
    setSaving(true);
    try {
      await api.adjustInventory(shopId, {
        variantId: row.variantId,
        locationId: row.locationId,
        delta: hasDelta ? delta : 0,
        movementType: adjustType,
        reason: adjustReason.trim() || undefined,
        lowStockThreshold: threshold ?? undefined,
      });
      setAdjustingId(null);
      if (historyId === row.inventoryItemId) void loadHistory(row.inventoryItemId);
      await onChanged();
    } catch (cause) {
      appAlert("Could not adjust stock", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
    } finally {
      setSaving(false);
    }
  };

  const saveLocation = async () => {
    const address = addressDraftToInput(locationAddress);
    if (!locationName.trim() || !address) {
      appAlert("Location", "Name the location and complete its address.");
      return;
    }
    setSaving(true);
    try {
      await api.createLocation(shopId, locationName.trim(), address);
      setLocationFormOpen(false);
      setLocationName("");
      setLocationAddress(emptyAddressDraft());
      await onChanged();
    } catch (cause) {
      appAlert("Could not add location", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 10 }}>
      {/* ---------- locations ---------- */}
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>Locations</ThemedText>
        <Pressable onPress={() => setLocationFormOpen((o) => !o)}
          style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Ionicons name="add-circle-outline" size={18} color={theme.brand} />
          <ThemedText type="smallBold" style={{ color: theme.brand }}>Add</ThemedText>
        </Pressable>
      </View>
      {locations.map((loc) => (
        <View key={loc.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Ionicons name="business-outline" size={16} color={theme.textSecondary} />
          <ThemedText type="small" style={{ color: theme.text, flex: 1 }}>{loc.name}</ThemedText>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {loc.address.city}, {loc.address.countryCode}
          </ThemedText>
        </View>
      ))}
      {locationFormOpen ? (
        <View style={[card, { borderWidth: 1, borderColor: theme.brand, gap: 8 }]}>
          <FormInput label="Location name" value={locationName}
            onChangeText={setLocationName} placeholder="e.g. Home, Studio, Warehouse" />
          <AddressFields draft={locationAddress} countries={countries}
            onChange={(patch) => setLocationAddress((a) => ({ ...a, ...patch }))} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Add location" loading={saving} onPress={() => void saveLocation()} />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton label="Cancel" variant="secondary" onPress={() => setLocationFormOpen(false)} />
            </View>
          </View>
        </View>
      ) : null}

      {/* ---------- stock rows ---------- */}
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6 }}>
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>Stock</ThemedText>
        <ThemedText type="small" style={{ color: theme.textSecondary, marginRight: 6 }}>Low stock only</ThemedText>
        <Switch value={lowOnly} onValueChange={onLowOnlyChange} accessibilityLabel="Show low stock only" />
      </View>
      {rows.length === 0 ? (
        <ThemedText style={{ color: theme.textSecondary }}>
          {lowOnly ? "Nothing is low on stock." : "No inventory items yet."}
        </ThemedText>
      ) : rows.map((row) => {
        const history = movements[row.inventoryItemId];
        return (
          <View key={row.inventoryItemId} style={card}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <ThemedText style={{ color: theme.text }} numberOfLines={1}>
                  {row.productName}{shownVariantLabel(row.variantLabel) ? ` — ${shownVariantLabel(row.variantLabel)}` : ""}
                </ThemedText>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {row.locationName} · {row.onHand} on hand · {row.reserved} reserved{row.low ? " · low stock" : ""}
                </ThemedText>
              </View>
              <ThemedText type="smallBold" style={{ color: row.low ? theme.error : theme.text }}>
                {row.available} available
              </ThemedText>
              <Pressable onPress={() => toggleHistory(row)} hitSlop={6}
                accessibilityLabel={`Stock history for ${row.productName}`}>
                <Ionicons name="time-outline" size={18}
                  color={historyId === row.inventoryItemId ? theme.text : theme.brand} />
              </Pressable>
              <Pressable onPress={() => (adjustingId === row.inventoryItemId ? setAdjustingId(null) : openAdjust(row))}
                accessibilityLabel={`Adjust ${row.productName}`} hitSlop={6}>
                <Ionicons name="create-outline" size={18} color={theme.brand} />
              </Pressable>
            </View>
            {historyId === row.inventoryItemId ? (
              <View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8, gap: 4 }}>
                {!history || history.loading ? (
                  <ActivityIndicator color={theme.textSecondary} />
                ) : history.error ? (
                  <Pressable onPress={() => void loadHistory(row.inventoryItemId)}>
                    <ThemedText type="small" style={{ color: theme.error }}>{history.error} Tap to retry.</ThemedText>
                  </Pressable>
                ) : history.items.length === 0 ? (
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>No stock movements yet.</ThemedText>
                ) : history.items.map((m) => (
                  <View key={m.id} style={{ flexDirection: "row", gap: 8 }}>
                    <ThemedText type="small" style={{ color: theme.textMuted, width: 78 }}>
                      {m.createdAt.slice(0, 10)}
                    </ThemedText>
                    <ThemedText type="small" style={{ color: theme.text, flex: 1 }} numberOfLines={2}>
                      {m.movementType.replaceAll("_", " ").toLowerCase()}{m.reason ? ` · ${m.reason}` : ""}
                    </ThemedText>
                    <ThemedText type="smallBold"
                      style={{ color: m.quantityDelta < 0 ? theme.error : theme.success }}>
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </ThemedText>
                  </View>
                ))}
              </View>
            ) : null}
            {adjustingId === row.inventoryItemId ? (
              <View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 10, gap: 8 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {([
                    ["RECEIPT", "Restock"], ["ADJUSTMENT", "Correction"],
                    ["DAMAGE", "Damage"], ["WRITE_OFF", "Write-off"],
                  ] as const).map(([key, label]) => (
                    <Chip key={key} label={label} selected={adjustType === key} onPress={() => setAdjustType(key)} />
                  ))}
                </View>
                <FieldRow>
                  <FieldCell>
                    <FormInput label="Change (+/-)" value={adjustDelta}
                      onChangeText={setAdjustDelta} keyboardType="numbers-and-punctuation"
                      placeholder="e.g. 10 or -2" />
                  </FieldCell>
                  <FieldCell>
                    <FormInput label="Low-stock alert at" value={adjustThreshold}
                      onChangeText={setAdjustThreshold} keyboardType="number-pad" />
                  </FieldCell>
                </FieldRow>
                <FormInput label="Reason (required for stock change)" value={adjustReason}
                  onChangeText={setAdjustReason} placeholder="e.g. Restock, damaged in storage" />
                <PrimaryButton label="Apply adjustment" loading={saving} onPress={() => void saveAdjust(row)} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
