/**
 * Creative editor form model. Mirrors AdCampaignService.normalizeCreative and
 * requireFormatAssets, with one deliberate tightening: the call-to-action
 * link must be https, because the app only opens https ad links.
 */

import type {
  AssetRole,
  CreativeInput,
  CreativeType,
  CreativeView,
  PlacementView,
} from "../types/advertiser-types";

export interface CreativeAssetDraft {
  mediaId: string;
  role: AssetRole;
  /** Local preview for freshly uploaded files; absent for existing assets. */
  previewUri?: string;
}

export interface CreativeFormState {
  name: string;
  creativeType: CreativeType;
  format: string;
  headline: string;
  primaryText: string;
  description: string;
  callToActionCode: string | null;
  callToActionUrl: string;
  /** BCP-47-like language tag accepted by the backend, e.g. en or am-ET. */
  languageCode: string;
  assets: CreativeAssetDraft[];
  sourceType: string | null;
  sourceId: string | null;
  sourceLabel: string | null;
}

export type CreativeFormErrors = Partial<Record<keyof CreativeFormState, string>>;

export const MAX_ASSETS = 10;

export const FORMAT_LABELS: Record<string, string> = {
  NATIVE_CARD: "Feed card",
  BANNER: "Banner",
  INTERSTITIAL: "Full screen",
  CAROUSEL: "Carousel",
  VIDEO: "Video",
};

export const ROLE_LABELS: Record<AssetRole, string> = {
  PRIMARY_IMAGE: "Main image",
  PRIMARY_VIDEO: "Video",
  THUMBNAIL: "Thumbnail",
  CAROUSEL_IMAGE: "Carousel image",
  LOGO: "Logo",
};

/** Formats the campaign's placements can actually serve, in catalogue order. */
export function placeableFormats(
  placementCodes: string[],
  catalogue: PlacementView[],
): string[] {
  const formats = catalogue
    .filter((p) => placementCodes.includes(p.code))
    .map((p) => p.format);
  return Array.from(new Set(formats));
}

/** Asset roles worth offering for a format. */
export function rolesForFormat(format: string): AssetRole[] {
  switch (format) {
    case "VIDEO":
      return ["PRIMARY_VIDEO", "THUMBNAIL", "LOGO"];
    case "CAROUSEL":
      return ["CAROUSEL_IMAGE", "LOGO"];
    default:
      return ["PRIMARY_IMAGE", "LOGO"];
  }
}

export function emptyCreativeForm(format = "NATIVE_CARD"): CreativeFormState {
  return {
    name: "",
    creativeType: "DEDICATED",
    format,
    headline: "",
    primaryText: "",
    description: "",
    callToActionCode: null,
    callToActionUrl: "",
    languageCode: "",
    assets: [],
    sourceType: null,
    sourceId: null,
    sourceLabel: null,
  };
}

export function formFromCreative(c: CreativeView): CreativeFormState {
  return {
    name: c.name,
    creativeType: c.creativeType,
    format: c.format,
    headline: c.headline ?? "",
    primaryText: c.primaryText ?? "",
    description: c.description ?? "",
    callToActionCode: c.callToActionCode,
    callToActionUrl: c.callToActionUrl ?? "",
    languageCode: c.languageCode ?? "",
    assets: [...c.assets]
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((a) => ({ mediaId: a.mediaId, role: a.role })),
    sourceType: c.sourceType,
    sourceId: c.sourceId,
    sourceLabel: null,
  };
}

export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !!url.hostname && !/\s/.test(value.trim());
  } catch {
    return false;
  }
}

export function validateCreativeForm(f: CreativeFormState): CreativeFormErrors {
  const e: CreativeFormErrors = {};
  const dedicated = f.creativeType === "DEDICATED";
  const name = f.name.trim();
  if (!name) e.name = "Give this creative a name.";
  else if (name.length > 200) e.name = "Keep the name under 200 characters.";

  const headline = f.headline.trim();
  if (dedicated && !headline) e.headline = "Add a headline.";
  else if (headline.length > 300) e.headline = "Keep the headline under 300 characters.";
  if (f.primaryText.trim().length > 2000) e.primaryText = "Keep the text under 2,000 characters.";
  if (f.description.trim().length > 2000) e.description = "Keep the description under 2,000 characters.";

  const language = f.languageCode.trim();
  if (language && !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language))
    e.languageCode = "Enter a valid language code, such as en or am-ET.";

  const url = f.callToActionUrl.trim();
  if (url) {
    if (url.length > 2048 || !isHttpsUrl(url))
      e.callToActionUrl = "Enter a full https:// link.";
  } else if (dedicated && f.callToActionCode) {
    e.callToActionUrl = "Add the link this button opens.";
  }

  if (!dedicated && (!f.sourceType || !f.sourceId))
    e.sourceId = "Choose the listing to promote.";

  if (f.assets.length > MAX_ASSETS) e.assets = `Use at most ${MAX_ASSETS} files.`;
  const count = (role: AssetRole) => f.assets.filter((a) => a.role === role).length;
  switch (f.format) {
    case "VIDEO":
      if (count("PRIMARY_VIDEO") === 0) e.assets = "Add a video.";
      break;
    case "CAROUSEL":
      if (count("CAROUSEL_IMAGE") < 2) e.assets = "Add at least two carousel images.";
      break;
    case "BANNER":
    case "INTERSTITIAL":
      if (dedicated && count("PRIMARY_IMAGE") === 0) e.assets = "Add a main image.";
      break;
  }
  return e;
}

export function toCreativeInput(f: CreativeFormState): CreativeInput {
  const dedicated = f.creativeType === "DEDICATED";
  const allowed = rolesForFormat(f.format);
  return {
    name: f.name.trim(),
    creativeType: f.creativeType,
    format: f.format,
    headline: f.headline.trim() || null,
    primaryText: f.primaryText.trim() || null,
    description: f.description.trim() || null,
    callToActionCode: f.callToActionCode,
    callToActionUrl: f.callToActionUrl.trim() || null,
    languageCode: f.languageCode.trim() || null,
    attributes: {},
    // Drop assets left over from a different format so they can't fail validation.
    assets: f.assets
      .filter((a) => allowed.includes(a.role))
      .map((a) => ({ mediaId: a.mediaId, role: a.role })),
    source:
      !dedicated && f.sourceType && f.sourceId
        ? { type: f.sourceType, id: f.sourceId }
        : null,
  };
}
