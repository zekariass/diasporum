import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { changeProfile } from "@/app/business/[account]/directory/actions";
import { ActionForm } from "@/components/business/action-form";
import { NotYourRole } from "@/components/business/no-shop";
import { ReviewsCard } from "@/components/business/reviews-card";
import { CountChart } from "@/components/business/series-charts";
import { ShowPart } from "@/components/business/show-from-top";
import {
  Card, Empty, Notice, PageBody, PageHeader, PageSkeleton, PillLink, PillRow, PRIMARY, RangeHeading, SECONDARY, Status, Thumb,
} from "@/components/business/ui";
import { managesDirectory, planIsFull, requireAccount, requireProfile, signedIn, viewerTimezone } from "@/lib/business/access";
import { inCountry } from "@/lib/business/ads";
import * as api from "@/lib/business/api";
import { plural } from "@/lib/business/format";
import { addressText, hoursLines, locationName } from "@/lib/business/location-input";
import { accountPath, param } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";
import type { BusinessLocation, DirectoryProfile } from "@/lib/business/types";

export const metadata: Metadata = { title: "Directory" };

type Props = PageProps<"/business/[account]/directory">;

const REVIEWS_PER_PAGE = 5;

export default function DirectoryPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Directory {...props} />
    </Suspense>
  );
}

