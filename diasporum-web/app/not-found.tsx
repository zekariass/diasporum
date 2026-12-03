import Link from "next/link";
import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";

/**
 * Global 404. Wrong admin-console slugs land here too, rendered identically to any other
 * unknown path so the console's location can't be probed.
 */
export default function NotFound() {
  return (
    <>
      <SiteHeader nav={[{ label: "Events", href: "/events" }]} action={{ label: "Get the app", href: "/#download" }} />
      <main className="flex flex-1 items-center justify-center bg-background px-4 py-24">
        <div className="max-w-md text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">404</p>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">We couldn&apos;t find that page</h1>
          <p className="mt-3 text-ink-soft">The link may be broken, or the page may have moved.</p>
          <Link href="/" className="mt-8 inline-block rounded-full bg-brand-600 px-6 py-3 text-sm font-semibold text-white hover:bg-brand-700">
            Back to Diasporum
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
