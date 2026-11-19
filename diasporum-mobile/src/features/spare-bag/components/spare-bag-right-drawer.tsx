/**
 * SpareBagRightDrawer — the Spare Bag feature's right drawer (inside the
 * shared RightDrawerShell). Migrated from the old local left
 * SpareBagMenuDrawer: feature sub-navigation for every Spare Bag screen.
 * Registered once in spare-bag/_layout via FeatureRightDrawerScope.
 */

import React, { type ComponentProps } from "react";
import { usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import {
  DrawerBody,
  DrawerHeader,
  DrawerItem,
  DrawerSection,
} from "@/core/navigation/right-drawer-shell";

type IconName = ComponentProps<typeof Ionicons>["name"];

const ITEMS: { key: string; label: string; icon: IconName; route: string; isActive: (p: string) => boolean }[] = [
  {
    key: "browse",
    label: "Browse Listings",
    icon: "search-outline",
    route: "/(app)/spare-bag",
    isActive: (p) => p === "/spare-bag" || p === "/spare-bag/index",
  },
  {
    key: "my",
    label: "My Spare Bag",
    icon: "briefcase-outline",
    route: "/(app)/spare-bag/my",
    isActive: (p) => p.startsWith("/spare-bag/my"),
  },
  {
    key: "saved",
    label: "Saved",
    icon: "bookmark-outline",
    route: "/(app)/spare-bag/saved",
    isActive: (p) => p.startsWith("/spare-bag/saved"),
  },
  {
    key: "requests",
    label: "Requests",
    icon: "chatbubbles-outline",
    route: "/(app)/spare-bag/contacts",
    isActive: (p) => p.startsWith("/spare-bag/contacts"),
  },
];

export function SpareBagRightDrawer() {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();
  return (
    <>
      <DrawerHeader title="Spare Bag" icon="airplane-outline" />
      <DrawerBody>
        <DrawerSection>
          {ITEMS.map((item) => (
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
      </DrawerBody>
    </>
  );
}
