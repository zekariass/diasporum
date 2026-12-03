/**
 * Resolves the signed-in user's origin country (the "back home" country) as a
 * CountryView — name, iso2, flagEmoji. Results are cached per country id so
 * the header and strip don't refetch on remount.
 *
 * The cache is read only in the state initializer and the fetch effect —
 * never during render: mutable external reads in the render body are exactly
 * what the React Compiler can mis-memoize.
 */

import { useEffect, useState } from "react";

import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import type { CountryView } from "@/features/communities/types/community-types";
import { useSession } from "@/core/session/session-provider";

const cache = new Map<string, CountryView | null>();

/** Any country id → CountryView (name, iso2, flagEmoji), shared cache. */
export function useCountry(
  countryId: string | null | undefined,
): CountryView | null {
  const { apiClient } = useSession();
  // Last fetch result, keyed by the country it resolved — a stale result for
  // a previous id is ignored during render rather than reset in an effect.
  const [{ forId, value }, setFetched] = useState<{
    forId: string | null;
    value: CountryView | null;
  }>(() =>
    countryId != null && cache.has(countryId)
      ? { forId: countryId, value: cache.get(countryId) ?? null }
      : { forId: null, value: null },
  );

  useEffect(() => {
    if (!countryId || cache.has(countryId)) return;
    let cancelled = false;
    createTaxonomyApi(apiClient)
      .country(countryId)
      .then((c) => {
        cache.set(countryId, c);
        if (!cancelled) setFetched({ forId: countryId, value: c });
      })
      .catch(() => {
        cache.set(countryId, null);
      });
    return () => {
      cancelled = true;
    };
  }, [countryId, apiClient]);

  if (!countryId) return null;
  return forId === countryId ? value : null;
}

export function useHomeCountry(): CountryView | null {
  const { session } = useSession();
  return useCountry(session?.profile?.originCountryId ?? null);
}
