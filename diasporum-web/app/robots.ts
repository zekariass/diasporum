import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/**
 * Public crawl policy. The admin console is deliberately NOT listed here — a Disallow line
 * would advertise its path. Console responses carry `X-Robots-Tag: noindex` and noindex
 * metadata instead (see proxy.ts and app/admin-console/layout.tsx).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: new URL("/sitemap.xml", siteUrl()).toString(),
  };
}
