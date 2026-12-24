/**
 * The backend gives a product without variants one implicit variant named
 * "Default". That name means nothing to a buyer or seller, so it is hidden.
 */
export function shownVariantLabel(label: string | null | undefined): string | null {
  const trimmed = label?.trim();
  if (!trimmed || trimmed.toLowerCase() === "default") return null;
  return trimmed;
}
