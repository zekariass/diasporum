import React, { useEffect, useMemo, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { FormInput } from "@/shared/components/form-input";
import { DatePickerField } from "@/shared/components/date-picker-field";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import {
  uploadServiceRequestImage,
  type ServiceImageSelection,
} from "../services/service-media";
import type {
  ServiceCategory,
  ServiceRequestInput,
} from "../types/service-marketplace-types";
import {
  BottomActionBar,
  Card,
  Chip,
  InlineAlert,
  Notice,
  ScreenHeader,
  SectionLabel,
  SelectField,
  ServiceButton,
  ServiceRequestImage,
  serviceStyles,
} from "../components/service-ui";
import {
  endOfLocalDayIso,
  formatBudget,
  formatServiceDate,
  toLocalDateOnly,
} from "../utils/service-format";
import { categoryVisual } from "../utils/category-visuals";
import {
  childrenOf,
  isLeafCategory,
  leafDescendants,
  rootCategory,
} from "../utils/category-tree";
import {
  WizardFieldLabel,
  WizardGrid,
  WizardGridItem,
  WizardImageCard,
  WizardOptionRow,
  WizardQuestion,
  WizardScaffold,
  WizardStepTransition,
  WizardSummaryRow,
} from "../components/service-wizard";

export const MAX_REQUEST_IMAGES = 5;

/** Coordinates need a minus sign — iOS decimal-pad has none. */
export const COORDINATE_KEYBOARD = Platform.select({
  ios: "numbers-and-punctuation",
  default: "numeric",
} as const);

/** Input helpers only — any three-letter code can still be typed. */
const QUICK_CURRENCIES = ["USD", "EUR", "GBP"] as const;

const DRAFT_NOTE =
  "Saving creates a draft — publishing uses one job post from your plan.";
const PUBLISHED_EDIT_NOTE = "Saving these edits doesn't use another job post.";

export interface RequestFormState {
  parentCategoryId: string;
  categoryId: string;
  addressId: string;
  latitude: string;
  longitude: string;
  title: string;
  description: string;
  budgetMin: string;
  budgetMax: string;
  currencyCode: string;
  preferredDate: string;
  expiresAt: string;
  mediaIds: string[];
}

export function validateRequestForm(form: RequestFormState): string | null {
  if (!form.parentCategoryId) return "Select a service category.";
  if (!form.categoryId) return "Select a service under the category.";
  if (!form.title.trim() || !form.description.trim())
    return "Add a title and clear description.";
  const locationError = validateRequestLocation(form);
  if (locationError) return locationError;
  const budgetError = validateRequestBudget(form);
  if (budgetError) return budgetError;
  if (form.mediaIds.length > MAX_REQUEST_IMAGES)
    return "A request can contain at most five images.";
  return null;
}

function validateRequestLocation(form: RequestFormState): string | null {
  if (!form.latitude.trim() || !form.longitude.trim())
    return "Provide a valid approximate request location.";
  const latitude = Number(form.latitude);
  const longitude = Number(form.longitude);
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return "Provide a valid approximate request location.";
  }
  return null;
}

function isBudgetNumber(value: string): boolean {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0;
}

function validateRequestBudget(form: RequestFormState): string | null {
  const hasBudget = Boolean(form.budgetMin.trim() || form.budgetMax.trim());
  if (
    (form.budgetMin.trim() && !isBudgetNumber(form.budgetMin)) ||
    (form.budgetMax.trim() && !isBudgetNumber(form.budgetMax))
  )
    return "Enter budgets as positive numbers.";
  if (hasBudget && !/^[A-Za-z]{3}$/.test(form.currencyCode))
    return "Add a three-letter budget currency.";
  if (!hasBudget && form.currencyCode.trim())
    return "Remove the currency or add a budget.";
  if (
    form.budgetMin &&
    form.budgetMax &&
    Number(form.budgetMin) > Number(form.budgetMax)
  ) {
    return "Minimum budget cannot exceed maximum budget.";
  }
  if (form.preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.preferredDate))
    return "Use preferred date format YYYY-MM-DD.";
  if (form.expiresAt && Number.isNaN(Date.parse(form.expiresAt)))
    return "Use a valid ISO expiry date/time.";
  return null;
}

