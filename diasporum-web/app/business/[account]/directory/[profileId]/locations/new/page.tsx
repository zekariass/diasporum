import type { Metadata } from "next";
import { Suspense } from "react";
import { LocationForm } from "@/components/business/location-form";
import { NotYourRole } from "@/components/business/no-shop";
import { Card, Empty, PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { managesDirectory, planIsFull, requireAccount, requireProfile, viewerTimezone } from "@/lib/business/access";
import { timezones } from "@/lib/business/event-time";
import { draftFromLocation } from "@/lib/business/location-input";
import { accountPath } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Add location" };

type Props = PageProps<"/business/[account]/directory/[profileId]/locations/new">;

export default function NewLocationPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewLocation {...props} />
    </Suspense>
  );
}

async function NewLocation({ params }: Props) {
  const { account: accountId, profileId } = await params;
  const account = await requireAccount(accountId);
  if (!managesDirectory(account)) return <NotYourRole title="Add location" what="the directory" />;
  const [{ business, locations }, full, viewer] = await Promise.all([
    requireProfile(account, profileId), planIsFull(account, "BUSINESS_LOCATION_CREATE"), viewerTimezone(),
  ]);
  // Further shops are most often in the same timezone as the main one.
  const start = draftFromLocation(null, draftFromLocation(locations[0] ?? null, viewer).timezone);
  return (
    <>
      <PageHeader title="Add location" description={business.name} back={{ href: accountPath(account.id, "directory", { profile: business.id }), label: "Back to the profile" }} />
      <PageBody>
        {full ? (
          <Card flush>
            <Empty title="Your plan has no room for another location">Hide a location you no longer use, or contact Diasporum for a bigger plan.</Empty>
          </Card>
        ) : <LocationForm account={account.id} profileId={business.id} locationId={null} start={start} zones={timezones(start.timezone, viewer)} />}
      </PageBody>
    </>
  );
}