async function Directory({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  if (!managesDirectory(account)) return <NotYourRole title="Directory profile" what="the directory" />;
  const query = await searchParams;
  const profiles = await signedIn(() => api.directoryProfiles(account.businessAccountId));
  const create = accountPath(account.id, "directory/new");
  const chosen = profiles.find((p) => p.id === param(query.profile)) ?? profiles[0];
  if (!chosen) {
    return (
      <>
        <PageHeader title="Directory profile" description="Not in the Business Directory yet">
          <Link href={create} className={PRIMARY}>Create profile</Link>
        </PageHeader>
        <PageBody>
          <Card flush>
            <Empty title="Let people find your business">
              A profile shows what you do, where you are and when you open. People nearby can message you, save it and leave a review.
            </Empty>
          </Card>
        </PageBody>
      </>
    );
  }

  const days = parseDays(param(query.days));
  const cursor = param(query.cursor);
  const onlyUnanswered = param(query.show) === "UNANSWERED";
  const timezone = await viewerTimezone();
  const detail = requireProfile(account, chosen.id);
  const [{ business, locations }, report, rating, reviews, seenBy, logo, full] = await Promise.all([
    detail,
    signedIn(() => api.profileReport(chosen.id, { days, timezone })),
    signedIn(() => api.profileRating(chosen.id)),
    signedIn(() => api.profileReviews(chosen.id, { unanswered: onlyUnanswered, cursor: cursor || undefined, size: REVIEWS_PER_PAGE })),
    signedIn(async () => audience((await detail).business)),
    chosen.logoMediaId ? signedIn(() => api.profilePhoto(chosen.id, chosen.logoMediaId as string)) : null,
    planIsFull(account, "BUSINESS_PROFILE_CREATE"),
  ]);
  const published = business.status === "PUBLISHED";
  const keep = { profile: profiles.length > 1 ? business.id : null, days: query.days ? days : null };
  const href = (change: Record<string, string | number | null | undefined>) => accountPath(account.id, "directory", { ...keep, ...change });
  const page = (name = "") => accountPath(account.id, `directory/${business.id}${name}`);

  return (
    <>
      <PageHeader
        title="Directory profile"
        description={published
          ? "Published. People can find you in the Business Directory."
          : `Draft. Only ${account.role ? "your team" : "you"} can see it.`}
      >
        {published
          ? <ActionForm key="unpublish" action={changeProfile.bind(null, business.id, "unpublish")} label="Unpublish" busy="Unpublishing…" />
          : <ActionForm key="publish" action={changeProfile.bind(null, business.id, "publish")} label="Publish" busy="Publishing…" primary />}
      </PageHeader>
      <PageBody>
        {profiles.length > 1 && (
          <PillRow label="Profile">
            {profiles.map((p) => (
              <PillLink key={p.id} href={accountPath(account.id, "directory", { ...keep, profile: p.id })} active={p.id === business.id}>{p.name}</PillLink>
            ))}
          </PillRow>
        )}
        <Saved saved={param(query.saved)} published={published} />

        <RangeHeading title="Interest in your business" days={days} href={(d) => href({ days: d, show: onlyUnanswered ? "UNANSWERED" : null, cursor: cursor || null })} />
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="min-w-0"><CountChart heading="Enquiries" series={report.enquiries} days={days} one="enquiry" many="enquiries" /></div>
          <div className="min-w-0"><CountChart heading="Saves" series={report.saves} days={days} one="save" /></div>
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div id="reviews" className="min-w-0 scroll-mt-32 max-lg:order-last lg:scroll-mt-5">
            <ShowPart id="reviews" />
            <ReviewsCard
              profileId={business.id}
              published={published}
              rating={rating}
              list={reviews}
              unanswered={report.unansweredReviews}
              onlyUnanswered={onlyUnanswered}
              paged={cursor !== ""}
              href={href}
              timezone={timezone}
              now={new Date()}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            <Card title="Profile" aside={<Link href={page()} className={SECONDARY}>Edit profile</Link>}>
              <dl>
                <Row label="Name">
                  <span className="inline-flex items-center gap-2.5">{logo && <Thumb url={logo} className="size-9" />}{business.name}</span>
                </Row>
                <Row label="Category">{business.category?.name ?? "Not chosen yet"}</Row>
                <Row label="Phone">{business.phone ?? <None />}</Row>
                <Row label="Email">{business.email ?? <None />}</Row>
                <Row label="Website">
                  {business.websiteUrl
                    ? <a href={business.websiteUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 hover:underline">{business.websiteUrl.replace(/^https?:\/\//i, "").replace(/\/$/, "")}</a>
                    : <None />}
                </Row>
                <Row label="Who can see it">{seenBy}</Row>
              </dl>
            </Card>
            <Card title="Locations" aside={<Link href={page("/locations/new")} className={SECONDARY}>Add location</Link>} flush>
              {locations.length === 0 ? (
                <Empty title="No location yet">Add one so people know where you are and when you open.</Empty>
              ) : (
                <ul className="divide-y divide-line">
                  {locations.map((l) => <Location key={l.id} location={l} several={locations.length > 1} href={page(`/locations/${l.id}`)} />)}
                </ul>
              )}
            </Card>
          </div>
        </div>
        {!full && (
          <p className="text-[13px] text-muted">
            Running another business too? <Link href={create} className="font-semibold text-brand-700 hover:underline">Add another profile</Link>
          </p>
        )}
      </PageBody>
    </>
  );
}

/** Who can see the profile, by name. */
async function audience(p: DirectoryProfile): Promise<string> {
  if (p.visibilityScope === "COMMUNITY" && p.communityId) return `Members of ${(await api.community(p.communityId)).name}`;
  if (p.visibilityScope === "SELECTED_COMMUNITIES") {
    const ids = p.selectedCommunityIds ?? [];
    return ids.length === 1 ? `Members of ${(await api.community(ids[0])).name}` : `Members of ${plural(ids.length, "community", "communities")}`;
  }
  return `Everyone in ${inCountry((await api.country(p.countryId)).name)}`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-2.5 text-sm first:pt-0 last:border-0 last:pb-0">
      <dt className="shrink-0 text-ink-soft">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

const None = () => <span className="font-normal text-muted">Not added</span>;

function Location({ location: l, several, href }: { location: BusinessLocation; several: boolean; href: string }) {
  const hours = hoursLines(l.hours);
  const name = locationName(l);
  return (
    <li className="p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] font-semibold leading-5 text-ink">
            {name}
            {!l.active ? <Status look={{ label: "Hidden", tone: "grey" }} /> : several && l.primary && <Status look={{ label: "Main", tone: "violet" }} />}
          </p>
          <p className="mt-0.5 text-[13px] leading-[18px] text-muted">{[addressText(l), l.phone].filter(Boolean).join(", ")}</p>
        </div>
        <Link href={href} aria-label={`Edit ${name}`} className="-my-3 inline-flex min-h-11 items-center text-[13px] font-semibold text-brand-700 hover:underline">Edit</Link>
      </div>
      {hours.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted">No opening hours yet</p>
      ) : (
        <dl className="mt-3">
          {hours.map((h) => (
            <div key={h.days} className="flex justify-between gap-4 py-1.5 text-sm">
              <dt className="text-ink-soft">{h.days}</dt>
              <dd className="text-right font-medium tabular-nums text-ink">{h.text}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

/** What the last save did, from the address it opened (see the actions). */
function Saved({ saved, published }: { saved: string; published: boolean }) {
  const ready = published ? "" : " Publish the profile when it is ready.";
  switch (saved) {
    case "yes": return <Notice tone="green" role="status">Saved.{ready}</Notice>;
    case "location": return <Notice tone="green" role="status">Location added.{ready}</Notice>;
    case "published": return published ? <Notice tone="green" role="status">Saved. The profile is published.</Notice> : null;
    case "unpublished": return published ? null : <Notice tone="amber" role="status">Saved, but it couldn&apos;t be published. Try again in a minute.</Notice>;
    case "nophotos": return <Notice tone="amber" role="status">Saved, but without the photos. Open Edit profile and add them again.</Notice>;
    default: return null;
  }
}
