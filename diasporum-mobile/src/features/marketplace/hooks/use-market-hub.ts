/**
 * useMarketHub — the Market tab's hub data: one section per enabled
 * marketplace module, each showing the number of active listings. Sections
 * always render (the hub is a directory); a failed fetch just leaves the
 * count unavailable.
 *
 * Count sources differ per API: Property/Vehicle/Directory pages carry a
 * real `totalCount`; Shop/Jobs/Services/Spare-Bag pages don't — those fetch
 * a capped page and report the count as an estimate ("50+") when another
 * page exists.
 */

import { useEffect, useMemo, useState } from "react";
import type { ComponentProps } from "react";

import type { Ionicons } from "@expo/vector-icons";

import type { ApiClient } from "@/core/api/api-client";
import { useSession } from "@/core/session/session-provider";
import { isCommunityModuleEnabled } from "@/core/session/community-capabilities";
import type { CommunityModuleKey } from "@/features/communities/types/community-types";
import { createDirectoryApi } from "@/features/business-directory/services/directory-api";
import { createEventApi } from "@/features/events/services/event-api";
import { createShopApi, type ShopApi } from "@/features/shop/services/shop-api";
import { useMarket } from "@/features/shop/services/use-market";

export interface HubCount {
  value: number;
  /** true when the page API has no total — count is a lower bound ("50+"). */
  estimated: boolean;
}

export type HubAccentKey = "shop" | "events" | "businesses";

export interface HubSection {
  key: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  title: string;
  subtitle: string;
  /** Feature index route — the "See all" target. */
  route: string;
  /** Per-section tint for the icon chip, count and "See all". */
  accent: HubAccentKey;
  /** Noun used for the count label — "24 products", "8 providers". */
  countNoun: string;
  /** undefined while loading, null when the fetch failed. */
  count: HubCount | null | undefined;
}

/** Page size for count estimates on APIs without a totalCount field. */
const COUNT_FETCH_SIZE = 50;

type HubContext = { client: ApiClient; shop: ShopApi; marketCountryId: string | null };

/** Count from a cursor page that carries no total — lower bound when a
 *  next page exists. */
function pageEstimate<T>(page: { items: T[]; nextCursor: string | null }): HubCount {
  return { value: page.items.length, estimated: page.nextCursor != null };
}

interface HubDef {
  key: HubAccentKey;
  module: CommunityModuleKey;
  icon: ComponentProps<typeof Ionicons>["name"];
  title: string;
  subtitle: string;
  route: string;
  accent: HubAccentKey;
  countNoun: string;
  /** Set when the section needs the resolved market before fetching. */
  needsMarket?: boolean;
  load: (ctx: HubContext) => Promise<HubCount>;
}

const SECTION_DEFS: HubDef[] = [
  {
    key: "shop",
    module: "SHOP_MARKETPLACE",
    icon: "bag-outline",
    title: "Shopping",
    subtitle: "Products from sellers in your market",
    route: "/(app)/shop",
    accent: "shop",
    countNoun: "products",
    needsMarket: true,
    load: async ({ shop, marketCountryId }) => {
      if (!marketCountryId) return { value: 0, estimated: false };
      const page = await shop.search(
        { marketCountryId, sort: "NEWEST" },
        undefined,
        COUNT_FETCH_SIZE,
      );
      return pageEstimate(page);
    },
  },
  {
    key: "events",
    module: "EVENTS",
    icon: "calendar-outline",
    title: "Events",
    subtitle: "Gatherings and activities near you",
    route: "/(app)/events",
    accent: "events",
    countNoun: "events",
    load: async ({ client }) => {
      const page = await createEventApi(client).discover({}, undefined, COUNT_FETCH_SIZE);
      return pageEstimate(page);
    },
  },
  {
    key: "businesses",
    module: "BUSINESS_DIRECTORY",
    icon: "storefront-outline",
    title: "Business Directory",
    subtitle: "Community-owned businesses",
    route: "/(app)/businesses",
    accent: "businesses",
    countNoun: "businesses",
    load: async ({ client }) => {
      const page = await createDirectoryApi(client).discover({}, undefined, 1);
      return { value: page.totalCount, estimated: false };
    },
  },
];

export function useMarketHub({
  reloadKey = 0,
}: { reloadKey?: number } = {}) {
  const { apiClient, session } = useSession();
  const { market, loading: marketLoading } = useMarket();
  // undefined = still loading; null = fetch failed.
  const [countsByKey, setCountsByKey] = useState<Record<string, HubCount | null>>({});

  const shop = useMemo(() => createShopApi(apiClient), [apiClient]);
  const access = session?.access;

  const enabledDefs = useMemo(
    () => SECTION_DEFS.filter((d) => isCommunityModuleEnabled(access, d.module)),
    [access],
  );

  // Sections that don't need the resolved shop market.
  useEffect(() => {
    const ctx: HubContext = { client: apiClient, shop, marketCountryId: null };
    let cancelled = false;
    for (const def of enabledDefs) {
      if (def.needsMarket) continue;
      def
        .load(ctx)
        .then((count) => {
          if (!cancelled) {
            setCountsByKey((prev) => ({ ...prev, [def.key]: count }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCountsByKey((prev) => ({ ...prev, [def.key]: null }));
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [apiClient, shop, enabledDefs, reloadKey]);

  // The shop section waits for the market to resolve (needs marketCountryId).
  const marketCountryId = market?.countryId ?? null;
  useEffect(() => {
    const shopDef = enabledDefs.find((d) => d.needsMarket);
    if (!shopDef || marketLoading) return;
    let cancelled = false;
    shopDef
      .load({ client: apiClient, shop, marketCountryId })
      .then((count) => {
        if (!cancelled) {
          setCountsByKey((prev) => ({ ...prev, [shopDef.key]: count }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCountsByKey((prev) => ({ ...prev, [shopDef.key]: null }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, shop, enabledDefs, marketCountryId, marketLoading, reloadKey]);

  return enabledDefs.map((def) => ({
    key: def.key,
    icon: def.icon,
    title: def.title,
    subtitle: def.subtitle,
    route: def.route,
    accent: def.accent,
    countNoun: def.countNoun,
    count: def.key in countsByKey ? countsByKey[def.key] : undefined,
  }));
}
