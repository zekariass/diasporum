/**
 * ServicesRightDrawer — the Service Marketplace's right drawer (inside the
 * shared RightDrawerShell). Migrated from the old local ServicesMenuDrawer
 * (its own shell, opened from the hero and ScreenHeader menu buttons):
 *  - feature sub-navigation ("Find help" / "Work with us");
 *  - on the home screen (`discovery`): the service category filter — the
 *    current category path, "Choose a category" (opens the cascading picker)
 *    and "Clear category".
 * services/_layout registers the menu-only form for every Services screen.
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

interface MenuItemDef {
  key: string;
  label: string;
  icon: IconName;
  route: string;
  isActive: (pathname: string) => boolean;
}

interface MenuSectionDef {
  title: string;
  items: MenuItemDef[];
}

const startsWith = (prefix: string) => (pathname: string) =>
  pathname.startsWith(prefix);

const SECTIONS: MenuSectionDef[] = [
  {
    title: "Find help",
    items: [
      {
        key: "browse",
        label: "Browse services",
        icon: "search-outline",
        route: "/(app)/services",
        isActive: (pathname) =>
          pathname === "/services" || pathname === "/services/index",
      },
      {
        key: "request",
        label: "Post a request",
        icon: "add-circle-outline",
        route: "/(app)/services/requests/create",
        isActive: startsWith("/services/requests/create"),
      },
      {
        key: "my-jobs",
        label: "My requests",
        icon: "document-text-outline",
        route: "/(app)/services/requests/mine",
        isActive: startsWith("/services/requests/mine"),
      },
      {
        key: "providers",
        label: "Browse providers",
        icon: "people-outline",
        route: "/(app)/services/providers",
        isActive: (pathname) => pathname === "/services/providers",
      },
    ],
  },
  {
    title: "Work with us",
    items: [
      {
        key: "offer",
        label: "My provider profiles",
        icon: "storefront-outline",
        route: "/(app)/services/providers/mine",
        isActive: startsWith("/services/providers/mine"),
      },
      {
        key: "become-provider",
        label: "Become a provider",
        icon: "person-add-outline",
        route: "/(app)/services/providers/create",
        isActive: startsWith("/services/providers/create"),
      },
      {
        key: "find-work",
        label: "Find work",
        icon: "megaphone-outline",
        route: "/(app)/services/requests/discover",
        isActive: startsWith("/services/requests/discover"),
      },
      {
        key: "responses",
        label: "My responses",
        icon: "chatbubbles-outline",
        route: "/(app)/services/responses",
        isActive: startsWith("/services/responses"),
      },
      {
        key: "leads",
        label: "Purchased leads",
        icon: "key-outline",
        route: "/(app)/services/leads",
        isActive: startsWith("/services/leads"),
      },
    ],
  },
];

export interface ServicesDrawerDiscovery {
  /** Selected category path labels, root first ([] = none). */
  categoryPath: string[];
  onPickCategory: () => void;
  onClearCategory: () => void;
}

export function ServicesRightDrawer({ discovery }: { discovery?: ServicesDrawerDiscovery }) {
  const router = useRouter();
  const pathname = usePathname();
  const { close } = useNavigationDrawers();

  return (
    <>
      <DrawerHeader title="Services" icon="construct-outline" />
      <DrawerBody>
        {discovery ? (
          <DrawerSection
            title={
              discovery.categoryPath.length
                ? `Category: ${discovery.categoryPath.join(" › ")}`
                : "Category"
            }
          >
            <DrawerItem
              label={discovery.categoryPath.length ? "Change category" : "Choose a category"}
              icon="grid-outline"
              onPress={() => {
                close();
                discovery.onPickCategory();
              }}
            />
            {discovery.categoryPath.length ? (
              <DrawerItem
                label="Clear category"
                icon="close-circle-outline"
                onPress={() => {
                  discovery.onClearCategory();
                  close();
                }}
              />
            ) : null}
          </DrawerSection>
        ) : null}
        {SECTIONS.map((section) => (
          <DrawerSection key={section.title} title={section.title}>
            {section.items.map((item) => (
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
        ))}
      </DrawerBody>
    </>
  );
}
