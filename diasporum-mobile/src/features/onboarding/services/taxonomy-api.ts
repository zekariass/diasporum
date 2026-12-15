/**
 * Taxonomy API service — countries, languages, communities catalogue.
 * All methods are typed and use the centralized API client.
 */

import type { ApiClient } from '@/core/api/api-client';
import type {
  CountryView,
  LanguageView,
  CommunityView,
  PagedResponse,
} from '@/features/communities/types/community-types';

export function createTaxonomyApi(client: ApiClient) {
  return {
    countries(params: { search?: string; active?: boolean } = {}) {
      const q = new URLSearchParams();
      if (params.active !== undefined) q.set('active', String(params.active));
      if (params.search) q.set('search', params.search);
      q.set('size', '200');
      return client.get<PagedResponse<CountryView>>(
        `/api/v1/taxonomy/countries?${q}`,
        { authenticated: true }
      );
    },

    /** Single country by id — used for the "back home" strip + greeting. */
    country(id: string) {
      return client.get<CountryView>(`/api/v1/taxonomy/countries/${id}`, {
        authenticated: true,
      });
    },

    languages(params: { search?: string; active?: boolean } = {}) {
      const q = new URLSearchParams();
      if (params.active !== undefined) q.set('active', String(params.active));
      if (params.search) q.set('search', params.search);
      q.set('size', '200');
      return client.get<PagedResponse<LanguageView>>(
        `/api/v1/taxonomy/languages?${q}`,
        { authenticated: true }
      );
    },

    communities(params: {
      originCountryId?: string;
      /** Only communities living in this country (e.g. "Ethiopians in Canada" for Canada). */
      destinationCountryId?: string;
      search?: string;
      active?: boolean;
      page?: number;
      size?: number;
    } = {}) {
      const q = new URLSearchParams();
      if (params.active !== undefined) q.set('active', String(params.active));
      if (params.originCountryId) q.set('originCountryId', params.originCountryId);
      if (params.destinationCountryId) q.set('destinationCountryId', params.destinationCountryId);
      if (params.search) q.set('search', params.search);
      q.set('page', String(params.page ?? 0));
      q.set('size', String(params.size ?? 100));
      return client.get<PagedResponse<CommunityView>>(
        `/api/v1/taxonomy/communities?${q}`,
        { authenticated: true }
      );
    },

    /** Single community by id — catalogue detail for pickers/display rows. */
    community(id: string) {
      return client.get<CommunityView>(`/api/v1/taxonomy/communities/${id}`, {
        authenticated: true,
      });
    },

    /** All active countries — for pickers. Wraps taxonomy/countries. */
    activeCountries() {
      return this.countries({ active: true });
    },

    /** All active languages — for pickers. */
    activeLanguages() {
      return this.languages({ active: true });
    },
  };
}

export type TaxonomyApi = ReturnType<typeof createTaxonomyApi>;
