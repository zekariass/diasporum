import type { AppStoreLinks } from "@/lib/site";
import { StoreButtons } from "@/components/landing/store-buttons";

/** Closing band on the list page: the app is where tickets and RSVPs happen. */
export function AppPromo({ storeLinks }: { storeLinks: AppStoreLinks }) {
  return (
    <section aria-labelledby="events-app-heading" className="mt-16 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-brand-800 to-brand-950 px-6 py-10 text-white sm:px-12 sm:py-12">
      <h2 id="events-app-heading" className="text-2xl font-extrabold tracking-tight sm:text-3xl">
        RSVP and get tickets in the app
      </h2>
      <p className="mt-3 max-w-xl text-white/80">
        See which events your community is going to, reserve a spot and keep your tickets ready for the door.
      </p>
      <div className="mt-7">
        <StoreButtons links={storeLinks} tone="light" />
      </div>
    </section>
  );
}
