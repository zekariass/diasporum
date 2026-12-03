import Link from "next/link";
import type { ReactNode } from "react";
import type { ApiError } from "@/lib/api/types";
import type { Tone } from "@/lib/ads/format";

/* Small, composable console primitives (Server Components). */

const TONES: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
  warning: "bg-amber-50 text-amber-800 ring-amber-200",
  success: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  danger: "bg-rose-50 text-rose-800 ring-rose-200",
  info: "bg-sky-50 text-sky-800 ring-sky-200",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  crumbs,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  crumbs?: { label: string; href: string }[];
  actions?: ReactNode;
}) {
  return (
    <header className="border-b border-line bg-white px-5 py-6 sm:px-8">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1.5 text-sm text-muted">
          {crumbs.map((c) => (
            <span key={c.href} className="flex items-center gap-1.5">
              <Link href={c.href} className="hover:text-brand-700 hover:underline">
                {c.label}
              </Link>
              <span aria-hidden="true">/</span>
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
          {description && <div className="mt-1 max-w-3xl text-sm text-muted">{description}</div>}
        </div>
        {actions}
      </div>
    </header>
  );
}

export function Panel({
  title,
  children,
  aside,
  className = "",
}: {
  title?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-line bg-white ${className}`}>
      {title && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {aside}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Definition list for label/value detail rows. */
export function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-muted">{item.label}</dt>
          <dd className="mt-1 break-words text-sm text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-slate-700">{children}</code>;
}

export function EmptyState({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white px-6 py-16 text-center">
      <p className="text-base font-semibold text-ink">{title}</p>
      {body && <div className="mx-auto mt-1.5 max-w-md text-sm text-muted">{body}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  return <div className={`rounded-xl px-4 py-3 text-sm ring-1 ring-inset ${TONES[tone]}`}>{children}</div>;
}

/** The clean "no access" state shown for 403s (layout-level and page-level). */
export function NoAccessPanel({ email }: { email?: string | null }) {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-line bg-white p-8 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-full bg-rose-50 text-rose-600">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
          <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
        </svg>
      </span>
      <h1 className="mt-4 text-xl font-bold text-ink">No access</h1>
      <p className="mt-2 text-sm text-muted">
        {email ? (
          <>
            You&apos;re signed in as <span className="font-semibold text-ink">{email}</span>, but this account
            doesn&apos;t have platform-admin access.
          </>
        ) : (
          <>This account doesn&apos;t have platform-admin access.</>
        )}
      </p>
      <p className="mt-2 text-sm text-muted">Ask an existing platform admin to grant the role, then sign in again.</p>
    </div>
  );
}

/** Renders an API failure returned by `adminLoad`. */
export function ApiProblem({ error, notFoundLabel = "This record" }: { error: ApiError; notFoundLabel?: string }) {
  if (error.status === 403) return <NoAccessPanel />;
  if (error.status === 404) {
    return <EmptyState title={`${notFoundLabel} wasn't found`} body="It may have been deleted, or the link is wrong." />;
  }
  return (
    <Notice tone="danger">
      <p className="font-semibold">{error.message}</p>
      <p className="mt-1 text-xs opacity-80">
        {error.status} · {error.code}
      </p>
    </Notice>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="animate-pulse space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-14 rounded-xl bg-white ring-1 ring-line" />
      ))}
    </div>
  );
}
