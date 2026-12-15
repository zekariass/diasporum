import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { ResolveItemForm, RunReconciliationForm } from "@/components/console/finance-forms";
import { ApiProblem, Badge, EmptyState, Mono, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, formatMinor, humanize } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { getReconciliationItems, getReconciliationRuns } from "@/lib/shop-finance/api";
import { itemTypeLabel, parseSummary, summaryEntries } from "@/lib/shop-finance/reconciliation";

export const metadata: Metadata = { title: "Reconciliation" };

export default function ReconciliationPage({ searchParams }: PageProps<"/admin-console/reconciliation">) {
  return (
    <>
      <PageHeader
        title="Reconciliation"
        description="Checks payments, refunds, seller transfers and balance payouts against the internal ledger for a window. Exceptions are missing ledger entries or amount mismatches; resolve each with a note once handled."
      />
      <div className="space-y-6 px-5 py-8 sm:px-8">
        <Panel title="Run reconciliation">
          <RunReconciliationForm />
        </Panel>
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Runs searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Runs({ searchParams }: Pick<PageProps<"/admin-console/reconciliation">, "searchParams">) {
  const sp = await searchParams;
  const result = await adminLoad(getReconciliationRuns);
  if (!result.ok) return <ApiProblem error={result.error} />;
  const base = consolePath("/reconciliation");
  const selected = typeof sp.run === "string" ? sp.run : result.data[0]?.id;
  const showAll = sp.all === "1";

  if (result.data.length === 0) {
    return <EmptyState title="No runs yet" body="Run a reconciliation for a window to see its results here." />;
  }
  return (
    <>
      <section className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-ink">Recent runs</h2>
        </div>
        <ul className="divide-y divide-line">
          {result.data.map((run) => {
            const entries = summaryEntries(parseSummary(run.summary));
            return (
              <li key={run.id} className={`px-5 py-3 ${run.id === selected ? "bg-brand-50/50" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Link href={`${base}?run=${run.id}`} className="text-sm font-semibold text-brand-700 hover:underline">
                    {formatDateTime(run.period_start)} to {formatDateTime(run.period_end)}
                  </Link>
                  <Badge tone={run.status === "COMPLETED" ? "success" : "neutral"}>{humanize(run.status)}</Badge>
                  <span className="text-xs text-muted">started {formatDateTime(run.started_at)}</span>
                </div>
                {entries.length > 0 && (
                  <p className="mt-1 text-xs text-ink-soft">
                    {entries.map((e) => `${e.label}: ${e.value}`).join(" · ")}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {selected && <Items runId={selected} showAll={showAll} base={base} />}
    </>
  );
}

async function Items({ runId, showAll, base }: { runId: string; showAll: boolean; base: string }) {
  const result = await adminLoad(() => getReconciliationItems(runId, !showAll));
  if (!result.ok) return <ApiProblem error={result.error} />;
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-ink">{showAll ? "All items" : "Exceptions"} in the selected run</h2>
        <Link
          href={showAll ? `${base}?run=${runId}` : `${base}?run=${runId}&all=1`}
          className="text-sm font-semibold text-brand-700 hover:underline"
        >
          {showAll ? "Show exceptions only" : "Show all items"}
        </Link>
      </div>
      {result.data.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">{showAll ? "This run has no items." : "No exceptions. Everything matched."}</p>
      ) : (
        <ul className="divide-y divide-line">
          {result.data.map((item) => (
            <li key={item.id} className="space-y-2 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{itemTypeLabel(item.item_type)}</Badge>
                <Badge tone={item.status === "MATCHED" ? "success" : "warning"}>{humanize(item.status)}</Badge>
                <Mono>{item.reference_id}</Mono>
              </div>
              <p className="text-sm text-ink-soft">
                Expected {item.expected_amount_minor === null ? "—" : formatMinor(item.expected_amount_minor, item.currency)} ·
                ledger {item.actual_amount_minor === null ? "none" : formatMinor(item.actual_amount_minor, item.currency)}
                {item.provider_reference ? ` · ${item.provider_reference}` : ""}
              </p>
              {item.resolved_at ? (
                <p className="text-sm text-emerald-700">
                  Resolved {formatDateTime(item.resolved_at)}: {item.resolution_note}
                </p>
              ) : (
                item.status !== "MATCHED" && <ResolveItemForm id={item.id} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
