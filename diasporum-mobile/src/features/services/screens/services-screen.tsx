import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { ErrorState } from "@/shared/components/error-state";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type { ServiceCategory } from "../types/service-marketplace-types";
import { categoryVisual, type ServiceIcon } from "../utils/category-visuals";
import {
  isLeafCategory,
  leafDescendants,
  rootCategory,
} from "../utils/category-tree";
import { ServicesRightDrawer } from "../components/service-drawer";
import {
  ActionRow,
  Card,
  EmptyState,
  LeadMarketplaceNotice,
  SearchBar,
  SERVICE_GUTTER,
  SectionTitle,
  useBrandFill,
} from "../components/service-ui";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useFeatureRightDrawer } from "@/core/navigation/feature-right-drawer";
import { NavDrawerButton } from "@/core/navigation/nav-drawer-button";

/** Muted copy that sits on the brand banner — readable in both schemes. */
const ON_BRAND_MUTED = "rgba(255,255,255,0.82)";
/** Glass tint behind icon buttons on the brand banner. */
const ON_BRAND_GLASS = "rgba(255,255,255,0.16)";
/** Tiles shown per category before "See all". */
const TILES_PER_SECTION = 4;

interface CategorySection {
  parent: ServiceCategory;
  services: ServiceCategory[];
}

export function buildCategorySections(
  categories: ServiceCategory[],
  query = "",
): CategorySection[] {
  const normalized = query.trim().toLocaleLowerCase();
  const roots = categories.filter((category) => category.parentId == null);
  return roots
    .map((parent) => {
      const services = leafDescendants(parent, categories);
      const parentMatches =
        !normalized ||
        `${parent.displayName} ${parent.categoryKey}`
          .toLocaleLowerCase()
          .includes(normalized);
      return {
        parent,
        services: parentMatches
          ? services
          : services.filter((service) =>
              `${service.displayName} ${service.categoryKey}`
                .toLocaleLowerCase()
                .includes(normalized),
            ),
      };
    })
    .filter((section) => section.services.length > 0);
}

/** Request-wizard deep link with the preselected category/service/location. */
export function requestCreateRoute(
  parentId?: string,
  serviceId?: string,
  coordinates?: { latitude: number; longitude: number } | null,
): string {
  const params: string[] = [];
  if (parentId) params.push(`categoryId=${encodeURIComponent(parentId)}`);
  if (serviceId) params.push(`serviceId=${encodeURIComponent(serviceId)}`);
  if (coordinates) {
    params.push(`latitude=${encodeURIComponent(String(coordinates.latitude))}`);
    params.push(`longitude=${encodeURIComponent(String(coordinates.longitude))}`);
  }
  const suffix = params.length ? `?${params.join("&")}` : "";
  return `/(app)/services/requests/create${suffix}`;
}

