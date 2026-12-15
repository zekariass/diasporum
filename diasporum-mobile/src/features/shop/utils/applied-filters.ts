/**
 * The filters chosen in the Shop's right drawer, as the small removable chips shown on the Shop home.
 * Nothing is returned when no filter is on. The country and community pickers are not filters here:
 * they sit at the top of the screen on their own.
 */
import { conditionLabel } from "../components/shop-ui";
import type { Category } from "../types/shop-types";

export type AppliedFilterKey = "category" | "condition" | "sort";

export interface AppliedFilter {
  key: AppliedFilterKey;
  /** Chip text. */
  label: string;
  /** Screen-reader label for the remove button. */
  removeLabel: string;
}

const SORT_LABELS: Record<string, string> = {
  NEWEST: "Newest first",
  POPULAR: "Most popular",
  PRICE_ASC: "Price: low to high",
  PRICE_DESC: "Price: high to low",
};

export function appliedFilters(input: {
  categoryId: string | null;
  categories: readonly Pick<Category, "id" | "name">[];
  condition: string | null;
  sort: string;
}): AppliedFilter[] {
  const filters: AppliedFilter[] = [];
  if (input.categoryId) {
    const name = input.categories.find((c) => c.id === input.categoryId)?.name ?? "Category";
    filters.push({ key: "category", label: name, removeLabel: `Remove ${name} category filter` });
  }
  if (input.condition) {
    const label = conditionLabel(input.condition);
    filters.push({ key: "condition", label, removeLabel: `Remove ${label} condition filter` });
  }
  const sort = SORT_LABELS[input.sort];
  if (sort) filters.push({ key: "sort", label: sort, removeLabel: `Remove sort: ${sort}` });
  return filters;
}
