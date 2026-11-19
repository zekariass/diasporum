/**
 * PropertyRightDrawer — the Properties feature's right drawer (inside the
 * shared RightDrawerShell). Replaces the old local left PropertyMenuDrawer:
 *  - menu: My properties / Create property / Saved properties ("Diasporum
 *    Feeds" moved out — global navigation now lives in the left drawer);
 *  - when the discovery screen supplies `discovery`: sorting (applied
 *    immediately) and filter shortcuts that open the existing filter sheet at
 *    the matching section (it keeps its live result count + nearby search).
 * properties/_layout registers the menu-only form for every Properties screen.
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
import type { PropertySort } from "../types/property-types";
import type { FilterSection } from "./property-filters-sheet";

type IconName = ComponentProps<typeof Ionicons>["name"];

export const PROPERTY_SORTS: { value: PropertySort; label: string }[] = [
  { value: "NEWEST", label: "Newest first" },
  { value: "PRICE_ASC", label: "Price: low to high" },
  { value: "PRICE_DESC", label: "Price: high to low" },
];

const MENU: { key: string; label: string; icon: IconName; route: string; prefix: string }[] = [
  { key: "my", label: "My properties", icon: "person-outline", route: "/(app)/properties/my", prefix: "/properties/my" },
  { key: "create", label: "Create property", icon: "add-circle-outline", route: "/(app)/properties/create", prefix: "/properties/create" },
  { key: "saved", label: "Saved properties", icon: "bookmark-outline", route: "/(app)/properties/saved", prefix: "/properties/saved" },
];

const FILTER_SHORTCUTS: { section: FilterSection; label: string; icon: IconName }[] = [
  { section: "all", label: "All filters", icon: "options-outline" },
  { section: "type", label: "Property type", icon: "home-outline" },
  { section: "price", label: "Price", icon: "pricetag-outline" },
  { section: "bedrooms", label: "Bedrooms", icon: "bed-outline" },
  { section: "location", label: "Location & distance", icon: "location-outline" },
];

export interface PropertyDrawerDiscovery {
  sort: PropertySort;
  onSort: (sort: PropertySort) => void;
  activeFilters: number;
  onOpenFilters: (section: FilterSection) => void;
  onClearFilters: () => void;
}

export function PropertyRightDrawer({ discovery }: { discovery?: PropertyDrawerDiscovery }) {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();

  return (
    <>
      <DrawerHeader title="Properties" icon="business-outline" />
      <DrawerBody>
        {discovery ? (
          <>
            <DrawerSection title="Sort by">
              {PROPERTY_SORTS.map((option) => (
                <DrawerOption
                  key={option.value}
                  label={option.label}
                  selected={discovery.sort === option.value}
                  onPress={() => discovery.onSort(option.value)}
                />
              ))}
            </DrawerSection>
            <DrawerSection
              title={discovery.activeFilters ? `Filters (${discovery.activeFilters} active)` : "Filters"}
            >
              {FILTER_SHORTCUTS.map((shortcut) => (
                <DrawerItem
                  key={shortcut.section}
                  label={shortcut.label}
                  icon={shortcut.icon}
                  onPress={() => {
                    close();
                    discovery.onOpenFilters(shortcut.section);
                  }}
                />
              ))}
              {discovery.activeFilters ? (
                <DrawerItem
                  label="Clear all filters"
                  icon="close-circle-outline"
                  onPress={() => {
                    discovery.onClearFilters();
                    close();
                  }}
                />
              ) : null}
            </DrawerSection>
          </>
        ) : null}
        <DrawerSection title="Properties menu">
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
