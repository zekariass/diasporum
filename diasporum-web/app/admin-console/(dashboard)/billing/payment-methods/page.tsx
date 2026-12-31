import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { AccountsForm, MethodRow, PlatformsForm } from "@/components/console/payment-methods-editor";
import { ApiProblem, Badge, EmptyState, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { getRateCards } from "@/lib/ads/api";
import { getPaymentMethods } from "@/lib/billing/api";
import { countryWarnings, MANUAL_TRANSFER } from "@/lib/billing/payment-methods";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";

export const metadata: Metadata = { title: "Payment methods" };

export default function PaymentMethodsPage() {
  return (
    <>
      <PageHeader
        title="Payment methods"
        crumbs={[{ label: "Billing", href: consolePath("/billing") }]}
        description="How members pay for Premium and for ads and boosts. Everyone pays through the App Store or Google Play, except where a country has its own methods and they are switched on here."
      />
      <div className="space-y-6 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows rows={6} />}>
          <AdminOnly>
            <Methods />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Methods() {
  const result = await adminLoad(async () => {
    const [view, rates] = await Promise.all([getPaymentMethods(), getRateCards()]);
    return { view, rates };
  });
  if (!result.ok) return <ApiProblem error={result.error} />;
  const { view, rates } = result.data;

  return (
    <>
      <Panel
        title="App Store and Google Play"
        aside={<Badge tone={view.storeReady ? "success" : "warning"}>{view.storeReady ? "Ready" : "Not set up"}</Badge>}
      >
        <p className="text-sm text-ink-soft">
          How members pay in every country without its own methods, through RevenueCat. The stores hold the prices: see{" "}
          <Link className="text-brand-700 hover:underline" href={consolePath("/billing")}>Premium prices</Link> and{" "}
          <Link className="text-brand-700 hover:underline" href={consolePath("/ad-pricing")}>boost packs</Link> for
          their product IDs.
        </p>
        {!view.storeReady ? (
          <p className="mt-2 text-sm text-ink-soft">
            Add the RevenueCat keys to the server. Until then nobody can buy in the app through a store.
          </p>
        ) : null}
      </Panel>

      {view.countries.length === 0 ? <EmptyState title="No country has payment methods of its own" /> : null}
      {view.countries.map((c) => {
        const hasAdPrice = rates.some((r) => r.countryId === c.countryId && r.chargeModel === "CPM" && r.active);
        const warnings = countryWarnings(c, view, hasAdPrice);
        return (
          <section key={c.countryId} aria-labelledby={`country-${c.countryId}`} className="space-y-4">
            <h2 id={`country-${c.countryId}`} className="text-lg font-semibold text-ink">{c.name}</h2>
            {warnings.length > 0 ? (
              <Notice tone="warning">
                <ul className={warnings.length > 1 ? "list-disc space-y-1.5 pl-4" : ""}>
                  {warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Notice>
            ) : null}
            <Panel title="Where these methods replace the app store">
              <PlatformsForm country={c} />
            </Panel>
            <section className="rounded-2xl border border-line bg-white">
              <h3 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold text-ink">Methods</h3>
              <ul className="divide-y divide-line">
                {c.methods.map((m) => (
                  <MethodRow key={m.providerKey} method={m} />
                ))}
              </ul>
            </section>
            {c.methods.some((m) => m.providerKey === MANUAL_TRANSFER) ? (
              <Panel title="Accounts for manual transfer">
                <AccountsForm country={c} checkedBanks={view.checkedBanks} />
              </Panel>
            ) : null}
          </section>
        );
      })}
    </>
  );
}
