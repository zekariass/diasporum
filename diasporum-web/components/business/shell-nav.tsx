"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams, useSelectedLayoutSegment } from "next/navigation";
import { initials } from "@/lib/business/format";
import { PERSONAL_ACCOUNT, accountPath } from "@/lib/business/paths";

/* The parts of the dashboard's frame that react to where the viewer is. */

export interface AccountChoice {
  id: string;
  name: string;
  /** "Personal", or "Business, owner". */
  detail: string;
}

const PAGES = [
  { page: "", segment: null, label: "Overview", icon: "M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6v-9h-6v9Zm0-16v5h6V4h-6Z" },
  { page: "orders", segment: "orders", label: "Orders", icon: "M4 7l8-4 8 4v10l-8 4-8-4V7Zm0 0 8 4 8-4M12 11v10" },
  { page: "returns", segment: "returns", label: "Returns", icon: "M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3" },
  { page: "messages", segment: "messages", label: "Messages", icon: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-4 4v-4H6a2 2 0 0 1-2-2V6Z" },
  { page: "products", segment: "products", label: "Products", icon: "M5 8h14l-1 12H6L5 8Zm4 0V6a3 3 0 0 1 6 0v2" },
  { page: "events", segment: "events", label: "Events", icon: "M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4V8Z" },
  { page: "ads", segment: "ads", label: "Ads", icon: "M4 10v4a1 1 0 0 0 1 1h2l8 4V5L7 9H5a1 1 0 0 0-1 1Zm14-1a4 4 0 0 1 0 6M8 15l1 5h3l-1-3.5" },
  { page: "directory", segment: "directory", label: "Directory", icon: "M4 10l1.5-5h13L20 10M5 10v10h14V10M4 10h16M10 20v-5h4v5" },
  { page: "money", segment: "money", label: "Money", icon: "M4 7a2 2 0 0 1 2-2h11v3M4 7v10a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2Zm12 7h.5" },
  { page: "team", segment: "team", label: "Team", icon: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 9a6 6 0 0 1 12 0M17 11a2.5 2.5 0 1 0 0-5M21 20a5 5 0 0 0-4-4.9" },
] as const;

/** What waits for an answer, for the bubbles in the menu. */
export interface Waiting {
  /** Returns and problems, for every shop whose orders the member handles; first the shop that shows without a choice. */
  shops: { id: string; count: number }[];
  messages: number;
}

function Bubble({ page, waiting }: { page: string; waiting: Promise<Waiting> }) {
  const { shops, messages } = use(waiting);
  const shop = useSearchParams().get("shop");
  const n = page === "messages" ? messages : (shops.find((s) => s.id === shop) ?? shops[0])?.count ?? 0;
  if (n === 0) return null;
  return (
    <span className="ml-auto min-w-[22px] rounded-full bg-brand-700 px-1.5 text-center text-xs font-bold leading-[22px] text-white">
      {n > 99 ? "99+" : n}<span className="sr-only"> waiting</span>
    </span>
  );
}

function Icon({ d, className = "size-[18px]" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** Links to the account's pages; keeps the chosen shop and time range. Only a business has a team. */
export function Pages({ account, variant, waiting }: { account: string; variant: "sidebar" | "tabs"; waiting: Promise<Waiting> }) {
  const active = useSelectedLayoutSegment();
  const search = useSearchParams();
  const keep = { shop: search.get("shop"), days: search.get("days") };
  const tabs = useRef<HTMLUListElement>(null);
  // On a phone the tabs are wider than the screen: bring the open one into view.
  useEffect(() => {
    const list = tabs.current;
    const open = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && open) list.scrollLeft = open.offsetLeft - (list.clientWidth - open.offsetWidth) / 2;
  }, [active]);
  const look = variant === "sidebar"
    ? { list: "flex flex-col gap-1", link: "flex min-h-11 items-center gap-3 rounded-lg px-3", on: "bg-brand-50 text-brand-800", off: "text-ink-soft hover:bg-background hover:text-ink" }
    : { list: "relative flex overflow-x-auto sm:gap-1", link: "flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 px-2 sm:px-3", on: "border-brand-600 text-brand-800", off: "border-transparent text-ink-soft" };
  return (
    <nav aria-label="Business dashboard">
      <ul ref={tabs} className={look.list}>
        {PAGES.filter((p) => p.page !== "team" || account !== PERSONAL_ACCOUNT).map((p) => (
          <li key={p.label}>
            <Link
              href={accountPath(account, p.page, keep)}
              aria-current={active === p.segment ? "page" : undefined}
              className={`text-sm font-medium transition ${look.link} ${active === p.segment ? look.on : look.off}`}
            >
              <Icon d={p.icon} className={`size-[18px] ${variant === "tabs" ? "max-sm:hidden" : ""}`} />
              {p.label}
              {(p.page === "returns" || p.page === "messages") && <Suspense fallback={null}><Bubble page={p.page} waiting={waiting} /></Suspense>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Avatar({ choice, className }: { choice: AccountChoice; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center font-bold text-white ${choice.detail === "Personal" ? "bg-teal-700" : "bg-brand-800"} ${className}`}
    >
      {initials(choice.name)}
    </span>
  );
}

function Names({ choice }: { choice: AccountChoice }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-sm font-semibold text-ink">{choice.name}</span>
      <span className="truncate text-xs text-muted">{choice.detail}</span>
    </span>
  );
}

/** Which account the pages show. Plain text when there is only one. */
export function AccountSwitcher({ accounts, current }: { accounts: AccountChoice[]; current: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const shown = accounts.find((a) => a.id === current) ?? accounts[0];

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const frame = "flex min-h-14 w-full items-center gap-2.5 rounded-xl border border-[#d3cfc8] bg-white px-2.5 py-2 text-left";
  if (accounts.length < 2) {
    return (
      <div className={frame}>
        <Avatar choice={shown} className="size-9 rounded-[9px] text-[13px]" />
        <Names choice={shown} />
      </div>
    );
  }
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        box.current?.querySelector("button")?.focus();
      }}
    >
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Change account. Now showing ${shown.name}`} className={`${frame} hover:bg-background`}>
        <Avatar choice={shown} className="size-9 rounded-[9px] text-[13px]" />
        <Names choice={shown} />
        <Icon d="M8 10l4-4 4 4M8 14l4 4 4-4" className="size-[18px] text-muted" />
      </button>
      {open && (
        <ul className="absolute inset-x-0 top-full z-40 mt-1.5 flex max-h-80 flex-col gap-0.5 overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-[0_8px_24px_rgba(21,20,26,0.08)]">
          {accounts.map((a) => (
            <li key={a.id}>
              <Link
                href={accountPath(a.id)}
                onClick={() => setOpen(false)}
                aria-current={a.id === current ? "true" : undefined}
                className="flex min-h-12 items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-background"
              >
                <Avatar choice={a} className="size-8 rounded-lg text-xs" />
                <Names choice={a} />
                {a.id === current && <Icon d="M5 12l5 5 9-10" className="size-[18px] text-brand-600" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
