import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { ApiProblem, Badge, EmptyState, PageHeader, SkeletonRows } from "@/components/console/ui";
import { getExtendedFeatureConfigurations } from "@/lib/billing/api";
import { PERSONAL_PLANS, type PersonalPlanKey } from "@/lib/billing/types";
import { humanize } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";

export const metadata: Metadata = { title: "Billing" };

export default function BillingPage({ searchParams }: PageProps<"/admin-console/billing">) {
  return (
    <>
      <PageHeader
        title="Billing"
        description="Extended-community feature entitlements by plan. Home-community features are always free; these quotas apply when members act in extended communities. Read-only here — changes go through the audited billing admin API."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows rows={4} />}>
          <AdminOnly>
            <Entitlements searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Entitlements({ searchParams }: Pick<PageProps<"/admin-console/billing">, "searchParams">) {
  const sp = await searchParams;
  const requested = typeof sp.plan === "string" ? sp.plan.toUpperCase() : "FREE";
  const plan: PersonalPlanKey = PERSONAL_PLANS.some((p) => p.key === requested) ? (requested as PersonalPlanKey) : "FREE";
  const base = consolePath("/billing");
  const result = await adminLoad(() => getExtendedFeatureConfigurations(plan));

  return (
    <>
      <Link
        href={consolePath("/billing/payment-proofs")}
        className="float-right rounded-xl bg-white px-4 py-2 text-sm font-semibold text-brand-700 ring-1 ring-line transition hover:bg-slate-50"
      >
        Payment proofs
      </Link>
      <nav aria-label="Plan" className="inline-flex rounded-xl bg-white p-1 ring-1 ring-line">
        {PERSONAL_PLANS.map((p) => (
          <Link
            key={p.key}
            href={`${base}?plan=${p.key}`}
            aria-current={p.key === plan ? "page" : undefined}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
              p.key === plan ? "bg-brand-600 text-white" : "text-ink-soft hover:bg-slate-50"
            }`}
          >
            {p.label}
          </Link>
        ))}
      </nav>

      {!result.ok ? (
        <ApiProblem error={result.error} notFoundLabel="This plan" />
      ) : result.data.length === 0 ? (
        <EmptyState title="No extended features configured" />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-5 py-3 font-medium">Feature</th>
                <th className="px-5 py-3 font-medium">On this plan</th>
                <th className="px-5 py-3 font-medium">Limit</th>
                <th className="px-5 py-3 font-medium">Resets</th>
                <th className="px-5 py-3 font-medium">Quota scope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {result.data.map((f) => (
                <tr key={f.featureKey}>
                  <td className="px-5 py-3">
                    <p className="font-medium text-ink">{f.displayName}</p>
                    <p className="font-mono text-xs text-muted">{f.featureKey}</p>
                  </td>
                  <td className="px-5 py-3">
                    {!f.featureActive ? (
                      <Badge>Feature inactive</Badge>
                    ) : f.enabled ? (
                      <Badge tone="success">Enabled</Badge>
                    ) : (
                      <Badge tone="neutral">Not included</Badge>
                    )}
                  </td>
                  <td className="px-5 py-3 tabular-nums">{f.enabled ? (f.quantityLimit ?? "Unlimited") : "—"}</td>
                  <td className="px-5 py-3">{f.enabled ? humanize(f.resetPeriod) : "—"}</td>
                  <td className="px-5 py-3 text-ink-soft">{humanize(f.quotaScope)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
