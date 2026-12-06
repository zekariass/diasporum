import { useEffect, useState } from 'react';

import type { ApiClient } from '@/core/api/api-client';
import type { CountryView } from '@/features/communities/types/community-types';
import { createTaxonomyApi } from '@/features/onboarding/services/taxonomy-api';

/** Countries by id, for flags and names. Stays empty if the list cannot load. */
export function useCountriesById(apiClient: ApiClient): ReadonlyMap<string, CountryView> {
  const [countries, setCountries] = useState<ReadonlyMap<string, CountryView>>(new Map());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await createTaxonomyApi(apiClient).countries({ active: true });
        if (!cancelled) setCountries(new Map((res?.items ?? []).map((c) => [c.id, c])));
      } catch {
        // Flags are decoration; the rows still work without them.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiClient]);

  return countries;
}
