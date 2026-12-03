import Link from "next/link";
import type { AppStoreLinks } from "@/lib/site";
import { LogoMark } from "@/components/site/logo";
import { StoreButtons } from "./store-buttons";
import { ArrowRightIcon, CalendarIcon, HeartsIcon } from "./icons";

/** Simplified Ethiopian tricolour (no emblem) — emoji flags do not render on Windows. */
function EthiopiaFlag({ className = "h-4 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 30 20" className={`${className} overflow-hidden rounded-[3px] shadow-sm`} aria-hidden="true">
      <rect width="30" height="20" fill="#da121a" />
      <rect width="30" height="13.33" fill="#fcdd09" />
      <rect width="30" height="6.67" fill="#078930" />
      <circle cx="15" cy="10" r="4.2" fill="#0f47af" />
    </svg>
  );
}

/** Simplified Union Flag. */
function UkFlag({ className = "h-4 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 60 40" className={`${className} overflow-hidden rounded-[3px] shadow-sm`} aria-hidden="true">
      <rect width="60" height="40" fill="#012169" />
      <path d="M0 0l60 40M60 0L0 40" stroke="#fff" strokeWidth="8" />
      <path d="M0 0l60 40M60 0L0 40" stroke="#c8102e" strokeWidth="3" />
      <path d="M30 0v40M0 20h60" stroke="#fff" strokeWidth="12" />
      <path d="M30 0v40M0 20h60" stroke="#c8102e" strokeWidth="7" />
    </svg>
  );
}

function CommunityCard() {
  return (
    <div className="relative w-full max-w-[360px] rounded-[28px] border border-white/70 bg-white p-5 shadow-[0_30px_80px_-20px_rgba(76,29,149,0.45)]">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-brand-700">
        <LogoMark className="size-5" />
        Your community is waiting
      </div>

      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-[13px]">
        <div className="rounded-2xl bg-brand-50 p-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">From</p>
          <p className="mt-1 flex items-center gap-2 font-semibold text-ink">
            <EthiopiaFlag /> Ethiopia
          </p>
        </div>
        <span className="text-lg font-bold text-brand-400" aria-hidden="true">+</span>
        <div className="rounded-2xl bg-brand-50 p-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Lives in</p>
          <p className="mt-1 flex items-center gap-2 font-semibold text-ink">
            <UkFlag /> United Kingdom
          </p>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl bg-gradient-to-br from-brand-600 to-brand-900 p-5 text-white">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70">Auto-assigned</p>
        <p className="mt-1 text-xl font-bold leading-snug">Ethiopians in the United Kingdom</p>
        <p className="mt-1 text-[13px] text-white/80">People, conversations and opportunities close to home.</p>
        <div className="mt-4 flex items-center justify-between">
          <div className="flex -space-x-2" aria-hidden="true">
            {["bg-amber-300", "bg-rose-300", "bg-emerald-300", "bg-sky-300"].map((c) => (
              <span key={c} className={`size-7 rounded-full border-2 border-brand-800 ${c}`} />
            ))}
          </div>
          <span className="rounded-full bg-white px-3 py-1.5 text-[12px] font-semibold text-brand-800">Join community</span>
        </div>
      </div>

      <p className="mt-3 text-center text-[12px] text-muted">You can switch communities anytime.</p>
    </div>
  );
}

function FloatingEvent() {
  return (
    <div className="absolute -left-6 bottom-10 hidden w-56 rounded-2xl bg-white p-3.5 shadow-xl ring-1 ring-black/5 sm:block lg:-left-16">
      <div className="flex items-center gap-2 text-[12px] font-semibold text-brand-700">
        <CalendarIcon className="size-4" /> Sat · 2:00 PM
      </div>
      <p className="mt-1 text-[13px] font-semibold leading-snug text-ink">Community gathering — Leeds</p>
      <p className="mt-0.5 text-[12px] text-muted">48 going from your community</p>
    </div>
  );
}

function FloatingReaction() {
  return (
    <div className="absolute -right-4 top-8 hidden items-center gap-2 rounded-full bg-white py-2 pl-2 pr-4 shadow-xl ring-1 ring-black/5 sm:flex lg:-right-10">
      <span className="grid size-8 place-items-center rounded-full bg-rose-50 text-[#ff3040]">
        <HeartsIcon className="size-4" />
      </span>
      <span className="text-[12px] font-semibold text-ink">Selam got her ILR 🎉</span>
    </div>
  );
}

export function Hero({ storeLinks }: { storeLinks: AppStoreLinks }) {
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-brand-50 via-[#faf8ff] to-background">
      <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full bg-brand-200/50 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-32 size-[420px] rounded-full bg-brand-100 blur-3xl" />

      <div className="relative mx-auto grid max-w-[1272px] items-center gap-14 px-4 pb-20 pt-14 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:pb-28 lg:pt-20">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-brand-700 shadow-sm ring-1 ring-brand-100">
            <span className="size-1.5 rounded-full bg-brand-600" /> The home for diaspora communities
          </p>

          <h1 className="mt-6 text-[44px] font-extrabold leading-[1.02] tracking-tight text-ink sm:text-6xl lg:text-[68px]">
            Your world.
            <br />
            Your{" "}
            <span className="relative inline-block">
              people.
              <svg viewBox="0 0 200 16" preserveAspectRatio="none" aria-hidden="true" className="absolute -bottom-2 left-0 h-3 w-full text-brand-500">
                <path d="M3 12C50 4 140 2 197 9" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
              </svg>
            </span>
          </h1>

          <p className="mt-7 max-w-xl text-lg leading-relaxed text-ink-soft">
            Tell us where you&apos;re from and where you live now — Diasporum places you in your community
            automatically. Then everything you need is in one place: the conversations, the marketplace, the
            events and the people who understand both of your homes.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href="#download"
              className="inline-flex items-center gap-2 rounded-full bg-brand-600 px-7 py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-700"
            >
              Get the app <ArrowRightIcon className="size-4" />
            </Link>
            <Link
              href="/events"
              className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white px-7 py-3.5 text-[15px] font-semibold text-brand-800 transition hover:border-brand-400 hover:bg-brand-50"
            >
              Explore events
            </Link>
          </div>

          <div className="mt-8">
            <StoreButtons links={storeLinks} />
          </div>
        </div>

        <div className="relative mx-auto flex w-full max-w-[440px] justify-center py-6">
          <CommunityCard />
          <FloatingEvent />
          <FloatingReaction />
        </div>
      </div>
    </section>
  );
}
