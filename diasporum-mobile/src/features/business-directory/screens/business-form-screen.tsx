import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { createBusinessApi } from "@/features/business/services/business-api";
import type { BusinessAccount } from "@/features/business/types/business-types";
import { createCommunityApi } from "@/features/communities/services/community-api";
import type { CommunityView } from "@/features/communities/types/community-types";
import { useTheme } from "@/hooks/use-theme";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { SelectField } from "@/shared/components/select-field";
import { useDiscardGuard } from "../hooks/use-discard-guard";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import {
  BottomActionBar,
  Card,
  CardHeader,
  ChipWrap,
  DirectoryButton,
  DirectoryChip,
  DirectoryField,
  DirectoryHeader,
  ErrorView,
  Notice,
  SkeletonCards,
  TextField,
  directoryStyles,
} from "../components/directory-ui";
import { createDirectoryApi } from "../services/directory-api";
import type { BusinessCategory, BusinessRequest, VisibilityScope } from "../types/directory-types";
import { backendCode, directoryErrorMessage } from "../utils/directory-errors";
import {
  BUSINESS_CODE_FIELDS,
  DESCRIPTION_MAX,
  EMAIL_MAX,
  NAME_MAX,
  businessFieldErrors,
  type BusinessField,
  type BusinessFieldErrors,
  type BusinessFormState,
} from "../utils/directory-validation";

export type { BusinessFormState } from "../utils/directory-validation";
/** Kept for existing importers. */
export { validateBusinessForm } from "../utils/directory-validation";

export function emptyBusinessForm(accountId?: string): BusinessFormState {
  return {
    name: "",
    description: "",
    categoryId: null,
    phone: "",
    email: "",
    websiteUrl: "",
    visibilityScope: "COUNTRY",
    communityId: null,
    selectedCommunityIds: [],
    businessAccountId: accountId ?? null,
  };
}

const AUDIENCES: { value: VisibilityScope; title: string; detail: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
  { value: "COUNTRY", title: "Everyone in the country", detail: "Anyone browsing businesses in this country.", icon: "earth-outline" },
  { value: "COMMUNITY", title: "One community", detail: "Only members of a community you belong to.", icon: "people-outline" },
  {
    value: "SELECTED_COMMUNITIES",
    title: "Selected communities",
    detail: "Members of any of the communities you pick.",
    icon: "git-network-outline",
  },
];

