import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { PaymentProofsQueue } from "@/components/console/payment-proofs-queue";
import { ApiProblem, EmptyState, Notice, PageHeader, SkeletonRows } from "@/components/console/ui";
import { getPaymentProofs } from "@/lib/billing/api";
import { PROOF_STATUSES, type ProofStatus } from "@/lib/billing/types";
import { humanize } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";

export const metadata: Metadata = { title: "Payment proofs" };

const TITLE = "Payment proofs";
const DESCRIPTION =
  "Manual transfers for Premium and ad campaign funds that veritas.et couldn't confirm by itself. Verify one only once it shows on the bank statement: verifying settles the payment and fulfils the purchase.";

export default function PaymentProofsPage({ searchParams }: PageProps<"/admin-console/billing/payment-proofs">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title={TITLE} description={DESCRIPTION} />
          <div className="px-5 py-8 sm:px-8">
            <SkeletonRows />
          </div>
        </>
      }
    >
      <AdminOnly>
        <Queue searchParams={searchParams} />
      </AdminOnly>
    </Suspense>
  );
}

async function Queue({ searchParams }: Pick<PageProps<"/admin-console/billing/payment-proofs">, "searchParams">) {
  const sp = await searchParams;
  const requested = typeof sp.status === "string" ? sp.status.toUpperCase() : "PENDING";
  const status: ProofStatus = (PROOF_STATUSES as readonly string[]).includes(requested) ? (requested as ProofStatus) : "PENDING";
  const base = consolePath("/billing/payment-proofs");
  const result = await adminLoad(() => getPaymentProofs(status));

  return (
    <>
      <PageHeader title={TITLE} crumbs={[{ label: "Billing", href: consolePath("/billing") }]} description={DESCRIPTION} />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <nav aria-label="Status" className="inline-flex rounded-xl bg-white p-1 ring-1 ring-line">
          {PROOF_STATUSES.map((s) => (
            <Link
              key={s}
              href={`${base}?status=${s}`}
              aria-current={s === status ? "page" : undefined}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
                s === status ? "bg-brand-600 text-white" : "text-ink-soft hover:bg-slate-50"
              }`}
            >
              {humanize(s)}
            </Link>
          ))}
        </nav>
        {status === "PENDING" ? (
          <Notice tone="info">
            A receipt the bank doesn&apos;t have yet is looked up again for a few hours, so it may still confirm
            itself. A rejected proof leaves the payment open so the member can send a new one.
          </Notice>
        ) : null}
        {!result.ok ? (
          <ApiProblem error={result.error} />
        ) : result.data.length === 0 ? (
          <EmptyState title={status === "PENDING" ? "Nothing to verify" : `No ${humanize(status).toLowerCase()} proofs`} />
        ) : (
          <PaymentProofsQueue proofs={result.data} reviewable={status === "PENDING"} adsBase={consolePath("/ads")} />
        )}
      </div>
    </>
  );
}
