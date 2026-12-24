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
import { uploadShopImage } from "../services/shop-media";
import { StatusPill } from "../components/shop-ui";
import {
  isLiveShop,
  isMaterialShopTextEdit,
  isPendingReview,
  SHOP_REVIEW_NOTE,
  SHOP_EDIT_WARNING,
} from "../utils/moderation";
import { shopActionErrorMessage } from "../utils/payment-labels";
import { ShopPolicyEditor } from "../components/shop-policy-editor";
import { ShopCommunitiesEditor } from "../components/shop-communities-editor";
import { ShopTownSetting } from "../components/shop-town-setting";
import { buildShopMediaPayload, MAX_SHOP_GALLERY, type ShopMediaPayload } from "../utils/shop-media-payload";
import type { SellerShopDetail } from "../types/shop-types";
import { blackAlpha, StaticColors } from '@/constants/theme';
import { appAlert } from "@/shared/components/alert-host";

/**
 * Edit the shop identity — name, description, logo, cover, gallery, target
 * communities and policies — plus the shop
 * lifecycle actions (pause an ACTIVE shop, resume a PAUSED one). The individual
 * "Start selling" fast path auto-creates a shop named "{display name}'s shop"
 * with no prompt; this screen is where that gets corrected afterwards.
 */
export default function SellerShopSettingsScreen() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);

  const [detail, setDetail] = useState<SellerShopDetail | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!shopId) return;
    try {
      const d = await api.shopDetail(shopId);
      setDetail(d);
      setName(d.shop.name);
      setDescription(d.shop.description ?? "");
      setLoadError(null);
    } catch (cause) {
      setLoadError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load your shop.");
    } finally {
      setLoading(false);
    }
  }, [api, shopId]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  /** Tells the seller when an edit has put the shop back into review (status comes from the response). */
  const noteReview = (before: string | undefined, after: SellerShopDetail) => {
    if (isPendingReview(after.shop.status) && !isPendingReview(before)) {
      appAlert("Sent for review", SHOP_REVIEW_NOTE);
    }
  };

  const persistSave = async () => {
    if (!shopId) return;
    setSaving(true);
    try {
      const before = detail?.shop.status;
      const saved = await api.updateShop(shopId, name.trim(), description.trim() || undefined);
      setDetail(saved);
      setName(saved.shop.name);
      setDescription(saved.shop.description ?? "");
      noteReview(before, saved);
    } catch (cause) {
      appAlert("Could not save", shopActionErrorMessage(cause, "Try again."));
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    if (!shopId || !name.trim()) return;
    // A live shop edited materially is hidden until approved again: confirm first.
    if (detail && isLiveShop(detail.shop.status)
        && isMaterialShopTextEdit(detail.shop, name, description)) {
      appAlert("Send back for review?", SHOP_EDIT_WARNING, [
        { text: "Cancel", style: "cancel" },
        { text: "Save changes", onPress: () => void persistSave() },
      ]);
      return;
    }
    void persistSave();
  };

  /** Applies at once, resending the saved name and description so unsaved edits stay unsaved. */
  const setShowTown = async (show: boolean) => {
    if (!shopId || !detail) return;
    setSaving(true);
    try {
      setDetail(await api.updateShop(shopId, detail.shop.name, detail.shop.description ?? undefined, show));
    } catch (cause) {
      appAlert("Could not save", shopActionErrorMessage(cause, "Try again."));
    } finally {
      setSaving(false);
    }
  };

  /** PUT /media replaces everything — always send the full current state with one field changed. */
  const saveMedia = async (patch: Partial<ShopMediaPayload>) => {
    if (!shopId || !detail) return;
    const saved = await api.updateShopMedia(shopId, buildShopMediaPayload(detail, patch));
    setDetail(saved);
    noteReview(detail.shop.status, saved);
  };

  /** Photos are moderated content too: warn before changing them on a live shop. */
  const confirmPhotoChange = (proceed: () => void) => {
    if (detail && isLiveShop(detail.shop.status)) {
      appAlert("Send back for review?", SHOP_EDIT_WARNING, [
        { text: "Cancel", style: "cancel" },
        { text: "Continue", onPress: proceed },
      ]);
      return;
    }
    proceed();
  };

  const pickImage = (role: "logo" | "cover" | "gallery") => confirmPhotoChange(() => void runPick(role));

  const runPick = async (role: "logo" | "cover" | "gallery") => {
    if (!shopId || !detail) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      appAlert("Photos", "Photo library access is required.");
      return;
    }
    const galleryRoom = MAX_SHOP_GALLERY - detail.gallery.length;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"], quality: 0.9,
      ...(role === "gallery"
        ? { allowsMultipleSelection: true, selectionLimit: galleryRoom }
        : { allowsMultipleSelection: false }),
      ...(role === "cover" ? { aspect: [16, 9] as [number, number], allowsEditing: true } : {}),
    });
    if (result.canceled || !result.assets[0]) return;
    setUploading(role);
    try {
      const assets = role === "gallery" ? result.assets.slice(0, galleryRoom) : [result.assets[0]];
      const mediaIds: string[] = [];
      for (const asset of assets) {
        mediaIds.push(await uploadShopImage(apiClient, asset.uri,
          (asset.mimeType ?? "image/jpeg").toLowerCase(), "SHOP"));
      }
      await saveMedia(role === "logo" ? { logoMediaId: mediaIds[0] }
        : role === "cover" ? { coverMediaId: mediaIds[0] }
        : { galleryMediaIds: [...detail.gallery.map((g) => g.mediaId), ...mediaIds] });
    } catch (cause) {
      appAlert("Upload failed", shopActionErrorMessage(cause, "Try again."));
      void load();
    } finally {
      setUploading(null);
    }
  };

  const removeGalleryImage = (mediaId: string) => {
    if (!detail) return;
    const live = isLiveShop(detail.shop.status);
    appAlert("Remove photo",
      live ? `Remove this photo from your shop gallery? ${SHOP_EDIT_WARNING}` : "Remove this photo from your shop gallery?", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        setUploading("gallery");
        try {
          await saveMedia({ galleryMediaIds: detail.gallery.map((g) => g.mediaId).filter((id) => id !== mediaId) });
        } catch (cause) {
          appAlert("Could not remove", shopActionErrorMessage(cause, "Try again."));
        } finally {
          setUploading(null);
        }
      } },
    ]);
  };

  const setPaused = (paused: boolean) => {
    const title = paused ? "Pause shop" : "Resume shop";
    const body = paused
      ? "Your items will be hidden from buyers until you resume."
      : "Your shop will go live again if all setup checks pass.";
    appAlert(title, body, [
      { text: "Cancel", style: "cancel" },
      { text: title, onPress: async () => {
        setSaving(true);
        try {
          if (paused) {
            await api.pauseShop(shopId!);
          } else {
            await api.submitShop(shopId!);
          }
          await load();
        } catch (cause) {
          appAlert("Could not update", shopActionErrorMessage(cause, "Try again."));
        } finally {
          setSaving(false);
        }
      } },
    ]);
  };

  if (loading) return <LoadingScreen />;

  const status = detail?.shop.status;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700", flex: 1 }}>Shop settings</ThemedText>
          {status ? <StatusPill status={status} /> : null}
        </View>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => { setLoading(true); void load(); }} />
        ) : (
          <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
            {isPendingReview(status) ? (
              <View style={{ backgroundColor: theme.warningSurface, borderRadius: 12, padding: 12, gap: 4 }}>
                <ThemedText type="smallBold" style={{ color: theme.warning }}>In review</ThemedText>
                <ThemedText type="small" style={{ color: theme.text }}>
                  {SHOP_REVIEW_NOTE}
                </ThemedText>
              </View>
            ) : null}
            {/* storefront imagery */}
            <Pressable onPress={() => pickImage("cover")}
              style={{ height: 120, borderRadius: 14, overflow: "hidden",
                backgroundColor: theme.backgroundElement,
                alignItems: "center", justifyContent: "center", gap: 6 }}>
              {detail?.coverUrl ? (
                <Image transition={150} source={{ uri: detail.coverUrl }} style={{ width: "100%", height: "100%" }} />
              ) : (
                <>
                  <Ionicons name="image-outline" size={24} color={theme.textMuted} />
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    {uploading === "cover" ? "Uploading…" : "Add a cover photo"}
                  </ThemedText>
                </>
              )}
            </Pressable>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Pressable onPress={() => pickImage("logo")}
                style={{ width: 72, height: 72, borderRadius: 36, overflow: "hidden",
                  backgroundColor: theme.backgroundElement,
                  alignItems: "center", justifyContent: "center" }}>
                {detail?.logoUrl ? (
                  <Image transition={150} source={{ uri: detail.logoUrl }} style={{ width: "100%", height: "100%" }} />
                ) : (
                  <Ionicons name="storefront-outline" size={24} color={theme.textMuted} />
                )}
              </Pressable>
              <View style={{ flex: 1 }}>
                <ThemedText type="smallBold" style={{ color: theme.text }}>Shop logo</ThemedText>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {uploading === "logo" ? "Uploading…" : "Shown next to your shop name and on product pages"}
                </ThemedText>
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <ThemedText type="smallBold" style={{ color: theme.text }}>Shop name</ThemedText>
              <TextInput value={name} onChangeText={setName} placeholder="Shop name"
                placeholderTextColor={theme.textMuted}
                style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                  paddingHorizontal: 12, paddingVertical: 10, color: theme.text }} />
            </View>
            <View style={{ gap: 6 }}>
              <ThemedText type="smallBold" style={{ color: theme.text }}>Description (optional)</ThemedText>
              <TextInput value={description} onChangeText={setDescription}
                placeholder="Tell buyers what you sell" placeholderTextColor={theme.textMuted}
                multiline numberOfLines={4}
                style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                  paddingHorizontal: 12, paddingVertical: 10, color: theme.text,
                  minHeight: 96, textAlignVertical: "top" }} />
            </View>
            <PrimaryButton label="Save" onPress={save} loading={saving} disabled={!name.trim()} />

            <View style={{ gap: 8 }}>
              <ThemedText type="subtitle" style={{ color: theme.text }}>
                Gallery ({detail?.gallery.length ?? 0}/{MAX_SHOP_GALLERY})
              </ThemedText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {(detail?.gallery ?? []).map((item) => (
                  <View key={item.mediaId} style={{ width: 84, height: 84, borderRadius: 10, overflow: "hidden",
                    backgroundColor: theme.backgroundElement, alignItems: "center", justifyContent: "center" }}>
                    {item.url ? (
                      <Image transition={150} source={{ uri: item.url }} style={{ width: 84, height: 84 }} />
                    ) : (
                      <Ionicons name="image-outline" size={22} color={theme.textMuted} />
                    )}
                    <Pressable accessibilityLabel="Remove gallery photo" disabled={uploading != null}
                      onPress={() => removeGalleryImage(item.mediaId)}
                      style={{ position: "absolute", top: 2, right: 2, backgroundColor: blackAlpha(0.67),
                        borderRadius: 10, padding: 2 }}>
                      <Ionicons name="close" size={14} color={StaticColors.white} />
                    </Pressable>
                  </View>
                ))}
                {(detail?.gallery.length ?? 0) < MAX_SHOP_GALLERY ? (
                  <Pressable onPress={() => pickImage("gallery")} accessibilityLabel="Add gallery photos"
                    disabled={uploading != null}
                    style={{ width: 84, height: 84, borderRadius: 10, borderWidth: 1,
                      borderColor: theme.border, borderStyle: "dashed",
                      alignItems: "center", justifyContent: "center" }}>
                    {uploading === "gallery" ? (
                      <ThemedText type="small" style={{ color: theme.textSecondary }}>Uploading…</ThemedText>
                    ) : (
                      <Ionicons name="add" size={24} color={theme.textMuted} />
                    )}
                  </Pressable>
                ) : null}
              </ScrollView>
            </View>

            {detail ? (
              <ShopTownSetting
                value={detail.shop.showOriginTown ?? false}
                town={detail.shippingProfile?.origin.city ?? null}
                disabled={saving || !detail.shippingProfile?.origin.city}
                onChange={(show) => void setShowTown(show)} />
            ) : null}

            {shopId && detail ? <ShopCommunitiesEditor shopId={shopId} api={api} /> : null}

            {detail ? (
              <ShopPolicyEditor policies={detail.policies}
                onSave={async (policyType, text) => setDetail(await api.updatePolicy(shopId!, policyType, text))}
                onEditReturns={() => router.push(`/(app)/shop/seller/shipping?shopId=${shopId}` as never)} />
            ) : null}

            {status === "ACTIVE" || status === "PAUSED" ? (
              <View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 16 }}>
                <PrimaryButton
                  label={status === "ACTIVE" ? "Pause shop" : "Resume shop"}
                  variant="secondary"
                  loading={saving}
                  onPress={() => setPaused(status === "ACTIVE")} />
                <ThemedText type="small" style={{ color: theme.textSecondary, marginTop: 8 }}>
                  {status === "ACTIVE"
                    ? "Pausing hides your items from buyers. Orders in progress still need fulfilment."
                    : detail?.shop.publishedAt
                      ? "Resuming republishes your shop if all setup checks pass."
                      : "Your shop was edited while paused, so resuming sends it for review before it goes live."}
                </ThemedText>
              </View>
            ) : null}
          </KeyboardAwareScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
