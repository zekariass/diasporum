import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { PayeeAccountStatus } from "@/components/console/payee-account-status";
import { RevealDetails } from "@/components/console/reveal-details";
import { ApiProblem, Badge, EmptyState, Mono, PageHeader, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, humanize, type Tone } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { getPayeeAccounts } from "@/lib/shop-finance/api";
import { MANUAL_PAYOUT_PROVIDER, PAYEE_STATUSES, type PayeeAccount } from "@/lib/shop-finance/types";

export const metadata: Metadata = { title: "Payee accounts" };

const STATUS_TONE: Record<string, Tone> = {
  VERIFIED: "success",
  PENDING_VERIFICATION: "warning",
  REJECTED: "danger",
  REVOKED: "danger",
  RESTRICTED: "danger",
  SUSPENDED: "danger",
};

export default function PayeeAccountsPage({ searchParams }: PageProps<"/admin-console/payee-accounts">) {
  return (
    <>
      <PageHeader
        title="Payee accounts"
        description="Seller payout accounts. A manual-rail account is never paid until a platform admin has checked its details out of band (for example a bank letter or a small test deposit) and set it to Verified here."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Accounts searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Accounts({ searchParams }: Pick<PageProps<"/admin-console/payee-accounts">, "searchParams">) {
  const sp = await searchParams;
  const status = PAYEE_STATUSES.find((s) => s === sp.status) ?? "PENDING_VERIFICATION";
  const result = await adminLoad(() => getPayeeAccounts(status));
  const base = consolePath("/payee-accounts");

  return (
    <>
      <nav aria-label="Account status" className="flex flex-wrap gap-2">
        {PAYEE_STATUSES.map((s) => (
          <Link
            key={s}
            href={`${base}?status=${s}`}
            aria-current={s === status ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${s === status ? "bg-ink text-white" : "bg-white text-ink-soft ring-1 ring-inset ring-line hover:bg-brand-50"}`}
          >
            {humanize(s)}
          </Link>
        ))}
      </nav>
      {!result.ok ? (
        <ApiProblem error={result.error} />
      ) : result.data.length === 0 ? (
        <EmptyState title="No accounts with this status" />
      ) : (
        <ul className="space-y-4">
          {result.data.map((a) => (
            <li key={a.id}>
              <AccountCard account={a} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function AccountCard({ account: a }: { account: PayeeAccount }) {
  const manual = a.providerKey === MANUAL_PAYOUT_PROVIDER;
  return (
    <article className="space-y-4 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">{a.displayLabel ?? "Payout account"}</p>
          <p className="text-sm text-ink-soft">
            {humanize(a.destinationType)} · {a.destinationCountryIso2} · {a.currencyCode} · {humanize(a.providerKey)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[a.verificationStatus] ?? "neutral"}>{humanize(a.verificationStatus)}</Badge>
          {a.isDefault && <Badge tone="info">Default</Badge>}
        </div>
      </div>
      <p className="text-xs text-muted">
        Registered {formatDateTime(a.createdAt)} · account <Mono>{a.id}</Mono>
        {a.statusReason ? ` · ${a.statusReason}` : ""}
      </p>
      {manual && <RevealDetails payoutAccountId={a.id} />}
      <div className="border-t border-line pt-4">
        <PayeeAccountStatus id={a.id} current={a.verificationStatus} />
      </div>
    </article>
  );
}
