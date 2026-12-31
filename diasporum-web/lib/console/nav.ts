/**
 * Console section registry. Adding an admin surface = one entry here + one page at
 * `app/admin-console/(dashboard)/{segment}/page.tsx`. Entries with `ready: false` show in
 * the sidebar as "coming soon" so admins can see what is planned; flip the flag when the
 * page lands.
 */

export type ConsoleIcon =
  | "overview"
  | "ads"
  | "moderation"
  | "billing"
  | "shop"
  | "payments"
  | "ticketing"
  | "community"
  | "taxonomy";

export interface ConsoleSection {
  /** URL segment under the console root; null for the overview. */
  segment: string | null;
  label: string;
  icon: ConsoleIcon;
  ready: boolean;
  /** Backend surface it drives, for the overview cards. */
  api?: string;
  description?: string;
}

export const CONSOLE_SECTIONS: ConsoleSection[] = [
  { segment: null, label: "Overview", icon: "overview", ready: true },
  {
    segment: "ads",
    label: "Ad review",
    icon: "ads",
    ready: true,
    api: "/admin/ads",
    description: "Review submitted campaigns: creative, targeting and budget. Approve or reject with a reason.",
  },
  {
    segment: "ad-pricing",
    label: "Ad pricing",
    icon: "ads",
    ready: true,
    api: "/admin/ads/rate-cards",
    description: "Platform rate cards per country and charge model, and the boost packs sold through the app stores.",
  },
  {
    segment: "billing",
    label: "Plans and billing",
    icon: "billing",
    ready: true,
    api: "/admin/billing",
    description: "What each plan includes, its limits and prices, which plan a business is on, and how members pay in each country.",
  },
  {
    segment: "moderation",
    label: "Moderation",
    icon: "moderation",
    ready: true,
    api: "/moderation/reports",
    description: "Reported posts, comments and members: dismiss, remove, mute or ban.",
  },
  {
    segment: "manual-payouts",
    label: "Manual payouts",
    icon: "payments",
    ready: true,
    api: "/admin/shop/finance/manual-payouts",
    description: "Seller payouts paid outside Diasporum in countries without a payout provider: reveal details, mark paid or failed.",
  },
  {
    segment: "payee-accounts",
    label: "Payee accounts",
    icon: "payments",
    ready: true,
    api: "/admin/payments/payee-accounts",
    description: "Verify seller payout accounts, including manual bank and mobile-money details.",
  },
  {
    segment: "shop-finance",
    label: "Shop finance",
    icon: "shop",
    ready: true,
    api: "/admin/shop/finance/failures",
    description: "Failed transfers, payouts and refunds, chargebacks, open disputes and early earnings release.",
  },
  {
    segment: "reconciliation",
    label: "Reconciliation",
    icon: "shop",
    ready: true,
    api: "/admin/shop/finance/reconciliation",
    description: "Check payments, refunds, transfers and balance payouts against the ledger.",
  },
  {
    segment: "shop-markets",
    label: "Shop markets",
    icon: "shop",
    ready: true,
    api: "/admin/shop/markets",
    description: "Per-country shop settings, currencies and tax liability.",
  },
  {
    segment: "provider-accounts",
    label: "Provider accounts",
    icon: "payments",
    ready: true,
    api: "/admin/payments/provider-accounts",
    description: "Settlement currencies of each payment-provider account.",
  },
  {
    segment: "payment-routes",
    label: "Payment routes",
    icon: "payments",
    ready: true,
    api: "/admin/payments/collection-routes",
    description: "Which provider account charges buyers for each market, currency and payment method, and which pays sellers.",
  },
  {
    segment: "payment-corridors",
    label: "Payment corridors",
    icon: "payments",
    ready: true,
    api: "/admin/payments/corridors",
    description: "Compliance-approved cross-border pairs: which buyers can pay sellers paid out in another country.",
  },
  {
    segment: "ticketing",
    label: "Ticketing",
    icon: "ticketing",
    ready: true,
    api: "/admin/ticketing",
    description: "Organiser payouts and payout accounts, refunds paid by hand or forced by an admin, and the ticket fee rules of each market.",
  },
  {
    segment: "community-access",
    label: "Community access",
    icon: "community",
    ready: true,
    api: "/admin/community-access",
    description: "Switch community modules on or off globally, per country or per community; activate communities; waive a member's country-change wait.",
  },
  {
    segment: "taxonomy",
    label: "Taxonomy",
    icon: "taxonomy",
    ready: true,
    api: "/admin/taxonomy/categories",
    description: "Each country's practical categories for feed posts, events and community help: create, edit, switch on or off.",
  },
];

export function sectionHref(base: string, segment: string | null): string {
  return segment ? `${base}/${segment}` : base;
}
