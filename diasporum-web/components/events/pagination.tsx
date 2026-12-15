import Link from "next/link";
import { eventsHref, type DiscoveryParams } from "@/lib/events/discovery";
import type { PublicEventsPage } from "@/lib/events/types";

const BTN =
  "inline-flex items-center rounded-full border border-line bg-white px-5 py-2.5 text-sm font-semibold text-ink-soft transition hover:border-brand-300 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/30";

/**
 * The API pages by cursor, so there is "next" and "back to the first page" (plain links, usable
 * without JavaScript and shareable). The browser's back button goes one page back.
 */
export function EventsPagination({ params, data }: { params: DiscoveryParams; data: PublicEventsPage }) {
  if (!data.nextCursor && !params.cursor) return null;
  return (
    <nav aria-label="Pagination" className="mt-10 flex items-center justify-center gap-3">
      {params.cursor && (
        <Link href={eventsHref(params, { cursor: null })} className={BTN}>
          Back to the first page
        </Link>
      )}
      {data.nextCursor && (
        <Link rel="next" href={eventsHref(params, { cursor: data.nextCursor })} className={BTN}>
          More events
        </Link>
      )}
    </nav>
  );
}
