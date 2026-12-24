/**
 * Inbox tab + source label helpers. The backend classifies every
 * conversation (`section`, `marketplaceKind`); the fallbacks below only keep
 * the app usable against an older server that does not send those fields.
 */

import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

import type { ThemeTokens } from '@/constants/theme';
import type {
  ConversationSection,
  ConversationView,
  MarketplaceKind,
} from '../types/messaging-types';

type IconName = ComponentProps<typeof Ionicons>['name'];

export interface KindMeta {
  label: string;
  icon: IconName;
  /** Theme token holding the accent colour; `${accent}Subtle` is its tint. */
  accent: keyof ThemeTokens;
  accentSubtle: keyof ThemeTokens;
}

/** Label, icon and category colour per marketplace source (matches CategoryBadge). */
export const MARKETPLACE_KIND_META: Record<MarketplaceKind, KindMeta> = {
  SHOP: { label: 'Shop', icon: 'bag-outline', accent: 'categoryShop', accentSubtle: 'categoryShopSubtle' },
  EVENT: { label: 'Events', icon: 'calendar-outline', accent: 'categoryEvents', accentSubtle: 'categoryEventsSubtle' },
  BUSINESS: { label: 'Business', icon: 'business-outline', accent: 'categoryProperty', accentSubtle: 'categoryPropertySubtle' },
  SERVICE: { label: 'Services', icon: 'construct-outline', accent: 'categoryServices', accentSubtle: 'categoryServicesSubtle' },
  PROPERTY: { label: 'Property', icon: 'home-outline', accent: 'categoryProperty', accentSubtle: 'categoryPropertySubtle' },
  VEHICLE: { label: 'Vehicles', icon: 'car-outline', accent: 'categoryVehicles', accentSubtle: 'categoryVehiclesSubtle' },
  JOB: { label: 'Jobs', icon: 'briefcase-outline', accent: 'categoryJobs', accentSubtle: 'categoryJobsSubtle' },
  SPARE_BAG: { label: 'Spare bag', icon: 'airplane-outline', accent: 'categorySpareBag', accentSubtle: 'categorySpareBagSubtle' },
};

const KIND_BY_CONTEXT: Record<string, MarketplaceKind> = {
  SHOP: 'SHOP', SHOP_PRODUCT: 'SHOP', SHOP_ORDER: 'SHOP',
  EVENT: 'EVENT', BUSINESS_PROFILE: 'BUSINESS', SERVICE_REQUEST: 'SERVICE',
  PROPERTY_LISTING: 'PROPERTY', VEHICLE_LISTING: 'VEHICLE', JOB_LISTING: 'JOB',
  SPARE_BAG_CONTACT: 'SPARE_BAG', SPARE_BAG_SENDER_REQUEST: 'SPARE_BAG',
};

/** Marketplace source of a conversation, or null for social ones. */
export function marketplaceKindOf(
  c: Pick<ConversationView, 'contextType' | 'section' | 'marketplaceKind'>,
): MarketplaceKind | null {
  if (c.section === 'SOCIAL') return null;
  return c.marketplaceKind ?? KIND_BY_CONTEXT[c.contextType] ?? null;
}

export function sectionOf(
  c: Pick<ConversationView, 'contextType' | 'section' | 'marketplaceKind'>,
): ConversationSection {
  if (c.section) return c.section;
  return marketplaceKindOf(c) ? 'MARKETPLACE' : 'SOCIAL';
}

/** Today: "14:32"; otherwise "19 Nov, 14:32" — used in message bubbles. */
export function formatMessageTime(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (new Date(now).toDateString() === d.toDateString()) return time;
    const day = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return `${day}, ${time}`;
  } catch {
    return d.toISOString().slice(11, 16);
  }
}

/** Day separator in a thread: "Today", "Yesterday", otherwise "19 Nov 2026". */
export function formatDayLabel(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  try {
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** True when two ISO timestamps fall on the same local day. */
export function isSameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}