type RequestField =
  | "parentCategoryId"
  | "categoryId"
  | "title"
  | "description"
  | "location"
  | "budgetMin"
  | "budgetMax"
  | "currencyCode"
  | "preferredDate"
  | "expiresAt"
  | "mediaIds";

/** Per-field messages for inline validation (display only). */
export function requestFieldErrors(
  form: RequestFormState,
): Partial<Record<RequestField, string>> {
  const errors: Partial<Record<RequestField, string>> = {};
  if (!form.parentCategoryId) errors.parentCategoryId = "Choose a category.";
  if (!form.categoryId) errors.categoryId = "Choose the service you need.";
  if (!form.title.trim()) errors.title = "Add a short title for your job.";
  if (!form.description.trim())
    errors.description = "Describe the job so pros can respond.";
  const location = validateRequestLocation(form);
  if (location) errors.location = "Set an approximate location for the job.";
  const hasBudget = Boolean(form.budgetMin.trim() || form.budgetMax.trim());
  if (form.budgetMin.trim() && !isBudgetNumber(form.budgetMin))
    errors.budgetMin = "Enter a positive number.";
  if (form.budgetMax.trim() && !isBudgetNumber(form.budgetMax))
    errors.budgetMax = "Enter a positive number.";
  if (
    !errors.budgetMin &&
    !errors.budgetMax &&
    form.budgetMin.trim() &&
    form.budgetMax.trim() &&
    Number(form.budgetMin) > Number(form.budgetMax)
  )
    errors.budgetMax = "Maximum must be at least the minimum.";
  if (hasBudget && !/^[A-Za-z]{3}$/.test(form.currencyCode))
    errors.currencyCode = "Add a three-letter currency, e.g. USD.";
  if (!hasBudget && form.currencyCode.trim())
    errors.currencyCode = "Remove the currency or add a budget.";
  if (form.preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(form.preferredDate))
    errors.preferredDate = "Pick a valid date.";
  if (form.expiresAt && Number.isNaN(Date.parse(form.expiresAt)))
    errors.expiresAt = "Pick a valid date.";
  if (form.mediaIds.length > MAX_REQUEST_IMAGES)
    errors.mediaIds = "A request can contain at most five images.";
  return errors;
}

export function toRequestInput(
  form: RequestFormState,
  countryId: string,
): ServiceRequestInput {
  const hasBudget = Boolean(form.budgetMin.trim() || form.budgetMax.trim());
  return {
    serviceCategoryId: form.categoryId,
    countryId,
    ...(form.addressId.trim() ? { addressId: form.addressId.trim() } : {}),
    latitude: Number(form.latitude),
    longitude: Number(form.longitude),
    title: form.title.trim(),
    description: form.description.trim(),
    ...(form.budgetMin.trim() ? { budgetMin: Number(form.budgetMin) } : {}),
    ...(form.budgetMax.trim() ? { budgetMax: Number(form.budgetMax) } : {}),
    ...(hasBudget ? { currencyCode: form.currencyCode.toUpperCase() } : {}),
    ...(form.preferredDate ? { preferredDate: form.preferredDate } : {}),
    ...(form.expiresAt
      ? { expiresAt: new Date(form.expiresAt).toISOString() }
      : {}),
    mediaIds: form.mediaIds,
  };
}

const WIZARD_STEPS = [
  "Category",
  "Service",
  "Details",
  "Location",
  "Budget & timing",
  "Photos",
  "Review",
] as const;

/** Fields validated when leaving each wizard step. */
const STEP_FIELDS: Record<number, RequestField[]> = {
  2: ["title", "description"],
  3: ["location"],
  4: ["budgetMin", "budgetMax", "currencyCode", "preferredDate", "expiresAt"],
  5: ["mediaIds"],
};

