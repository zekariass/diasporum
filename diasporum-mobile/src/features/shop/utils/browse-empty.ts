/**
 * What Browse says when the grid is empty. The reason matters to the buyer: a search or filter
 * that matched nothing can be changed, a community with nothing yet can be widened to all
 * communities, and a market with nothing for sale needs a different country, so each case says so.
 */
import { countryInSentence } from "./country-grammar";

export interface BrowseEmptyInput {
  /** The submitted search text ("" when none). */
  query: string;
  /** The selected community's name; null/undefined for "All communities". */
  communityName?: string | null;
  /** A category, condition or sort filter from the drawer is on. */
  filtered: boolean;
  /** The market's country name, when a market is selected. */
  countryName?: string | null;
  /** The market's ISO2 code, used to pick "the" correctly. */
  countryIso2?: string | null;
}

export interface BrowseEmptyCopy {
  /** Magnifier for a search or filter that matched nothing; a storefront when the market is empty. */
  icon: "search" | "storefront-outline";
  title: string;
  message: string;
  /** Offer a button that switches the community picker to "All communities". */
  showAllCommunities?: boolean;
}

export function browseEmptyCopy({
  query, communityName, filtered, countryName, countryIso2,
}: BrowseEmptyInput): BrowseEmptyCopy {
  const q = query.trim();
  const country = countryInSentence(countryName, countryIso2);
  if (communityName) {
    if (q) {
      return {
        icon: "search",
        title: "No results",
        message: `Nothing found for "${q}" from shops linked to ${communityName}. Try all communities.`,
        showAllCommunities: true,
      };
    }
    if (filtered) {
      return {
        icon: "search",
        title: "No results",
        message: `Nothing matches these filters from shops linked to ${communityName}. Remove a filter or try all communities.`,
        showAllCommunities: true,
      };
    }
    return {
      icon: "storefront-outline",
      title: "Nothing here yet",
      message: country
        ? `No shops linked to ${communityName} have items for sale in ${country} yet. Try all communities to see everything on sale.`
        : `No shops linked to ${communityName} have items for sale yet. Try all communities to see everything on sale.`,
      showAllCommunities: true,
    };
  }
  if (q) return { icon: "search", title: "No results", message: `Nothing found for "${q}".` };
  if (filtered) {
    return {
      icon: "search",
      title: "No results",
      message: country
        ? `Nothing matches these filters in ${country}. Try removing a filter.`
        : "Nothing matches these filters. Try removing a filter.",
    };
  }
  if (country) {
    return {
      icon: "storefront-outline",
      title: `Nothing for sale in ${country} yet`,
      message: `Items from sellers who deliver to ${country} will show up here. To shop somewhere else, change the country above.`,
    };
  }
  return { icon: "storefront-outline", title: "Nothing for sale yet", message: "Check back soon." };
}
