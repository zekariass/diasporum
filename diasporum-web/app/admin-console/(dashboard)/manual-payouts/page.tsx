import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { ManualPayoutsQueue } from "@/components/console/manual-payouts-queue";
import { ApiProblem, EmptyState, Notice, PageHeader, SkeletonRows } from "@/components/console/ui";
import { adminLoad } from "@/lib/console/access";
import { getManualPayouts } from "@/lib/shop-finance/api";

export const metadata: Metadata = { title: "Manual payouts" };

export default function ManualPayoutsPage() {
  return (
    <>
      <PageHeader
        title="Manual payouts"
        description="Seller payouts on the manual rail, for countries without a payout provider. The money is reserved: pay it outside Diasporum to the seller's registered details, then record the outcome here."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Queue />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Queue() {
  const result = await adminLoad(getManualPayouts);
  if (!result.ok) return <ApiProblem error={result.error} />;
  const payouts = result.data;
  return (
    <>
      <Notice tone="info">
        Bank and mobile-money numbers are masked here. Use <strong>Reveal details</strong> to see them in full — every
        view is recorded in the audit log. Verify an account under Payee accounts before paying it.
      </Notice>
      {payouts.length === 0 ? (
        <EmptyState title="Nothing to pay" body="Manual payouts appear here as soon as a seller's balance is swept." />
      ) : (
        <ManualPayoutsQueue payouts={payouts} />
      )}
    </>
  );
}
