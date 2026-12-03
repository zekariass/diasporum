import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/** Public pages only — the admin console never appears here. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    { url: new URL("/", base).toString(), changeFrequency: "weekly", priority: 1 },
    { url: new URL("/events", base).toString(), changeFrequency: "daily", priority: 0.8 },
  ];
}
