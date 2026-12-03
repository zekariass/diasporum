import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { Badge, PageHeader } from "@/components/console/ui";
import { getReviewQueue } from "@/lib/ads/api";
import { adminLoad, getConsoleAccess } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { CONSOLE_SECTIONS, sectionHref } from "@/lib/console/nav";

export default function ConsoleOverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="Platform administration for Diasporum." />
      <div className="space-y-8 px-5 py-8 sm:px-8">
        <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-white ring-1 ring-line" />}>
          <AdminOnly>
            <Overview />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Overview() {
  const [access, queue] = await Promise.all([getConsoleAccess(), adminLoad(getReviewQueue)]);
  const base = consolePath();
  const name = access.kind === "admin" ? (access.admin.displayName ?? access.admin.email) : null;
  const pending = queue.ok ? queue.data.length : null;

  const sections = CONSOLE_SECTIONS.filter((s) => s.segment && s.ready);
  const planned = CONSOLE_SECTIONS.filter((s) => !s.ready);

  return (
    <>
      {name && <p className="text-sm text-muted">Signed in as <span className="font-semibold text-ink">{name}</span>.</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {sections.map((s) => (
          <Link
            key={s.label}
            href={sectionHref(base, s.segment)}
            className="group rounded-2xl border border-line bg-white p-6 transition hover:border-brand-300 hover:shadow-md hover:shadow-brand-900/5"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold text-ink group-hover:text-brand-800">{s.label}</h2>
              {s.segment === "ads" &&
                (pending === null ? (
                  <Badge tone="danger">Unavailable</Badge>
                ) : (
                  <Badge tone={pending > 0 ? "warning" : "success"}>
                    {pending > 0 ? `${pending} pending` : "Queue clear"}
                  </Badge>
                ))}
            </div>
            <p className="mt-2 text-sm text-muted">{s.description}</p>
          </Link>
        ))}
      </div>

      {planned.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Not in the console yet</h2>
          <p className="mt-1 text-sm text-muted">These admin APIs exist on the backend; their console pages are next.</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {planned.map((s) => (
              <li key={s.label} className="rounded-full bg-white px-3 py-1.5 text-sm text-ink-soft ring-1 ring-line">
                {s.label} <span className="font-mono text-xs text-slate-400">{s.api}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