export default function BusinessFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ businessId?: string; accountId?: string }>();
  const editing = Boolean(params.businessId);
  const { apiClient, session } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const [state, setState] = useState<BusinessFormState>(() => emptyBusinessForm(params.accountId));
  const [categories, setCategories] = useState<BusinessCategory[]>([]);
  const [categoriesError, setCategoriesError] = useState(false);
  const [currentCategory, setCurrentCategory] = useState<BusinessCategory | null>(null);
  const [accounts, setAccounts] = useState<BusinessAccount[]>([]);
  const [communities, setCommunities] = useState<CommunityView[]>([]);
  const [communitiesError, setCommunitiesError] = useState(false);
  const [businessCountryId, setBusinessCountryId] = useState<string | null>(null);
  const [communitiesLoaded, setCommunitiesLoaded] = useState(false);
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<BusinessField, boolean>>>({});
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<BusinessFieldErrors>({});
  const submittingRef = useRef(false);
  /** Snapshot of the form as loaded/blank — "dirty" means it differs from this. */
  const [initialSnapshot, setInitialSnapshot] = useState(() =>
    JSON.stringify(emptyBusinessForm(params.accountId)),
  );
  const countryId = session?.profile?.currentCountryId ?? undefined;
  const memberships = session?.memberships;

  // Loaders only write state once their request settles (retry handlers
  // reset the error flags themselves).
  const loadCategories = useCallback(
    (forCountry: string | undefined) => {
      api
        .categories(forCountry)
        .then((result) => {
          setCategories(result.items.filter((category) => category.active));
          setCategoriesError(false);
        })
        .catch(() => setCategoriesError(true));
    },
    [api],
  );

  const loadCommunities = useCallback(() => {
    createCommunityApi(apiClient)
      .availableCommunities()
      .then((result) => {
        setCommunities(result.items);
        setCommunitiesError(false);
        setCommunitiesLoaded(true);
      })
      .catch(() => setCommunitiesError(true));
  }, [apiClient]);

  useEffect(() => {
    if (!editing) loadCategories(countryId);
    loadCommunities();
    if (!editing) {
      createBusinessApi(apiClient)
        .accounts()
        .then((result) =>
          setAccounts(
            result.items.filter(
              (account) =>
                account.status === "ACTIVE" && ["OWNER", "ADMINISTRATOR", "EDITOR"].includes(account.role),
            ),
          ),
        )
        .catch(() => setAccounts([]));
    }
  }, [apiClient, countryId, editing, loadCategories, loadCommunities]);

  const loadBusiness = useCallback(() => {
    if (!params.businessId) return;
    api
      .detail(params.businessId)
      .then((detail) => {
        const business = detail.business;
        if (!business.canManage) {
          setForbidden(true);
          return;
        }
        setLoadError(null);
        setBusinessCountryId(business.countryId);
        setCurrentCategory(business.category);
        loadCategories(business.countryId);
        const loaded: BusinessFormState = {
          name: business.name,
          description: business.description,
          categoryId: business.category?.id ?? null,
          phone: business.phone ?? "",
          email: business.email ?? "",
          websiteUrl: business.websiteUrl ?? "",
          visibilityScope: business.visibilityScope,
          communityId: business.communityId,
          // Managers receive the current selection on single-profile reads.
          selectedCommunityIds:
            business.visibilityScope === "SELECTED_COMMUNITIES"
              ? (business.selectedCommunityIds ?? [])
              : [],
          businessAccountId: null,
        };
        setInitialSnapshot(JSON.stringify(loaded));
        setState(loaded);
      })
      .catch((cause) => setLoadError(directoryErrorMessage(cause, "This business profile couldn't be loaded.")))
      .finally(() => setLoading(false));
  }, [api, loadCategories, params.businessId]);

  useEffect(() => {
    loadBusiness();
  }, [loadBusiness]);

  const patch = (value: Partial<BusinessFormState>) => {
    setState((previous) => ({ ...previous, ...value }));
    setServerErrors((previous) => {
      const next = { ...previous };
      for (const key of Object.keys(value) as BusinessField[]) delete next[key];
      return next;
    });
  };
  const touch = (field: BusinessField) => setTouched((previous) => ({ ...previous, [field]: true }));

  const clientErrors = businessFieldErrors(state);
  const errorFor = (field: BusinessField): string | null =>
    serverErrors[field] ?? (attempted || touched[field] ? (clientErrors[field] ?? null) : null);

  const targetCountry = editing ? businessCountryId : (countryId ?? null);
  const memberIds = new Set(
    (memberships ?? []).filter((member) => member.status === "ACTIVE").map((member) => member.communityId),
  );
  const selectableCommunities = communities.filter(
    (community) =>
      memberIds.has(community.id) &&
      community.active &&
      (!targetCountry || !community.destinationCountryId || community.destinationCountryId === targetCountry),
  );

  // Prefilled selections we can't show as chips (e.g. a membership ended).
  const hiddenSelected = communitiesLoaded
    ? state.selectedCommunityIds.filter(
        (id) => !selectableCommunities.some((community) => community.id === id),
      )
    : [];

  const categoryOptions = useMemo(() => {
    const options = categories.map((category) => ({ id: category.id, label: category.name }));
    if (currentCategory && !options.some((option) => option.id === currentCategory.id)) {
      options.unshift({ id: currentCategory.id, label: currentCategory.name });
    }
    return options;
  }, [categories, currentCategory]);

  const submit = async () => {
    if (submittingRef.current) return;
    setAttempted(true);
    setSubmitError(null);
    if (Object.keys(clientErrors).length) {
      setSubmitError("Check the highlighted fields.");
      return;
    }
    if (!editing && !countryId) {
      setSubmitError("Add your current country to your profile before creating a business.");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    const request: BusinessRequest = {
      ...(!editing ? { countryId } : {}),
      ...(!editing && state.businessAccountId ? { businessAccountId: state.businessAccountId } : {}),
      categoryId: state.categoryId as string,
      name: state.name.trim(),
      description: state.description.trim(),
      phone: state.phone.trim(),
      email: state.email.trim(),
      websiteUrl: state.websiteUrl.trim(),
      visibilityScope: state.visibilityScope,
      ...(state.visibilityScope === "COMMUNITY" && state.communityId ? { communityId: state.communityId } : {}),
      ...(state.visibilityScope === "SELECTED_COMMUNITIES"
        ? { selectedCommunityIds: state.selectedCommunityIds }
        : {}),
    };
    try {
      const business = editing
        ? await api.update(params.businessId as string, request)
        : await api.create(request);
      if (editing) router.back();
      else router.replace(`/(app)/businesses/${business.id}/manage` as never);
    } catch (cause) {
      const message = directoryErrorMessage(cause, "This business profile couldn't be saved. Try again.");
      const field = BUSINESS_CODE_FIELDS[backendCode(cause) ?? ""];
      if (field) {
        setServerErrors((previous) => ({ ...previous, [field]: message }));
        setSubmitError("Check the highlighted fields.");
      } else {
        setSubmitError(message);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  useDiscardGuard(!loading && JSON.stringify(state) !== initialSnapshot, submitting);

  const title = editing ? "Edit business" : "Create business";

  if (loading || forbidden || loadError) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={["top"]}>
          <DirectoryHeader title={title} />
          {loading ? (
            <View style={styles.padded}>
              <SkeletonCards count={3} label="Loading business profile" />
            </View>
          ) : forbidden ? (
            <ErrorView
              icon="lock-closed-outline"
              title="You can't edit this profile"
              message="Only owners, administrators and editors of this business can change it."
            />
          ) : (
            <ErrorView
              message={loadError as string}
              onRetry={() => {
                setLoading(true);
                setLoadError(null);
                loadBusiness();
              }}
            />
          )}
        </SafeAreaView>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <DirectoryHeader title={title} subtitle={editing ? state.name || undefined : "Starts as a private draft"} />
        <KeyboardAwareScrollView contentContainerStyle={directoryStyles.content}>
          {!editing ? (
            <Notice
              tone="info"
              body="Your profile starts as a draft that only you can see. Add a location and photos, then publish it from the management screen."
            />
          ) : null}

          {!editing && accounts.length > 0 ? (
            <Card>
              <CardHeader icon="briefcase-outline" title="Owner" detail="Who manages this profile" />
              {needsOptionSheet(accounts.length + 1) ? (
                <OptionSheetField
                  title="Owner"
                  options={[
                    {
                      id: "__me__",
                      label: "Just me",
                      icon: "person-outline",
                    },
                    ...accounts.map((account) => ({
                      id: account.id,
                      label: account.accountName,
                      icon: "business-outline" as const,
                    })),
                  ]}
                  value={state.businessAccountId ?? "__me__"}
                  onChange={(id) =>
                    patch({
                      businessAccountId:
                        id == null || id === "__me__" ? null : id,
                    })
                  }
                  clearable={false}
                  searchable
                />
              ) : (
                <ChipWrap>
                  <DirectoryChip
                    label="Just me"
                    icon="person-outline"
                    active={state.businessAccountId === null}
                    onPress={() => patch({ businessAccountId: null })}
                  />
                  {accounts.map((account) => (
                    <DirectoryChip
                      key={account.id}
                      label={account.accountName}
                      icon="business-outline"
                      active={state.businessAccountId === account.id}
                      onPress={() => patch({ businessAccountId: account.id })}
                    />
                  ))}
                </ChipWrap>
              )}
              <ThemedText style={styles.hint} themeColor="textSecondary">
                A Business Account lets your team manage several profiles together.
              </ThemedText>
            </Card>
          ) : null}

          <Card>
            <CardHeader icon="storefront-outline" title="Basics" />
            <TextField
              label="Business name"
              required
              value={state.name}
              onChangeText={(name) => patch({ name })}
              onBlur={() => touch("name")}
              placeholder="The name customers know you by"
              autoCapitalize="words"
              maxLength={NAME_MAX}
              showCount={state.name.length > NAME_MAX - 30}
              error={errorFor("name")}
            />
            <SelectField
              label="Category"
              required
              value={state.categoryId ?? undefined}
              options={categoryOptions}
              onChange={(categoryId) => {
                patch({ categoryId });
                touch("categoryId");
              }}
              placeholder={categoriesError ? "Categories didn't load" : "Choose a category"}
              modalTitle="Choose a category"
              searchPlaceholder="Search categories"
              hint="Needed to publish. Helps people find you."
              error={errorFor("categoryId") ?? undefined}
            />
            {categoriesError ? (
              <Notice
                tone="error"
                body="Categories didn't load."
                actionLabel="Try again"
                onAction={() => loadCategories(editing ? (businessCountryId ?? undefined) : countryId)}
              />
            ) : categoryOptions.length === 0 ? (
              <ThemedText style={styles.hint} themeColor="textSecondary">
                No categories are available for your country yet.
              </ThemedText>
            ) : null}
            <TextField
              label="Description"
              required
              value={state.description}
              onChangeText={(description) => patch({ description })}
              onBlur={() => touch("description")}
              placeholder="What do you offer, and what makes you special?"
              multiline
              maxLength={DESCRIPTION_MAX}
              showCount
              error={errorFor("description")}
            />
          </Card>

          <Card>
            <CardHeader icon="call-outline" title="Contact" detail="Optional, shown on your public profile" />
            <TextField
              label="Phone"
              value={state.phone}
              onChangeText={(phone) => patch({ phone })}
              onBlur={() => touch("phone")}
              placeholder="+49 30 1234567"
              keyboardType="phone-pad"
              autoCapitalize="none"
              autoComplete="tel"
              maxLength={26}
              error={errorFor("phone")}
            />
            <TextField
              label="Email"
              value={state.email}
              onChangeText={(email) => patch({ email })}
              onBlur={() => touch("email")}
              placeholder="hello@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              maxLength={EMAIL_MAX}
              error={errorFor("email")}
            />
            <TextField
              label="Website"
              value={state.websiteUrl}
              onChangeText={(websiteUrl) => patch({ websiteUrl })}
              onBlur={() => touch("websiteUrl")}
              placeholder="https://example.com"
              keyboardType="url"
              autoCapitalize="none"
              autoComplete="url"
              maxLength={2000}
              error={errorFor("websiteUrl")}
            />
          </Card>

          <Card>
            <CardHeader icon="eye-outline" title="Who can see it" />
            <View style={styles.audiences}>
              {AUDIENCES.map((audience) => (
                <AudienceOption
                  key={audience.value}
                  {...audience}
                  selected={state.visibilityScope === audience.value}
                  onPress={() => patch({ visibilityScope: audience.value })}
                />
              ))}
            </View>

            {state.visibilityScope === "SELECTED_COMMUNITIES" && hiddenSelected.length > 0 ? (
              <Notice
                tone="warning"
                body={`${hiddenSelected.length === 1 ? "1 selected community isn't" : `${hiddenSelected.length} selected communities aren't`} in your active memberships, so saving may be refused.`}
                actionLabel={hiddenSelected.length === 1 ? "Remove it" : "Remove them"}
                onAction={() =>
                  patch({
                    selectedCommunityIds: state.selectedCommunityIds.filter((id) => !hiddenSelected.includes(id)),
                  })
                }
              />
            ) : null}
            {state.visibilityScope !== "COUNTRY" ? (
              communitiesError ? (
                <Notice tone="error" body="Your communities didn't load." actionLabel="Try again" onAction={loadCommunities} />
              ) : selectableCommunities.length === 0 ? (
                <Notice
                  tone="warning"
                  body="You aren't an active member of a community in this country yet. Join one first, or show the profile to everyone in the country."
                />
              ) : state.visibilityScope === "COMMUNITY" ? (
                <DirectoryField label="Community" required error={errorFor("communityId")}>
                  {needsOptionSheet(selectableCommunities.length) ? (
                    <OptionSheetField
                      title="Community"
                      options={selectableCommunities.map((community) => ({
                        id: community.id,
                        label: community.name,
                      }))}
                      value={state.communityId}
                      onChange={(communityId) => {
                        patch({ communityId });
                        touch("communityId");
                      }}
                      clearable={false}
                      searchable
                    />
                  ) : (
                    <ChipWrap>
                      {selectableCommunities.map((community) => (
                        <DirectoryChip
                          key={community.id}
                          label={community.name}
                          active={state.communityId === community.id}
                          onPress={() => {
                            patch({ communityId: community.id });
                            touch("communityId");
                          }}
                        />
                      ))}
                    </ChipWrap>
                  )}
                </DirectoryField>
              ) : (
                <DirectoryField
                  label="Communities"
                  required
                  error={errorFor("selectedCommunityIds")}
                  hint="Pick one or more."
                >
                  {needsOptionSheet(selectableCommunities.length) ? (
                    <OptionSheetField
                      title="Communities"
                      options={selectableCommunities.map((community) => ({
                        id: community.id,
                        label: community.name,
                      }))}
                      multi
                      values={state.selectedCommunityIds}
                      onChange={(selectedCommunityIds) => {
                        touch("selectedCommunityIds");
                        patch({ selectedCommunityIds });
                      }}
                      searchable
                    />
                  ) : (
                    <ChipWrap>
                      {selectableCommunities.map((community) => {
                        const active = state.selectedCommunityIds.includes(community.id);
                        return (
                          <DirectoryChip
                            key={community.id}
                            label={community.name}
                            icon={active ? "checkmark" : undefined}
                            active={active}
                            onPress={() => {
                              touch("selectedCommunityIds");
                              patch({
                                selectedCommunityIds: active
                                  ? state.selectedCommunityIds.filter((id) => id !== community.id)
                                  : [...state.selectedCommunityIds, community.id],
                              });
                            }}
                          />
                        );
                      })}
                    </ChipWrap>
                  )}
                </DirectoryField>
              )
            ) : null}
          </Card>
        </KeyboardAwareScrollView>
        <BottomActionBar>
          {submitError ? <Notice tone="error" body={submitError} /> : null}
          <DirectoryButton
            label={editing ? "Save changes" : "Create draft profile"}
            icon={editing ? "checkmark" : "add"}
            onPress={() => void submit()}
            loading={submitting}
          />
        </BottomActionBar>
      </SafeAreaView>
    </ThemedView>
  );
}

function AudienceOption({
  title,
  detail,
  icon,
  selected,
  onPress,
}: {
  title: string;
  detail: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.audience,
        {
          borderColor: selected ? theme.brand : theme.border,
          backgroundColor: selected ? theme.brandSubtle : theme.background,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={20} color={selected ? theme.brand : theme.textSecondary} />
      <View style={styles.flex}>
        <ThemedText type="smallBold">{title}</ThemedText>
        <ThemedText style={styles.hint} themeColor="textSecondary">
          {detail}
        </ThemedText>
      </View>
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={20}
        color={selected ? theme.brand : theme.textMuted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  padded: { padding: Spacing.three },
  hint: { fontSize: 12, lineHeight: 17 },
  audiences: { gap: Spacing.two },
  audience: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
  },
  pressed: { opacity: 0.8 },
});
