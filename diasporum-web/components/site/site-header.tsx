import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "./logo";

export interface NavItem {
  label: string;
  href: string;
}

const NAV_LINK =
  "rounded-md px-3 py-2 text-sm font-medium text-ink-soft transition hover:bg-brand-50 hover:text-brand-700";

/**
 * Shared sticky site header. Pages supply their own nav, primary action and optional
 * search slots (the events pages pass their search pill; the landing page passes none).
 */
export function SiteHeader({
  nav,
  action,
  search,
  mobileSearch,
}: {
  nav: NavItem[];
  action?: NavItem;
  search?: ReactNode;
  mobileSearch?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 shadow-[0_1px_2px_rgba(30,10,60,0.04)] backdrop-blur">
      <div className="mx-auto flex h-[68px] max-w-[1272px] items-center gap-5 px-4 sm:px-6">
        <Logo />

        {search}

        <nav aria-label="Main" className="ml-auto hidden items-center gap-1 lg:flex">
          {nav.map((item) => (
            <Link key={item.href + item.label} href={item.href} className={NAV_LINK}>
              {item.label}
            </Link>
          ))}
          {action && (
            <Link
              href={action.href}
              className="ml-2 rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              {action.label}
            </Link>
          )}
        </nav>

        {/* Mobile menu: native disclosure, no client JS. */}
        <details className="group relative ml-auto lg:hidden">
          <summary
            aria-label="Open menu"
            className="grid size-10 cursor-pointer list-none place-items-center rounded-md transition hover:bg-brand-50 [&::-webkit-details-marker]:hidden"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-ink-soft">
              <path d="M4 7h16M4 12h16M4 17h16" className="group-open:hidden" />
              <path d="M6 6l12 12M18 6L6 18" className="hidden group-open:block" />
            </svg>
          </summary>
          <div className="absolute right-0 top-12 w-60 rounded-xl border border-line bg-white p-2 shadow-xl">
            {nav.map((item) => (
              <Link key={item.href + item.label} href={item.href} className="block rounded-md px-3 py-2.5 text-sm font-medium text-ink-soft hover:bg-brand-50 hover:text-brand-700">
                {item.label}
              </Link>
            ))}
            {action && (
              <Link href={action.href} className="mt-1 block rounded-md bg-brand-600 px-3 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-700">
                {action.label}
              </Link>
            )}
          </div>
        </details>
      </div>

      {mobileSearch && <div className="border-t border-line px-4 py-2.5 md:hidden">{mobileSearch}</div>}
    </header>
  );
}
