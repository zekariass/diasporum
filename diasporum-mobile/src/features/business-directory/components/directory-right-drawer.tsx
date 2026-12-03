/**
 * DirectoryRightDrawer — the Business Directory's right drawer (inside the
 * shared RightDrawerShell). On the directory home it offers quick sorting,
 * audience, trust and category options (applied immediately, mirroring the
 * filter sheet) plus a shortcut to the full filter sheet; on every directory
 * screen it carries the directory menu (Saved / Manage / Create).
 * businesses/_layout registers the menu-only form for every directory screen.
 */

import React, { type ComponentProps } from "react";
import { usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import {
  DrawerBody,
  DrawerHeader,
  DrawerItem,
  DrawerOption,
  DrawerSection,
} from "@/core/navigation/right-drawer-shell";
import type { BusinessCategory } from "../types/directory-types";

type IconName = ComponentProps<typeof Ionicons>["name"];

const MENU: { key: string; label: string; icon: IconName; route: string; prefix: string }[] = [
  { key: "saved", label: "Saved businesses", icon: "bookmark-outline", route: "/(app)/businesses/saved", prefix: "/businesses/saved" },
  { key: "manage", label: "My business profiles", icon: "briefcase-outline", route: "/(app)/businesses/manage", prefix: "/businesses/manage" },
  { key: "create", label: "Create business profile", icon: "add-circle-outline", route: "/(app)/businesses/create", prefix: "/businesses/create" },
];

export interface DirectoryDrawerDiscovery {
  sort: "newest" | "distance" | "relevant";
  onSort: (sort: "newest" | "distance" | "relevant") => void;
  /** Null when the viewer has no active community (no "My community" option). */
  communityOnly: boolean | null;
  onCommunityOnly: (value: boolean) => void;
  verifiedOnly: boolean;
  onVerifiedOnly: (value: boolean) => void;
  categories: BusinessCategory[];
  categoryId: string | null;
  onCategory: (id: string | null) => void;
  /** Opens the full filter sheet (location, radius, city …). */
  onOpenFilters?: () => void;
  /** Number of active filters, shown on the shortcut. */
  activeFilterCount?: number;
}

export function DirectoryRightDrawer({ discovery }: { discovery?: DirectoryDrawerDiscovery }) {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();

  return (
    <>
      <DrawerHeader title="Businesses" icon="storefront-outline" />
      <DrawerBody>
        {discovery ? (
          <>
            {discovery.onOpenFilters ? (
              <DrawerSection>
                <DrawerItem
                  label={
                    discovery.activeFilterCount
                      ? `All filters (${discovery.activeFilterCount} active)`
                      : "All filters"
                  }
                  icon="options-outline"
                  active={Boolean(discovery.activeFilterCount)}
                  onPress={() => {
                    close();
                    discovery.onOpenFilters?.();
                  }}
                />
              </DrawerSection>
            ) : null}
            <DrawerSection title="Sort by">
              <DrawerOption label="Most relevant" selected={discovery.sort === "relevant"} onPress={() => discovery.onSort("relevant")} />
              <DrawerOption label="Newest" selected={discovery.sort === "newest"} onPress={() => discovery.onSort("newest")} />
              <DrawerOption label="Nearest to me" selected={discovery.sort === "distance"} onPress={() => discovery.onSort("distance")} />
            </DrawerSection>
            {discovery.communityOnly !== null ? (
              <DrawerSection title="Show">
                <DrawerOption label="Everything I can see" selected={!discovery.communityOnly} onPress={() => discovery.onCommunityOnly(false)} />
                <DrawerOption label="My community only" selected={discovery.communityOnly} onPress={() => discovery.onCommunityOnly(true)} />
              </DrawerSection>
            ) : null}
            <DrawerSection title="Trust">
              <DrawerOption
                label="Verified businesses only"
                selected={discovery.verifiedOnly}
                onPress={() => discovery.onVerifiedOnly(!discovery.verifiedOnly)}
              />
            </DrawerSection>
            {discovery.categories.length ? (
              <DrawerSection title="Category">
                <DrawerOption label="All categories" selected={discovery.categoryId === null} onPress={() => discovery.onCategory(null)} />
                {discovery.categories.map((category) => (
                  <DrawerOption
                    key={category.id}
                    label={category.name}
                    selected={discovery.categoryId === category.id}
                    onPress={() => discovery.onCategory(category.id)}
                  />
                ))}
              </DrawerSection>
            ) : null}
          </>
        ) : null}
        <DrawerSection title="Directory menu">
          {MENU.map((item) => (
            <DrawerItem
              key={item.key}
              label={item.label}
              icon={item.icon}
              active={pathname.startsWith(item.prefix)}
              onPress={() => {
                close();
                router.push(item.route as never);
              }}
            />
          ))}
        </DrawerSection>
      </DrawerBody>
    </>
  );
}
