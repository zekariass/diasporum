import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { ReportActions } from "@/components/console/report-actions";
import { ApiProblem, Badge, EmptyState, PageHeader, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, humanize } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { getReports } from "@/lib/moderation/api";
import { canRemoveContent, targetLabel } from "@/lib/moderation/targets";
import { REPORT_FILTERS, type ReportStatus, type ReportView } from "@/lib/moderation/types";

export const metadata: Metadata = { title: "Moderation" };

type Search = Pick<PageProps<"/admin-console/moderation">, "searchParams">;

export default function ModerationPage({ searchParams }: PageProps<"/admin-console/moderation">) {
  return (
    <>
      <PageHeader
        title="Moderation"
        description="Reports from members. Resolving one closes every open report on the same content."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Queue searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Queue({ searchParams }: Search) {
  const sp = await searchParams;
  const status: ReportStatus = REPORT_FILTERS.find((s) => s === sp.status) ?? "OPEN";
  const result = await adminLoad(() => getReports(status));
  const base = consolePath("/moderation");

  return (
    <>
      <nav aria-label="Report status" className="flex gap-2">
        {REPORT_FILTERS.map((s) => (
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
        <EmptyState title={status === "OPEN" ? "No open reports" : "Nothing here"} body="Reports appear as soon as members send them." />
      ) : (
        <ul className="space-y-4">
          {result.data.map((r) => (
            <li key={r.id}>
              <ReportCard report={r} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ReportCard({ report: r }: { report: ReportView }) {
  const open = r.status !== "ACTIONED" && r.status !== "DISMISSED";
  const removable = canRemoveContent(r);
  return (
    <article className="space-y-3 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="danger">{humanize(r.reason)}</Badge>
        <Badge>{targetLabel(r.targetType)}</Badge>
        {r.contentStatus && <Badge tone="info">{humanize(r.contentStatus)}</Badge>}
        <span className="ml-auto text-xs text-muted">{formatDateTime(r.createdAt)}</span>
      </div>
      {r.excerpt !== null ? (
        <blockquote className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-ink">{r.excerpt}</blockquote>
      ) : (
        <p className="text-sm text-muted">No preview available for this content.</p>
      )}
      {r.details && <p className="break-words text-sm text-ink-soft">Reporter: {r.details}</p>}
      <p className="break-all text-xs text-muted">
        Target {r.targetId}
        {r.authorId && ` · Author ${r.authorId}`}
      </p>
      {open && <ReportActions reportId={r.id} removable={removable} hasAuthor={r.authorId !== null || r.targetType === "USER"} />}
    </article>
  );
}
