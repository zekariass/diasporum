import type { Metadata } from "next";
import { Suspense } from "react";
import { EventEditor } from "@/components/business/event-editor";
import { NotYourRole } from "@/components/business/no-shop";
import { PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { managesEvents, requireAccount } from "@/lib/business/access";
import { accountPath } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Create event" };

type Props = PageProps<"/business/[account]/events/new">;

export default function NewEventPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewEvent {...props} />
    </Suspense>
  );
}

async function NewEvent({ params }: Props) {
  const account = await requireAccount((await params).account);
  if (!managesEvents(account)) return <NotYourRole title="Create event" what="events" />;
  return (
    <>
      <PageHeader title="Create event" description={`For ${account.role ? account.name : "yourself"}`} back={{ href: accountPath(account.id, "events"), label: "All events" }} />
      <PageBody>
        <EventEditor account={account} stored={null} />
      </PageBody>
    </>
  );
}
