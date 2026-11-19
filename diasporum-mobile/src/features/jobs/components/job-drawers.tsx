/**
 * JobsRightDrawer — the Jobs feature's single right drawer, rendered inside
 * the shared RightDrawerShell by the app drawer host. It MERGES what used to
 * be two local drawers: the Jobs menu (feature sub-navigation) and — when the
 * discovery screen supplies `discovery` — every discovery filter, edited as a
 * draft and applied with "Show results". The left edge/hamburger now belongs
 * to global navigation.
 *
 * Registered via FeatureRightDrawerScope in jobs/_layout (menu only, covers
 * every Jobs screen) and useFeatureRightDrawer in jobs-screen (menu +
 * filters bound to the discovery state).
 */

import React, { useState, type ComponentProps } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import {
  DrawerBody,
  DrawerButton,
  DrawerFooter,
  DrawerHeader,
  DrawerItem,
  DrawerSection,
} from "@/core/navigation/right-drawer-shell";
import type { JobCategory } from "../types/job-types";
import { label } from "../utils/job-format";
import {
  EMPLOYMENT_TYPES,
  EMPTY_JOB_FILTERS,
  WORKPLACE_TYPES,
  type CommunityOption,
  type DatePosted,
  type JobsFilterState,
} from "./job-discovery-sheets";

const DATE_POSTED: { value: DatePosted; label: string }[] = [
  { value: "ANY", label: "Any time" },
  { value: "24H", label: "Past 24 hours" },
  { value: "7D", label: "Past week" },
  { value: "30D", label: "Past month" },
];

type IconName = ComponentProps<typeof Ionicons>["name"];

interface MenuItem {
  key: string;
  label: string;
  icon: IconName;
  route: string;
  isActive: (pathname: string) => boolean;
}

const MENU: MenuItem[] = [
  {
    key: "browse",
    label: "Browse jobs",
    icon: "search-outline",
    route: "/(app)/jobs",
    isActive: (p) => p === "/jobs" || p === "/jobs/index",
  },
  {
    key: "my",
    label: "My listings",
    icon: "briefcase-outline",
    route: "/(app)/jobs/my",
    isActive: (p) => p === "/jobs/my" || p.startsWith("/jobs/my/"),
  },
  {
    key: "applications",
    label: "My applications",
    icon: "document-text-outline",
    route: "/(app)/jobs/my-applications",
    isActive: (p) => p.startsWith("/jobs/my-applications") || p.startsWith("/jobs/application"),
  },
  {
    key: "saved",
    label: "Saved jobs",
    icon: "bookmark-outline",
    route: "/(app)/jobs/saved",
    isActive: (p) => p.startsWith("/jobs/saved"),
  },
  {
    key: "create",
    label: "Post a job",
    icon: "add-circle-outline",
    route: "/(app)/jobs/create",
    isActive: (p) => p.startsWith("/jobs/create"),
  },
];

export interface JobsDrawerDiscovery {
  filters: JobsFilterState;
  categories: JobCategory[];
  communities: CommunityOption[];
  activeCommunityId: string | null;
  onApply: (filters: JobsFilterState) => void;
}

