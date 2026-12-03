import type { ReactNode } from "react";
import type { AppStoreLinks } from "@/lib/site";
import { AppleIcon, PlayIcon } from "./icons";

const BUTTON =
  "inline-flex min-w-[190px] items-center gap-3 rounded-xl px-5 py-3 text-left transition focus-visible:outline-none focus-visible:ring-4";

function StoreButton({
  href,
  icon,
  overline,
  label,
  tone,
}: {
  href: string | null;
  icon: ReactNode;
  overline: string;
  label: string;
  tone: "light" | "dark";
}) {
  const color =
    tone === "light"
      ? "bg-white text-ink hover:bg-brand-50 focus-visible:ring-white/40"
      : "bg-ink text-white hover:bg-brand-950 focus-visible:ring-brand-600/30";
  const content = (
    <>
      {icon}
      <span className="leading-tight">
        <span className="block text-[11px] font-medium opacity-70">{href ? overline : "Coming soon to"}</span>
        <span className="block text-[17px] font-semibold">{label}</span>
      </span>
    </>
  );
  if (!href) {
    return (
      <span className={`${BUTTON} ${color} cursor-default opacity-80`} aria-label={`${label} — coming soon`}>
        {content}
      </span>
    );
  }
  return (
    <a href={href} className={`${BUTTON} ${color}`} rel="noopener noreferrer" target="_blank">
      {content}
    </a>
  );
}

export function StoreButtons({ links, tone = "dark" }: { links: AppStoreLinks; tone?: "light" | "dark" }) {
  return (
    <div className="flex flex-wrap gap-3">
      <StoreButton href={links.ios} icon={<AppleIcon />} overline="Download on the" label="App Store" tone={tone} />
      <StoreButton href={links.android} icon={<PlayIcon />} overline="Get it on" label="Google Play" tone={tone} />
    </div>
  );
}
