import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/**
 * Public crawl policy. The admin console is deliberately NOT listed here — a Disallow line
 * would advertise its path. Console responses carry `X-Robots-Tag: noindex` and noindex
 * metadata instead (see proxy.ts and app/admin-console/layout.tsx).
 *
 * Shared-post links (`/p/{id}`) are disallowed: every one is the same members-only stub, so there
 * is nothing to index (the pages are noindex as well). The business dashboard (`/business`) is for
 * signed-in members only.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/p/", "/business"] },
    sitemap: new URL("/sitemap.xml", siteUrl()).toString(),
  };
}
