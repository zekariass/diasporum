# ADR-001: Buyer payment collection and seller payout are separate capabilities

- **Status:** Accepted (2026-11-17)
- **Scope:** Shop marketplace now. The billing (subscriptions) and events (ticketing) modules
  may adopt the same model later.
- **Related:** `system-design.md`, `provider-capability-matrix.md`, migrations V40–V43.

## Context

Diasporum's shop marketplace collects money from buyers and pays it to community sellers in
other countries: the UK first, then African markets.

Before this change:
- The shop hard-coded Stripe.
- It transferred money to sellers minutes after payment.
- It treated "can charge here" as "can pay out here".

The provider research (2026-11-17, official documentation only) shows that assumption is false
for exactly the markets that matter:

- **Stripe Connect:** can pay out from a GB platform to GB, US, EEA, CA and CH connected
  accounts. It **cannot** onboard sellers in ET, KE, NG or GH.
- **Stripe Global Payouts:** reaches ET and KE by bank wire. It is funded from a separate
  Treasury balance ("decoupled from payments") and is aimed at businesses holding
  money-transmission licences.
- **Flutterwave, Chapa and Paystack:** can pay out locally in some of these countries.
  Paystack needs a merchant entity in-country. A UK entity's eligibility for Flutterwave and
  Chapa is undocumented.
- **Pesapal:** has no third-party payout API at all.

A buyer's payment collected by provider A therefore cannot be assumed to fund a payout by
provider B. Even within one provider, the collecting and paying products can differ.

## Decision

1. **Capabilities are atomic facts.**
   - Each fact is: provider × platform (merchant-entity) country × buyer/payee country ×
     currency × optional method × operation.
   - The operations are `COLLECT_PAYMENT`, `CONNECTED_ACCOUNT_ONBOARDING`, `CREATE_TRANSFER`,
     `PAYOUT_TO_BANK`, `PAYOUT_TO_MOBILE_MONEY`, `REFUND`, `DISPUTE_HANDLING` and
     `FX_CONVERSION`.
   - Each fact carries a verification status and a documentation source.
   - A capability can only be enabled when it is `VERIFIED_SUPPORTED`; a database CHECK enforces
     this.

2. **Collection and payout are routed separately.**
   - `marketplace_collection_routes` configure buyer methods per market.
   - `marketplace_payout_routes` configure payout destinations per payee country.

3. **The funds flow between them is explicit.**
   - A `settlement_funding_routes` row says how money collected on account A funds payouts from
     account B.
   - `SAME_PROVIDER_BALANCE` is only valid when A = B; a CHECK enforces this.
   - Moving money between providers (`PLATFORM_TREASURY_TRANSFER`) is an audited, approved
     treasury operation, never something code does implicitly.

4. **A buyer is only offered a method when the complete route exists.** That means all of:
   - the collection capability is enabled;
   - an approved provider account exists;
   - an active collection route exists;
   - every seller in the cart has a **verified** payout destination on an active payout route
     that is funded from that collection account;
   - every cross-border seller country has an approved corridor.

   Otherwise checkout shows no method and a reason code.

5. **Approvals are recorded and enforced in the database.**
   - Provider accounts, corridors and funding routes cannot become ACTIVE without a compliance
     approval timestamp and reference.
   - Routes cannot be activated unless their capabilities are enabled; a trigger enforces this.

6. **Seller earnings are a ledger liability, not a provider balance.**
   - Earnings are held (`SELLER.PENDING`) until delivery plus the market's hold days.
   - They are then released (`SELLER.PAYABLE`) and reserved (`SELLER.RESERVED`) for one payout.
   - Payout is resolved at release time, and eligibility is re-checked.
   - When no compliant, implemented route exists, a visible BLOCKED payout is created. Funds
     never move silently.

7. **There is no country or provider branching in code.**
   - Routing is a query over configuration.
   - Provider-specific behaviour lives only in adapters, behind the shop's `PaymentProvider` port
     and the payments module's `PayoutRailAdapter` port.

8. **The `payments` module owns this.**
   - It is a new module with a public `PaymentsApi`; ArchUnit enforces the boundary.
   - It reuses V35's `payment_providers` registry rather than duplicating it.
   - Billing keeps using its own tables until it migrates.
   - Event organisers will move to the shared `payee_payout_accounts` model in a separate change.

## Consequences

- **Today only Stripe Connect routes can be activated:** GB→GB and GB→US, both verified,
  implemented and covered by Stripe's licensing.
  - Every other African payout route is seeded with its documented status and stays disabled.
  - It can be switched on without a deployment once the capability is verified, an adapter
    exists, and commercial and compliance approval is recorded.
- **Sellers in countries without an active payout route:**
  - Their onboarding is refused with `PAYOUT_METHOD_NOT_AVAILABLE`, and buyers cannot purchase
    from them.
  - This is intentional: Diasporum must not take money it cannot lawfully pass on.
- **Payouts are slower:** delivery plus 7 days by default, configurable per market. Refunds and
  disputes in that window are funded from held earnings instead of reversed transfers.
- **A new provider means:** writing an adapter, inserting verified capability rows, and admin
  configuration. Routing code does not change.

## Alternatives rejected

- **A provider-per-country table** (`if country = ET use Chapa`). It cannot express a provider
  that can collect but not pay out, merchant-entity eligibility, or funding between providers.
- **Falling back to another provider at payout time.** Without an approved funding route this
  silently moves funds between providers, and with an uncertain first attempt it risks double
  payment.
- **Extending the billing module.** That would mix subscription entitlements with marketplace
  money movement and push billing's boundary into shop and events.
