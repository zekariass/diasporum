import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { uploadShopImage } from "../services/shop-media";
import { Chip, StatusPill } from "../components/shop-ui";
import {
  newVariant,
  nextDraftKey,
  PhotoStrip,
  publishIssueLabel,
  VariantCard,
  variantDraftFrom,
  variantInputFrom,
  variantPriceStepProblem,
  type PhotoDraft,
  type VariantDraft,
} from "../components/product-editor-parts";
import { currencyExponent } from "../utils/money-input";
import { countryInSentence } from "../utils/country-grammar";
import {
  isLiveProduct,
  isMaterialProductEdit,
  isPendingReview,
  PRODUCT_EDIT_WARNING,
  REVIEW_NOTE,
} from "../utils/moderation";
import { shopActionErrorMessage } from "../utils/payment-labels";
import { canManagePricing, NO_PRICE_OR_DISCOUNT_ROLE_NOTE } from "../utils/seller-permissions";
import type { AttributeDefinition, Category, Market, ProductInput, SellerProduct } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

// Must match products.condition CHECK in V28.
const CONDITIONS = ["NEW", "LIKE_NEW", "USED_GOOD", "USED_FAIR", "REFURBISHED", "OTHER"];
const MAX_PHOTOS = 8;

/**
 * Create or edit a product. With `productId` the product is loaded, prefilled
 * (media, attributes, variants with their ids, prices, markets) and saved with
 * PUT; otherwise a new product is created. Prices are edited for the shop's
 * primary market; prices for any other markets are preserved.
 */
