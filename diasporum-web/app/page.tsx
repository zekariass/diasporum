import type { Metadata } from "next";
import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";
import { Hero } from "@/components/landing/hero";
import { Download, Features, HowItWorks, Trust } from "@/components/landing/sections";
import { SITE_DESCRIPTION, appStoreLinks } from "@/lib/site";

export const metadata: Metadata = {
  // Root layout supplies the default title; keep it un-templated on the home page.
  title: { absolute: "Diasporum — Your world. Your people." },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

const NAV = [
  { label: "How it works", href: "/#how-it-works" },
  { label: "Features", href: "/#features" },
  { label: "Marketplace", href: "/#marketplace" },
  { label: "Events", href: "/events" },
];

export default function Home() {
  const storeLinks = appStoreLinks();
  return (
    <>
      <SiteHeader nav={NAV} action={{ label: "Get the app", href: "/#download" }} />
      <main className="flex-1">
        <Hero storeLinks={storeLinks} />
        <HowItWorks />
        <Features />
        <Trust />
        <Download storeLinks={storeLinks} />
      </main>
      <SiteFooter />
    </>
  );
}
