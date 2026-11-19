/**
 * DirectoryRightDrawer — the Business Directory's right drawer (inside the
 * shared RightDrawerShell). The directory's filters were only inline chips;
 * the drawer gathers them in one place (applied immediately, exactly like the
 * chips they mirror): sorting, visibility, verified-only, category — plus
 * the directory menu (Saved / Manage / Create).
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
  { key: "manage", label: "Manage business profiles", icon: "briefcase-outline", route: "/(app)/businesses/manage", prefix: "/businesses/manage" },
  { key: "create", label: "Create business profile", icon: "add-circle-outline", route: "/(app)/businesses/create", prefix: "/businesses/create" },
];

export interface DirectoryDrawerDiscovery {
  sort: "newest" | "distance";
  onSort: (sort: "newest" | "distance") => void;
  /** Null when the viewer has no active community (no "My community" option). */
  communityOnly: boolean | null;
  onCommunityOnly: (value: boolean) => void;
  verifiedOnly: boolean;
  onVerifiedOnly: (value: boolean) => void;
  categories: BusinessCategory[];
  categoryId: string | null;
  onCategory: (id: string | null) => void;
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
            <DrawerSection title="Sort by">
              <DrawerOption label="Newest" selected={discovery.sort === "newest"} onPress={() => discovery.onSort("newest")} />
              <DrawerOption label="Nearest" selected={discovery.sort === "distance"} onPress={() => discovery.onSort("distance")} />
            </DrawerSection>
            {discovery.communityOnly !== null ? (
              <DrawerSection title="Show">
                <DrawerOption label="All visible" selected={!discovery.communityOnly} onPress={() => discovery.onCommunityOnly(false)} />
                <DrawerOption label="My community" selected={discovery.communityOnly} onPress={() => discovery.onCommunityOnly(true)} />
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
