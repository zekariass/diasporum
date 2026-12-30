import type { ReactNode } from "react";
import { appStoreLinks } from "@/lib/site";
import { LogoMark } from "@/components/site/logo";
import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";
import { StoreButtons } from "@/components/landing/store-buttons";

const NAV = [
  { label: "About Diasporum", href: "/" },
  { label: "Events", href: "/events" },
];

const OPEN_BUTTON =
  "inline-flex w-full items-center justify-center rounded-full bg-brand-600 px-6 py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-600/30 sm:w-auto";

/**
 * "Open in the app" — a custom-scheme link into the installed app. Shown on phones and tablets
 * only, like the event pages: a desktop has no app to open, so it gets a hint instead.
 */
export function OpenInAppButton({ href }: { href: string }) {
  return (
    <>
      <a href={href} className={`${OPEN_BUTTON} lg:hidden`}>
        Open in the app
      </a>
      <p className="hidden text-[15px] font-semibold text-ink-soft lg:block">Open this link on your phone to see it in the Diasporum app.</p>
    </>
  );
}

/**
 * Landing page for links shared from the app (`/p/{id}`, `/invite`). When the app is installed and
 * app links are verified, the OS opens the app and this page is never seen; otherwise it offers the
 * app (custom scheme) and the stores. It renders only fixed copy — nothing from the URL.
 */
export function ShareLanding({
  eyebrow,
  title,
  body,
  action,
}: {
  eyebrow: string;
  title: string;
  body: ReactNode;
  /** The open-in-app control (usually an {@link OpenInAppButton}, possibly behind Suspense). */
  action: ReactNode;
}) {
  return (
    <>
      <SiteHeader nav={NAV} action={{ label: "Get the app", href: "/#download" }} />
      <main className="relative flex flex-1 items-center overflow-hidden bg-gradient-to-b from-brand-50 via-[#faf8ff] to-background px-4 py-16 sm:px-6 sm:py-24">
        <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full bg-brand-200/50 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-32 size-[420px] rounded-full bg-brand-100 blur-3xl" />

        <div className="relative mx-auto w-full max-w-xl rounded-[28px] border border-white/70 bg-white p-6 shadow-[0_30px_80px_-20px_rgba(76,29,149,0.35)] sm:p-10">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-brand-700">
            <LogoMark className="size-5" />
            {eyebrow}
          </p>
          <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-4xl">{title}</h1>
          <div className="mt-4 space-y-3 text-[16px] leading-relaxed text-ink-soft">{body}</div>

          <div className="mt-8">{action}</div>

          <div className="mt-8 border-t border-line pt-6">
            <p className="text-[13px] font-semibold text-ink-soft">Don&apos;t have the app yet?</p>
            <div className="mt-3">
              <StoreButtons links={appStoreLinks()} tone="dark" />
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
