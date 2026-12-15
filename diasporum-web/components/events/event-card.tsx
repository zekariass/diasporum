import Link from "next/link";
import type { PublicEvent } from "@/lib/events/types";
import { attendeesLabel, cardDate, ticketLabel, whereLabel } from "@/lib/events/format";
import { eventPath } from "@/lib/events/seo";
import { EventCover } from "./event-cover";
import { PinIcon, VideoIcon } from "./icons";

export function EventCard({ event }: { event: PublicEvent }) {
  const online = event.eventMode === "ONLINE_EXTERNAL";
  const price = ticketLabel(event.tickets);
  const going = attendeesLabel(event.attending);
  return (
    <Link
      href={eventPath(event.id)}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-white transition hover:border-brand-300 hover:shadow-lg hover:shadow-brand-900/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/30"
    >
      <EventCover coverUrl={event.coverUrl} className="aspect-[16/9] w-full" />
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-brand-700">
          <time dateTime={event.startsAt}>{cardDate(event.startsAt, event.timezone)}</time>
        </p>
        <h3 className="line-clamp-2 text-[16px] font-bold leading-snug text-ink group-hover:text-brand-700">{event.title}</h3>
        <p className="flex items-center gap-1.5 text-[13px] text-muted">
          {online ? <VideoIcon className="size-3.5 shrink-0" /> : <PinIcon className="size-3.5 shrink-0" />}
          <span className="truncate">{whereLabel(event)}</span>
        </p>
        {event.organizerName && <p className="truncate text-[13px] text-muted">By {event.organizerName}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-[13px]">
          {price && (
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 font-semibold text-brand-700">{price}</span>
          )}
          {going && <span className="text-muted">{going}</span>}
        </div>
      </div>
    </Link>
  );
}
