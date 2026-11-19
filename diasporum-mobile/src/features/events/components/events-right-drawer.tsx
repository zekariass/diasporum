/**
 * EventsRightDrawer — the Events feature's right drawer (inside the shared
 * RightDrawerShell):
 *  - feature navigation: Discover, Saved, My events, Tickets, My orders,
 *    Create event (same destinations as the events bottom nav + more);
 *  - when Discover supplies `discovery`: the discovery filters (migrated from
 *    the old local left EventFilterDrawer) as a draft, applied with
 *    "Show events";
 *  - for platform admins only: Ticketing admin (payouts + payout accounts).
 * events/_layout registers the navigation-only form for every Events screen.
 */

import React, { useState, type ComponentProps } from "react";
import { usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { usePlatformAdmin } from "@/core/admin/use-platform-admin";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import {
  DrawerBody,
  DrawerButton,
  DrawerFooter,
  DrawerHeader,
  DrawerItem,
  DrawerOption,
  DrawerSection,
} from "@/core/navigation/right-drawer-shell";
import type { EventCategory } from "../types/event-types";
import {
  DATE_OPTIONS,
  EMPTY_FILTER_SELECTION,
  MODE_OPTIONS,
  SCOPE_OPTIONS,
  type EventFilterSelection,
} from "./event-filter-drawer";

type IconName = ComponentProps<typeof Ionicons>["name"];

const NAV: { key: string; label: string; icon: IconName; route: string; isActive: (p: string) => boolean }[] = [
  { key: "discover", label: "Discover", icon: "compass-outline", route: "/(app)/events", isActive: (p) => p === "/events" || p === "/events/index" },
  { key: "saved", label: "Saved events", icon: "heart-outline", route: "/(app)/events/saved", isActive: (p) => p.startsWith("/events/saved") },
  { key: "my", label: "My events", icon: "calendar-outline", route: "/(app)/events/my", isActive: (p) => p.startsWith("/events/my") },
  { key: "tickets", label: "My tickets", icon: "ticket-outline", route: "/(app)/events/tickets", isActive: (p) => p.startsWith("/events/tickets") },
  { key: "orders", label: "My orders", icon: "receipt-outline", route: "/(app)/events/orders", isActive: (p) => p.startsWith("/events/orders") },
  { key: "create", label: "Create event", icon: "add-circle-outline", route: "/(app)/events/create", isActive: (p) => p.startsWith("/events/create") },
];

export interface EventsDrawerDiscovery {
  selection: EventFilterSelection;
  categories: EventCategory[];
  onApply: (selection: EventFilterSelection) => void;
}

export function EventsRightDrawer({ discovery }: { discovery?: EventsDrawerDiscovery }) {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();
  const isAdmin = usePlatformAdmin();
  const [draft, setDraft] = useState<EventFilterSelection>(
    discovery?.selection ?? EMPTY_FILTER_SELECTION,
  );

  return (
    <>
      <DrawerHeader title="Events" icon="calendar-outline" />
      <DrawerBody>
        <DrawerSection title="Events menu">
          {NAV.map((item) => (
            <DrawerItem
              key={item.key}
              label={item.label}
              icon={item.icon}
              active={item.isActive(pathname)}
              onPress={() => {
                close();
                router.push(item.route as never);
              }}
            />
          ))}
        </DrawerSection>
        {isAdmin ? (
          <DrawerSection title="Admin">
            <DrawerItem
              label="Ticketing admin"
              icon="shield-checkmark-outline"
              active={pathname.startsWith("/events/admin")}
              onPress={() => {
                close();
                router.push("/(app)/events/admin" as never);
              }}
            />
          </DrawerSection>
        ) : null}
        {discovery ? (
          <>
            <DrawerSection title="Date">
              {DATE_OPTIONS.map(([value, text]) => (
                <DrawerOption
                  key={value}
                  label={text}
                  selected={draft.date === value}
                  onPress={() => setDraft((d) => ({ ...d, date: value }))}
                />
              ))}
            </DrawerSection>
            <DrawerSection title="Format">
              {MODE_OPTIONS.map(([value, text]) => (
                <DrawerOption
                  key={value}
                  label={text}
                  selected={draft.mode === value}
                  onPress={() => setDraft((d) => ({ ...d, mode: value }))}
                />
              ))}
            </DrawerSection>
            <DrawerSection title="Visibility">
              {SCOPE_OPTIONS.map(([value, text]) => (
                <DrawerOption
                  key={value}
                  label={text}
                  selected={draft.scope === value}
                  onPress={() => setDraft((d) => ({ ...d, scope: value }))}
                />
              ))}
            </DrawerSection>
            <DrawerSection title="Category">
              <DrawerOption
                label="All categories"
                selected={draft.categoryId === null}
                onPress={() => setDraft((d) => ({ ...d, categoryId: null }))}
              />
              {discovery.categories.map((category) => (
                <DrawerOption
                  key={category.id}
                  label={category.displayName}
                  selected={draft.categoryId === category.id}
                  onPress={() => setDraft((d) => ({ ...d, categoryId: category.id }))}
                />
              ))}
            </DrawerSection>
          </>
        ) : null}
      </DrawerBody>
      {discovery ? (
        <DrawerFooter>
          <DrawerButton
            label="Clear all"
            accessibilityLabel="Clear all filters"
            variant="secondary"
            onPress={() => setDraft(EMPTY_FILTER_SELECTION)}
          />
          <DrawerButton
            label="Show events"
            accessibilityLabel="Apply filters"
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