export default function SellerProductEditorScreen() {
  const { shopId, productId } = useLocalSearchParams<{ shopId: string; productId?: string }>();
  const isEdit = !!productId;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [product, setProduct] = useState<SellerProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [brand, setBrand] = useState("");
  const [tags, setTags] = useState("");
  const [condition, setCondition] = useState("LIKE_NEW");
  const [attrDefs, setAttrDefs] = useState<AttributeDefinition[]>([]);
  const [productAttrs, setProductAttrs] = useState<Record<string, string>>({});
  const [variants, setVariants] = useState<VariantDraft[]>([newVariant()]);
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [saving, setSaving] = useState(false);
  /** The acting member's capabilities on this shop; null until loaded (controls stay enabled then). */
  const [capabilities, setCapabilities] = useState<string[] | null>(null);
  const canSetPrices = canManagePricing(capabilities);
  /** Product attributes to apply once the loaded product's category definitions arrive. */
  const pendingAttrs = useRef<{ categoryId: string; values: Record<string, string> } | null>(null);

  const load = useCallback(async () => {
    if (!shopId) return;
    setLoadError(null);
    try {
      const [cats, detail, existing] = await Promise.all([
        api.categories(),
        api.shopDetail(shopId),
        productId ? api.sellerProduct(shopId, productId) : Promise.resolve(null),
      ]);
      setCategories(cats);
      setCapabilities(detail.capabilities ?? null);
      // Prices are entered for the shop's primary market, not the user's profile country.
      try {
        setMarket(await api.market(detail.shop.primaryMarketCountryId));
        setMarketError(null);
      } catch (cause) {
        setMarketError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load your shop's market.");
      }
      if (existing) {
        setProduct(existing);
        setName(existing.name);
        setDescription(existing.description ?? "");
        setBrand(existing.brand ?? "");
        setTags(existing.tags.join(", "));
        setCondition(existing.condition ?? "LIKE_NEW");
        pendingAttrs.current = {
          categoryId: existing.categoryId,
          values: Object.fromEntries(Object.entries(existing.attributes ?? {})
            .filter(([, v]) => v != null && v !== "")
            .map(([k, v]) => [k, String(v)])),
        };
        setCategoryId(existing.categoryId);
        setPhotos([...existing.media].sort((a, b) => a.displayOrder - b.displayOrder)
          .map((m) => ({ key: m.mediaId, uri: m.url, mediaId: m.mediaId, uploading: false })));
        const primary = detail.shop.primaryMarketCountryId;
        setVariants(existing.variants.length
          ? existing.variants.map((v) => variantDraftFrom(v, primary)) : [newVariant()]);
      } else {
        setCategoryId((current) => current ?? cats[0]?.id ?? null);
      }
    } catch (cause) {
      setLoadError(ApiError.isApiError(cause) ? cause.userMessage
        : isEdit ? "Could not load this product." : "Could not load the editor.");
    } finally {
      setLoading(false);
    }
  }, [api, shopId, productId, isEdit]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  // Category drives which attributes (color, size, material…) exist.
  useEffect(() => {
    queueMicrotask(() => {
      const pending = pendingAttrs.current;
      setProductAttrs(pending && pending.categoryId === categoryId ? pending.values : {});
      if (!categoryId) { setAttrDefs([]); return; }
      void api.attributes(categoryId).then(setAttrDefs).catch(() => setAttrDefs([]));
    });
  }, [api, categoryId]);

  const productDefs = useMemo(
    () => attrDefs.filter((d) => !d.variantLevel).sort((a, b) => a.sortOrder - b.sortOrder),
    [attrDefs]);
  const variantDefs = useMemo(
    () => attrDefs.filter((d) => d.variantLevel).sort((a, b) => a.sortOrder - b.sortOrder),
    [attrDefs]);

  const input = { borderWidth: 1, borderColor: theme.border, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, color: theme.text } as const;

  const addPhotos = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      appAlert("Photos", "Photo library access is required.");
      return;
    }
    const room = MAX_PHOTOS - photos.length;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"], allowsMultipleSelection: true, quality: 0.9, selectionLimit: room,
    });
    if (result.canceled) return;
    for (const asset of result.assets.slice(0, room)) {
      const key = nextDraftKey();
      setPhotos((current) => [...current, { key, uri: asset.uri, mediaId: null, uploading: true }]);
      try {
        const mediaId = await uploadShopImage(apiClient, asset.uri,
          (asset.mimeType ?? "image/jpeg").toLowerCase(), "PRODUCT");
        setPhotos((current) => current.map((p) => (p.key === key ? { ...p, mediaId, uploading: false } : p)));
      } catch {
        setPhotos((current) => current.filter((p) => p.key !== key));
        appAlert("Upload failed", "One photo could not be uploaded.");
      }
    }
  };

  const updateVariant = (key: string, patch: Partial<VariantDraft>) => {
    setVariants((current) => current.map((v) => (v.key === key ? { ...v, ...patch } : v)));
  };

  /** Saves, then shows the status the backend returned (a live item edited materially comes back PENDING_REVIEW). */
  const persist = async (targetShopId: string, body: ProductInput) => {
    setSaving(true);
    try {
      if (isEdit) {
        const saved = await api.updateProduct(targetShopId, productId!, body);
        const wasPending = isPendingReview(product?.status);
        setProduct(saved);
        if (isPendingReview(saved.status) && !wasPending) {
          appAlert("Sent for review", REVIEW_NOTE, [{ text: "OK", onPress: () => router.back() }], {
            onDismiss: () => router.back(),
          });
          return;
        }
      } else {
        await api.createProduct(targetShopId, body);
      }
      router.back();
    } catch (cause) {
      appAlert("Could not save", shopActionErrorMessage(cause, "Try again."));
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!shopId) return;
    if (!market) {
      appAlert("Market unavailable", marketError
        ?? "Your shop's market could not be loaded, so prices can't be set. Try again.");
      return;
    }
    if (!categoryId) {
      appAlert("Check details", "Choose a category.");
      return;
    }
    const missing = productDefs.filter((d) => d.required && !productAttrs[d.attributeKey]?.trim());
    if (missing.length) {
      appAlert("Missing details", `Required: ${missing.map((d) => d.displayName).join(", ")}`);
      return;
    }
    if (!canSetPrices && (!isEdit || variants.some((v) => !v.id))) {
      appAlert("Ask a shop admin", isEdit
        ? "Adding a variant means setting its price. " + NO_PRICE_OR_DISCOUNT_ROLE_NOTE
        : "Every listing needs a price. " + NO_PRICE_OR_DISCOUNT_ROLE_NOTE);
      return;
    }
    const priced = { countryId: market.countryId, currencyCode: market.defaultCurrency,
      exponent: currencyExponent(market.defaultCurrency) };
    const built = variants.map((v) => variantInputFrom(v, variantDefs, priced));
    if (!name.trim() || built.length === 0
        || built.some((v) => !Number.isFinite(v.prices[0].amountMinor) || v.prices[0].amountMinor <= 0)) {
      appAlert("Check details", "Name and a valid price for every variant are required.");
      return;
    }
    const stepProblem = variantPriceStepProblem(variants, market.defaultCurrency);
    if (stepProblem) {
      appAlert("Check the price", stepProblem);
      return;
    }
    if (photos.some((p) => p.uploading)) {
      appAlert("Photos", "Wait for photos to finish uploading.");
      return;
    }
    const marketCountryIds = Array.from(new Set([...(product?.marketCountryIds ?? []), market.countryId]));
    const body: ProductInput = {
      name: name.trim(),
      description: description.trim() || null,
      brand: brand.trim() || null,
      condition,
      attributes: Object.fromEntries(productDefs
        .filter((d) => productAttrs[d.attributeKey]?.trim())
        .map((d) => [d.attributeKey, productAttrs[d.attributeKey].trim()])),
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      categoryId,
      mediaIds: photos.map((p) => p.mediaId).filter((id): id is string => !!id),
      marketCountryIds,
      variants: built,
    };
    // Material edits to a live listing hide it until a moderator approves it again: confirm first.
    if (isEdit && product && isLiveProduct(product.status) && isMaterialProductEdit(product, {
      name: body.name, description: body.description ?? null, brand: body.brand ?? null,
      condition: body.condition ?? null, categoryId, attributes: (body.attributes ?? {}) as Record<string, string>,
      tags: body.tags ?? [], mediaIds: body.mediaIds ?? [],
    })) {
      appAlert("Send back for review?", PRODUCT_EDIT_WARNING, [
        { text: "Cancel", style: "cancel" },
        { text: "Save changes", onPress: () => void persist(shopId, body) },
      ]);
      return;
    }
    await persist(shopId, body);
  };

  if (loading) return <LoadingScreen />;

  const categoryMissing = !!product && !categories.some((c) => c.id === product.categoryId);

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700", flex: 1 }}>
            {isEdit ? "Edit product" : "New product"}
          </ThemedText>
          {product ? <StatusPill status={product.status} /> : null}
        </View>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => { setLoading(true); void load(); }} />
        ) : (
          <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
            {product && isPendingReview(product.status) ? (
              <View style={{ backgroundColor: theme.warningSurface, borderRadius: 12, padding: 12, gap: 4 }}>
                <ThemedText type="smallBold" style={{ color: theme.warning }}>In review</ThemedText>
                <ThemedText type="small" style={{ color: theme.text }}>{REVIEW_NOTE}</ThemedText>
              </View>
            ) : null}
            {!canSetPrices ? (
              <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12 }}>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {NO_PRICE_OR_DISCOUNT_ROLE_NOTE}
                </ThemedText>
              </View>
            ) : null}
            {product && product.publishIssues.length > 0 ? (
              <View style={{ backgroundColor: theme.warningSurface, borderRadius: 12, padding: 12, gap: 6 }}>
                <ThemedText type="smallBold" style={{ color: theme.warning }}>Before this can be published</ThemedText>
                {product.publishIssues.map((issue) => (
                  <ThemedText key={issue} type="small" style={{ color: theme.text }}>
                    • {publishIssueLabel(issue)}
                  </ThemedText>
                ))}
              </View>
            ) : null}
            {marketError ? (
              <View style={{ backgroundColor: theme.errorSurface, borderRadius: 12, padding: 12, gap: 6 }}>
                <ThemedText type="small" style={{ color: theme.error }}>{marketError}</ThemedText>
                <Pressable onPress={() => { setLoading(true); void load(); }}>
                  <ThemedText type="smallBold" style={{ color: theme.brand }}>Retry</ThemedText>
                </Pressable>
              </View>
            ) : null}

            <PhotoStrip photos={photos} max={MAX_PHOTOS} onAdd={() => void addPhotos()}
              onRemove={(key) => setPhotos((c) => c.filter((x) => x.key !== key))} />

            <TextInput value={name} onChangeText={setName} placeholder="Title" placeholderTextColor={theme.textMuted} style={input} />
            <TextInput value={description} onChangeText={setDescription} placeholder="Description" multiline
              placeholderTextColor={theme.textMuted} style={[input, { minHeight: 90, textAlignVertical: "top" }]} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput value={brand} onChangeText={setBrand} placeholder="Brand (optional)"
                placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
              <TextInput value={tags} onChangeText={setTags} placeholder="Tags, comma-separated"
                placeholderTextColor={theme.textMuted} style={[input, { flex: 1 }]} />
            </View>

            <ThemedText type="small" style={{ color: theme.textSecondary }}>Category</ThemedText>
            {needsOptionSheet(
              categories.length + (categoryMissing && product ? 1 : 0),
            ) ? (
              <OptionSheetField
                title="Category"
                options={[
                  ...(categoryMissing && product
                    ? [{ id: product.categoryId, label: product.categoryName }]
                    : []),
                  ...categories.map((c) => ({ id: c.id, label: c.name })),
                ]}
                value={categoryId}
                onChange={setCategoryId}
                required
              />
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {categoryMissing && product ? (
                  <Chip label={product.categoryName} selected={categoryId === product.categoryId}
                    onPress={() => setCategoryId(product.categoryId)} />
                ) : null}
                {categories.map((c) => (
                  <Chip key={c.id} label={c.name} selected={categoryId === c.id}
                    onPress={() => setCategoryId(c.id)} />
                ))}
              </View>
            )}
            <ThemedText type="small" style={{ color: theme.textSecondary }}>Condition</ThemedText>
            {needsOptionSheet(CONDITIONS.length) ? (
              <OptionSheetField
                title="Condition"
                options={CONDITIONS.map((c) => ({
                  id: c,
                  label: c.replaceAll("_", " ").toLowerCase(),
                }))}
                value={condition}
                onChange={(c) => {
                  if (c != null) setCondition(c);
                }}
                clearable={false}
              />
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {CONDITIONS.map((c) => (
                  <Chip key={c} label={c.replaceAll("_", " ").toLowerCase()} selected={condition === c}
                    onPress={() => setCondition(c)} />
                ))}
              </View>
            )}

            {/* Product-level attributes defined by the chosen category (color, material…) */}
            {productDefs.map((d) => (
              <View key={d.id} style={{ gap: 6 }}>
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {d.displayName}{d.required ? " *" : ""}
                </ThemedText>
                {d.dataType === "ENUM" ? (
                  needsOptionSheet(d.options.length) ? (
                    <OptionSheetField
                      title={d.displayName}
                      options={d.options.map((o) => ({
                        id: o.optionKey,
                        label: o.displayValue,
                      }))}
                      value={productAttrs[d.attributeKey] || null}
                      onChange={(optionKey) =>
                        setProductAttrs((c) => ({
                          ...c,
                          [d.attributeKey]: optionKey ?? "",
                        }))
                      }
                    />
                  ) : (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {d.options.map((o) => (
                        <Chip key={o.id} label={o.displayValue}
                          selected={productAttrs[d.attributeKey] === o.optionKey}
                          onPress={() => setProductAttrs((c) => ({
                            ...c,
                            [d.attributeKey]: c[d.attributeKey] === o.optionKey ? "" : o.optionKey,
                          }))} />
                      ))}
                    </View>
                  )
                ) : d.dataType === "BOOLEAN" ? (
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(["true", "false"] as const).map((b) => (
                      <Chip key={b} label={b === "true" ? "Yes" : "No"}
                        selected={productAttrs[d.attributeKey] === b}
                        onPress={() => setProductAttrs((c) => ({ ...c, [d.attributeKey]: b }))} />
                    ))}
                  </View>
                ) : (
                  <TextInput
                    value={productAttrs[d.attributeKey] ?? ""}
                    onChangeText={(t) => setProductAttrs((c) => ({ ...c, [d.attributeKey]: t }))}
                    placeholder={d.dataType === "DATE" ? "YYYY-MM-DD" : d.displayName}
                    keyboardType={d.dataType === "NUMBER" ? "decimal-pad" : "default"}
                    autoCapitalize="none"
                    placeholderTextColor={theme.textMuted} style={input} />
                )}
              </View>
            ))}

            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Variants{market ? ` · prices for ${countryInSentence(market.countryName, market.iso2)}` : ""}
              </ThemedText>
              {canSetPrices ? (
                <Pressable onPress={() => setVariants((c) => [...c, newVariant()])}>
                  <ThemedText type="link" style={{ color: theme.brand }}>+ Add variant</ThemedText>
                </Pressable>
              ) : null}
            </View>
            {variants.map((v, i) => (
              <VariantCard key={v.key} variant={v} index={i} variantDefs={variantDefs}
                currencyCode={market?.defaultCurrency ?? null} canRemove={variants.length > 1}
                priceLocked={!canSetPrices}
                onChange={(patch) => updateVariant(v.key, patch)}
                onRemove={() => setVariants((c) => c.filter((x) => x.key !== v.key))} />
            ))}

            <PrimaryButton label={isEdit ? "Save changes" : "Save product"} onPress={() => void save()} loading={saving} />
          </KeyboardAwareScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
