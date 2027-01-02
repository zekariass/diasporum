import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { replyToShopReview } from "./actions";
import { Bars } from "@/components/business/bars";
import { NoShop } from "@/components/business/no-shop";
import { RatingOverview, ReviewItem } from "@/components/business/reviews-card";
import { CountChart } from "@/components/business/series-charts";
import {
  Card, Empty, PageBody, PageHeader, PageSkeleton, PillLink, PillRow, RangeHeading, SECONDARY, ShopPicker,
} from "@/components/business/ui";
import { can, pickShop, requireAccount, signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { count, plural } from "@/lib/business/format";
import { reviewStatus } from "@/lib/business/labels";
import { accountPath, param } from "@/lib/business/paths";
import { parseDays } from "@/lib/business/series";

export const metadata: Metadata = { title: "Reviews" };

type Props = PageProps<"/business/[account]/products/reviews">;

const PAGE_SIZE = 20;

export default function ShopReviewsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ShopReviews {...props} />
    </Suspense>
  );
}

async function ShopReviews({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shop = pickShop(account, param(query.shop));
  if (!shop) return <NoShop title="Reviews" account={account.name} />;

  const days = parseDays(param(query.days));
  const show = ["PRODUCTS", "UNANSWERED"].find((s) => s === param(query.show)) ?? null;
  const cursor = param(query.cursor) || undefined;
  const timezone = await viewerTimezone();
  const [report, list] = await signedIn(() => Promise.all([
    api.shopReviewReport(shop.id, { days, timezone }),
    show === "PRODUCTS"
      ? api.productReviews(shop.id, { cursor, size: PAGE_SIZE })
      : api.shopReviews(shop.id, { unanswered: show === "UNANSWERED", cursor, size: PAGE_SIZE }),
  ]));
  const now = new Date();
  const mayReply = can(shop, "ORDERS");
  const rating = show === "PRODUCTS" ? report.products : report.shop;

  const keep = { shop: account.shops.length > 1 ? shop.id : null, days: query.days ? days : null, show };
  const href = (change: Record<string, string | number | null>) => accountPath(account.id, "products/reviews", { ...keep, ...change });

  return (
    <>
      <PageHeader
        title="Reviews"
        description={report.unanswered > 0 ? `${plural(report.unanswered, "review")} of your shop without a reply` : "What buyers say about your shop and products"}
        back={{ href: accountPath(account.id, "products", { shop: keep.shop }), label: "Products" }}
      >
        <ShopPicker shops={account.shops} current={shop.id} href={(id) => accountPath(account.id, "products/reviews", { days: keep.days, shop: id })} />
      </PageHeader>
      <PageBody>
        <RangeHeading title="Reviews over time" days={days} href={(d) => href({ days: d, cursor: cursor ?? null })} />
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <CountChart heading="Reviews" series={report.received} days={days} one="review" />
          <Card title="Most reviewed products" aside={<span className="text-[13px] text-muted">All time</span>}>
            {report.mostReviewed.length === 0 ? <p className="text-sm text-muted">Nobody has reviewed a product yet.</p> : (
              <Bars
                rows={report.mostReviewed.map((p) => ({
                  key: p.id, label: p.name, text: `${p.averageRating.toFixed(1)} of 5, ${plural(p.reviewCount, "review")}`, value: p.reviewCount,
                }))}
              />
            )}
          </Card>
        </div>

        <PillRow label="Which reviews">
          <PillLink href={href({ show: null })} active={show === null}>Your shop {count(report.shop.reviewCount)}</PillLink>
          <PillLink href={href({ show: "PRODUCTS" })} active={show === "PRODUCTS"}>Your products {count(report.products.reviewCount)}</PillLink>
          {(report.unanswered > 0 || show === "UNANSWERED") && (
            <PillLink href={href({ show: "UNANSWERED" })} active={show === "UNANSWERED"}>Without a reply {count(report.unanswered)}</PillLink>
          )}
        </PillRow>

        <Card flush>
          {show !== "UNANSWERED" && rating.reviewCount > 0 && <RatingOverview rating={rating} />}
          {list.items.length === 0 ? (
            <Empty title={cursor ? "No more reviews" : show === "UNANSWERED" ? "Every review has a reply" : "No reviews yet"}>
              {!cursor && show !== "UNANSWERED" && "Buyers can write one in the app once their order has arrived."}
            </Empty>
          ) : (
            <ul className="divide-y divide-line">
              {list.items.map((r) => (
                <ReviewItem
                  key={r.id}
                  review={{
                    // The backend's word for someone without a name.
                    name: r.reviewerDisplayName === "Member" ? null : r.reviewerDisplayName,
                    rating: r.rating, text: r.text, reply: r.sellerResponse, createdAt: r.createdAt, about: r.productName,
                    look: reviewStatus(r.status), photos: r.media.map((m) => m.url),
                  }}
                  answer={mayReply && show !== "PRODUCTS" && r.status === "PUBLISHED"
                    ? { action: replyToShopReview.bind(null, shop.id, r.id), max: 2000, removable: false } : null}
                  timezone={timezone}
                  now={now}
                />
              ))}
            </ul>
          )}
        </Card>
        {(cursor || list.nextCursor) && (
          <nav aria-label="Review pages" className="flex flex-wrap gap-2">
            {cursor && <Link href={href({})} className={SECONDARY}>Newest reviews</Link>}
            {list.nextCursor && <Link href={href({ cursor: list.nextCursor })} className={SECONDARY}>Older reviews</Link>}
          </nav>
        )}
      </PageBody>
    </>
  );
}