function todayStart(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export default function RequestEditorScreen() {
  const { id, categoryId, serviceId, latitude, longitude } =
    useLocalSearchParams<{
      id?: string;
      categoryId?: string;
      serviceId?: string;
      latitude?: string;
      longitude?: string;
    }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const api = useMemo(
    () => createServiceMarketplaceApi(apiClient),
    [apiClient],
  );
  const [form, setForm] = useState<RequestFormState>({
    parentCategoryId: categoryId ?? "",
    categoryId: serviceId ?? "",
    addressId: "",
    latitude: latitude ?? "",
    longitude: longitude ?? "",
    title: "",
    description: "",
    budgetMin: "",
    budgetMax: "",
    currencyCode: "",
    preferredDate: "",
    expiresAt: "",
    mediaIds: [],
  });
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [pendingImages, setPendingImages] = useState<ServiceImageSelection[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishedEdit, setPublishedEdit] = useState(false);
  const [requestCountryId, setRequestCountryId] = useState("");
  const [manualLocation, setManualLocation] = useState(false);
  // Inline field errors appear only after the user tries to move on / save.
  const [attempted, setAttempted] = useState<Record<number, boolean>>({});
  const [saveAttempted, setSaveAttempted] = useState(false);
  // Deep links can preselect the service — skip past those wizard steps.
  const [step, setStep] = useState(() =>
    !id && serviceId ? 2 : !id && categoryId ? 1 : 0,
  );
  const [direction, setDirection] = useState<1 | -1>(1);
  // Wizard step 1 browses the hierarchy — tracks which node is expanded.
  const [browseParentId, setBrowseParentId] = useState("");
  const countryId = session?.profile?.currentCountryId ?? "";

  useEffect(() => {
    let active = true;
    Promise.all([
      api.categories(),
      id ? api.request(id) : Promise.resolve(null),
    ])
      .then(([loaded, request]) => {
        if (!active) return;
        setCategories(loaded);
        if (request) {
          const selected = loaded.find(
            (item) => item.id === request.serviceCategoryId,
          );
          setForm({
            parentCategoryId: selected
              ? rootCategory(selected, loaded).id
              : request.serviceCategoryId,
            categoryId: request.serviceCategoryId,
            addressId: request.addressId ?? "",
            latitude: String(request.latitude),
            longitude: String(request.longitude),
            title: request.title,
            description: request.description,
            budgetMin: String(request.budgetMin ?? ""),
            budgetMax: String(request.budgetMax ?? ""),
            currencyCode: request.currencyCode ?? "",
            preferredDate: request.preferredDate ?? "",
            expiresAt: request.expiresAt ?? "",
            mediaIds: request.mediaIds,
          });
          setRequestCountryId(request.countryId);
          setPublishedEdit(
            request.status === "OPEN" || request.status === "PAUSED",
          );
        }
        setError(null);
      })
      .catch((cause) => {
        if (active)
          setError(
            ApiError.isApiError(cause)
              ? cause.userMessage
              : "Could not load service categories or request.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, id, reloadKey]);

  function patch(value: Partial<RequestFormState>) {
    setForm((current) => ({ ...current, ...value }));
  }

  const fieldErrors = useMemo(() => requestFieldErrors(form), [form]);
  /** Error for a field, only once the user has tried to continue / save. */
  function fieldError(field: RequestField): string | undefined {
    const visible = id
      ? saveAttempted
      : Object.entries(STEP_FIELDS).some(
          ([stepIndex, fields]) =>
            attempted[Number(stepIndex)] && fields.includes(field),
        ) || attempted[WIZARD_STEPS.length - 1];
    return visible ? fieldErrors[field] : undefined;
  }

  const parentCategories = categories.filter(
    (category) => category.parentId == null,
  );
  const selectedParent =
    categories.find((item) => item.id === form.parentCategoryId) ?? null;
  const serviceOptions = selectedParent
    ? leafDescendants(selectedParent, categories).length
      ? leafDescendants(selectedParent, categories)
      : [selectedParent]
    : [];
  // Cascade state for the wizard: which hierarchy node is being browsed.
  const browseParent =
    categories.find((item) => item.id === browseParentId) ?? selectedParent;
  const browseItems = browseParent
    ? childrenOf(browseParent.id, categories)
    : [];
  const browseOptions = browseItems.length
    ? browseItems
    : browseParent
      ? [browseParent]
      : [];
  const browsedDeep =
    browseParent != null && browseParent.id !== form.parentCategoryId;
  const browseCrumb = browsedDeep
    ? categories.find((item) => item.id === browseParent?.parentId)
    : null;
  const selectedService =
    categories.find((item) => item.id === form.categoryId) ?? null;
  const imageCount = form.mediaIds.length + pendingImages.length;
  const locationSet = validateRequestLocation(form) == null;
  const budgetText = formatBudget(
    form.budgetMin.trim() ? Number(form.budgetMin) : null,
    form.budgetMax.trim() ? Number(form.budgetMax) : null,
    form.currencyCode,
  );

  async function pickCurrentLocation() {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setManualLocation(true);
        setError(
          "Location permission was denied. Enter approximate coordinates instead.",
        );
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      patch({
        latitude: String(position.coords.latitude),
        longitude: String(position.coords.longitude),
      });
      setError(null);
    } catch {
      setManualLocation(true);
      setError("Location is unavailable. Enter approximate coordinates.");
    } finally {
      setLocating(false);
    }
  }

  async function pickImage() {
    if (form.mediaIds.length + pendingImages.length >= MAX_REQUEST_IMAGES) {
      setError("A request can contain at most five images.");
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError("Photo library permission is needed to attach an image.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.85,
    });
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return;
    setPendingImages((current) => [
      ...current,
      {
        uri: asset.uri,
        mimeType: asset.mimeType ?? "image/jpeg",
        size: asset.fileSize ?? 0,
      },
    ]);
    setError(null);
  }

  async function save() {
    if (saving) return;
    setSaveAttempted(true);
    const validation = validateRequestForm(form);
    const effectiveCountryId = requestCountryId || countryId;
    if (validation || !effectiveCountryId) {
      setError(
        validation ??
          "Your profile needs a current country before creating a request.",
      );
      return;
    }
    setSaving(true);
    setError(null);
    const uploaded: string[] = [];
    try {
      for (const selection of pendingImages)
        uploaded.push(await uploadServiceRequestImage(apiClient, selection));
      const input = toRequestInput(
        { ...form, mediaIds: [...form.mediaIds, ...uploaded] },
        effectiveCountryId,
      );
      const request = id
        ? await api.updateRequest(id, input)
        : await api.createRequest(input);
      router.replace(`/(app)/services/requests/${request.id}` as never);
    } catch (cause) {
      await Promise.all(
        uploaded.map((mediaId) =>
          apiClient
            .delete(`/api/v1/media/${mediaId}`, { authenticated: true })
            .catch(() => undefined),
        ),
      );
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not save the request. Uploads were rolled back.",
      );
    } finally {
      setSaving(false);
    }
  }

  // ------------------------------------------------------------ create wizard

  const canContinue = useMemo(() => {
    if (id) return false;
    switch (step) {
      case 0:
        return Boolean(form.parentCategoryId);
      case 1:
        return Boolean(form.categoryId);
      default:
        // Form steps validate on press so the user sees what is missing.
        return true;
    }
  }, [form.categoryId, form.parentCategoryId, id, step]);

  function goBack() {
    if (step === 0) {
      if (router.canGoBack()) router.back();
      else router.replace("/(app)/services" as never);
      return;
    }
    setDirection(-1);
    setStep((current) => Math.max(0, current - 1));
    setError(null);
  }

  function goNext() {
    const fields = STEP_FIELDS[step] ?? [];
    if (fields.some((field) => fieldErrors[field])) {
      setAttempted((current) => ({ ...current, [step]: true }));
      if (step === 3) setManualLocation(true);
      return;
    }
    if (step === WIZARD_STEPS.length - 1) {
      setAttempted((current) => ({ ...current, [step]: true }));
      void save();
      return;
    }
    setDirection(1);
    setStep((current) => current + 1);
    setError(null);
  }

  // ------------------------------------------------------------ shared blocks

  function locationBlock(editMode: boolean) {
    const locationError = fieldError("location");
    return (
      <>
        {publishedEdit ? null : (
          <ServiceButton
            label={
              locationSet && !editMode
                ? "Update to my current location"
                : "Use approximate current location"
            }
            accessibilityLabel="Use approximate current location"
            icon="navigate-outline"
            variant={locationSet ? "outline" : "primary"}
            loading={locating}
            onPress={() => void pickCurrentLocation()}
          />
        )}
        {locationSet ? (
          <Notice
            tone="success"
            icon="location"
            title="Approximate location set"
            body="Providers only see the general area until you share contact details."
          />
        ) : locationError ? (
          <InlineAlert message={locationError} />
        ) : null}
        {editMode || manualLocation ? (
          <>
            <View style={styles.pair}>
              <View style={styles.flex}>
                <FormInput
                  label={editMode ? "Request latitude" : "Latitude"}
                  placeholder="e.g. 52.52"
                  keyboardType={COORDINATE_KEYBOARD}
                  editable={!publishedEdit}
                  value={form.latitude}
                  onChangeText={(value) => patch({ latitude: value.trim() })}
                />
              </View>
              <View style={styles.flex}>
                <FormInput
                  label={editMode ? "Request longitude" : "Longitude"}
                  placeholder="e.g. 13.40"
                  keyboardType={COORDINATE_KEYBOARD}
                  editable={!publishedEdit}
                  value={form.longitude}
                  onChangeText={(value) => patch({ longitude: value.trim() })}
                />
              </View>
            </View>
            <FormInput
              label="Private address ID"
              placeholder="Optional"
              autoCapitalize="none"
              editable={!publishedEdit}
              value={form.addressId}
              onChangeText={(value) => patch({ addressId: value })}
              hint="Only used for the city filter and when you unlock contact details; never shown publicly."
            />
          </>
        ) : (
          <ServiceButton
            label="Enter coordinates manually"
            variant="ghost"
            size="sm"
            icon="create-outline"
            onPress={() => setManualLocation(true)}
          />
        )}
      </>
    );
  }

  function budgetBlock() {
    return (
      <>
        <View style={styles.pair}>
          <View style={styles.flex}>
            <FormInput
              label="Minimum budget"
              placeholder="Optional"
              keyboardType="decimal-pad"
              value={form.budgetMin}
              onChangeText={(value) => patch({ budgetMin: value })}
              error={fieldError("budgetMin")}
            />
          </View>
          <View style={styles.flex}>
            <FormInput
              label="Maximum budget"
              placeholder="Optional"
              keyboardType="decimal-pad"
              value={form.budgetMax}
              onChangeText={(value) => patch({ budgetMax: value })}
              error={fieldError("budgetMax")}
            />
          </View>
        </View>
        <FormInput
          label="Budget currency"
          placeholder="e.g. USD"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={3}
          value={form.currencyCode}
          onChangeText={(value) => patch({ currencyCode: value.toUpperCase() })}
          error={fieldError("currencyCode")}
          hint={
            form.budgetMin.trim() || form.budgetMax.trim()
              ? "Required when you add a budget."
              : "Only needed when you add a budget."
          }
        />
        <View style={serviceStyles.wrap}>
          {QUICK_CURRENCIES.map((code) => (
            <Chip
              key={code}
              label={code}
              accessibilityLabel={`Use ${code}`}
              selected={form.currencyCode.toUpperCase() === code}
              onPress={() =>
                patch({
                  currencyCode:
                    form.currencyCode.toUpperCase() === code ? "" : code,
                })
              }
            />
          ))}
        </View>
        {budgetText ? (
          <ThemedText type="small" themeColor="textSecondary">
            Shown to pros as {budgetText}
          </ThemedText>
        ) : null}
        <DatePickerField
          label="Preferred date"
          value={form.preferredDate}
          onChange={(value) => patch({ preferredDate: value })}
          minimumDate={todayStart()}
          placeholder="Flexible — pick a date (optional)"
          error={fieldError("preferredDate")}
        />
        <DatePickerField
          label="Stop accepting responses after"
          value={toLocalDateOnly(form.expiresAt)}
          onChange={(value) =>
            patch({ expiresAt: value ? endOfLocalDayIso(value) : "" })
          }
          minimumDate={todayStart()}
          placeholder="No end date (optional)"
          hint="Your request closes to new responses at the end of this day."
          error={fieldError("expiresAt")}
        />
      </>
    );
  }

  function photosBlock() {
    return (
      <>
        <View style={styles.images}>
          {id
            ? form.mediaIds.map((mediaId, index) => (
                <View key={mediaId} style={styles.previewWrap}>
                  <ServiceRequestImage
                    client={apiClient}
                    requestId={id}
                    mediaId={mediaId}
                    style={styles.preview}
                  />
                  <RemoveBadge
                    label={`Remove attached image ${index + 1}`}
                    onPress={() =>
                      patch({
                        mediaIds: form.mediaIds.filter(
                          (item) => item !== mediaId,
                        ),
                      })
                    }
                  />
                </View>
              ))
            : null}
          {pendingImages.map((image, index) => (
            <View key={image.uri} style={styles.previewWrap}>
              <Image
                source={{ uri: image.uri }}
                style={styles.preview}
                accessibilityLabel={`Pending image ${index + 1}`}
              />
              <RemoveBadge
                label={`Remove pending image ${index + 1}`}
                onPress={() =>
                  setPendingImages((current) =>
                    current.filter((_, i) => i !== index),
                  )
                }
              />
            </View>
          ))}
          {imageCount < MAX_REQUEST_IMAGES ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add request image"
              onPress={() => void pickImage()}
              style={({ pressed }) => [
                styles.addTile,
                {
                  borderColor: theme.primary,
                  backgroundColor: theme.primarySurface,
                },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="camera-outline" size={24} color={theme.primary} />
              <ThemedText type="smallBold" style={{ color: theme.primary }}>
                Add photo
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {imageCount} of {MAX_REQUEST_IMAGES} photos · photos upload when you
          save.
        </ThemedText>
        <InlineAlert message={fieldError("mediaIds")} />
      </>
    );
  }

  function wizardStep() {
    switch (step) {
      case 0:
        return (
          <>
            <WizardQuestion
              icon="grid-outline"
              title="What kind of service do you need?"
              description="Choose the category that best fits your job."
            />
            <WizardGrid>
              {parentCategories.map((category, index) => {
                const visual = categoryVisual(category, categories);
                return (
                  <WizardGridItem
                    key={category.id}
                    wide={index === parentCategories.length - 1 && index % 2 === 0}
                  >
                    <WizardImageCard
                      label={category.displayName}
                      hint={category.description ?? undefined}
                      image={visual.image}
                      icon={visual.icon}
                      tint={visual.tint}
                      selected={form.parentCategoryId === category.id}
                      onPress={() => {
                        patch({
                          parentCategoryId: category.id,
                          categoryId: "",
                        });
                        setBrowseParentId(category.id);
                      }}
                    />
                  </WizardGridItem>
                );
              })}
            </WizardGrid>
            {!parentCategories.length ? (
              <Notice
                icon="construct-outline"
                title="No service categories yet"
                body="Categories appear here once they are published."
                actionLabel="Try again"
                onAction={() => {
                  setLoading(true);
                  setReloadKey((key) => key + 1);
                }}
              />
            ) : null}
          </>
        );
      case 1:
        return (
          <>
            <WizardQuestion
              icon="list-outline"
              title={`What ${browseParent?.displayName ?? "service"} do you need?`}
              description={
                browsedDeep
                  ? "Narrow it down or pick the service that matches your job."
                  : "Pick the service that best matches your job."
              }
            />
            {browsedDeep && browseParent ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Back to ${browseCrumb?.displayName ?? "categories"}`}
                onPress={() => setBrowseParentId(browseParent.parentId ?? "")}
                style={styles.browseBack}
              >
                <Ionicons name="chevron-back" size={16} color={theme.primary} />
                <ThemedText type="smallBold" style={{ color: theme.primary }}>
                  {browseCrumb?.displayName ?? "All categories"}
                </ThemedText>
              </Pressable>
            ) : null}
            <View style={styles.optionRows}>
              {browseOptions.map((service) => {
                const visual = categoryVisual(service, categories);
                const nested = !isLeafCategory(service, categories);
                return (
                  <WizardOptionRow
                    key={service.id}
                    label={service.displayName}
                    hint={service.description ?? undefined}
                    icon={visual.icon}
                    selected={!nested && form.categoryId === service.id}
                    drill={nested}
                    onPress={() =>
                      nested
                        ? setBrowseParentId(service.id)
                        : patch({ categoryId: service.id })
                    }
                  />
                );
              })}
            </View>
            {!browseOptions.length ? (
              <ThemedText type="small" themeColor="textSecondary">
                No services under this category.
              </ThemedText>
            ) : null}
          </>
        );
      case 2:
        return (
          <>
            <WizardQuestion
              icon="create-outline"
              title="Describe the job"
              description="Pros respond faster to requests with a clear title and scope."
            />
            <FormInput
              label="Request title"
              placeholder={
                selectedService
                  ? `e.g. ${selectedService.displayName} for a 2-bed flat`
                  : "What do you need done?"
              }
              value={form.title}
              onChangeText={(value) => patch({ title: value })}
              maxLength={160}
              required
              error={fieldError("title")}
            />
            <FormInput
              label="Request description"
              placeholder="Scope, timing, access, materials and anything pros should know"
              value={form.description}
              onChangeText={(value) => patch({ description: value })}
              multiline
              numberOfLines={5}
              maxLength={6000}
              required
              error={fieldError("description")}
              hint={`${form.description.length} / 6000`}
            />
          </>
        );
      case 3:
        return (
          <>
            <WizardQuestion
              icon="location-outline"
              title="Where is the job?"
              description="Only an approximate area is shared with providers until you share contact details."
            />
            {locationBlock(false)}
          </>
        );
      case 4:
        return (
          <>
            <WizardQuestion
              icon="wallet-outline"
              title="Budget & timing"
              description="Optional — a rough range helps pros price your job. Everything here can stay empty."
            />
            {budgetBlock()}
          </>
        );
      case 5:
        return (
          <>
            <WizardQuestion
              icon="images-outline"
              title="Add photos"
              description={`Optional — up to ${MAX_REQUEST_IMAGES} photos help pros understand the job.`}
            />
            <WizardFieldLabel
              label="Photos"
              detail={`${imageCount} of ${MAX_REQUEST_IMAGES}`}
            />
            {photosBlock()}
          </>
        );
      case 6:
        return (
          <>
            <WizardQuestion
              icon="checkmark-circle-outline"
              title="Review your request"
              description="Check the details — you can edit the request after saving."
            />
            <Card>
              <WizardSummaryRow
                icon="grid-outline"
                label="Category"
                value={selectedParent?.displayName ?? "—"}
              />
              <WizardSummaryRow
                icon="list-outline"
                label="Service"
                value={selectedService?.displayName ?? "—"}
              />
              <WizardSummaryRow
                icon="create-outline"
                label="Title"
                value={form.title.trim() || "—"}
              />
              <WizardSummaryRow
                icon="location-outline"
                label="Location"
                value={
                  locationSet ? "Approximate location set" : "Not set yet"
                }
              />
              <WizardSummaryRow
                icon="wallet-outline"
                label="Budget"
                value={budgetText ?? "Open to quotes"}
              />
              <WizardSummaryRow
                icon="calendar-outline"
                label="Preferred date"
                value={
                  form.preferredDate
                    ? formatServiceDate(form.preferredDate)
                    : "Flexible"
                }
              />
              <WizardSummaryRow
                icon="images-outline"
                label="Photos"
                value={imageCount ? `${imageCount}` : "None"}
              />
            </Card>
            {Object.keys(fieldErrors).length ? (
              <InlineAlert
                tone="warning"
                message="Some details are missing — go back to complete the highlighted steps."
              />
            ) : null}
          </>
        );
      default:
        return null;
    }
  }

  // ---------------------------------------------------------------- render

  if (!id) {
    return (
      <ThemedView style={serviceStyles.root}>
        <SafeAreaView
          style={serviceStyles.root}
          edges={["top", "left", "right"]}
        >
          {loading ? (
            <LoadingScreen message="Loading services…" />
          ) : (
            <WizardScaffold
              step={step}
              total={WIZARD_STEPS.length}
              title="Request a service"
              stepLabel={WIZARD_STEPS[step]}
              onBack={goBack}
              canContinue={canContinue}
              continueLabel={
                step === WIZARD_STEPS.length - 1 ? "Create request" : "Continue"
              }
              footerNote={
                step === WIZARD_STEPS.length - 1 ? DRAFT_NOTE : undefined
              }
              submitting={saving}
              onContinue={goNext}
            >
              <WizardStepTransition step={step} direction={direction}>
                {wizardStep()}
              </WizardStepTransition>
              <InlineAlert message={error} />
            </WizardScaffold>
          )}
        </SafeAreaView>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader back title="Edit request" />
        {loading ? (
          <LoadingScreen />
        ) : (
          <KeyboardAvoidingView
            style={serviceStyles.keyboard}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <ScrollView
              contentContainerStyle={serviceStyles.content}
              keyboardShouldPersistTaps="handled"
            >
              {publishedEdit ? (
                <Notice
                  tone="info"
                  icon="lock-closed-outline"
                  title="Some details are locked"
                  body="Category, country, approximate location and private address can't change after publishing."
                />
              ) : null}

              <SectionLabel label="Service needed" />
              <Card>
                <SelectField
                  label="Service category"
                  required
                  placeholder="Choose a category"
                  value={
                    selectedParent
                      ? {
                          id: selectedParent.id,
                          label: selectedParent.displayName,
                          description: selectedParent.description,
                        }
                      : null
                  }
                  options={parentCategories.map((category) => ({
                    id: category.id,
                    label: category.displayName,
                    description: category.description,
                  }))}
                  onSelect={(option) =>
                    patch({ parentCategoryId: option.id, categoryId: "" })
                  }
                  disabled={publishedEdit}
                  emptyText="No service categories available yet"
                  error={saveAttempted ? fieldErrors.parentCategoryId : null}
                />
                <SelectField
                  label="Service"
                  required
                  placeholder={
                    form.parentCategoryId
                      ? "Choose a service"
                      : "Select a category first"
                  }
                  value={
                    selectedService
                      ? {
                          id: selectedService.id,
                          label: selectedService.displayName,
                          description: selectedService.description,
                        }
                      : null
                  }
                  options={serviceOptions.map((service) => ({
                    id: service.id,
                    label: service.displayName,
                    description: service.description,
                  }))}
                  onSelect={(option) => patch({ categoryId: option.id })}
                  disabled={publishedEdit || !form.parentCategoryId}
                  emptyText="No services under this category"
                  error={saveAttempted ? fieldErrors.categoryId : null}
                />
                <FormInput
                  label="Request title"
                  placeholder="What do you need done?"
                  value={form.title}
                  onChangeText={(value) => patch({ title: value })}
                  maxLength={160}
                  error={fieldError("title")}
                />
                <FormInput
                  label="Request description"
                  placeholder="Scope, timing, access, materials and anything pros should know"
                  value={form.description}
                  onChangeText={(value) => patch({ description: value })}
                  multiline
                  numberOfLines={4}
                  maxLength={6000}
                  error={fieldError("description")}
                />
              </Card>

              <SectionLabel label="Location" />
              <Card>{locationBlock(true)}</Card>

              <SectionLabel label="Budget & timing" />
              <Card>{budgetBlock()}</Card>

              <SectionLabel label={`Photos · ${imageCount} of ${MAX_REQUEST_IMAGES}`} />
              <Card>{photosBlock()}</Card>

              <InlineAlert message={error} />
            </ScrollView>
            <BottomActionBar>
              <ThemedText
                type="small"
                themeColor="textSecondary"
                style={styles.center}
              >
                {publishedEdit ? PUBLISHED_EDIT_NOTE : DRAFT_NOTE}
              </ThemedText>
              <ServiceButton
                label="Save changes"
                icon="checkmark"
                loading={saving}
                disabled={saving}
                onPress={() => void save()}
              />
            </BottomActionBar>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function RemoveBadge({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={styles.previewRemove}
    >
      <Ionicons name="close" size={14} color={BrandColors.white} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: "center" },
  pressed: { opacity: 0.75 },
  images: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
  },
  optionRows: { gap: Spacing.two },
  browseBack: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    paddingVertical: 4,
  },
  pair: { flexDirection: "row", gap: Spacing.two },
  previewWrap: { position: "relative" },
  preview: { width: 96, height: 96, borderRadius: BorderRadius.md },
  previewRemove: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    // Scrim over a photo — constant in both schemes.
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  addTile: {
    width: 96,
    height: 96,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
});
