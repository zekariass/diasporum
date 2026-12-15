import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { SettlementCurrenciesForm } from "@/components/console/settlement-currencies-form";
import { ApiProblem, Badge, EmptyState, Notice, PageHeader, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, humanize } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { getProviderAccounts } from "@/lib/shop-finance/api";
import { readCurrencyArray } from "@/lib/shop-finance/validate";

export const metadata: Metadata = { title: "Provider accounts" };

export default function ProviderAccountsPage() {
  return (
    <>
      <PageHeader
        title="Provider accounts"
        description="Platform payment-provider accounts. Declare the currencies each one settles without currency conversion: markets and routes can only use currencies a provider account settles."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Accounts />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Accounts() {
  const result = await adminLoad(getProviderAccounts);
  if (!result.ok) return <ApiProblem error={result.error} />;
  if (result.data.length === 0) {
    return <EmptyState title="No provider accounts" body="Provider accounts are created through the payments API." />;
  }
  return (
    <>
      <Notice tone="info">
        A currency can&apos;t be removed while an active collection route of the account still collects it — deactivate
        the route first. An account with no declared currencies is not checked.
      </Notice>
      <ul className="space-y-4">
        {result.data.map((a) => {
          const currencies = readCurrencyArray(a.settlementCurrencies);
          return (
            <li key={a.id} className="space-y-4 rounded-2xl border border-line bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-ink">{a.accountLabel}</p>
                  <p className="text-sm text-ink-soft">
                    {humanize(a.providerKey)} · {humanize(a.environment)} · merchant country {a.merchantCountryIso2}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={a.status === "ACTIVE" ? "success" : "neutral"}>{humanize(a.status)}</Badge>
                  <Badge tone={a.complianceApprovedAt ? "success" : "warning"}>
                    {a.complianceApprovedAt ? `Approved ${formatDateTime(a.complianceApprovedAt)}` : "Not approved"}
                  </Badge>
                </div>
              </div>
              <p className="text-sm text-ink-soft">
                Settles: {currencies === null ? "undeclared (not checked)" : currencies.join(", ") || "none"}
              </p>
              <SettlementCurrenciesForm id={a.id} currencies={currencies} />
            </li>
          );
        })}
      </ul>
    </>
  );
}
