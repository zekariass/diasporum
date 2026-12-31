import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { BTN_GHOST, FIELD } from "@/components/console/finance-ui";
import {
  AddPriceForm,
  BusinessPlanRow,
  FeatureForm,
  PlanDetailsForm,
  PriceRow,
} from "@/components/console/plan-editor";
import { ApiProblem, EmptyState, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { getPlans, searchBusinessPlans } from "@/lib/billing/api";
import { yearlyDeals } from "@/lib/billing/plans";
import type { Plan, PlanFeature } from "@/lib/billing/types";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { listActiveCountries } from "@/lib/taxonomy/api";

export const metadata: Metadata = { title: "Plans and billing" };

const BUSINESSES = "businesses";

export default function BillingPage({ searchParams }: PageProps<"/admin-console/billing">) {
  return (
    <>
      <PageHeader
        title="Plans and billing"
        description="What each plan includes, how much of it, and what it costs. Changes apply right away, without a new app version. Reading, replying, messaging, search and asking for help at home stay free for everyone."
      />
      <div className="space-y-6 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows rows={6} />}>
          <AdminOnly>
            <Plans searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Plans({ searchParams }: Pick<PageProps<"/admin-console/billing">, "searchParams">) {
  const sp = await searchParams;
  const requested = typeof sp.plan === "string" ? sp.plan : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const result = await adminLoad(async () => {
    const [plans, countries, businesses] = await Promise.all([
      getPlans(),
      listActiveCountries(),
      requested === BUSINESSES ? searchBusinessPlans(q) : [],
    ]);
    return { plans, countries, businesses };
  });
  if (!result.ok) return <ApiProblem error={result.error} notFoundLabel="This plan" />;

  const { plans, countries, businesses } = result.data;
  if (plans.length === 0) return <EmptyState title="No plans configured" />;
  const showBusinesses = requested === BUSINESSES;
  const plan =
    plans.find((p) => p.planKey === requested) ??
    plans.find((p) => p.accountType === "PERSONAL" && !p.free && p.onSale) ??
    plans[0];
  const businessPlans = plans.filter((p) => p.accountType === "BUSINESS");

  return (
    <>
      <div className="float-right flex gap-2">
        {[
          { path: "/billing/payment-methods", label: "Payment methods" },
          { path: "/billing/payment-proofs", label: "Payment proofs" },
        ].map((l) => (
          <Link
            key={l.path}
            href={consolePath(l.path)}
            className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-brand-700 ring-1 ring-line transition hover:bg-slate-50"
          >
            {l.label}
          </Link>
        ))}
      </div>
      <nav aria-label="Plans" className="flex flex-wrap gap-x-8 gap-y-3">
        <Tabs title="Members" plans={plans.filter((p) => p.accountType === "PERSONAL")} active={showBusinesses ? null : plan.planKey} />
        <Tabs title="Businesses" plans={businessPlans} active={showBusinesses ? null : plan.planKey}>
          <Tab href={`${consolePath("/billing")}?plan=${BUSINESSES}`} active={showBusinesses}>
            Who has what
          </Tab>
        </Tabs>
      </nav>

      {showBusinesses ? (
        <Panel title="Business accounts">
          <form className="flex flex-wrap items-end gap-3" role="search">
            <input type="hidden" name="plan" value={BUSINESSES} />
            <label className="block">
              <span className="text-xs font-medium text-ink-soft">Business name</span>
              <input name="q" type="search" defaultValue={q} className={`${FIELD} mt-1 block w-72`} />
            </label>
            <button type="submit" className={BTN_GHOST}>
              Search
            </button>
          </form>
          <p className="mt-3 text-xs text-muted">
            Business plans are not sold in the app yet. Put a business on a plan here once it has paid you.
          </p>
          {businesses.length === 0 ? (
            <p className="mt-6 text-sm text-muted">No business accounts found.</p>
          ) : (
            <ul className="-mx-5 -mb-5 mt-5 divide-y divide-line border-t border-line">
              {businesses.map((b) => (
                <BusinessPlanRow key={b.businessAccountId} business={b} plans={businessPlans} />
              ))}
            </ul>
          )}
        </Panel>
      ) : (
        <PlanSections key={plan.planKey} plan={plan} countries={countries} />
      )}
    </>
  );
}

function PlanSections({ plan, countries }: { plan: Plan; countries: Awaited<ReturnType<typeof listActiveCountries>> }) {
  const groups = new Map<string, PlanFeature[]>();
  for (const f of plan.features) groups.set(f.group, [...(groups.get(f.group) ?? []), f]);
  return (
    <>
      <Panel
        title={plan.displayName}
        aside={
          plan.free ? null : (
            <span className="text-sm text-muted">
              {plan.subscribers.toLocaleString("en-GB")} {plan.subscribers === 1 ? "subscriber" : "subscribers"}
            </span>
          )
        }
      >
        <PlanDetailsForm plan={plan} />
      </Panel>

      {[...groups].map(([group, features]) => (
        <section key={group} className="rounded-2xl border border-line bg-white">
          <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold text-ink">{group}</h2>
          <div className="divide-y divide-line">
            {features.map((f) => (
              <FeatureForm key={f.featureKey} planKey={plan.planKey} feature={f} />
            ))}
          </div>
        </section>
      ))}

      {!plan.free && <Prices plan={plan} countries={countries} />}
    </>
  );
}

function Prices({ plan, countries }: { plan: Plan; countries: Awaited<ReturnType<typeof listActiveCountries>> }) {
  const deals = yearlyDeals(plan.prices);
  const noCheaper = deals.filter((d) => d.saving <= 0);
  return (
    <section className="rounded-2xl border border-line bg-white">
      <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold text-ink">Prices</h2>
      {noCheaper.length > 0 && (
        <div className="px-5 pt-4">
          <Notice tone="warning">
            Paying yearly is no cheaper than twelve months in {noCheaper.map((d) => `${d.market} (${d.currencyCode})`).join(", ")}.
          </Notice>
        </div>
      )}
      {plan.prices.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">
          No prices yet. {plan.accountType === "PERSONAL" ? "The plan can't be bought until you add one." : ""}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {plan.prices.map((p) => (
            <PriceRow key={p.id} price={p} />
          ))}
        </ul>
      )}
      <AddPriceForm planKey={plan.planKey} countries={countries} />
    </section>
  );
}

function Tabs({
  title,
  plans,
  active,
  children,
}: {
  title: string;
  plans: Plan[];
  active: string | null;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-muted">{title}</p>
      <div className="inline-flex flex-wrap rounded-xl bg-white p-1 ring-1 ring-line">
        {plans.map((p) => (
          <Tab key={p.planKey} href={`${consolePath("/billing")}?plan=${p.planKey}`} active={p.planKey === active}>
            {p.displayName}
            {!p.free && !p.onSale && p.accountType === "PERSONAL" ? " (not on sale)" : ""}
          </Tab>
        ))}
        {children}
      </div>
    </div>
  );
}

function Tab({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
        active ? "bg-brand-600 text-white" : "text-ink-soft hover:bg-slate-50"
      }`}
    >
      {children}
    </Link>
  );
}
