import Link from "next/link";
import type { ComponentType, SVGProps } from "react";
import type { AppStoreLinks } from "@/lib/site";
import { StoreButtons } from "./store-buttons";
import {
  ArrowRightIcon,
  BriefcaseIcon,
  CalendarIcon,
  ChatIcon,
  FeedIcon,
  FlagIcon,
  GlobeIcon,
  HeartsIcon,
  HomeIcon,
  LockIcon,
  LuggageIcon,
  ShieldIcon,
  StoreIcon,
} from "./icons";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function SectionHeading({ eyebrow, title, intro }: { eyebrow: string; title: string; intro?: string }) {
  return (
    <div className="max-w-2xl">
      <p className="text-sm font-semibold uppercase tracking-wider text-brand-600">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-4xl">{title}</h2>
      {intro && <p className="mt-4 text-lg leading-relaxed text-ink-soft">{intro}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ How it works */

const STEPS: { title: string; body: string; icon: Icon }[] = [
  {
    title: "Tell us where you're from",
    body: "Your country of origin — the culture, language and food you grew up with.",
    icon: FlagIcon,
  },
  {
    title: "…and where you live now",
    body: "Your current country of residence — the place you're building a life in.",
    icon: HomeIcon,
  },
  {
    title: "Meet your community",
    body: "We place you in your home community automatically, free. Join more communities whenever you like.",
    icon: GlobeIcon,
  },
];

const EXAMPLES = [
  "Ethiopians in the United Kingdom",
  "Nigerians in Canada",
  "Eritreans in Germany",
  "Somalis in Sweden",
  "Ghanaians in the United States",
  "Kenyans in the UAE",
  "Filipinos in Australia",
  "Indians in Ireland",
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 bg-background py-20 sm:py-24">
      <div className="mx-auto max-w-[1272px] px-4 sm:px-6">
        <SectionHeading
          eyebrow="How it works"
          title="Two answers. One community that gets you."
          intro="No searching for the right group, no waiting for an invite. Your origin and residence decide your home community — so the people you meet share both sides of your story."
        />

        <ol className="mt-12 grid gap-5 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="relative rounded-3xl border border-line bg-white p-7">
              <span className="absolute right-6 top-6 text-5xl font-extrabold text-brand-100" aria-hidden="true">
                {i + 1}
              </span>
              <span className="grid size-12 place-items-center rounded-2xl bg-brand-600 text-white">
                <step.icon className="size-6" />
              </span>
              <h3 className="mt-5 text-lg font-bold text-ink">{step.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{step.body}</p>
            </li>
          ))}
        </ol>

        <div className="mt-10 rounded-3xl bg-brand-50 p-6 sm:p-8">
          <p className="text-sm font-semibold text-brand-800">Communities like</p>
          <ul className="mt-4 flex flex-wrap gap-2.5">
            {EXAMPLES.map((name) => (
              <li key={name} className="rounded-full bg-white px-4 py-2 text-sm font-medium text-ink-soft shadow-sm ring-1 ring-brand-100">
                {name}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm leading-relaxed text-ink-soft">
            Your home community&apos;s features are free. Want to stay close to family in another country too? Join
            extended communities — premium features there come with a plan.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Features */

interface Feature {
  id: string;
  title: string;
  body: string;
  icon: Icon;
  accent: string;
  link?: { label: string; href: string };
}

const FEATURES: Feature[] = [
  {
    id: "feature-feed",
    title: "Social feed",
    body: "Posts, photos and reels from your community — filtered by what matters here: immigration, health, education, family and more.",
    icon: FeedIcon,
    accent: "bg-brand-100 text-brand-700",
  },
  {
    id: "feature-messaging",
    title: "Messaging",
    body: "Private chats and community group conversations, in real time, with the people you've actually met.",
    icon: ChatIcon,
    accent: "bg-sky-100 text-sky-700",
  },
  {
    id: "feature-events",
    title: "Events",
    body: "Cultural festivals, networking nights, food markets and holiday celebrations near you — with tickets right in the app.",
    icon: CalendarIcon,
    accent: "bg-amber-100 text-amber-700",
    link: { label: "Browse events", href: "/events" },
  },
  {
    id: "feature-matchmaking",
    title: "Matchmaking",
    body: "Meet someone who shares your roots and your city. Built with safety controls so you stay in charge.",
    icon: HeartsIcon,
    accent: "bg-rose-100 text-rose-700",
  },
  {
    id: "feature-spare-bag",
    title: "Spare-bag travel",
    body: "Flying home with room in your luggage? List your spare capacity. Need something sent? Find a trusted traveller from your community.",
    icon: LuggageIcon,
    accent: "bg-emerald-100 text-emerald-700",
  },
  {
    id: "feature-business",
    title: "Business tools",
    body: "A workspace for community businesses: a public profile in the directory, listings, branches, a team and promotion to the right audience.",
    icon: BriefcaseIcon,
    accent: "bg-indigo-100 text-indigo-700",
  },
];

const MARKETPLACE = [
  { label: "Properties", body: "Rooms, flats and homes to rent or buy" },
  { label: "Vehicles", body: "Cars and more from people you can reach" },
  { label: "Jobs", body: "Roles from employers who value your background" },
  { label: "Services", body: "Lawyers, tutors, caterers, movers and more" },
  { label: "Shop", body: "Products from community sellers, paid securely" },
];

function FeatureCard({ feature }: { feature: Feature }) {
  return (
    <article id={feature.id} className="scroll-mt-24 flex flex-col rounded-3xl border border-line bg-white p-7 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-brand-900/5">
      <span className={`grid size-12 place-items-center rounded-2xl ${feature.accent}`}>
        <feature.icon className="size-6" />
      </span>
      <h3 className="mt-5 text-lg font-bold text-ink">{feature.title}</h3>
      <p className="mt-2 flex-1 text-[15px] leading-relaxed text-ink-soft">{feature.body}</p>
      {feature.link && (
        <Link href={feature.link.href} className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-900">
          {feature.link.label} <ArrowRightIcon className="size-4" />
        </Link>
      )}
    </article>
  );
}

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-[1272px] px-4 sm:px-6">
        <SectionHeading
          eyebrow="Everything in one app"
          title="All of diaspora life, in one place."
          intro="Stop juggling a dozen group chats and classifieds sites. Diasporum brings the whole community together — scoped to the people who share your story."
        />

        <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.slice(0, 2).map((f) => (
            <FeatureCard key={f.id} feature={f} />
          ))}

          {/* Marketplace — the widest surface, so it gets the tall card. */}
          <article
            id="marketplace"
            className="scroll-mt-24 rounded-3xl bg-gradient-to-br from-brand-700 to-brand-950 p-7 text-white md:col-span-2 lg:col-span-1 lg:row-span-2"
          >
            <span className="grid size-12 place-items-center rounded-2xl bg-white/15 text-white">
              <StoreIcon className="size-6" />
            </span>
            <h3 className="mt-5 text-lg font-bold">Marketplace</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-white/80">
              Buy, sell, rent and hire within a community you can trust.
            </p>
            <ul className="mt-6 space-y-3">
              {MARKETPLACE.map((m) => (
                <li key={m.label} className="rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/10">
                  <p className="text-[15px] font-semibold">{m.label}</p>
                  <p className="text-[13px] text-white/70">{m.body}</p>
                </li>
              ))}
            </ul>
          </article>

          {FEATURES.slice(2).map((f) => (
            <FeatureCard key={f.id} feature={f} />
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Trust */

const TRUST: { title: string; body: string; icon: Icon }[] = [
  {
    title: "Community-scoped by default",
    body: "What you share reaches your community — not the whole internet.",
    icon: GlobeIcon,
  },
  {
    title: "Privacy you control",
    body: "Choose who sees your profile, who can message you and what you show.",
    icon: LockIcon,
  },
  {
    title: "Moderated and reportable",
    body: "Report posts, listings, people and businesses that break the rules, for review.",
    icon: ShieldIcon,
  },
];

export function Trust() {
  return (
    <section className="bg-background py-20">
      <div className="mx-auto grid max-w-[1272px] gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:items-center">
        <SectionHeading eyebrow="Built for belonging" title="A safer place to be yourself." />
        <ul className="grid gap-4 sm:grid-cols-3">
          {TRUST.map((t) => (
            <li key={t.title} className="rounded-3xl border border-line bg-white p-6">
              <t.icon className="size-6 text-brand-600" />
              <h3 className="mt-4 font-bold text-ink">{t.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{t.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Download */

export function Download({ storeLinks }: { storeLinks: AppStoreLinks }) {
  return (
    <section id="download" className="scroll-mt-20 bg-background px-4 pb-24 sm:px-6">
      <div className="relative mx-auto max-w-[1272px] overflow-hidden rounded-[36px] bg-gradient-to-br from-brand-600 via-brand-800 to-brand-950 px-6 py-14 text-white sm:px-14 sm:py-20">
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-brand-400/30 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 left-1/3 size-96 rounded-full bg-fuchsia-400/20 blur-3xl" />
        <div className="relative max-w-2xl">
          <h2 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            Your community is already talking.
          </h2>
          <p className="mt-5 text-lg leading-relaxed text-white/80">
            Download Diasporum, answer two questions, and you&apos;re in. It&apos;s free to join your home community.
          </p>
          <div className="mt-9">
            <StoreButtons links={storeLinks} tone="light" />
          </div>
        </div>
      </div>
    </section>
  );
}
