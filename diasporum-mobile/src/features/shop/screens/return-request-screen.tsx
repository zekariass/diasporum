import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { uploadShopImage } from "../services/shop-media";
import { Chip, ShopEmpty } from "../components/shop-ui";
import {
  buildReturnRequest,
  initialReturnDrafts,
  MAX_RETURN_PHOTOS,
  RETURN_REASONS,
  RETURN_RESOLUTIONS,
  returnableUnits,
  type ReturnItemDraft,
} from "../utils/returns";
import type { SellerOrderView } from "../types/shop-types";
import { blackAlpha, StaticColors } from '@/constants/theme';
import { appAlert } from "@/shared/components/alert-host";

interface PhotoDraft {
  uri: string;
  mediaId: string | null;
}

/** Buyer return request — pick items + quantities, reason, resolution, photos. */
export default function ReturnRequestScreen() {
  const { orderId, sellerOrderId } = useLocalSearchParams<{ orderId: string; sellerOrderId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);

  const [sellerOrder, setSellerOrder] = useState<SellerOrderView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ReturnItemDraft>>({});
  const [reason, setReason] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    if (!orderId || !sellerOrderId) {
      setError("Missing order.");
      setLoading(false);
      return;
    }
    try {
      const order = await api.order(orderId);
      const so = order.sellerOrders.find((x) => x.id === sellerOrderId) ?? null;
      setSellerOrder(so);
      if (so) setDrafts(initialReturnDrafts(so.items));
      setError(so ? null : "This seller order was not found.");
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load the order.");
    } finally {
      setLoading(false);
    }
  }, [api, orderId, sellerOrderId]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  const returnable = useMemo(
    () => (sellerOrder?.items ?? []).filter((item) => returnableUnits(item) > 0),
    [sellerOrder]);

  const patchDraft = (itemId: string, patch: Partial<ReturnItemDraft>) =>
    setDrafts((current) => ({ ...current, [itemId]: { ...current[itemId], ...patch } }));

  const addPhotos = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      appAlert("Photos", "Photo library access is required.");
      return;
    }
    const remaining = MAX_RETURN_PHOTOS - photos.length;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"], allowsMultipleSelection: true, quality: 0.85, selectionLimit: remaining,
    });
    if (result.canceled) return;
    for (const asset of result.assets.slice(0, remaining)) {
      setPhotos((current) => [...current, { uri: asset.uri, mediaId: null }]);
      try {
        const mediaId = await uploadShopImage(apiClient, asset.uri,
          (asset.mimeType ?? "image/jpeg").toLowerCase(), "OTHER");
        setPhotos((current) => current.map((p) => (p.uri === asset.uri ? { ...p, mediaId } : p)));
      } catch {
        setPhotos((current) => current.filter((p) => p.uri !== asset.uri));
        appAlert("Upload failed", "One photo could not be uploaded.");
      }
    }
  };

  const submit = async () => {
    if (!sellerOrder) return;
    if (photos.some((p) => !p.mediaId)) {
      appAlert("Photos", "Wait for photos to finish uploading.");
      return;
    }
    const body = buildReturnRequest(sellerOrder.items, drafts, reason, description,
      photos.map((p) => p.mediaId!).filter(Boolean));
    if (!body) {
      appAlert("Return request", reason
        ? "Select at least one item to return." : "Choose a reason for the return.");
      return;
    }
    setSubmitting(true);
    try {
      await api.requestReturn(sellerOrder.id, body);
      router.back();
    } catch (cause) {
      appAlert("Return failed", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingScreen />;

  const input = { borderWidth: 1, borderColor: theme.border, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, color: theme.text } as const;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700", flex: 1 }}>
            Request a return
          </ThemedText>
        </View>
        {error || !sellerOrder ? (
          <ErrorState message={error ?? "Order not found"}
            onRetry={() => { setLoading(true); void load(); }} />
        ) : returnable.length === 0 || !sellerOrder.canRequestReturn ? (
          <ShopEmpty icon="return-down-back-outline" title="Nothing to return"
            message="No items in this order can be returned right now." />
        ) : (
          <KeyboardAwareScrollView
            contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {sellerOrder.shopName} will review your request.
            </ThemedText>

            <ThemedText type="subtitle" style={{ color: theme.text }}>Items</ThemedText>
            {returnable.map((item) => {
              const draft = drafts[item.id];
              if (!draft) return null;
              return (
                <View key={item.id} style={{ backgroundColor: theme.backgroundElement,
                  borderRadius: 12, padding: 12, gap: 10 }}>
                  <Pressable onPress={() => patchDraft(item.id, { selected: !draft.selected })}
                    accessibilityRole="checkbox" accessibilityState={{ checked: draft.selected }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Ionicons name={draft.selected ? "checkbox" : "square-outline"} size={22}
                      color={draft.selected ? theme.brand : theme.textMuted} />
                    <Image transition={150} source={{ uri: item.imageUrl ?? undefined }}
                      style={{ width: 40, height: 50, borderRadius: 6, backgroundColor: theme.backgroundSelected }} />
                    <View style={{ flex: 1 }}>
                      <ThemedText numberOfLines={2} style={{ color: theme.text }}>{item.productName}</ThemedText>
                      <ThemedText type="small" style={{ color: theme.textSecondary }}>
                        Up to {returnableUnits(item)} returnable
                      </ThemedText>
                    </View>
                  </Pressable>
                  {draft.selected ? (
                    <>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                        <ThemedText type="small" style={{ color: theme.textSecondary, flex: 1 }}>Quantity</ThemedText>
                        <Pressable accessibilityLabel="Decrease quantity" hitSlop={8}
                          onPress={() => patchDraft(item.id, { quantity: Math.max(1, draft.quantity - 1) })}>
                          <Ionicons name="remove-circle-outline" size={22} color={theme.text} />
                        </Pressable>
                        <ThemedText type="smallBold" style={{ color: theme.text }}>{draft.quantity}</ThemedText>
                        <Pressable accessibilityLabel="Increase quantity" hitSlop={8}
                          onPress={() => patchDraft(item.id, {
                            quantity: Math.min(returnableUnits(item), draft.quantity + 1),
                          })}>
                          <Ionicons name="add-circle-outline" size={22} color={theme.text} />
                        </Pressable>
                      </View>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        {RETURN_RESOLUTIONS.map((r) => (
                          <Chip key={r.key} label={r.label} selected={draft.resolution === r.key}
                            onPress={() => patchDraft(item.id, { resolution: r.key })} />
                        ))}
                      </View>
                    </>
                  ) : null}
                </View>
              );
            })}

            <ThemedText type="subtitle" style={{ color: theme.text }}>Reason</ThemedText>
            {needsOptionSheet(RETURN_REASONS.length) ? (
              <OptionSheetField
                title="Reason"
                options={RETURN_REASONS.map((r) => ({ id: r.code, label: r.label }))}
                value={reason}
                onChange={(code) => {
                  if (code != null) setReason(code);
                }}
                clearable={false}
              />
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {RETURN_REASONS.map((r) => (
                  <Chip key={r.code} label={r.label} selected={reason === r.code}
                    onPress={() => setReason(r.code)} />
                ))}
              </View>
            )}
            <TextInput value={description} onChangeText={setDescription} multiline maxLength={2000}
              placeholder="Describe the problem (optional)" placeholderTextColor={theme.textMuted}
              style={[input, { minHeight: 90, textAlignVertical: "top" }]} />

            <ThemedText type="subtitle" style={{ color: theme.text }}>
              Photos ({photos.length}/{MAX_RETURN_PHOTOS})
            </ThemedText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {photos.map((p) => (
                <View key={p.uri} style={{ width: 76, height: 76, borderRadius: 10, overflow: "hidden" }}>
                  <Image transition={150} source={{ uri: p.uri }} style={{ width: 76, height: 76, opacity: p.mediaId ? 1 : 0.5 }} />
                  <Pressable accessibilityLabel="Remove photo"
                    onPress={() => setPhotos((c) => c.filter((x) => x.uri !== p.uri))}
                    style={{ position: "absolute", top: 2, right: 2, backgroundColor: blackAlpha(0.67),
                      borderRadius: 10, padding: 2 }}>
                    <Ionicons name="close" size={14} color={StaticColors.white} />
                  </Pressable>
                </View>
              ))}
              {photos.length < MAX_RETURN_PHOTOS ? (
                <Pressable onPress={() => void addPhotos()} accessibilityLabel="Add photos"
                  style={{ width: 76, height: 76, borderRadius: 10, borderWidth: 1,
                    borderColor: theme.border, borderStyle: "dashed",
                    alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="camera-outline" size={22} color={theme.textMuted} />
                </Pressable>
              ) : null}
            </ScrollView>

            <PrimaryButton label="Submit return request" loading={submitting}
              onPress={() => void submit()} />
          </KeyboardAwareScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
