import type { Metadata } from "next";

/**
 * Internal route for the admin console. Only reachable through proxy.ts's rewrite of
 * `/{ADMIN_CONSOLE_SLUG}/...`; direct requests 404. Never linked from public pages,
 * never in the sitemap or robots.txt.
 */
export const metadata: Metadata = {
  title: { default: "Admin console", template: "%s · Diasporum admin" },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  // Signed media URLs and outbound links must not learn the console path.
  referrer: "no-referrer",
};

export default function ConsoleRootLayout({ children }: LayoutProps<"/admin-console">) {
  return <div className="flex min-h-full flex-1 flex-col bg-[#f6f5fa]">{children}</div>;
}
