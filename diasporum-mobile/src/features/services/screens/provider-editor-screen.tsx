import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { FormInput } from "@/shared/components/form-input";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type {
  ProviderInput,
  ServiceCategory,
} from "../types/service-marketplace-types";
import {
  BottomActionBar,
  Card,
  Chip,
  InlineAlert,
  LeadMarketplaceNotice,
  Notice,
  ScreenHeader,
  SearchBar,
  SectionLabel,
  ServiceButton,
  serviceStyles,
} from "../components/service-ui";
import {
  WizardChip,
  WizardFieldLabel,
  WizardQuestion,
  WizardScaffold,
  WizardStepTransition,
  WizardSummaryRow,
} from "../components/service-wizard";
import { leafDescendants } from "../utils/category-tree";

export interface ProviderFormState {
  businessAccountId: string;
  displayName: string;
  description: string;
  latitude: string;
  longitude: string;
  radiusKm: string;
  categoryIds: string[];
}

export function validateProviderForm(form: ProviderFormState): string | null {
  if (!form.displayName.trim()) return "Add a provider display name.";
  if (!form.categoryIds.length) return "Select at least one service category.";
  const coverageError = validateProviderCoverage(form);
  if (coverageError) return coverageError;
  return null;
}

function validProviderLocation(form: ProviderFormState): boolean {
  if (!form.latitude.trim() || !form.longitude.trim()) return false;
  const latitude = Number(form.latitude);
  const longitude = Number(form.longitude);
  return (
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function validRadius(form: ProviderFormState): boolean {
  const radius = Number(form.radiusKm);
  return Boolean(form.radiusKm.trim()) && Number.isFinite(radius) && radius >= 1 && radius <= 300;
}

function validateProviderCoverage(form: ProviderFormState): string | null {
  if (!validProviderLocation(form))
    return "Use your current location or enter valid base coordinates.";
  if (!validRadius(form)) return "Radius must be between 1 and 300 km.";
  return null;
}

export function toProviderInput(form: ProviderFormState): ProviderInput {
  return {
    ...(form.businessAccountId.trim()
      ? { businessAccountId: form.businessAccountId.trim() }
      : {}),
    displayName: form.displayName.trim(),
    ...(form.description.trim()
      ? { description: form.description.trim() }
      : {}),
    baseLatitude: Number(form.latitude),
    baseLongitude: Number(form.longitude),
    radiusKm: Number(form.radiusKm),
    categoryIds: form.categoryIds,
  };
}

type ProviderField = "displayName" | "categoryIds" | "location" | "radiusKm";

/** Per-field messages for inline validation (display only). */
export function providerFieldErrors(
  form: ProviderFormState,
): Partial<Record<ProviderField, string>> {
  const errors: Partial<Record<ProviderField, string>> = {};
  if (!form.displayName.trim())
    errors.displayName = "Add the name customers will see.";
  if (!form.categoryIds.length)
    errors.categoryIds = "Select at least one service you offer.";
  if (!validProviderLocation(form))
    errors.location = "Set your base location to see nearby jobs.";
  if (!validRadius(form)) errors.radiusKm = "Choose a radius between 1 and 300 km.";
  return errors;
}

const WIZARD_STEPS = ["Profile", "Services", "Coverage", "Review"] as const;
const STEP_FIELDS: Record<number, ProviderField[]> = {
  0: ["displayName"],
  1: ["categoryIds"],
  2: ["location", "radiusKm"],
};
const RADIUS_PRESETS = [5, 10, 25, 50, 100, 300] as const;
/** Coordinates need a minus sign — iOS decimal-pad has none. */
const COORDINATE_KEYBOARD = Platform.select({
  ios: "numbers-and-punctuation",
  default: "numeric",
} as const);

const EMPTY_FORM: ProviderFormState = {
  businessAccountId: "",
  displayName: "",
  description: "",
  latitude: "",
  longitude: "",
  radiusKm: "25",
  categoryIds: [],
};

export default function ProviderEditorScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(
    () => createServiceMarketplaceApi(apiClient),
    [apiClient],
  );
  const [form, setForm] = useState<ProviderFormState>(EMPTY_FORM);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [loading, setLoading] = useState(Boolean(id));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [attempted, setAttempted] = useState<Record<number, boolean>>({});
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [serviceQuery, setServiceQuery] = useState("");
  const [manualLocation, setManualLocation] = useState(false);
  const [showBusiness, setShowBusiness] = useState(false);

  const load = useCallback(() => {
    let active = true;
    api
      .categories()
      .then((loaded) => {
        if (active) setCategories(loaded);
      })
      .catch(() => {
        if (active) setError("Could not load service categories.");
      });
    if (id) {
      api
        .provider(id)
        .then((provider) => {
          if (!active) return;
          setForm({
            businessAccountId: provider.businessAccountId ?? "",
            displayName: provider.displayName,
            description: provider.description ?? "",
            latitude: String(provider.baseLatitude ?? ""),
            longitude: String(provider.baseLongitude ?? ""),
            radiusKm: String(provider.radiusKm ?? 25),
            categoryIds: provider.categories.map((item) => item.id),
          });
          setShowBusiness(Boolean(provider.businessAccountId));
          setLoadError(null);
        })
        .catch((cause) => {
          if (active)
            setLoadError(
              ApiError.isApiError(cause)
                ? cause.userMessage
                : "Could not load provider.",
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [api, id]);

  useEffect(() => load(), [load]);

  function patch(value: Partial<ProviderFormState>) {
    setForm((current) => ({ ...current, ...value }));
  }

  const fieldErrors = useMemo(() => providerFieldErrors(form), [form]);
  function fieldError(field: ProviderField): string | undefined {
    const visible = id
      ? saveAttempted
      : Object.entries(STEP_FIELDS).some(
          ([stepIndex, fields]) =>
            attempted[Number(stepIndex)] && fields.includes(field),
        ) || attempted[WIZARD_STEPS.length - 1];
    return visible ? fieldErrors[field] : undefined;
  }

  const locationSet = validProviderLocation(form);

  async function pickCurrentLocation() {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setManualLocation(true);
        setError(
          "Location permission was denied. Enter approximate base coordinates instead.",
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
      setError("Location is unavailable. Enter approximate base coordinates.");
    } finally {
      setLocating(false);
    }
  }

  async function save() {
    if (saving) return;
    setSaveAttempted(true);
    const validation = validateProviderForm(form);
    if (validation) {
      setError(validation);
      if (fieldErrors.location) setManualLocation(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const input = toProviderInput(form);
      const provider = id
        ? await api.updateProvider(id, input)
        : await api.createProvider(input);
      router.replace(`/(app)/services/providers/${provider.id}` as never);
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not save the provider profile.",
      );
    } finally {
      setSaving(false);
    }
  }

  // ------------------------------------------------------------ create wizard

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
      if (step === 2 && fieldErrors.location) setManualLocation(true);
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

  const selectedNames = categories
    .filter((category) => form.categoryIds.includes(category.id))
    .map((category) => category.displayName);

  // ------------------------------------------------------------ shared blocks

  function profileBlock() {
    return (
      <>
        <FormInput
          label="Display name"
          placeholder="Your name or business name"
          value={form.displayName}
          onChangeText={(value) => patch({ displayName: value })}
          maxLength={120}
          required
          error={fieldError("displayName")}
        />
        <FormInput
          label="About your services"
          placeholder="Experience, specialities, working hours, languages"
          value={form.description}
          onChangeText={(value) => patch({ description: value })}
          multiline
          numberOfLines={4}
          maxLength={4000}
          hint="A clear description helps customers choose you."
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Represent a business (optional)"
          accessibilityState={{ expanded: showBusiness }}
          onPress={() => setShowBusiness((current) => !current)}
          style={({ pressed }) => [
            styles.disclosure,
            { borderColor: theme.border },
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="business-outline" size={18} color={theme.primary} />
          <View style={styles.flex}>
            <ThemedText type="smallBold">Represent a business</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Optional — offer services as a business you manage.
            </ThemedText>
          </View>
          <Ionicons
            name={showBusiness ? "chevron-up" : "chevron-down"}
            size={18}
            color={theme.textSecondary}
          />
        </Pressable>
        {showBusiness ? (
          <FormInput
            label="Business account ID"
            placeholder="Leave blank to offer services as yourself"
            autoCapitalize="none"
            autoCorrect={false}
            value={form.businessAccountId}
            onChangeText={(value) => patch({ businessAccountId: value })}
            hint="Paste the ID of a business account you manage to list this profile under that business."
          />
        ) : null}
      </>
    );
  }

  function servicesBlock() {
    const query = serviceQuery.trim().toLocaleLowerCase();
    const roots = categories
      .filter((candidate) => candidate.parentId == null)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const groups = roots
      .map((parent) => {
        const leaves = leafDescendants(parent, categories);
        const options = leaves.length ? leaves : [parent];
        const parentMatches =
          !query || parent.displayName.toLocaleLowerCase().includes(query);
        return {
          parent,
          options: parentMatches
            ? options
            : options.filter((option) =>
                option.displayName.toLocaleLowerCase().includes(query),
              ),
        };
      })
      .filter((group) => group.options.length > 0);
    const categoriesError = fieldError("categoryIds");
    return (
      <>
        <SearchBar
          value={serviceQuery}
          onChange={setServiceQuery}
          placeholder="Search services"
          accessibilityLabel="Search services to offer"
        />
        <ThemedText
          type="smallBold"
          style={{ color: form.categoryIds.length ? theme.primary : theme.textSecondary }}
          accessibilityLiveRegion="polite"
        >
          {form.categoryIds.length
            ? `${form.categoryIds.length} service${form.categoryIds.length === 1 ? "" : "s"} selected`
            : "No services selected yet"}
        </ThemedText>
        <InlineAlert message={categoriesError} />
        {groups.map(({ parent, options }) => {
          const count = options.filter((option) =>
            form.categoryIds.includes(option.id),
          ).length;
          return (
            <View key={parent.id} style={styles.serviceGroup}>
              <WizardFieldLabel
                label={parent.displayName}
                detail={count ? `${count} selected` : undefined}
              />
              <View style={serviceStyles.wrap}>
                {options.map((category) => {
                  const selected = form.categoryIds.includes(category.id);
                  return (
                    <WizardChip
                      key={category.id}
                      label={category.displayName}
                      selected={selected}
                      onPress={() =>
                        patch({
                          categoryIds: selected
                            ? form.categoryIds.filter(
                                (item) => item !== category.id,
                              )
                            : [...form.categoryIds, category.id],
                        })
                      }
                    />
                  );
                })}
              </View>
            </View>
          );
        })}
        {!groups.length ? (
          <ThemedText type="small" themeColor="textSecondary">
            {query
              ? `No services match “${serviceQuery.trim()}”.`
              : "No service categories available yet."}
          </ThemedText>
        ) : null}
      </>
    );
  }

  function coverageBlock() {
    const locationError = fieldError("location");
    return (
      <>
        <ServiceButton
          label={locationSet ? "Update to my current location" : "Use my current location"}
          icon="navigate-outline"
          variant={locationSet ? "outline" : "primary"}
          loading={locating}
          onPress={() => void pickCurrentLocation()}
        />
        {locationSet ? (
          <Notice
            tone="success"
            icon="location"
            title="Base location set"
            body="Customers only ever see an approximate area, never your exact base."
          />
        ) : (
          <InlineAlert message={locationError} />
        )}
        {manualLocation ? (
          <View style={styles.pair}>
            <View style={styles.flex}>
              <FormInput
                label="Base latitude"
                placeholder="e.g. 52.52"
                keyboardType={COORDINATE_KEYBOARD}
                value={form.latitude}
                onChangeText={(value) => patch({ latitude: value.trim() })}
              />
            </View>
            <View style={styles.flex}>
              <FormInput
                label="Base longitude"
                placeholder="e.g. 13.40"
                keyboardType={COORDINATE_KEYBOARD}
                value={form.longitude}
                onChangeText={(value) => patch({ longitude: value.trim() })}
              />
            </View>
          </View>
        ) : (
          <ServiceButton
            label="Enter coordinates manually"
            variant="ghost"
            size="sm"
            icon="create-outline"
            onPress={() => setManualLocation(true)}
          />
        )}
        <WizardFieldLabel label="How far will you travel?" required />
        <View style={serviceStyles.wrap}>
          {RADIUS_PRESETS.map((km) => (
            <Chip
              key={km}
              label={`${km} km`}
              accessibilityLabel={`${km} km radius`}
              selected={Number(form.radiusKm) === km}
              onPress={() => patch({ radiusKm: String(km) })}
            />
          ))}
        </View>
        <FormInput
          label="Service radius (km)"
          placeholder="1 – 300"
          keyboardType="number-pad"
          value={form.radiusKm}
          onChangeText={(value) => patch({ radiusKm: value })}
          error={fieldError("radiusKm")}
          hint="Open jobs within this distance of your base appear in Find work."
        />
      </>
    );
  }

  function wizardStep() {
    switch (step) {
      case 0:
        return (
          <>
            <WizardQuestion
              icon="person-outline"
              title="Set up your profile"
              description="This is how customers will see you in search results."
            />
            {profileBlock()}
          </>
        );
      case 1:
        return (
          <>
            <WizardQuestion
              icon="briefcase-outline"
              title="What services do you offer?"
              description="Pick every service you cover — matching jobs appear in Find work once you're approved."
            />
            {servicesBlock()}
          </>
        );
      case 2:
        return (
          <>
            <WizardQuestion
              icon="navigate-outline"
              title="Where do you work?"
              description="Your base point and radius decide which nearby jobs you see."
            />
            {coverageBlock()}
          </>
        );
      case 3:
        return (
          <>
            <WizardQuestion
              icon="checkmark-circle-outline"
              title="Review your profile"
              description="Registration is free. Check your details before creating the profile."
            />
            <Card>
              <WizardSummaryRow
                icon="person-outline"
                label="Name"
                value={form.displayName.trim() || "—"}
              />
              <WizardSummaryRow
                icon="briefcase-outline"
                label="Services"
                value={
                  selectedNames.length
                    ? selectedNames.length > 3
                      ? `${selectedNames.slice(0, 3).join(", ")} +${selectedNames.length - 3}`
                      : selectedNames.join(", ")
                    : "—"
                }
              />
              <WizardSummaryRow
                icon="location-outline"
                label="Base"
                value={locationSet ? "Location set" : "Not set"}
              />
              <WizardSummaryRow
                icon="radio-outline"
                label="Radius"
                value={form.radiusKm.trim() ? `${form.radiusKm.trim()} km` : "—"}
              />
              <WizardSummaryRow
                icon="business-outline"
                label="Offered as"
                value={form.businessAccountId.trim() ? "Business" : "Yourself"}
              />
            </Card>
            <Notice tone="info" icon="map-outline" title="What happens next">
              <ThemedText type="small">
                1. Create your profile — it starts as a draft.
              </ThemedText>
              <ThemedText type="small">
                2. Submit it for approval from your profile page.
              </ThemedText>
              <ThemedText type="small">
                3. Once approved, matching jobs appear in Find work and you can
                respond and send quotes.
              </ThemedText>
            </Notice>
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
          <WizardScaffold
            step={step}
            total={WIZARD_STEPS.length}
            title="Offer services"
            stepLabel={WIZARD_STEPS[step]}
            onBack={goBack}
            canContinue
            continueLabel={
              step === WIZARD_STEPS.length - 1
                ? "Create provider profile"
                : "Continue"
            }
            submitting={saving}
            onContinue={goNext}
          >
            <WizardStepTransition step={step} direction={direction}>
              {wizardStep()}
            </WizardStepTransition>
            <InlineAlert message={error} />
          </WizardScaffold>
        </SafeAreaView>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader back title="Edit provider profile" />
        {loading ? (
          <LoadingScreen />
        ) : loadError ? (
          <ErrorState
            message={loadError}
            onRetry={() => {
              setLoading(true);
              setLoadError(null);
              load();
            }}
          />
        ) : (
          <KeyboardAvoidingView
            style={serviceStyles.keyboard}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <ScrollView
              contentContainerStyle={serviceStyles.content}
              keyboardShouldPersistTaps="handled"
            >
              <SectionLabel label="Profile" />
              <Card>{profileBlock()}</Card>

              <SectionLabel label="Services you offer" />
              <Card>{servicesBlock()}</Card>

              <SectionLabel label="Coverage" />
              <Card>{coverageBlock()}</Card>

              <LeadMarketplaceNotice compact />
              <InlineAlert message={error} />
            </ScrollView>
            <BottomActionBar>
              <ServiceButton
                label="Save provider profile"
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  serviceGroup: { gap: Spacing.two },
  pair: { flexDirection: "row", gap: Spacing.two },
  disclosure: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.three,
  },
});
