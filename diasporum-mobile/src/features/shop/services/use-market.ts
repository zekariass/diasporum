import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSession } from "@/core/session/session-provider";
import { createShopApi } from "./shop-api";
import { getChosenMarket, setChosenMarket, subscribeChosenMarket } from "./market-preference";
import type { Market } from "../types/shop-types";

const isBrowsable = (m: Market) => m.marketStatus === "ACTIVE" || m.marketStatus === "BROWSING_ONLY";

/**
 * Picks the market to show: the buyer's saved choice, else the profile's country when it is an open
 * market, else the first ACTIVE one. Pure so it can be tested without React.
 */
export function pickMarket(
  markets: readonly Market[],
  chosenCountryId: string | null,
  profileCountryId: string | null | undefined,
): Market | null {
  const browsable = markets.filter(isBrowsable);
  if (!browsable.length) return null;
  return (chosenCountryId ? browsable.find((m) => m.countryId === chosenCountryId) : undefined)
    ?? (profileCountryId ? browsable.find((m) => m.countryId === profileCountryId) : undefined)
    ?? browsable.find((m) => m.marketStatus === "ACTIVE")
    ?? browsable[0];
}

/**
 * Resolves the buyer's marketplace: loads enabled markets once and picks one (see pickMarket). The
 * choice made with `selectMarket` is remembered on the device. `enabled: false` skips the request
 * for screens that were handed an explicit market.
 */
export function useMarket(options: { enabled?: boolean } = {}) {
  const enabled = options.enabled ?? true;
  const { apiClient, session } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [markets, setMarkets] = useState<Market[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const chosenId = useSyncExternalStore(subscribeChosenMarket, getChosenMarket, getChosenMarket);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMarkets(await api.markets());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load markets");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    queueMicrotask(() => void load());
  }, [enabled, load]);

  const profileCountry = session?.profile?.currentCountryId ?? session?.profile?.originCountryId;
  const market = useMemo(
    () => pickMarket(markets, chosenId, profileCountry),
    [markets, chosenId, profileCountry],
  );

  const browsable = useMemo(() => markets.filter(isBrowsable), [markets]);

  return {
    market,
    markets: browsable,
    selectMarket: setChosenMarket,
    loading: enabled && loading,
    error,
    reload: load,
  };
}

/**
 * The market a deep link names (`?market=`), or — when it names none, e.g. a sponsored product link —
 * the buyer's current market. `loading` is true only while that fallback is still being worked out.
 */
export function useResolvedMarketId(explicit?: string | null) {
  // Older links were built as ?market=undefined when no market had loaded; treat those as absent.
  const named = explicit && explicit !== "undefined" && explicit !== "null" ? explicit : null;
  const { market, loading, error, reload } = useMarket({ enabled: !named });
  return {
    marketId: named || market?.countryId || null,
    loading: !named && loading,
    error: named ? null : error,
    reload,
  };
}
