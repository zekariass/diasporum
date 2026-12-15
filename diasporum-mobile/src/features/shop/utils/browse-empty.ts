/**
 * What Browse says when the grid is empty. The reason matters to the buyer: a search or filter
 * that matched nothing can be changed, but a market with nothing for sale yet needs a different
 * country, so that case names the country instead of suggesting another search.
 */
export interface BrowseEmptyInput {
  /** The submitted search text ("" when none). */
  query: string;
  /** "My community" is on. */
  communityOnly: boolean;
  /** A category or condition filter is on. */
  filtered: boolean;
  /** The market's country name, when a market is selected. */
  countryName?: string | null;
}

export interface BrowseEmptyCopy {
  /** Magnifier for a search or filter that matched nothing; a storefront when the market is empty. */
  icon: "search" | "storefront-outline";
  title: string;
  message: string;
}

export function browseEmptyCopy({ query, communityOnly, filtered, countryName }: BrowseEmptyInput): BrowseEmptyCopy {
  const q = query.trim();
  if (communityOnly) {
    return {
      icon: "search",
      title: "No results",
      message: "No items from shops in your community yet. Turn off “My community” to see everything.",
    };
  }
  if (q) return { icon: "search", title: "No results", message: `Nothing found for "${q}".` };
  if (filtered) {
    return {
      icon: "search",
      title: "No results",
      message: countryName
        ? `Nothing matches these filters in ${countryName}. Try removing a filter.`
        : "Nothing matches these filters. Try removing a filter.",
    };
  }
  if (countryName) {
    return {
      icon: "storefront-outline",
      title: `Nothing for sale in ${countryName} yet`,
      message: `Items from sellers who deliver to ${countryName} will show up here. To shop somewhere else, change the country above.`,
    };
  }
  return { icon: "storefront-outline", title: "Nothing for sale yet", message: "Check back soon." };
}
