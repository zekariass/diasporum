import type { Metadata } from "next";

/** Business dashboard: signed-in pages for people who sell, host events or advertise. */
export const metadata: Metadata = {
  title: { default: "Business dashboard", template: "%s · Diasporum Business" },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  // Signed photo URLs are on another host, which must not learn order or product ids.
  referrer: "no-referrer",
};

export default function BusinessLayout({ children }: LayoutProps<"/business">) {
  return <div className="flex min-h-full flex-1 flex-col bg-background">{children}</div>;
}