export default function ServicesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const brandFill = useBrandFill();
  const { apiClient } = useSession();
  const api = useMemo(
    () => createServiceMarketplaceApi(apiClient),
    [apiClient],
  );
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [path, setPath] = useState<ServiceCategory[]>([]);
  const [pickerLevel, setPickerLevel] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [coordinates, setCoordinates] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const { openRight } = useNavigationDrawers();
  // Services' feature drawer on the home screen: category filter + menu.
  // services/_layout supplies the menu-only fallback for sub-screens.
  useFeatureRightDrawer(
    <ServicesRightDrawer
      discovery={{
        categoryPath: path.map((category) => category.displayName),
        onPickCategory: () => setPickerLevel(0),
        onClearCategory: () => setPath([]),
      }}
    />,
  );

  const load = useCallback(async () => {
    try {
      setCategories(await api.categories());
      setError(null);
    } catch (cause) {
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Could not load service categories.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api]);

  useEffect(() => {
    const task = setTimeout(() => void load(), 0);
    return () => clearTimeout(task);
  }, [load]);

  const sections = useMemo(
    () => buildCategorySections(categories, query),
    [categories, query],
  );
  const roots = useMemo(
    () =>
      categories
        .filter((category) => category.parentId == null)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories],
  );

  const childrenMap = useMemo(() => {
    const map = new Map<string, ServiceCategory[]>();
    for (const category of categories) {
      const key = category.parentId ?? "";
      const list = map.get(key) ?? [];
      list.push(category);
      map.set(key, list);
    }
    map.forEach((list) =>
      list.sort((a, b) => a.sortOrder - b.sortOrder),
    );
    return map;
  }, [categories]);

  const lastSelected = path[path.length - 1];
  const leafService =
    lastSelected && !(childrenMap.get(lastSelected.id)?.length ?? 0)
      ? lastSelected
      : null;
  // One dropdown per confirmed selection plus one for the next level.
  const dropdownCount = leafService ? path.length : path.length + 1;

  function optionsForLevel(level: number): ServiceCategory[] {
    const key = level === 0 ? "" : (path[level - 1]?.id ?? "");
    return childrenMap.get(key) ?? [];
  }

  function selectCategory(level: number, category: ServiceCategory) {
    setPath([...path.slice(0, level), category]);
    setPickerLevel(null);
  }

  function requestService(parentId?: string, serviceId?: string) {
    router.push(requestCreateRoute(parentId, serviceId, coordinates) as never);
  }

  async function locateMe() {
    setLocating(true);
    setLocationError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setLocationError(
          "Location permission is off. You can set the job location in the next steps.",
        );
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setCoordinates({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });
    } catch {
      setLocationError(
        "Your location is unavailable right now. You can set it in the next steps.",
      );
    } finally {
      setLocating(false);
    }
  }

  function browseRoot(root: ServiceCategory) {
    setPath([root]);
    // Leaf-only roots are directly requestable; otherwise open the next level.
    setPickerLevel((childrenMap.get(root.id)?.length ?? 0) > 0 ? 1 : null);
  }

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView
        style={[styles.root, { backgroundColor: brandFill }]}
        edges={["top", "left", "right"]}
      >
        <ScrollView
          style={[styles.root, { backgroundColor: theme.background }]}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={theme.primary}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
        >
          {/* ------------------------------------------------ hero */}
          <View style={[styles.hero, { backgroundColor: brandFill }]}>
            <View style={styles.headerRow}>
              <NavDrawerButton
                color={BrandColors.white}
                background={ON_BRAND_GLASS}
              />
              <View style={styles.brandRow}>
                <Ionicons
                  name="construct"
                  size={18}
                  color={BrandColors.white}
                />
                <ThemedText
                  style={[styles.brand, { color: BrandColors.white }]}
                  accessibilityRole="header"
                >
                  Services
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Services menu"
                onPress={openRight}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.menuButton,
                  { backgroundColor: ON_BRAND_GLASS },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={22}
                  color={BrandColors.white}
                />
              </Pressable>
            </View>
            <ThemedText style={[styles.headline, { color: BrandColors.white }]}>
              What service do you need?
            </ThemedText>
            <ThemedText style={[styles.tagline, { color: ON_BRAND_MUTED }]}>
              Describe the job once and get free responses and quotes from
              trusted local pros.
            </ThemedText>

            <View
              style={[
                styles.searchCard,
                {
                  backgroundColor: theme.background,
                  borderColor: theme.border,
                },
              ]}
            >
              {Array.from({ length: dropdownCount }, (_, level) => {
                const selected = path[level];
                const placeholder =
                  level === 0 ? "Select a category" : "Select a service";
                return (
                  <React.Fragment key={level}>
                    {level > 0 ? (
                      <View
                        style={[
                          styles.searchDivider,
                          { backgroundColor: theme.border },
                        ]}
                      />
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        selected ? selected.displayName : placeholder
                      }
                      onPress={() => setPickerLevel(level)}
                      style={({ pressed }) => [
                        styles.searchRow,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.searchIcon,
                          { backgroundColor: theme.primarySurface },
                        ]}
                      >
                        <Ionicons
                          name={level === 0 ? "grid-outline" : "construct-outline"}
                          size={17}
                          color={theme.primary}
                        />
                      </View>
                      <View style={styles.searchCopy}>
                        <ThemedText
                          style={styles.searchCaption}
                          themeColor="textSecondary"
                        >
                          {level === 0 ? "Category" : "Service"}
                        </ThemedText>
                        <ThemedText
                          style={[
                            styles.dropdownText,
                            {
                              color: selected ? theme.text : theme.textMuted,
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {selected ? selected.displayName : placeholder}
                        </ThemedText>
                      </View>
                      <Ionicons
                        name="chevron-down"
                        size={18}
                        color={theme.textSecondary}
                      />
                    </Pressable>
                  </React.Fragment>
                );
              })}
              <View
                style={[styles.searchDivider, { backgroundColor: theme.border }]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  coordinates
                    ? "Clear current location"
                    : "Use my current location"
                }
                accessibilityState={{ busy: locating }}
                disabled={locating}
                onPress={() =>
                  coordinates ? setCoordinates(null) : void locateMe()
                }
                style={({ pressed }) => [
                  styles.searchRow,
                  pressed && styles.pressed,
                ]}
              >
                <View
                  style={[
                    styles.searchIcon,
                    {
                      backgroundColor: coordinates
                        ? theme.successSurface
                        : theme.primarySurface,
                    },
                  ]}
                >
                  <Ionicons
                    name={coordinates ? "navigate" : "navigate-outline"}
                    size={17}
                    color={coordinates ? theme.success : theme.primary}
                  />
                </View>
                <View style={styles.searchCopy}>
                  <ThemedText
                    style={styles.searchCaption}
                    themeColor="textSecondary"
                  >
                    Location
                  </ThemedText>
                  <ThemedText
                    style={[
                      styles.dropdownText,
                      { color: coordinates ? theme.text : theme.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {coordinates
                      ? "Near my current location"
                      : "Use my current location"}
                  </ThemedText>
                </View>
                {locating ? (
                  <ActivityIndicator size="small" color={theme.primary} />
                ) : (
                  <Ionicons
                    name={coordinates ? "close-circle" : "locate-outline"}
                    size={19}
                    color={theme.textSecondary}
                  />
                )}
              </Pressable>
              {locationError ? (
                <ThemedText
                  type="small"
                  style={[styles.locationError, { color: theme.warning }]}
                  accessibilityRole="alert"
                >
                  {locationError}
                </ThemedText>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Get free quotes"
                accessibilityHint={
                  leafService
                    ? undefined
                    : "Choose a category and service first"
                }
                accessibilityState={{ disabled: !leafService }}
                disabled={!leafService}
                onPress={() =>
                  leafService
                    ? requestService(
                        rootCategory(leafService, categories).id,
                        leafService.id,
                      )
                    : undefined
                }
                style={({ pressed }) => [
                  styles.goButton,
                  { backgroundColor: brandFill },
                  !leafService && styles.goButtonDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <ThemedText style={styles.goButtonText}>
                  Get free quotes
                </ThemedText>
                <Ionicons
                  name="arrow-forward"
                  size={18}
                  color={BrandColors.white}
                />
              </Pressable>
            </View>
          </View>

          <View style={styles.body}>
            {/* -------------------------------------------- shortcuts */}
            <View style={styles.shortcuts}>
              <Shortcut
                icon="document-text-outline"
                label="My requests"
                onPress={() =>
                  router.push("/(app)/services/requests/mine" as never)
                }
              />
              <Shortcut
                icon="people-outline"
                label="Browse providers"
                onPress={() => router.push("/(app)/services/providers" as never)}
              />
            </View>

            {loading ? (
              <ActivityIndicator
                accessibilityLabel="Loading services"
                color={theme.primary}
                style={styles.loading}
              />
            ) : null}
            {error ? (
              <ErrorState
                message={error}
                onRetry={() => {
                  setLoading(true);
                  void load();
                }}
              />
            ) : null}

            {/* ---------------------------------------- popular roots */}
            {roots.length ? (
              <View style={styles.block}>
                <SectionTitle
                  title="Popular categories"
                  detail="Tap a category to pick a service"
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.bleed}
                  contentContainerStyle={styles.rootRow}
                >
                  {roots.map((root) => (
                    <RootTile
                      key={root.id}
                      category={root}
                      categories={categories}
                      selected={path[0]?.id === root.id}
                      onPress={() => browseRoot(root)}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* ---------------------------------------- catalogue */}
            {!loading && !error && categories.length ? (
              <SearchBar
                value={query}
                onChange={setQuery}
                placeholder="Search services, e.g. plumbing"
                accessibilityLabel="Search services"
              />
            ) : null}

            {!loading && !error && !sections.length ? (
              query.trim() ? (
                <EmptyState
                  icon="search-outline"
                  title={`No services match “${query.trim()}”`}
                  hint="Try a broader word, or post a request and describe what you need."
                  actionLabel="Post a request"
                  actionIcon="add"
                  onAction={() => requestService()}
                  secondaryLabel="Clear search"
                  onSecondary={() => setQuery("")}
                />
              ) : (
                <EmptyState
                  icon="construct-outline"
                  title="No services available yet"
                  hint="Services will appear here as soon as they are published. Pull down to refresh."
                />
              )
            ) : null}

            {sections.map((section) => {
              const showAll = Boolean(query.trim()) || expanded[section.parent.id];
              const visible = showAll
                ? section.services
                : section.services.slice(0, TILES_PER_SECTION);
              const hidden = section.services.length - visible.length;
              return (
                <View key={section.parent.id} style={styles.block}>
                  <SectionTitle
                    title={`Popular in ${section.parent.displayName}`}
                    actionLabel={
                      hidden > 0
                        ? `See all ${section.services.length}`
                        : !query.trim() &&
                            section.services.length > TILES_PER_SECTION
                          ? "Show less"
                          : undefined
                    }
                    onAction={() =>
                      setExpanded((current) => ({
                        ...current,
                        [section.parent.id]: !current[section.parent.id],
                      }))
                    }
                  />
                  <View style={styles.grid}>
                    {visible.map((service) => (
                      <CategoryTile
                        key={service.id}
                        service={service}
                        categories={categories}
                        onPress={() =>
                          requestService(
                            rootCategory(service, categories).id,
                            service.id,
                          )
                        }
                      />
                    ))}
                  </View>
                </View>
              );
            })}

            {/* ---------------------------------------- how it works */}
            <Card tone="muted">
              <ThemedText style={styles.cardHeading}>How it works</ThemedText>
              <HowStep
                index={1}
                icon="create-outline"
                title="Tell us what you need"
                detail="Pick a service and answer a few quick questions."
              />
              <HowStep
                index={2}
                icon="chatbubbles-outline"
                title="Get free responses"
                detail="Approved pros reply with interest and structured quotes."
              />
              <HowStep
                index={3}
                icon="checkmark-circle-outline"
                title="Choose your pro"
                detail="Compare profiles, reviews and quotes, then agree directly."
              />
            </Card>

            {/* ---------------------------------------- work with us */}
            <Card>
              <View style={styles.workHeader}>
                <View
                  style={[
                    styles.workIcon,
                    { backgroundColor: theme.primarySurface },
                  ]}
                >
                  <Ionicons
                    name="briefcase-outline"
                    size={20}
                    color={theme.primary}
                  />
                </View>
                <View style={styles.flex}>
                  <ThemedText style={styles.cardHeading}>
                    Work with us
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Offer your skills, find nearby jobs and grow your
                    business.
                  </ThemedText>
                </View>
              </View>
              <View>
                <ActionRow
                  icon="person-add-outline"
                  label="Become a provider"
                  detail="Free registration, reviewed by our team"
                  onPress={() =>
                    router.push("/(app)/services/providers/create" as never)
                  }
                />
                <ActionRow
                  icon="storefront-outline"
                  label="My provider profiles"
                  detail="Status, workspace and settings"
                  onPress={() =>
                    router.push("/(app)/services/providers/mine" as never)
                  }
                />
                <ActionRow
                  icon="megaphone-outline"
                  label="Find work"
                  detail="Open requests matching your services"
                  onPress={() =>
                    router.push("/(app)/services/requests/discover" as never)
                  }
                />
                <ActionRow
                  icon="chatbubbles-outline"
                  label="My responses"
                  onPress={() =>
                    router.push("/(app)/services/responses" as never)
                  }
                />
                <ActionRow
                  icon="key-outline"
                  label="Purchased leads"
                  detail="Jobs you unlocked contact details for"
                  onPress={() => router.push("/(app)/services/leads" as never)}
                />
              </View>
            </Card>

            <LeadMarketplaceNotice compact />
          </View>
        </ScrollView>
        {pickerLevel !== null ? (
          <CategoryPicker
            title={
              pickerLevel === 0 ? "Select a category" : "Select a service"
            }
            options={optionsForLevel(pickerLevel)}
            categories={categories}
            selectedId={path[pickerLevel]?.id}
            onPick={(item) => selectCategory(pickerLevel, item)}
            onClose={() => setPickerLevel(null)}
          />
        ) : null}
      </SafeAreaView>
    </ThemedView>
  );
}

function Shortcut({
  icon,
  label,
  onPress,
}: {
  icon: ServiceIcon;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.shortcut,
        { backgroundColor: theme.backgroundElement },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={18} color={theme.primary} />
      <ThemedText style={styles.shortcutText} numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function CategoryPicker({
  title,
  options,
  categories,
  selectedId,
  onPick,
  onClose,
}: {
  title: string;
  options: ServiceCategory[];
  categories: ServiceCategory[];
  selectedId?: string;
  onPick: (category: ServiceCategory) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.pickerRoot}>
        <Pressable
          style={styles.pickerBackdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.pickerSheet,
            {
              backgroundColor: theme.background,
              paddingBottom: insets.bottom + 12,
            },
          ]}
        >
          <View style={[styles.pickerHandle, { backgroundColor: theme.border }]} />
          <View style={styles.pickerHeader}>
            <ThemedText
              style={[styles.pickerTitle, { color: theme.text }]}
              accessibilityRole="header"
            >
              {title}
            </ThemedText>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close picker"
            >
              <Ionicons name="close" size={22} color={theme.text} />
            </Pressable>
          </View>
          <FlatList
            data={options}
            keyExtractor={(item) => item.id}
            style={styles.pickerList}
            showsVerticalScrollIndicator
            ListEmptyComponent={
              <ThemedText
                type="small"
                themeColor="textSecondary"
                style={styles.pickerEmpty}
              >
                Nothing to choose here yet.
              </ThemedText>
            }
            renderItem={({ item }) => {
              const nested = !isLeafCategory(item, categories);
              const selected = item.id === selectedId;
              const visual = categoryVisual(item, categories);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.displayName}
                  accessibilityState={{ selected }}
                  onPress={() => onPick(item)}
                  style={({ pressed }) => [
                    styles.pickerRow,
                    selected && { backgroundColor: theme.primarySurface },
                    pressed && { backgroundColor: theme.backgroundElement },
                  ]}
                >
                  <View
                    style={[
                      styles.pickerIcon,
                      {
                        backgroundColor: selected
                          ? theme.background
                          : theme.backgroundElement,
                      },
                    ]}
                  >
                    <Ionicons
                      name={visual.icon}
                      size={18}
                      color={selected ? theme.primary : theme.textSecondary}
                    />
                  </View>
                  <ThemedText
                    style={[
                      styles.pickerRowText,
                      { color: selected ? theme.primary : theme.text },
                      selected && styles.pickerRowSelected,
                    ]}
                    numberOfLines={1}
                  >
                    {item.displayName}
                  </ThemedText>
                  {selected ? (
                    <Ionicons
                      name="checkmark-circle"
                      size={20}
                      color={theme.primary}
                    />
                  ) : nested ? (
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={theme.textMuted}
                    />
                  ) : null}
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

function HowStep({
  index,
  icon,
  title,
  detail,
}: {
  index: number;
  icon: ServiceIcon;
  title: string;
  detail: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.howStep} accessible accessibilityLabel={`Step ${index}: ${title}. ${detail}`}>
      <View style={[styles.howIcon, { backgroundColor: theme.background }]}>
        <Ionicons name={icon} size={18} color={theme.primary} />
      </View>
      <View style={styles.howCopy}>
        <ThemedText type="smallBold">{title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      </View>
    </View>
  );
}

/** Theme-aware tile colours: light pastel tints, deep surface in dark mode. */
function useTileColors(tint: string) {
  const theme = useTheme();
  const dark = useColorScheme() === "dark";
  return {
    background: dark ? theme.surface : tint,
    icon: dark ? theme.primary : theme.primaryDark,
  };
}

function RootTile({
  category,
  categories,
  selected,
  onPress,
}: {
  category: ServiceCategory;
  categories: ServiceCategory[];
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const visual = categoryVisual(category, categories);
  const colors = useTileColors(visual.tint);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Browse ${category.displayName}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.rootTile, pressed && styles.pressed]}
    >
      <View
        style={[
          styles.rootArt,
          {
            backgroundColor: colors.background,
            borderColor: selected ? theme.primary : "transparent",
          },
        ]}
      >
        <Ionicons name={visual.icon} size={26} color={colors.icon} />
      </View>
      <ThemedText style={styles.rootLabel} numberOfLines={2}>
        {category.displayName}
      </ThemedText>
    </Pressable>
  );
}

function CategoryTile({
  service,
  categories,
  onPress,
}: {
  service: ServiceCategory;
  categories: ServiceCategory[];
  onPress: () => void;
}) {
  const visual = categoryVisual(service, categories);
  const colors = useTileColors(visual.tint);
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(visual.image) && !failed;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Request ${service.displayName}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.categoryItem,
        pressed && styles.categoryPressed,
      ]}
    >
      <View style={[styles.categoryArt, { backgroundColor: colors.background }]}>
        {showImage ? (
          <Image
            source={{ uri: visual.image }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={180}
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <Ionicons name={visual.icon} size={44} color={colors.icon} />
        )}
      </View>
      <ThemedText style={styles.categoryLabel} numberOfLines={2}>
        {service.displayName}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  scrollContent: { paddingBottom: Spacing.six, flexGrow: 1 },
  hero: {
    paddingHorizontal: SERVICE_GUTTER,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    borderBottomLeftRadius: BorderRadius.xl,
    borderBottomRightRadius: BorderRadius.xl,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  brandRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  brand: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  headline: {
    fontSize: 27,
    lineHeight: 33,
    fontWeight: "800",
    letterSpacing: -0.3,
    marginTop: Spacing.four,
  },
  tagline: {
    fontSize: 15,
    lineHeight: 21,
    marginTop: Spacing.one,
    marginBottom: Spacing.three,
  },
  searchCard: {
    borderRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  searchRow: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  searchIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  searchCopy: { flex: 1, gap: 0 },
  searchCaption: { fontSize: 12, lineHeight: 15, fontWeight: "600" },
  dropdownText: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
  searchDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 46,
  },
  locationError: { marginLeft: 46, marginBottom: Spacing.one },
  goButton: {
    marginTop: Spacing.two,
    borderRadius: BorderRadius.full,
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  goButtonDisabled: { opacity: 0.5 },
  goButtonText: {
    color: BrandColors.white,
    fontSize: 16,
    fontWeight: "700",
  },
  body: {
    paddingHorizontal: SERVICE_GUTTER,
    paddingTop: Spacing.four,
    gap: Spacing.four,
  },
  shortcuts: { flexDirection: "row", gap: Spacing.two },
  shortcut: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
  },
  shortcutText: { fontSize: 14, lineHeight: 18, fontWeight: "700", flexShrink: 1 },
  block: { gap: Spacing.three },
  bleed: { marginHorizontal: -SERVICE_GUTTER },
  rootRow: { paddingHorizontal: SERVICE_GUTTER, gap: Spacing.three },
  rootTile: { width: 84, alignItems: "center", gap: Spacing.two },
  rootArt: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  rootLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  cardHeading: { fontSize: 17, lineHeight: 23, fontWeight: "800" },
  howStep: { flexDirection: "row", alignItems: "center", gap: 12 },
  howIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  howCopy: { flex: 1, gap: 1 },
  workHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  workIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: Spacing.three,
  },
  categoryItem: { width: "48%", gap: Spacing.two },
  categoryPressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  categoryArt: {
    width: "100%",
    aspectRatio: 1.25,
    borderRadius: BorderRadius.lg,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  categoryLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "600",
  },
  loading: { marginVertical: 40 },
  pickerRoot: { flex: 1, justifyContent: "flex-end" },
  pickerBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  pickerSheet: {
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingHorizontal: SERVICE_GUTTER,
    maxHeight: "75%",
  },
  pickerHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: Spacing.two,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: Spacing.three,
  },
  pickerList: { flexGrow: 0 },
  pickerTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800",
  },
  pickerEmpty: { paddingVertical: Spacing.four, textAlign: "center" },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: Spacing.two,
    borderRadius: BorderRadius.md,
    minHeight: 52,
  },
  pickerIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  pickerRowText: { flex: 1, fontSize: 16, lineHeight: 21 },
  pickerRowSelected: { fontWeight: "700" },
});
