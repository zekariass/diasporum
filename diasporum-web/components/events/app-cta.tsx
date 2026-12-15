import type { AppStoreLinks } from "@/lib/site";
import { StoreButtons } from "@/components/landing/store-buttons";
import { eventAppLink } from "@/lib/events/seo";

/**
 * Where RSVPs and tickets happen: the Diasporum app. "Open in the app" deep-links into the event
 * (custom scheme) and is shown on phones and tablets; the store links are the fallback for
 * everyone who does not have the app yet. Nothing here pretends the web page can reserve a spot.
 */
export function EventAppCta({ eventId, storeLinks, ticketed }: { eventId: string; storeLinks: AppStoreLinks; ticketed: boolean }) {
  return (
    <div className="rounded-2xl border border-brand-200 bg-brand-50 p-5">
      <h2 className="text-base font-bold text-ink">{ticketed ? "Get tickets in the Diasporum app" : "RSVP in the Diasporum app"}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
        {ticketed
          ? "Tickets, payment and your entry code live in the app, so you can show them at the door."
          : "Let the organiser know you are coming and see who else from your community is going."}
      </p>
      <a
        href={eventAppLink(eventId)}
        className="mt-4 inline-flex w-full items-center justify-center rounded-full bg-brand-600 px-6 py-3 text-[15px] font-semibold text-white shadow-sm transition hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/30 lg:hidden"
      >
        Open in the app
      </a>
      <p className="mt-4 text-[13px] font-semibold text-ink-soft">Don&apos;t have it yet?</p>
      <div className="mt-2">
        <StoreButtons links={storeLinks} tone="dark" />
      </div>
    </div>
  );
}
