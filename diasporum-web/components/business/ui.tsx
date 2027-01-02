import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { SellerShop } from "@/lib/business/types";
import { RANGES, type Days } from "@/lib/business/series";
import type { StatusLook, Tone } from "@/lib/business/labels";

/* Small pieces shared by the business dashboard's pages. No hooks: usable on server and client. */

const BUTTON =
  "inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-[10px] border px-[18px] text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60";
export const PRIMARY = `${BUTTON} border-brand-600 bg-brand-600 text-white hover:border-brand-700 hover:bg-brand-700`;
export const SECONDARY = `${BUTTON} border-[#d3cfc8] bg-white text-ink hover:bg-background`;
export const INPUT =
  "block min-h-11 w-full rounded-[10px] border border-[#d3cfc8] bg-white px-3.5 text-sm text-ink outline-none transition placeholder:text-muted focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:bg-background disabled:text-muted";

/** Date and time fields: Safari only centres their text as a flex box. */
export const DATE = INPUT.replace("block", "flex items-center");

/** Safari ignores the height of its own select boxes, so the arrow is drawn here. */
export const SELECT = `${INPUT} appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='%236b6873'%20stroke-width='1.8'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='M7%2010l5%205%205-5'/%3E%3C/svg%3E")] bg-[length:20px] bg-[position:right_10px_center] bg-no-repeat pr-9`;

