import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AdEditor } from "@/components/business/ad-editor";
import { AdKinds } from "@/components/business/ad-kinds";
import { NotYourRole } from "@/components/business/no-shop";
import { Card, Empty, PageBody, PageHeader, PageSkeleton, Pager, SearchForm, SECONDARY, ShopPicker, Status, Thumb } from "@/components/business/ui";
import { ifAllowed, managesAds, pickShop, requireAccount, signedIn, viewerTimezone, type Account } from "@/lib/business/access";
import { findListing, postTitle } from "@/lib/business/ad-listings";
import { adKinds, type AdKind } from "@/lib/business/ads";
import * as api from "@/lib/business/api";
import { eventWhen, money, shortDate } from "@/lib/business/format";
import { eventStatus, type StatusLook } from "@/lib/business/labels";
import { accountPath, isUuid, param, parsePage, safeTimezone } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Create campaign" };

type Props = PageProps<"/business/[account]/ads/new">;
type Query = Awaited<Props["searchParams"]>;

const PAGE_SIZE = 20;

export default function NewAdPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewAd {...props} />
    </Suspense>
  );
}

/** Three steps in the address: what kind of thing, which one, and then the form. */
async function NewAd({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  if (!managesAds(account)) return <NotYourRole title="Create campaign" what="ads" />;
  const query = await searchParams;
  const personal = account.businessAccountId === null;
  const kind = adKinds(personal).find((k) => k.kind === param(query.kind));
  const allAds = { href: accountPath(account.id, "ads"), label: "All ads" };
  const again = { href: accountPath(account.id, "ads/new"), label: "Advertise something else" };
  if (!kind) {
    return (
      <Page description="What do you want to advertise?" back={allAds}>
        <AdKinds account={account.id} personal={personal} />
      </Page>
    );
  }

  const profiles = kind.kind === "business" ? await signedIn(() => api.directoryProfiles(account.businessAccountId)) : [];
  // With one profile there is nothing to choose.
  const id = param(query.id) || (profiles.length === 1 ? profiles[0].id : "");
  const listing = isUuid(id) ? await findListing(account, kind, id) : null;
  if (!listing) {
    return (
      <Page description={`Which ${kind.noun} do you want to advertise?`} back={again}>
        {kind.kind === "product" ? <Products account={account} query={query} />
          : kind.kind === "event" ? <Events account={account} query={query} />
            : kind.kind === "post" ? <Posts account={account} />
              : (
                <Listings
                  kind={kind}
                  account={account}
                  rows={profiles.map((p) => ({ id: p.id, title: p.name, detail: p.status === "PUBLISHED" ? "" : "Not published yet" }))}
                  empty={<Empty title="No directory profile yet"><Link href={accountPath(account.id, "directory/new")} className="font-semibold text-brand-700 hover:underline">List your business</Link> first, then advertise it from here.</Empty>}
                />
              )}
      </Page>
    );
  }
  return (
    <Page description={`For ${listing.title}`} back={again}>
      <AdEditor account={account} kind={kind} sourceId={id} listing={listing} campaign={null} />
    </Page>
  );
}

function Page({ description, back, children }: { description: string; back: { href: string; label: string }; children: ReactNode }) {
  return (
    <>
      <PageHeader title="Create campaign" description={description} back={back} />
      <PageBody>{children}</PageBody>
    </>
  );
}

interface Row {
  id: string;
  title: string;
  detail: string;
  /** Undefined where there are no pictures. */
  imageUrl?: string | null;
  status?: StatusLook;
  /** Can't be advertised any more. */
  over?: boolean;
}

function Listings({ kind, account, rows, empty }: { kind: AdKind; account: Account; rows: Row[]; empty: ReactNode }) {
  return (
    <Card flush>
      {rows.length === 0 ? empty : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3.5 px-5 py-3.5">
              {r.imageUrl !== undefined && <Thumb url={r.imageUrl} />}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-5 text-ink">{r.title}</p>
                {r.detail && <p className="text-[13px] leading-[18px] text-ink-soft">{r.detail}</p>}
                {r.status && <p className="pt-1.5"><Status look={r.status} /></p>}
              </div>
              {!r.over && (
                <Link href={accountPath(account.id, "ads/new", { kind: kind.kind, id: r.id })} aria-label={`Advertise ${r.title}`} className={SECONDARY}>Choose</Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const kindOf = (kind: AdKind["kind"]) => adKinds(true).find((k) => k.kind === kind)!;

async function Products({ account, query }: { account: Account; query: Query }) {
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <Card flush><Empty title={`${account.name} has no shop yet`}>Open one under Sell in the Diasporum app, then advertise your products from here.</Empty></Card>;
  const q = param(query.q).trim().slice(0, 100);
  const cursor = param(query.cursor);
  const keep = { kind: "product", shop: account.shops.length > 1 ? shop.id : null, q: q || null };
  const href = (change: Record<string, string | null>) => accountPath(account.id, "ads/new", { ...keep, ...change });
  const list = await ifAllowed(() => api.listProducts(shop.id, { status: "PUBLISHED", q: q || undefined, cursor: cursor || undefined, size: PAGE_SIZE }));
  if (!list) return <Card flush><Empty title="Your role doesn't include this shop's products">Ask an owner or administrator of this business if you need it.</Empty></Card>;
  return (
    <>
      <div className="flex flex-wrap justify-between gap-3">
        <ShopPicker shops={account.shops} current={shop.id} href={(id) => href({ shop: id, q: null })} />
        <SearchForm action={accountPath(account.id, "ads/new")} label="Search products" q={q} keep={{ kind: "product", shop: keep.shop ?? undefined }} />
      </div>
      <Listings
        kind={kindOf("product")}
        account={account}
        rows={list.items.map((p) => ({ id: p.id, title: p.name, detail: p.price ? money(p.price) : "", imageUrl: p.imageUrl }))}
        empty={q
          ? <Empty title="No products match">Only products on sale can be advertised.</Empty>
          : <Empty title="Nothing is on sale yet">Publish a product first, then advertise it from here.</Empty>}
      />
      {(cursor || list.nextCursor) && (
        <div className="flex gap-2">
          {cursor && <Link href={href({})} className={SECONDARY}>First page</Link>}
          {list.nextCursor && <Link href={href({ cursor: list.nextCursor })} className={SECONDARY}>More products</Link>}
        </div>
      )}
    </>
  );
}

async function Events({ account, query }: { account: Account; query: Query }) {
  const page = parsePage(param(query.page));
  const list = await ifAllowed(() => api.managedEvents(account.businessAccountId, { page, size: PAGE_SIZE }));
  if (!list) return <Card flush><Empty title="Your role doesn't include events">Ask an owner or administrator of this business if you need it.</Empty></Card>;
  const now = new Date();
  return (
    <>
      <Listings
        kind={kindOf("event")}
        account={account}
        rows={list.items.map((e) => ({
          id: e.id, title: e.title, detail: eventWhen(e.startsAt, e.endsAt, safeTimezone(e.timezone), now),
          status: eventStatus({ ...e, soldOut: e.ticketed && e.ticketTypes > 0 && e.ticketsSold >= e.ticketsTotal }, now),
          over: e.cancelledAt !== null || new Date(e.endsAt ?? e.startsAt) < now,
        }))}
        empty={page > 0 ? <Empty title="No more events" /> : (
          <Empty title="No events yet">
            <Link href={accountPath(account.id, "events/new")} className="font-semibold text-brand-700 hover:underline">Create an event</Link> first, then advertise it from here.
          </Empty>
        )}
      />
      <Pager label="Event pages" page={page} size={PAGE_SIZE} total={list.total} href={(p) => accountPath(account.id, "ads/new", { kind: "event", page: p || null })} />
    </>
  );
}

async function Posts({ account }: { account: Account }) {
  const [posts, timezone] = await Promise.all([signedIn(api.ownPosts), viewerTimezone()]);
  const now = new Date();
  return (
    <Listings
      kind={kindOf("post")}
      account={account}
      rows={posts.map((p) => ({ id: p.sourceId, title: postTitle(p), detail: shortDate(p.publishedAt, timezone, now) }))}
      empty={<Empty title="No posts yet">Write one in the Diasporum app first, then advertise it from here.</Empty>}
    />
  );
}
