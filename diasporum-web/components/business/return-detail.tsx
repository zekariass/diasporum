import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { longDate, money, shortTime } from "@/lib/business/format";
import { isPlain, type StatusLook } from "@/lib/business/labels";
import {
  needsAnswer, problemStatus, reasonLabel, refundFailed, returnStatus, returnSteps, toAnswer, waitingForParcel, wants,
} from "@/lib/business/returns";
import type { BuyerProblem, SellerReturn } from "@/lib/business/types";
import { AnswerProblem, AnswerReturn, ReceiveReturn } from "./return-forms";
import { Notice, SECONDARY, Status, Thumb } from "./ui";

interface Shown {
  shopId: string;
  orderHref: string;
  /** Opens the chat with the buyer. */
  message: ReactNode;
  timezone: string;
  now: Date;
}

function Frame({ label, title, look, line, orderHref, message, children }: Pick<Shown, "orderHref" | "message"> & {
  label: string;
  title: string;
  look: StatusLook;
  line: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="min-w-0 rounded-2xl border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h2 className="text-lg font-bold text-ink">{title}</h2>
            <Status look={look} />
          </div>
          <p className="mt-1 text-sm text-muted">{line}</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {message}
          <Link href={orderHref} className={SECONDARY}>Open order</Link>
        </div>
      </div>
      <div className="flex flex-col gap-5 p-5">{children}</div>
    </section>
  );
}

function Said({ who, children }: { who: string; children: ReactNode }) {
  return (
    <p className="whitespace-pre-line rounded-[10px] bg-background px-3.5 py-3 text-sm leading-[22px] text-ink [overflow-wrap:anywhere]">
      <strong className="font-semibold">{who}:</strong> {children}
    </p>
  );
}

/** One return: what comes back and why, and what to do next. */
export function ReturnDetail({ item: r, shopId, orderHref, message, timezone, now }: Shown & { item: SellerReturn }) {
  return (
    <Frame
      label={`Return for order ${r.sellerOrderNumber}`}
      title={`Return from ${r.customerDisplayName}`}
      look={returnStatus(r)}
      line={`Order ${r.sellerOrderNumber}. Asked for ${shortTime(r.requestedAt, timezone, now)}.`}
      orderHref={orderHref}
      message={message}
    >
      <ul className="flex flex-col gap-3.5">
        {r.items.map((i) => (
          <li key={i.orderItemId} className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <Thumb url={i.imageUrl} className="size-12" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">{i.productName}{isPlain(i.variantLabel) ? "" : `, ${i.variantLabel}`}</p>
                <p className="text-[13px] text-muted">Sending back {i.quantity} of {i.orderedQuantity}. Wants {wants([i])}.</p>
              </div>
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">{money(i.value)}</span>
          </li>
        ))}
      </ul>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">{reasonLabel(r.reasonCode)}</h3>
            <p className="whitespace-pre-line text-sm leading-[22px] text-ink-soft [overflow-wrap:anywhere]">{r.description || "The buyer wrote nothing more."}</p>
          </div>
          {r.photoCount > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">Buyer&apos;s photos</h3>
              {r.photoUrls.length === 0 ? (
                <p className="text-sm text-muted">The photos can&apos;t be shown right now.</p>
              ) : (
                <ul className="flex flex-wrap gap-2.5">
                  {r.photoUrls.map((url, i) => (
                    <li key={url}>
                      <a href={url} target="_blank" rel="noopener noreferrer" className="relative block size-[104px] overflow-hidden rounded-xl border border-line bg-background">
                        <Image src={url} alt={`Photo ${i + 1} from the buyer, opens larger`} fill unoptimized sizes="104px" className="object-cover" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-ink">So far</h3>
          <dl>
            {returnSteps(r, timezone, now).map((s) => (
              <div key={s.label} className="flex justify-between gap-4 py-1.5 text-sm text-ink-soft">
                <dt>{s.label}</dt>
                <dd>{s.at}</dd>
              </div>
            ))}
          </dl>
          {r.refund && ["REQUESTED", "PENDING"].includes(r.refund.status) && (
            <p className="mt-1 text-[13px] leading-[18px] text-muted">The money is on its way to the buyer.</p>
          )}
          {refundFailed(r) && <Notice tone="red">The payment company couldn&apos;t pay the buyer back, so the money is still with you. Contact support to settle it.</Notice>}
        </div>
      </div>

      {r.decisionReason && <Said who="You told the buyer">{r.decisionReason}</Said>}
      {toAnswer(r) && <AnswerReturn shopId={shopId} returnId={r.id} moneyBack={r.refundable !== null} />}
      {waitingForParcel(r) && <ReceiveReturn shopId={shopId} returnId={r.id} refundable={r.refundable} />}
    </Frame>
  );
}

/** One problem a buyer reported. The shop answers once; Diasporum decides. */
export function ProblemDetail({ item: p, shopId, orderHref, message, timezone, now }: Shown & { item: BuyerProblem }) {
  const open = needsAnswer(p);
  const late = p.sellerResponseDueAt !== null && new Date(p.sellerResponseDueAt) < now;
  return (
    <Frame
      label={`Problem with order ${p.sellerOrderNumber}`}
      title={`Problem from ${p.customerDisplayName}`}
      look={problemStatus(p)}
      line={`Order ${p.sellerOrderNumber}. Reported ${shortTime(p.createdAt, timezone, now)}.`}
      orderHref={orderHref}
      message={message}
    >
      {open && (
        <Notice tone="amber">
          {late || !p.sellerResponseDueAt
            ? "The time to answer has passed, so Diasporum may decide without you. You can still answer now."
            : `Answer by ${longDate(new Date(p.sellerResponseDueAt), timezone)}. After that Diasporum may decide without you.`}{" "}
          Your money for this order is on hold until it is decided.
        </Notice>
      )}
      <div>
        <h3 className="mb-2 text-sm font-semibold text-ink">{reasonLabel(p.reasonCode)}</h3>
        <p className="whitespace-pre-line text-sm leading-[22px] text-ink-soft [overflow-wrap:anywhere]">{p.buyerStatement}</p>
      </div>
      <p className="flex justify-between gap-4 text-sm text-ink-soft">
        <span>{p.refunded ? "Refunded to the buyer" : "What the buyer could get back"}</span>
        <span className="font-semibold tabular-nums text-ink">{money(p.refunded ?? p.disputedAmount)}</span>
      </p>
      {p.sellerResponse && <Said who="You answered">{p.sellerResponse}</Said>}
      {p.resolutionNote && <Said who="Diasporum decided">{p.resolutionNote}</Said>}
      {open ? (
        <AnswerProblem shopId={shopId} caseId={p.id} />
      ) : p.status !== "CLOSED" && (
        <p className="text-sm leading-[22px] text-ink-soft">Diasporum is reading both sides. You hear about the decision here and in the app.</p>
      )}
    </Frame>
  );
}
