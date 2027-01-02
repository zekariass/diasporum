import Link from "next/link";
import { replyToReview } from "@/app/business/[account]/directory/actions";
import { count, plural, shortDate } from "@/lib/business/format";
import type { StatusLook } from "@/lib/business/labels";
import type { Page, RatingSummary, Review } from "@/lib/business/types";
import { ActionForm, type FormAction } from "./action-form";
import { Stars } from "./stars";
import { Card, Empty, INPUT, PillLink, PillRow, SECONDARY, Status, Thumb } from "./ui";

/** What members say about a business, and its public replies. */
export function ReviewsCard({ profileId, published, rating, list, unanswered, onlyUnanswered, paged, href, timezone, now }: {
  profileId: string;
  published: boolean;
  rating: RatingSummary;
  list: Page<Review>;
  /** How many have no reply. */
  unanswered: number;
  onlyUnanswered: boolean;
  /** Not showing the newest ones. */
  paged: boolean;
  href: (change: { show?: string | null; cursor?: string | null }) => string;
  timezone: string;
  now: Date;
}) {
  if (rating.reviewCount === 0) {
    return (
      <Card title="Reviews" flush>
        <Empty title="No reviews yet">
          {published ? "People can rate your business in the app." : "People can rate your business in the app once the profile is published."} You
          read and answer their reviews here.
        </Empty>
      </Card>
    );
  }
  const show = onlyUnanswered ? "UNANSWERED" : null;
  return (
    <Card title="Reviews" flush>
      <RatingOverview rating={rating} />
      {(unanswered > 0 || onlyUnanswered) && (
        <div className="border-b border-line px-5 py-4">
          <PillRow label="Which reviews">
            <PillLink href={href({})} active={!onlyUnanswered}>All</PillLink>
            <PillLink href={href({ show: "UNANSWERED" })} active={onlyUnanswered}>Without a reply ({count(unanswered)})</PillLink>
          </PillRow>
        </div>
      )}
      {list.items.length === 0 ? (
        <Empty title={onlyUnanswered && !paged ? "Every review has a reply" : "No more reviews"} />
      ) : (
        <ul className="divide-y divide-line">
          {list.items.map((r) => (
            <ReviewItem
              key={r.id}
              review={{ name: r.reviewer?.displayName || r.reviewer?.username || null, rating: r.rating, text: r.body, reply: r.ownerResponse, createdAt: r.createdAt }}
              answer={{ action: replyToReview.bind(null, profileId, r.id, r.ownerResponse !== null), max: 4000, removable: true }}
              timezone={timezone}
              now={now}
            />
          ))}
        </ul>
      )}
      {(paged || list.nextCursor) && (
        <nav aria-label="Review pages" className="flex flex-wrap gap-2 border-t border-line px-5 py-4">
          {paged && <Link href={`${href({ show })}#reviews`} className={SECONDARY}>Newest reviews</Link>}
          {list.nextCursor && <Link href={`${href({ show, cursor: list.nextCursor })}#reviews`} className={SECONDARY}>Older reviews</Link>}
        </nav>
      )}
    </Card>
  );
}

/** The average, and how many gave each number of stars. */
export function RatingOverview({ rating }: { rating: RatingSummary }) {
  const rows = [5, 4, 3, 2, 1].map((stars) => ({ stars, reviews: rating.distribution[stars] ?? 0 }));
  const top = Math.max(1, ...rows.map((r) => r.reviews));
  const average = Number((rating.averageRating ?? 0).toFixed(1));
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-5 border-b border-line p-5">
      <div className="flex flex-col gap-1">
        <span className="text-[32px] font-bold leading-[38px] text-ink">{average.toFixed(1)}</span>
        <Stars rating={average} />
        <span className="text-[13px] leading-[18px] text-muted">{plural(rating.reviewCount, "review")}</span>
      </div>
      <ul aria-label="Reviews by stars" className="flex flex-[1_1_260px] flex-col gap-1.5">
        {rows.map((r) => (
          <li key={r.stars} className="flex items-center gap-3 text-[13px] leading-[18px] text-ink">
            <span className="w-12 shrink-0">{plural(r.stars, "star")}</span>
            <span aria-hidden="true" className="h-2.5 flex-1">
              <span className="block h-2.5 rounded-r bg-brand-600" style={{ width: `${((r.reviews / top) * 100).toFixed(1)}%` }} />
            </span>
            <span className="min-w-5 text-right font-semibold tabular-nums">{count(r.reviews)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One review with its public reply. `answer` is null when this person can't reply, or not to this review. */
export function ReviewItem({ review: r, answer, timezone, now }: {
  review: {
    /** Null when the reviewer's name isn't known. */
    name: string | null;
    rating: number;
    text: string | null;
    reply: string | null;
    createdAt: string;
    /** What was bought. */
    about?: string | null;
    look?: StatusLook | null;
    photos?: string[];
  };
  answer: { action: FormAction; max: number; /** An empty reply takes it away. */ removable: boolean } | null;
  timezone: string;
  now: Date;
}) {
  const answered = r.reply !== null;
  const first = r.name?.split(/\s+/)[0] ?? "them";
  const form = answer && (
    <ActionForm
      action={answer.action}
      label={answered ? "Save reply" : "Post reply"}
      busy={answered ? "Saving…" : "Posting…"}
      primary={!answered}
      className={answered ? "mt-3" : ""}
    >
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
        Your public reply
        <textarea
          name="reply"
          rows={3}
          maxLength={answer.max}
          required={!answered || !answer.removable}
          defaultValue={r.reply ?? ""}
          placeholder={r.rating >= 4 ? `Thank ${first} for the review` : `Answer ${first}`}
          className={`${INPUT} py-2.5`}
        />
      </label>
      {answered && answer.removable && <p className="text-[13px] leading-[18px] text-muted">Leave it empty to take your reply away.</p>}
    </ActionForm>
  );
  return (
    <li className="flex flex-col gap-2.5 p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-sm font-semibold text-ink">{r.name ?? "A member"}</span>
        <Stars rating={r.rating} />
        <span className="text-[13px] text-muted">{shortDate(r.createdAt, timezone, now)}</span>
        {r.look && <Status look={r.look} />}
      </div>
      {r.about && <p className="text-[13px] text-muted [overflow-wrap:anywhere]">{r.about}</p>}
      {r.text && <p className="whitespace-pre-line text-sm leading-[22px] text-ink [overflow-wrap:anywhere]">{r.text}</p>}
      {r.photos && r.photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {r.photos.map((url) => <Thumb key={url} url={url} className="size-16" />)}
        </div>
      )}
      {answered ? (
        <div className="rounded-[10px] bg-background px-3.5 py-3">
          <p className="whitespace-pre-line text-sm leading-[22px] text-ink [overflow-wrap:anywhere]">
            <strong className="font-semibold">You replied:</strong> {r.reply}
          </p>
          {/* Closes again once the reply changed. */}
          {form && (
            <details key={r.reply} className="mt-1">
              <summary className="w-fit cursor-pointer text-[13px] font-semibold text-brand-700">Change reply</summary>
              {form}
            </details>
          )}
        </div>
      ) : form}
    </li>
  );
}
