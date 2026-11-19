/**
 * VehiclesRightDrawer — the Vehicles feature's right drawer (inside the
 * shared RightDrawerShell). Vehicles had no drawer before; it now groups:
 *  - on discovery (`discovery`): sorting (applied immediately; "Nearest
 *    first" asks for location the same way the sort sheet does), shortcuts
 *    into each section of the existing live "Filter Vehicles" sheet,
 *    saved searches and "Clear all filters";
 *  - the Vehicles menu: My vehicle listings / Saved vehicles / Create vehicle.
 * vehicles/_layout registers the menu-only form for every Vehicles screen.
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
import type { VehicleSort } from "../types/vehicle-types";

type IconName = ComponentProps<typeof Ionicons>["name"];

export const VEHICLE_SORTS: { value: VehicleSort; label: string }[] = [
  { value: "NEWEST", label: "Newest first" },
  { value: "PRICE_ASC", label: "Lowest price" },
  { value: "PRICE_DESC", label: "Highest price" },
  { value: "DISTANCE", label: "Nearest first" },
];

/** Section titles of the "Filter Vehicles" sheet (scroll targets). */
const FILTER_SECTIONS: { section: string; icon: IconName }[] = [
  { section: "Vehicle type", icon: "car-outline" },
  { section: "Make & model", icon: "construct-outline" },
  { section: "Price range", icon: "pricetag-outline" },
  { section: "Model year", icon: "calendar-outline" },
  { section: "Mileage", icon: "speedometer-outline" },
  { section: "Fuel type", icon: "flash-outline" },
  { section: "Additional filters", icon: "options-outline" },
  { section: "Location & community", icon: "location-outline" },
];

const MENU: { key: string; label: string; icon: IconName; route: string; prefix: string }[] = [
  { key: "my", label: "My vehicle listings", icon: "person-outline", route: "/(app)/vehicles/my", prefix: "/vehicles/my" },
  { key: "saved", label: "Saved vehicles", icon: "bookmark-outline", route: "/(app)/vehicles/saved", prefix: "/vehicles/saved" },
  { key: "create", label: "Create vehicle", icon: "add-circle-outline", route: "/(app)/vehicles/create", prefix: "/vehicles/create" },
];

export interface VehiclesDrawerDiscovery {
  sort: VehicleSort;
  onSort: (sort: VehicleSort) => void;
  activeFilters: number;
  onOpenFilters: (section: string) => void;
  onClearFilters: () => void;
  onOpenSavedSearches: () => void;
}

export function VehiclesRightDrawer({ discovery }: { discovery?: VehiclesDrawerDiscovery }) {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();

  return (
    <>
      <DrawerHeader title="Vehicles" icon="car-outline" />
      <DrawerBody>
        {discovery ? (
          <>
            <DrawerSection title="Sort by">
              {VEHICLE_SORTS.map((option) => (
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
              {FILTER_SECTIONS.map((item) => (
                <DrawerItem
                  key={item.section}
                  label={item.section}
                  icon={item.icon}
                  onPress={() => {
                    close();
                    discovery.onOpenFilters(item.section);
                  }}
                />
              ))}
              <DrawerItem
                label="Saved searches"
                icon="albums-outline"
                onPress={() => {
                  close();
                  discovery.onOpenSavedSearches();
                }}
              />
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
        <DrawerSection title="Vehicles menu">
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
