import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { listAllUpcomingEvents } from "@/lib/events/api";
import { eventPath } from "@/lib/events/seo";
import { siteUrl } from "@/lib/site";

/**
 * Public pages only — the admin console never appears here. Event URLs come from the public
 * events API; with no events (or an unreachable API) /events is left out as well, because that
 * page is noindex in that state.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Built per request (the data below is cached): an API outage at build time must not freeze an
  // event-less sitemap into the deployment.
  await connection();
  const base = siteUrl();
  const events = await listAllUpcomingEvents();

  const entries: MetadataRoute.Sitemap = [{ url: new URL("/", base).toString(), changeFrequency: "weekly", priority: 1 }];
  if (events.length > 0) {
    entries.push({ url: new URL("/events", base).toString(), changeFrequency: "daily", priority: 0.8 });
    for (const event of events) {
      entries.push({
        url: new URL(eventPath(event.id), base).toString(),
        ...(event.updatedAt ? { lastModified: event.updatedAt } : {}),
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }
  }
  return entries;
}
