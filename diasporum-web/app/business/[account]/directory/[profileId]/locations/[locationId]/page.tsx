import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LocationForm } from "@/components/business/location-form";
import { NotYourRole } from "@/components/business/no-shop";
import { PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { managesDirectory, requireAccount, requireProfile, viewerTimezone } from "@/lib/business/access";
import { timezones } from "@/lib/business/event-time";
import { draftFromLocation, locationName } from "@/lib/business/location-input";
import { accountPath } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Edit location" };

type Props = PageProps<"/business/[account]/directory/[profileId]/locations/[locationId]">;

export default function EditLocationPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditLocation {...props} />
    </Suspense>
  );
}

async function EditLocation({ params }: Props) {
  const { account: accountId, profileId, locationId } = await params;
  const account = await requireAccount(accountId);
  if (!managesDirectory(account)) return <NotYourRole title="Edit location" what="the directory" />;
  const { business, locations } = await requireProfile(account, profileId);
  const stored = locations.find((l) => l.id === locationId) ?? notFound();
  const viewer = await viewerTimezone();
  const start = draftFromLocation(stored, viewer);
  return (
    <>
      <PageHeader
        title="Edit location"
        description={business.name === locationName(stored) ? business.name : `${locationName(stored)}, ${business.name}`}
        back={{ href: accountPath(account.id, "directory", { profile: business.id }), label: "Back to the profile" }}
      />
      <PageBody>
        <LocationForm key={JSON.stringify(start)} account={account.id} profileId={business.id} locationId={stored.id} start={start} zones={timezones(start.timezone, viewer)} />
      </PageBody>
    </>
  );
}
