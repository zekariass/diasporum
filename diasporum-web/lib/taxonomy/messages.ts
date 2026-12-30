/** Messages for the codes `TaxonomyAdminController` returns. Unit-tested directly by Node's test runner. */
import type { MessageTable } from "../console/messages.ts";

export const TAXONOMY_MESSAGES: MessageTable = {
  INVALID_NAME: "Give the category a name of up to 100 characters.",
  INVALID_SLUG: "The slug must be lower-case letters and digits separated by single hyphens.",
  INVALID_COLOR_TOKEN: "Choose one of the listed colours.",
  INVALID_CATEGORY_CODE: "The category code must be UPPER_SNAKE_CASE starting with a letter.",
  CATEGORY_CODE_IN_USE: "Another category of this country already uses that code.",
  MODULES_REQUIRED: "Choose at least one place the category is used.",
  INVALID_MODULE: "Unknown module.",
  COUNTRY_NOT_FOUND: "That country no longer exists.",
  CATEGORY_NOT_FOUND: "That category no longer exists. Reload the list.",
};
