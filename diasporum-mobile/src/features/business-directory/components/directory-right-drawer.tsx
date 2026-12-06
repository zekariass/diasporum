/**
 * DirectoryRightDrawer — the Business Directory's right drawer (inside the
 * shared RightDrawerShell), opened with a right-edge swipe. It carries the
 * directory menu (Saved / Manage / Create) on every directory screen;
 * businesses/_layout registers it. Filtering and sorting live in the
 * directory home's filter and sort sheets, and the same menu is reachable
 * from the header's "Your business" button.
 */

import React from "react";
import { usePathname, useRouter } from "expo-router";

import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import {
  DrawerBody,
  DrawerHeader,
  DrawerItem,
  DrawerSection,
} from "@/core/navigation/right-drawer-shell";
import { DIRECTORY_MENU_ITEMS } from "./directory-menu-sheet";

const PREFIXES: Record<string, string> = {
  saved: "/businesses/saved",
  manage: "/businesses/manage",
  create: "/businesses/create",
};

const ORDER = ["saved", "manage", "create"] as const;

export function DirectoryRightDrawer() {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();

  return (
    <>
      <DrawerHeader title="Businesses" icon="storefront-outline" />
      <DrawerBody>
        <DrawerSection title="Directory menu">
          {ORDER.map((key) => {
            const item = DIRECTORY_MENU_ITEMS.find((entry) => entry.key === key);
            if (!item) return null;
            return (
              <DrawerItem
                key={item.key}
                label={item.label}
                icon={item.key === "create" ? "add-circle-outline" : item.icon}
                active={pathname.startsWith(PREFIXES[item.key])}
                onPress={() => {
                  close();
                  router.push(item.route as never);
                }}
              />
            );
          })}
        </DrawerSection>
      </DrawerBody>
    </>
  );
}
