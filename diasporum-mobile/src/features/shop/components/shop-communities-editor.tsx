/**
 * Seller community targeting (shop settings) — pick the communities the shop
 * markets to from the seller's own community memberships and mark one as the
 * shop's home. Discovery filter only: buyers outside these communities can
 * still find and buy from the shop.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import type { ShopApi } from "../services/shop-api";
import {
  buildShopCommunitiesPayload,
  buildShopCommunityOptions,
  initialShopCommunitySelection,
  MAX_SHOP_COMMUNITIES,
  sameShopCommunitySelection,
  setShopHomeCommunity,
  shopCommunityErrorMessage,
  shopCommunityValidationMessage,
  toggleShopCommunity,
  validateShopCommunities,
  type ShopCommunitySelection,
} from "../utils/shop-communities";
import type { ShopCommunityView } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

export function ShopCommunitiesEditor({ shopId, api }: { shopId: string; api: ShopApi }) {
  const theme = useTheme();
  const { session } = useSession();
  const [current, setCurrent] = useState<ShopCommunityView[] | null>(null);
  const [selection, setSelection] = useState<ShopCommunitySelection>({ selectedIds: [], homeId: null });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.sellerShopCommunities(shopId);
      setCurrent(list);
      setSelection(initialShopCommunitySelection(list));
      setError(null);
    } catch (cause) {
      setError(shopCommunityErrorMessage(cause, "Could not load communities."));
    }
  }, [api, shopId]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  const options = useMemo(() => buildShopCommunityOptions(
    session?.memberships ?? [], session?.access?.communities ?? [], current ?? []),
  [session?.memberships, session?.access?.communities, current]);

  const dirty = current != null
    && !sameShopCommunitySelection(selection, initialShopCommunitySelection(current));

  const save = async () => {
    const payload = buildShopCommunitiesPayload(selection);
    const invalid = validateShopCommunities(payload, options);
    if (invalid) {
      appAlert("Communities", shopCommunityValidationMessage(invalid));
      return;
    }
    setSaving(true);
    try {
      const saved = await api.replaceShopCommunities(shopId, payload);
      setCurrent(saved);
      setSelection(initialShopCommunitySelection(saved));
    } catch (cause) {
      appAlert("Could not save communities", shopCommunityErrorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 8 }}>
      <ThemedText type="subtitle" style={{ color: theme.text }}>
        Communities ({selection.selectedIds.length}/{MAX_SHOP_COMMUNITIES})
      </ThemedText>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        Buyers can filter by community to find your shop. Your home community is shown first
        on your shop page — it must be one you belong to.
      </ThemedText>
      {error ? (
        <Pressable onPress={() => void load()}>
          <ThemedText type="small" style={{ color: theme.error }}>{error} Tap to retry.</ThemedText>
        </Pressable>
      ) : current === null ? (
        <ActivityIndicator color={theme.textSecondary} />
      ) : options.length === 0 ? (
        <ThemedText type="small" style={{ color: theme.textMuted }}>
          Join a community to target it with your shop.
        </ThemedText>
      ) : needsOptionSheet(options.length) ? (
        <>
          <OptionSheetField
            title="Communities"
            options={options.map((option) => ({
              id: option.communityId,
              label: option.name,
              sublabel: option.member ? undefined : "Not a member",
            }))}
            multi
            values={selection.selectedIds}
            onChange={(ids) =>
              setSelection((s) => ({
                selectedIds: ids.slice(0, MAX_SHOP_COMMUNITIES),
                homeId:
                  s.homeId && ids.includes(s.homeId) ? s.homeId : null,
              }))
            }
            searchable
          />
          <OptionSheetField
            label="Home community"
            title="Home community"
            options={options
              .filter((option) => option.member)
              .map((option) => ({ id: option.communityId, label: option.name }))}
            value={selection.homeId}
            onChange={(id) =>
              setSelection((s) =>
                id ? setShopHomeCommunity(s, id) : { ...s, homeId: null },
              )
            }
            clearLabel="No home community"
            placeholder="Choose home community"
            disabled={!options.some((option) => option.member)}
          />
        </>
      ) : (
        <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 14, overflow: "hidden" }}>
          {options.map((option, index) => {
            const selected = selection.selectedIds.includes(option.communityId);
            const home = selection.homeId === option.communityId;
            const full = !selected && selection.selectedIds.length >= MAX_SHOP_COMMUNITIES;
            return (
              <View key={option.communityId} style={{
                flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14,
                paddingVertical: 12, borderTopWidth: index === 0 ? 0 : 1, borderTopColor: theme.border,
              }}>
                <Pressable onPress={() => setSelection((s) => toggleShopCommunity(s, option.communityId))}
                  disabled={full} accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: full }}
                  style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, opacity: full ? 0.5 : 1 }}>
                  <Ionicons name={selected ? "checkbox" : "square-outline"} size={20}
                    color={selected ? theme.brand : theme.textMuted} />
                  <View style={{ flex: 1 }}>
                    <ThemedText style={{ color: theme.text }} numberOfLines={1}>{option.name}</ThemedText>
                    {!option.member ? (
                      <ThemedText type="small" style={{ color: theme.textMuted }}>Not a member</ThemedText>
                    ) : null}
                  </View>
                </Pressable>
                {option.member ? (
                  <Pressable onPress={() => setSelection((s) => setShopHomeCommunity(s, option.communityId))}
                    accessibilityRole="button" accessibilityState={{ selected: home }}
                    accessibilityLabel={home ? `Home community: ${option.name}` : `Make ${option.name} the home community`}
                    hitSlop={6}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999,
                      paddingHorizontal: 10, paddingVertical: 4,
                      backgroundColor: home ? theme.brandSubtle : "transparent",
                      borderWidth: 1, borderColor: home ? theme.brand : theme.border }}>
                    <Ionicons name={home ? "home" : "home-outline"} size={12}
                      color={home ? theme.brand : theme.textSecondary} />
                    <ThemedText type="small" style={{ color: home ? theme.brand : theme.textSecondary }}>
                      {home ? "Home" : "Set home"}
                    </ThemedText>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
      {dirty ? (
        <PrimaryButton label="Save communities" loading={saving} onPress={() => void save()} />
      ) : null}
    </View>
  );
}
