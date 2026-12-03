import Link from "next/link";
import { cacheLife } from "next/cache";
import { Logo } from "./logo";

const COLUMNS: { heading: string; links: { label: string; href: string }[] }[] = [
  {
    heading: "Platform",
    links: [
      { label: "How it works", href: "/#how-it-works" },
      { label: "Features", href: "/#features" },
      { label: "Marketplace", href: "/#marketplace" },
      { label: "Get the app", href: "/#download" },
    ],
  },
  {
    heading: "Events",
    links: [
      { label: "Discover events", href: "/events" },
      { label: "This weekend", href: "/events?date=weekend" },
      { label: "Free events", href: "/events?price=free" },
      { label: "Online events", href: "/events?mode=online" },
    ],
  },
  {
    heading: "Community",
    links: [
      { label: "Social feed", href: "/#feature-feed" },
      { label: "Matchmaking", href: "/#feature-matchmaking" },
      { label: "Spare bag", href: "/#feature-spare-bag" },
      { label: "Business tools", href: "/#feature-business" },
    ],
  },
];

async function CopyrightYear() {
  "use cache";
  cacheLife("days");
  return <>{new Date().getFullYear()}</>;
}

export function SiteFooter() {
  return (
    <footer className="bg-ink text-white">
      <div className="mx-auto max-w-[1272px] px-4 py-14 sm:px-6">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <Logo tone="light" />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/70">
              Your world. Your people. The home for diaspora communities, wherever life takes you.
            </p>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.heading}>
              <h2 className="mb-4 text-sm font-bold uppercase tracking-wider">{col.heading}</h2>
              <ul className="space-y-2.5">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="text-sm text-white/75 hover:text-white hover:underline">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 border-t border-white/15 pt-6 text-[13px] text-white/60">
          © <CopyrightYear /> Diasporum
        </div>
      </div>
    </footer>
  );
}
