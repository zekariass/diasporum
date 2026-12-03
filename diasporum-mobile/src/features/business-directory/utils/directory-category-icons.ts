/**
 * Category icon resolution for the directory category strip. icon_key is the
 * intended hook (admin-set); slug keywords are the fallback so categories
 * seeded without an icon still get a sensible glyph.
 */
import type { Ionicons } from "@expo/vector-icons";
import type { BusinessCategory } from "../types/directory-types";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/** Ordered substring rules: first match on "iconKey slug name" wins. */
const RULES: [keywords: string[], icon: IconName][] = [
  [["restaurant", "food", "cafe", "coffee", "dining", "eatery", "bakery"], "restaurant-outline"],
  [["grocery", "market", "supermarket", "butcher", "shop", "store", "retail"], "storefront-outline"],
  [["health", "clinic", "medical", "pharmacy", "doctor", "dental", "hospital"], "medkit-outline"],
  [["legal", "law", "attorney", "solicitor", "immigration"], "scale-outline"],
  [["education", "school", "tutor", "training", "course", "academy"], "school-outline"],
  [["home", "repair", "plumb", "electric", "handyman", "construction", "renovation"], "construct-outline"],
  [["beauty", "salon", "barber", "hair", "spa", "nail"], "cut-outline"],
  [["auto", "car", "vehicle", "mechanic", "garage", "taxi", "transport"], "car-outline"],
  [["finance", "account", "insurance", "tax", "money", "bank"], "cash-outline"],
  [["tech", "it", "computer", "software", "phone", "electronic"], "laptop-outline"],
  [["clean", "laundry"], "sparkles-outline"],
  [["child", "daycare", "nursery", "babysit"], "happy-outline"],
  [["pet", "vet", "animal"], "paw-outline"],
  [["fitness", "gym", "sport", "yoga"], "barbell-outline"],
  [["photo", "video", "media", "studio", "design"], "camera-outline"],
  [["event", "catering", "party", "wedding"], "calendar-outline"],
  [["travel", "flight", "tour", "shipping", "cargo", "logistic"], "airplane-outline"],
  [["fashion", "clothing", "tailor", "boutique", "apparel"], "shirt-outline"],
  [["relig", "church", "mosque", "temple", "faith"], "book-outline"],
  [["real", "estate", "property", "housing", "letting"], "home-outline"],
  [["service", "professional", "consult"], "briefcase-outline"],
];

export function categoryIcon(category: BusinessCategory | null | undefined): IconName {
  if (!category) return "storefront-outline";
  const haystack = `${category.iconKey ?? ""} ${category.slug} ${category.name}`.toLowerCase();
  for (const [keywords, icon] of RULES) {
    if (keywords.some((keyword) => haystack.includes(keyword))) return icon;
  }
  return "pricetag-outline";
}
