/**
 * Where tapping an in-app notification goes, and how each type is presented.
 *
 * Routing keys off the backend's (type, targetType) pair. Targets the app has
 * no screen for — or whose content is gone (a removed post, a comment) — return
 * null: the row is still marked read, it just doesn't navigate.
 *
 * Target types produced by the backend:
 *   USER, FEED_POST, FEED_COMMENT, CONVERSATION, EVENT, COMMUNITY,
 *   MATCHMAKING_MATCH, MATCHMAKING_PROFILE (the liker's candidate handle),
 *   SHOP_ORDER (buyer's order id), SELLER_ORDER (seller order id, seller side),
 *   SHOP (seller side; the id is not needed), BILLING_SUBSCRIPTION,
 *   CHAT_ROOM (a group chat: GROUP_INVITE opens the invite, the other group
 *   types open the conversation; hidden while group chats are switched off).
 */

import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";

import type { ThemeTokens } from "@/constants/theme";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";
import type { NotificationView } from "../types/notification-types";

const SELLER_HOME = "/(app)/shop/seller";

const TARGET_ROUTES: Record<string, (id: string) => string | null> = {
  USER: (id) => `/(app)/people/${id}`,
  FEED_POST: (id) => `/(app)/posts/${id}`,
  CONVERSATION: (id) => `/(app)/messages/${id}`,
  EVENT: (id) => `/(app)/events/${id}`,
  COMMUNITY: (id) => `/(app)/community/${id}`,
  MATCHMAKING_MATCH: (id) => `/(app)/matchmaking/matches/${id}`,
  MATCHMAKING_PROFILE: (id) => `/(app)/matchmaking/profile/${id}`,
  SHOP_ORDER: (id) => `/(app)/shop/orders/${id}`,
  SELLER_ORDER: () => SELLER_HOME,
  BILLING_SUBSCRIPTION: () => "/(app)/billing",
};

/** Targets that need no id. */
const ID_FREE_TARGETS = new Set(["SHOP", "SELLER_ORDER", "BILLING_SUBSCRIPTION"]);

export function notificationRoute(
  n: Pick<NotificationView, "type" | "targetType" | "targetId">,
): string | null {
  const { type, targetType, targetId } = n;
  if (!targetType) return null;
  // A moderation removal points at content that no longer exists.
  if (type === "MODERATION" && (targetType === "FEED_POST" || targetType === "FEED_COMMENT")) {
    return null;
  }
  if (targetType === "SHOP") return SELLER_HOME;
  if (!targetId && !ID_FREE_TARGETS.has(targetType)) return null;
  const id = encodeURIComponent(targetId ?? "");
  // Ticketing: a purchase opens the wallet, a payout opens the event's sales.
  if (targetType === "EVENT") {
    if (type === "EVENT_TICKET_PURCHASED") return "/(app)/events/tickets";
    if (type === "EVENT_PAYOUT") return `/(app)/events/sales/${id}`;
  }
  // Group chats: an invitee can only open the invite; members the conversation.
  if (targetType === "CHAT_ROOM") {
    if (!FEATURE_FLAGS.groupChats) return null;
    return type === "GROUP_INVITE" ? `/(app)/groups/invite/${id}` : `/(app)/groups/${id}`;
  }
  const route = TARGET_ROUTES[targetType];
  return route ? route(id) : null;
}

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Icon per notification type (Ionicons names). */
export function notificationIcon(type: string): IconName {
  switch (type) {
    case "FOLLOW":
      return "person-add";
    case "COMMENT":
      return "chatbubble";
    case "REPLY":
      return "return-down-forward";
    case "REACTION":
      return "heart";
    case "DM_MESSAGE":
      return "chatbubble-ellipses";
    case "DM_REQUEST":
      return "mail-unread";
    case "GROUP_MESSAGE":
      return "chatbubbles";
    case "GROUP_MENTION":
      return "at";
    case "GROUP_INVITE":
    case "GROUP_ADDED":
      return "people";
    case "MODERATION":
      return "shield-checkmark";
    case "BILLING_RENEWAL_REMINDER":
      return "card";
    default:
      if (type.startsWith("EVENT_")) return "calendar";
      if (type.startsWith("MATCHMAKING_")) return "sparkles";
      if (type.startsWith("MARKETPLACE_")) return "bag-handle";
      return "notifications";
  }
}

export type NotificationTone =
  | "brand"
  | "info"
  | "like"
  | "event"
  | "shop"
  | "premium"
  | "warning"
  | "neutral";

/** Colour family per notification type; resolved to theme tokens by {@link toneColors}. */
export function notificationTone(type: string): NotificationTone {
  switch (type) {
    case "FOLLOW":
    case "DM_MESSAGE":
    case "DM_REQUEST":
    case "GROUP_MESSAGE":
    case "GROUP_MENTION":
    case "GROUP_INVITE":
    case "GROUP_ADDED":
      return "brand";
    case "COMMENT":
    case "REPLY":
      return "info";
    case "REACTION":
      return "like";
    case "MODERATION":
      return "warning";
    case "BILLING_RENEWAL_REMINDER":
      return "premium";
    default:
      if (type.startsWith("EVENT_")) return "event";
      if (type.startsWith("MATCHMAKING_")) return "like";
      if (type.startsWith("MARKETPLACE_")) return "shop";
      return "neutral";
  }
}

export function toneColors(tone: NotificationTone, theme: ThemeTokens): { fg: string; bg: string } {
  switch (tone) {
    case "brand":
      return { fg: theme.brand, bg: theme.brandSubtle };
    case "info":
      return { fg: theme.info, bg: theme.infoSubtle };
    case "like":
      return { fg: theme.like, bg: theme.categoryHelpSubtle };
    case "event":
      return { fg: theme.categoryEvents, bg: theme.categoryEventsSubtle };
    case "shop":
      return { fg: theme.categoryShop, bg: theme.categoryShopSubtle };
    case "premium":
      return { fg: theme.premium, bg: theme.premiumSubtle };
    case "warning":
      return { fg: theme.warning, bg: theme.warningSubtle };
    default:
      return { fg: theme.categoryGeneral, bg: theme.categoryGeneralSubtle };
  }
}
