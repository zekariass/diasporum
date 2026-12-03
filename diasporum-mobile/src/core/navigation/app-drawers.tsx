/**
 * AppDrawers — mounts the app drawers once (inside NavigationDrawerProvider):
 *   FeatureDrawer (left, global nav) · RightDrawerHost (current feature's
 *   drawer) · CommunityDrawer (community switching).
 * The single openDrawer value keeps them mutually exclusive. Mounted after
 * the app content so drawers present above sheets/modals opened by screens.
 */

import React from "react";

import { CommunityDrawer } from "@/features/feed/components/community-drawer";
import { useNavigationDrawers } from "./drawer-context";
import { FeatureDrawer } from "./feature-drawer";
import { RightDrawerHost } from "./right-drawer-shell";

export function AppDrawers() {
  const { openDrawer, openCommunity, close } = useNavigationDrawers();
  return (
    <>
      <FeatureDrawer
        visible={openDrawer === "left"}
        onClose={close}
        onSwitchCommunity={openCommunity}
      />
      <RightDrawerHost />
      <CommunityDrawer visible={openDrawer === "community"} onClose={close} />
    </>
  );
}
