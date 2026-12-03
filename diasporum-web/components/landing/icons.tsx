/** Stroke icons for the landing page feature grid (24px grid, currentColor). */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;

function base(props: P) {
  return {
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...props,
  };
}

export const FeedIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M7 9h10M7 13h6" />
  </svg>
);

export const ChatIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4A8 8 0 1 1 20 12Z" />
    <path d="M9 11h.01M12 11h.01M15 11h.01" strokeWidth={2.6} />
  </svg>
);

export const StoreIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 9.5 5.5 4h13L20 9.5a2.7 2.7 0 0 1-5.3.6 2.7 2.7 0 0 1-5.4 0 2.7 2.7 0 0 1-5.3-.6Z" />
    <path d="M5 11.5V20h14v-8.5M10 20v-5h4v5" />
  </svg>
);

export const CalendarIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="3" y="5" width="18" height="16" rx="3" />
    <path d="M8 3v4M16 3v4M3 10h18M8 14h3" />
  </svg>
);

export const HeartsIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 20.5 4.6 13a5 5 0 0 1 7-7.1l.4.4.4-.4a5 5 0 0 1 7 7.1L12 20.5Z" />
  </svg>
);

export const LuggageIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="5" y="7" width="14" height="13" rx="2.5" />
    <path d="M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7M9 11v5M15 11v5M8 20v1.5M16 20v1.5" />
  </svg>
);

export const BriefcaseIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="3" y="7" width="18" height="13" rx="2.5" />
    <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12.5h18M11 12.5v2h2v-2" />
  </svg>
);

export const GlobeIcon = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9S14.5 18.3 12 21c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z" />
  </svg>
);

export const HomeIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="m3 11 9-7 9 7" />
    <path d="M5 9.5V20h14V9.5" />
  </svg>
);

export const ShieldIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Z" />
    <path d="m9 12 2.2 2.2L15.5 10" />
  </svg>
);

export const LockIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  </svg>
);

export const FlagIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </svg>
);

export const ArrowRightIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 12h16M14 6l6 6-6 6" />
  </svg>
);

export const AppleIcon = (p: P) => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
    <path d="M16.37 12.62c-.02-2.34 1.92-3.47 2-3.52-1.09-1.6-2.79-1.82-3.4-1.84-1.44-.15-2.82.85-3.55.85-.74 0-1.86-.83-3.06-.81-1.57.02-3.02.92-3.83 2.33-1.64 2.84-.42 7.04 1.17 9.35.78 1.13 1.7 2.39 2.9 2.35 1.17-.05 1.61-.75 3.02-.75 1.4 0 1.8.75 3.04.73 1.26-.02 2.05-1.14 2.81-2.28.89-1.31 1.25-2.58 1.27-2.65-.03-.01-2.43-.93-2.45-3.71ZM14.06 5.75c.64-.78 1.08-1.86.96-2.94-.93.04-2.05.62-2.72 1.4-.6.69-1.12 1.79-.98 2.85 1.04.08 2.1-.53 2.74-1.31Z" />
  </svg>
);

export const PlayIcon = (p: P) => (
  <svg width={22} height={22} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}>
    <path d="M4.2 2.6a1.2 1.2 0 0 0-.4.9v17a1.2 1.2 0 0 0 .4.9l9.4-9.4-9.4-9.4Z" opacity=".9" />
    <path d="m16.6 8.7-3 3.3 3 3.3 3.6-2a1.5 1.5 0 0 0 0-2.6l-3.6-2Z" opacity=".75" />
    <path d="M4.9 2.2 16.6 8.7l-3 3.3L4.2 2.6c.2-.2.5-.4.7-.4Z" opacity=".6" />
    <path d="m13.6 12 3 3.3L4.9 21.8c-.2 0-.5-.2-.7-.4l9.4-9.4Z" opacity=".5" />
  </svg>
);