export function PageHeader({ title, description, back, children }: {
  title: ReactNode;
  description?: ReactNode;
  back?: { href: string; label: string };
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line bg-white px-5 py-6 sm:px-8">
      <div className="flex min-w-0 flex-col gap-1">
        {back && (
          <Link href={back.href} className="self-start text-sm font-semibold text-brand-700 hover:underline">
            {back.label}
          </Link>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2 empty:hidden">{children}</div>}
    </header>
  );
}

export function PageBody({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-5 px-5 pb-10 pt-6 sm:px-8">{children}</div>;
}

export function Card({ title, aside, children, className = "", flush = false }: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Without inner padding, for lists that run edge to edge. */
  flush?: boolean;
}) {
  return (
    <section className={`min-w-0 overflow-clip rounded-2xl border border-line bg-white ${className}`}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
          <h2 className="text-[15px] font-semibold leading-5 text-ink">{title}</h2>
          {aside}
        </div>
      )}
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

const TONES: Record<Tone, string> = {
  violet: "border-brand-200 bg-brand-50 text-brand-800",
  amber: "border-amber-200 bg-amber-50 text-amber-800",
  green: "border-emerald-200 bg-emerald-50 text-emerald-800",
  red: "border-rose-200 bg-rose-50 text-rose-800",
  grey: "border-line bg-background text-ink-soft",
};

export function Status({ look }: { look: StatusLook }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-[3px] text-xs font-semibold leading-4 ${TONES[look.tone]}`}>
      {look.label}
    </span>
  );
}

export function Notice({ tone = "grey", role, children }: { tone?: Tone; role?: "alert" | "status"; children: ReactNode }) {
  return (
    <div role={role} className={`rounded-xl border px-4 py-3 text-sm ${TONES[tone]}`}>
      {children}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-5 py-12 text-center">
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

/** A choice that is part of the page's address: tabs, time range, shop, currency. */
export function PillLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition ${
        active ? "border-brand-200 bg-brand-100 text-brand-800" : "border-line bg-white text-ink-soft hover:border-[#d3cfc8] hover:text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

export function PillRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {children}
    </nav>
  );
}

/** Heading of a graph section with its time range. */
export function RangeHeading({ title, days, href }: { title: string; days: Days; href: (days: Days) => string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <h2 className="text-lg font-bold text-ink">{title}</h2>
      <PillRow label="Time range">
        {RANGES.map((r) => (
          <PillLink key={r.days} href={href(r.days)} active={r.days === days}>
            {r.label}
          </PillLink>
        ))}
      </PillRow>
    </div>
  );
}

/** Shown only when the account has more than one shop. */
export function ShopPicker({ shops, current, href }: { shops: SellerShop[]; current: string; href: (shopId: string) => string }) {
  if (shops.length < 2) return null;
  return (
    <PillRow label="Shop">
      {shops.map((s) => (
        <PillLink key={s.id} href={href(s.id)} active={s.id === current}>
          {s.name}
        </PillLink>
      ))}
    </PillRow>
  );
}

/** Search box that works without JavaScript; `keep` carries the page's other choices along. */
export function SearchForm({ action, label, q, keep }: {
  action: string;
  label: string;
  q: string;
  keep: Record<string, string | undefined>;
}) {
  return (
    <form action={action} role="search" className="flex min-w-0 flex-[1_1_240px] gap-2 sm:max-w-sm">
      {Object.entries(keep).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
      <input type="search" name="q" defaultValue={q} aria-label={label} placeholder={label} maxLength={100} className={INPUT} />
      <button type="submit" className={SECONDARY}>
        Search
      </button>
    </form>
  );
}

/** A form field with its name above it. */
export function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`flex min-w-0 flex-col justify-end gap-1.5 text-sm font-medium text-ink-soft ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}

/** One choice out of a few, each with a line that explains it. */
export function Choices({ legend, name, options, value, wide = false, disabled = false, onChange }: {
  legend: string;
  name: string;
  options: readonly { value: string; label: string; detail: string }[];
  value: string;
  /** Two, or all three, next to each other when there is room. */
  wide?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = `${name}-label`;
  // Not a <fieldset>: Safari leaves an empty strip under one that holds a grid.
  return (
    <div role="radiogroup" aria-labelledby={id} className="min-w-0">
      <p id={id} className="mb-1.5 text-sm font-medium text-ink-soft">{legend}</p>
      <div className={`grid gap-2 ${!wide ? "" : options.length === 3 ? "lg:grid-cols-3" : "sm:grid-cols-2"}`}>
        {options.map((o) => (
          <label key={o.value} className={`flex gap-3 rounded-[10px] border px-3.5 py-3 ${value === o.value ? "border-brand-500 bg-brand-50" : "border-[#d3cfc8] bg-white"} ${disabled ? "opacity-60" : "cursor-pointer"}`}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} disabled={disabled} onChange={() => onChange(o.value)} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-semibold text-ink">{o.label}</span>
              <span className="text-[13px] leading-[18px] text-ink-soft">{o.detail}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** A yes or no with its explanation. */
export function Tick({ label, detail, checked, disabled = false, onChange }: {
  label: string;
  detail?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={`flex min-h-11 gap-3 py-2.5 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-semibold text-ink">{label}</span>
        {detail && <span className="text-[13px] leading-[18px] text-ink-soft">{detail}</span>}
      </span>
    </label>
  );
}

/** Numbered pages, counted from 0. Nothing when everything fits on one. */
export function Pager({ label, page, size, total, href }: { label: string; page: number; size: number; total: number; href: (page: number) => string }) {
  if (total <= size && page === 0) return null;
  const last = (page + 1) * size;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-2">
      {page > 0 && <Link href={href(page - 1)} className={SECONDARY}>Back</Link>}
      {last < total && <Link href={href(page + 1)} className={SECONDARY}>More</Link>}
      {page * size < total && (
        <span className="px-1 text-[13px] text-muted">{page * size + 1} to {Math.min(last, total)} of {total}</span>
      )}
    </nav>
  );
}

/** How far something is: tickets sold, guests checked in. The numbers are always next to it. */
export function ShareBar({ part, whole }: { part: number; whole: number }) {
  const share = whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0;
  return (
    <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-brand-100">
      <div className="h-2 rounded-full bg-brand-600" style={{ width: `${share}%` }} />
    </div>
  );
}

/** Day and month of an event, on its own clock. */
export function DateTile({ startsAt, timezone, plain = false }: { startsAt: string; timezone: string; plain?: boolean }) {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, ...options }).format(new Date(startsAt));
  return (
    <div className={`shrink-0 text-center text-brand-800 ${plain ? "w-11" : "w-[52px] rounded-xl bg-brand-50 py-2"}`}>
      <p className="text-xs font-semibold leading-[14px]">{part({ month: "short" })}</p>
      <p className={`font-bold ${plain ? "text-xl leading-6 text-ink" : "text-[22px] leading-[26px]"}`}>{part({ day: "numeric" })}</p>
    </div>
  );
}

/** Product photo, or a plain tile. Decorative: the name is always next to it. */
export function Thumb({ url, className = "size-11" }: { url: string | null; className?: string }) {
  if (!url) return <span aria-hidden="true" className={`shrink-0 rounded-[10px] bg-brand-50 ${className}`} />;
  return (
    <span className={`relative shrink-0 overflow-hidden rounded-[10px] bg-brand-50 ${className}`}>
      {/* Shop photos live on the storage host; unoptimized avoids pinning remote hosts in config. */}
      <Image src={url} alt="" fill unoptimized sizes="96px" className="object-cover" />
    </span>
  );
}

export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="border-b border-line bg-white px-5 py-6 sm:px-8">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-background" />
        <div className="mt-2 h-5 w-72 max-w-full animate-pulse rounded-lg bg-background" />
      </div>
      <div className="grid gap-5 px-5 pt-6 sm:px-8 lg:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[230px] animate-pulse rounded-2xl border border-line bg-white" />
        ))}
      </div>
    </div>
  );
}
