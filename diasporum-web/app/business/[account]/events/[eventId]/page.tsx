import type { Metadata } from "next";
import { Suspense } from "react";
import { EventEditor } from "@/components/business/event-editor";
import { CancelEvent, DeleteEvent } from "@/components/business/refund-forms";
import { Card, Notice, PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { requireAccount, requireEvent } from "@/lib/business/access";
import { canCancel, hasStarted } from "@/lib/business/event-input";
import { accountPath } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Edit event" };

type Props = PageProps<"/business/[account]/events/[eventId]">;

export default function EditEventPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditEvent {...props} />
    </Suspense>
  );
}

async function EditEvent({ params }: Props) {
  const { account: accountId, eventId } = await params;
  const account = await requireAccount(accountId);
  const stored = await requireEvent(account, eventId);
  const { event } = stored;
  const now = new Date();
  return (
    <>
      <PageHeader title="Edit event" description={event.title} back={{ href: accountPath(account.id, "events", { event: event.id }), label: "Back to the event" }} />
      <PageBody>
        {event.cancelledAt ? (
          <Notice tone="red">This event is cancelled, so it can&apos;t be changed.</Notice>
        ) : (
          <>
            {hasStarted(event, now) ? (
              <Notice tone="amber">The event has started. Only the title, the description, the cover and a higher limit can change now.</Notice>
            ) : event.status === "PUBLISHED" && (
              <Notice>People who are going hear about a new time, place or link straight away.</Notice>
            )}
            <EventEditor account={account} stored={stored} />
            {canCancel(event, now) && (
              <Card title="Cancel this event"><CancelEvent eventId={event.id} paid={stored.tickets !== null} /></Card>
            )}
            {new Date(event.startsAt) > now && stored.counts.going + stored.counts.waitlisted === 0 && (
              <Card title="Delete this event"><DeleteEvent account={account.id} eventId={event.id} /></Card>
            )}
          </>
        )}
      </PageBody>
    </>
  );
}
