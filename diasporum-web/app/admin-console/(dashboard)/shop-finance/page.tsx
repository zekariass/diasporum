import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { ReleaseEarlyForm, RequeueButton } from "@/components/console/finance-forms";
import { ApiProblem, EmptyState, Mono, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, formatMinor } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { getFailures } from "@/lib/shop-finance/api";
import type { FailuresView } from "@/lib/shop-finance/types";

export const metadata: Metadata = { title: "Shop finance" };

export default function ShopFinancePage() {
  return (
    <>
      <PageHeader
        title="Shop finance"
        description="Everything in marketplace finance that needs a person: failed transfers and payouts, refunds, chargebacks and open disputes. Manual-rail payouts are settled under Manual payouts."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Failures />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Failures() {
  const result = await adminLoad(getFailures);
  if (!result.ok) return <ApiProblem error={result.error} />;
  const f: FailuresView = result.data;
  const nothing = Object.values(f).every((rows) => rows.length === 0);

  return (
    <>
      {nothing && <EmptyState title="Nothing needs attention" body="No failed transfers, payouts, refunds or open disputes." />}

      <Section title="Failed seller transfers" rows={f.failedTransfers}
        head={["Transfer", "Amount", "Failure", "Attempts", "Updated", ""]}
        row={(r) => [<Mono key="i">{r.id}</Mono>, formatMinor(r.transfer_amount_minor, r.currency), r.failure_code ?? "—", r.attempt_count, formatDateTime(r.updated_at), <RequeueButton key="a" id={r.id} />]} />

      <Section title="Blocked payouts" rows={f.blockedPayouts}
        head={["Payout", "Seller", "Amount", "Reason", "Updated"]}
        row={(r) => [<Mono key="i">{r.id}</Mono>, <Mono key="s">{r.marketplace_seller_id}</Mono>, formatMinor(r.amount_minor, r.currency), r.blocked_reason ?? "—", formatDateTime(r.updated_at)]} />

      <Section title="Failed manual payouts" hint="Marked failed by finance staff. The money is available to the seller again."
        rows={f.failedManualPayouts}
        head={["Payout", "Seller", "Amount", "Reason", "Settled"]}
        row={(r) => [<Mono key="i">{r.id}</Mono>, <Mono key="s">{r.marketplace_seller_id}</Mono>, formatMinor(r.amount_minor, r.currency), r.reason ?? "—", formatDateTime(r.settled_at)]} />

      <Section title="Failed balance payouts" hint="Provider-rejected sweeps are retried after a day; an unknown outcome stays reserved until someone checks."
        rows={f.failedBalancePayouts}
        head={["Payout", "Seller", "Amount", "Failure", "Attempts", "Updated"]}
        row={(r) => [<Mono key="i">{r.id}</Mono>, <Mono key="s">{r.marketplace_seller_id}</Mono>, formatMinor(r.amount_minor, r.currency), r.failure_code ?? "—", r.attempt_count, formatDateTime(r.updated_at)]} />

      <Section title="Failed or stuck refunds" rows={f.failedRefunds}
        head={["Refund", "Payment", "Amount", "Failure", "Updated"]}
        row={(r) => [<Mono key="i">{r.id}</Mono>, <Mono key="p">{r.payment_id}</Mono>, formatMinor(r.amount_minor, r.currency), r.failure_code ?? "—", formatDateTime(r.updated_at)]} />

      <Section title="Failed chargeback recoveries" rows={f.failedChargebackRecoveries}
        head={["Allocation", "Dispute", "Seller share", "Updated"]}
        row={(r) => [<Mono key="i">{r.id}</Mono>, <Mono key="d">{r.dispute_id}</Mono>, formatMinor(r.seller_share_minor, r.currency), formatDateTime(r.updated_at)]} />

      <Section title="Seller receivables" hint="Sellers whose balance is negative (they owe the platform)."
        rows={f.sellerReceivables}
        head={["Seller", "Balance"]}
        row={(r) => [<Mono key="s">{r.seller_id}</Mono>, formatMinor(r.available_minor, r.currency)]} />

      <Section title="Open disputes" rows={f.openDisputes}
        head={["Dispute", "Provider ID", "Amount", "Status", "Evidence due", "Provider fee"]}
        row={(r) => [<Mono key="i">{r.id}</Mono>, r.provider_dispute_id ?? "—", formatMinor(r.amount_minor, r.currency), r.status, formatDateTime(r.evidence_due_at),
          r.provider_fee_minor === null ? "—" : formatMinor(r.provider_fee_minor, r.provider_fee_currency ?? r.currency)]} />

      <Panel title="Release earnings early">
        <p className="mb-4 max-w-2xl text-sm text-muted">
          Releases one seller order&apos;s held earnings before the normal hold ends. Refused while a chargeback, a
          buyer case or a return on that order is still open.
        </p>
        <ReleaseEarlyForm />
      </Panel>
    </>
  );
}

function Section<T>({
  title,
  hint,
  rows,
  head,
  row,
}: {
  title: string;
  hint?: string;
  rows: T[];
  head: string[];
  row: (r: T) => ReactNode[];
}) {
  if (rows.length === 0) return null;
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-ink">
          {title} <span className="font-normal text-muted">({rows.length})</span>
        </h2>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-max text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              {head.map((h, i) => (
                <th key={`${h}-${i}`} className="px-5 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={i}>
                {row(r).map((cell, j) => (
                  <td key={j} className="px-5 py-2.5 align-middle text-ink">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
