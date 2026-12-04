"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { signOut } from "@/app/admin-console/actions";
import { LogoMark } from "@/components/site/logo";
import { CONSOLE_SECTIONS, sectionHref, type ConsoleIcon } from "@/lib/console/nav";

const ICON_PATHS: Record<ConsoleIcon, string> = {
  overview: "M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6v-9h-6v9Zm0-16v5h6V4h-6Z",
  ads: "M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1Zm12-1.5a4 4 0 0 1 0 7M18.5 6a7.5 7.5 0 0 1 0 12",
  moderation: "M12 3 5 6v5c0 4.5 3 8.2 7 10 4-1.8 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4",
  billing: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 3h18M7 15h4",
  shop: "M5 8h14l-1 12H6L5 8Zm4 0V6a3 3 0 0 1 6 0v2",
  payments: "M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.6 4.5 3 4.5 1.3 4.5 3-2 3-4.5 3-4.5-1.3-4.5-3",
  "spare-bag": "M6 7h12a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Zm3 0V4h6v3",
  ticketing: "M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8Z",
  community: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 9a6 6 0 0 1 12 0M17 11a2.5 2.5 0 1 0 0-5M21 20a5 5 0 0 0-4-4.9",
  service: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5Z",
  taxonomy: "M4 5h7v6H4V5Zm9 8h7v6h-7v-6ZM7.5 11v5.5H13M13 8h4.5v5",
};

function Icon({ name, className = "size-[18px]" }: { name: ConsoleIcon; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

export interface SidebarIdentity {
  name: string;
  email: string | null;
  roles: string[];
}

export function ConsoleSidebar({ base, identity }: { base: string; identity: SidebarIdentity }) {
  // Active child segment of the dashboard layout: null (overview), "ads", "billing", …
  const active = useSelectedLayoutSegment();
  const ready = CONSOLE_SECTIONS.filter((s) => s.ready);
  const planned = CONSOLE_SECTIONS.filter((s) => !s.ready);

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-white lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <LogoMark className="size-7" />
          <div className="leading-tight">
            <p className="text-[15px] font-bold text-ink">diasporum</p>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-600">Admin console</p>
          </div>
        </div>

        <nav aria-label="Console" className="flex-1 overflow-y-auto px-3 pb-4">
          <ul className="space-y-0.5">
            {ready.map((s) => {
              const isActive = active === s.segment;
              return (
                <li key={s.label}>
                  <Link
                    href={sectionHref(base, s.segment)}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                      isActive ? "bg-brand-50 text-brand-800" : "text-ink-soft hover:bg-slate-50 hover:text-ink"
                    }`}
                  >
                    <Icon name={s.icon} className={`size-[18px] ${isActive ? "text-brand-600" : "text-muted"}`} />
                    {s.label}
                  </Link>
                </li>
              );
            })}
          </ul>

          {planned.length > 0 && (
            <>
              <p className="mb-1.5 mt-6 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">Coming soon</p>
              <ul className="space-y-0.5">
                {planned.map((s) => (
                  <li key={s.label} className="flex cursor-default items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-400" title={s.api}>
                    <Icon name={s.icon} className="size-[18px]" />
                    {s.label}
                  </li>
                ))}
              </ul>
            </>
          )}
        </nav>

        <div className="border-t border-line p-4">
          <p className="truncate text-sm font-semibold text-ink" title={identity.name}>
            {identity.name}
          </p>
          {identity.email && identity.email !== identity.name && (
            <p className="truncate text-xs text-muted" title={identity.email}>
              {identity.email}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1">
            {identity.roles.map((r) => (
              <span key={r} className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700">
                {r.replace(/_/g, " ")}
              </span>
            ))}
          </div>
          <form action={signOut} className="mt-3">
            <button type="submit" className="w-full rounded-lg border border-line px-3 py-2 text-sm font-semibold text-ink-soft transition hover:border-slate-300 hover:bg-slate-50">
              Sign out
            </button>
          </form>
        </div>
      </aside>

      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 border-b border-line bg-white lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <LogoMark className="size-6" />
            <span className="text-sm font-bold text-ink">Admin console</span>
          </div>
          <form action={signOut}>
            <button type="submit" className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink-soft">
              Sign out
            </button>
          </form>
        </div>
        <nav aria-label="Console" className="flex gap-1 overflow-x-auto px-3 pb-2">
          {ready.map((s) => {
            const isActive = active === s.segment;
            return (
              <Link
                key={s.label}
                href={sectionHref(base, s.segment)}
                aria-current={isActive ? "page" : undefined}
                className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium ${
                  isActive ? "bg-brand-600 text-white" : "bg-slate-100 text-ink-soft"
                }`}
              >
                {s.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </>
  );
}
