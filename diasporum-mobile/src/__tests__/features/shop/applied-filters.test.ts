import { appliedFilters } from "@/features/shop/utils/applied-filters";

const categories = [{ id: "cat-1", name: "Clothing" }];
const none = { categoryId: null, categories, condition: null, sort: "RELEVANCE" };

describe("appliedFilters", () => {
  it("is empty when nothing is applied", () => {
    expect(appliedFilters(none)).toEqual([]);
  });

  it("names the category and describes condition and sort", () => {
    expect(appliedFilters({ categoryId: "cat-1", categories, condition: "LIKE_NEW", sort: "PRICE_DESC" })).toEqual([
      { key: "category", label: "Clothing", removeLabel: "Remove Clothing category filter" },
      { key: "condition", label: "Like new", removeLabel: "Remove Like new condition filter" },
      { key: "sort", label: "Price: high to low", removeLabel: "Remove sort: Price: high to low" },
    ]);
  });

  it("still shows a category chip before the category list has loaded", () => {
    expect(appliedFilters({ ...none, categoryId: "cat-9", categories: [] })[0].label).toBe("Category");
  });

  it("ignores an unknown sort", () => {
    expect(appliedFilters({ ...none, sort: "SOMETHING_NEW" })).toEqual([]);
  });
});