export function JobsRightDrawer({ discovery }: { discovery?: JobsDrawerDiscovery }) {
  const theme = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();
  // Draft lives for one opening: the content mounts with the drawer.
  const [draft, setDraft] = useState<JobsFilterState>(discovery?.filters ?? EMPTY_JOB_FILTERS);
  const patch = (value: Partial<JobsFilterState>) => setDraft((current) => ({ ...current, ...value }));

  const go = (route: string) => {
    close();
    router.push(route as never);
  };

  return (
    <>
      <DrawerHeader title="Jobs" icon="briefcase-outline" />
      <DrawerBody>
        {discovery ? (
          <DrawerSection title="Filters">
            <View style={s.filters}>
              {discovery.communities.length ? (
                <Section title="Community" border={theme.border}>
                  <View style={s.chipWrap}>
                    <FilterChip
                      label="Any"
                      selected={!draft.communityId}
                      onPress={() => patch({ communityId: null })}
                    />
                    {discovery.communities.map((community) => (
                      <FilterChip
                        key={community.id}
                        label={
                          community.id === discovery.activeCommunityId
                            ? `${community.name} (active)`
                            : community.name
                        }
                        selected={draft.communityId === community.id}
                        onPress={() =>
                          patch({
                            communityId: draft.communityId === community.id ? null : community.id,
                          })
                        }
                      />
                    ))}
                  </View>
                </Section>
              ) : null}

              <Section title="City or region" border={theme.border}>
                <SheetInput
                  value={draft.city}
                  onChange={(city) => patch({ city })}
                  placeholder="Any city"
                  accessibilityLabel="Filter city"
                />
              </Section>

              <Section title="Scope" border={theme.border}>
                <View style={s.chipWrap}>
                  <FilterChip label="All scopes" selected={!draft.scope} onPress={() => patch({ scope: null })} />
                  <FilterChip
                    label="Community"
                    selected={draft.scope === "COMMUNITY"}
                    onPress={() => patch({ scope: "COMMUNITY" })}
                  />
                  <FilterChip
                    label="Country"
                    selected={draft.scope === "COUNTRY"}
                    onPress={() => patch({ scope: "COUNTRY" })}
                  />
                </View>
              </Section>

              {discovery.categories.length ? (
                <ExpandableSection
                  title="Job category"
                  border={theme.border}
                  summary={
                    discovery.categories.find((category) => category.id === draft.categoryId)
                      ?.displayName ?? "All"
                  }
                  defaultOpen={draft.categoryId !== null}
                >
                  <View style={s.chipWrap}>
                    {discovery.categories.map((category) => (
                      <FilterChip
                        key={category.id}
                        label={category.displayName}
                        selected={draft.categoryId === category.id}
                        onPress={() =>
                          patch({
                            categoryId: draft.categoryId === category.id ? null : category.id,
                          })
                        }
                      />
                    ))}
                  </View>
                </ExpandableSection>
              ) : null}

              <Section title="Employment type" border={theme.border}>
                <View style={s.chipWrap}>
                  {EMPLOYMENT_TYPES.map((type) => (
                    <FilterChip
                      key={type}
                      label={label(type)}
                      selected={draft.employmentType === type}
                      onPress={() =>
                        patch({ employmentType: draft.employmentType === type ? null : type })
                      }
                    />
                  ))}
                </View>
              </Section>

              <Section title="Work arrangement" border={theme.border}>
                <View style={s.chipWrap}>
                  {WORKPLACE_TYPES.map((type) => (
                    <FilterChip
                      key={type}
                      label={type === "ONSITE" ? "On-site" : label(type)}
                      selected={draft.workplaceType === type}
                      onPress={() =>
                        patch({ workplaceType: draft.workplaceType === type ? null : type })
                      }
                    />
                  ))}
                </View>
              </Section>

              <Section title="Salary" border={theme.border}>
                <View style={s.salaryPair}>
                  <View style={s.flex}>
                    <SheetInput
                      value={draft.salaryMin}
                      onChange={(salaryMin) => patch({ salaryMin })}
                      placeholder="Minimum"
                      accessibilityLabel="Minimum salary"
                      numeric
                    />
                  </View>
                  <View style={s.flex}>
                    <SheetInput
                      value={draft.salaryMax}
                      onChange={(salaryMax) => patch({ salaryMax })}
                      placeholder="Maximum"
                      accessibilityLabel="Maximum salary"
                      numeric
                    />
                  </View>
                </View>
              </Section>

              <Section title="Date posted" border={theme.border}>
                <View style={s.chipWrap}>
                  {DATE_POSTED.map((option) => (
                    <FilterChip
                      key={option.value}
                      label={option.label}
                      selected={draft.datePosted === option.value}
                      onPress={() => patch({ datePosted: option.value })}
                    />
                  ))}
                </View>
              </Section>
            </View>
          </DrawerSection>
        ) : null}

        <DrawerSection title="Jobs menu">
          {MENU.map((item) => (
            <DrawerItem
              key={item.key}
              label={item.label}
              icon={item.icon}
              active={item.isActive(pathname)}
              onPress={() => go(item.route)}
            />
          ))}
        </DrawerSection>
      </DrawerBody>

      {discovery ? (
        <DrawerFooter>
          <DrawerButton
            label="Clear all"
            accessibilityLabel="Clear all filters"
            variant="secondary"
            onPress={() => setDraft(EMPTY_JOB_FILTERS)}
          />
          <DrawerButton
            label="Show results"
            onPress={() => {
              discovery.onApply(draft);
              close();
            }}
          />
        </DrawerFooter>
      ) : null}
    </>
  );
}

function Section({
  title,
  border,
  children,
}: {
  title: string;
  border: string;
  children: React.ReactNode;
}) {
  return (
    <View style={[s.section, { borderBottomColor: border }]}>
      <ThemedText style={s.sectionTitle} themeColor="textSecondary">
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

/** Section whose options stay hidden behind a tap-to-expand header row. */
function ExpandableSection({
  title,
  border,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  border: string;
  /** Current value shown next to the chevron while collapsed. */
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <View style={[s.section, { borderBottomColor: border }]}>
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        style={s.sectionToggle}
      >
        <ThemedText style={s.sectionTitle} themeColor="textSecondary">
          {title}
        </ThemedText>
        <View style={s.sectionToggleRight}>
          {summary ? (
            <ThemedText style={s.sectionSummary} themeColor="textSecondary" numberOfLines={1}>
              {summary}
            </ThemedText>
          ) : null}
          <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={theme.textSecondary} />
        </View>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

function FilterChip({
  label: text,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        s.filterChip,
        {
          borderColor: selected ? theme.primary : theme.border,
          backgroundColor: selected ? theme.primarySurface : theme.background,
        },
      ]}
    >
      <ThemedText type="small" style={{ color: selected ? theme.primary : theme.text }}>
        {text}
      </ThemedText>
    </Pressable>
  );
}

function SheetInput({
  value,
  onChange,
  placeholder,
  accessibilityLabel,
  numeric = false,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  accessibilityLabel: string;
  numeric?: boolean;
}) {
  const theme = useTheme();
  return (
    <TextInput
      accessibilityLabel={accessibilityLabel}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={theme.textSecondary}
      keyboardType={numeric ? "decimal-pad" : "default"}
      style={[
        s.textInput,
        { borderColor: theme.border, backgroundColor: theme.background, color: theme.text },
      ]}
    />
  );
}

const s = StyleSheet.create({
  filters: { paddingHorizontal: Spacing.four },
  section: {
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  sectionToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  sectionToggleRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    flexShrink: 1,
  },
  sectionSummary: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  filterChip: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  textInput: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
  },
  salaryPair: { flexDirection: "row", gap: Spacing.two },
  flex: { flex: 1 },
});
