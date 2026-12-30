# Provider capability and country-support matrix

> **How this document relates to the database.** Every row seeded into
> `payment_provider_capabilities` by `V43__payments_reference_seeds.sql` comes from this
> document, with its `source_url` and `verified_on = 2026-11-17`. Only `VERIFIED_SUPPORTED` rows
> are enabled. Seeding a capability does **not** make anything available to users: a route also
> needs an approved `payment_provider_accounts` row, an active collection or payout route, an
> approved settlement funding route, and (cross-border) an approved corridor.
>
> **Implementation status per provider** (in this codebase, not at the provider):
>
> | Provider | Adapter in Diasporum | What the adapter does | Status |
> |---|---|---|---|
> | Stripe / Stripe Connect | `shopmarketplace/.../stripe/StripePaymentProvider` (+ `StripeStatementAdapter`) | Hosted Checkout, Connect Express onboarding, transfers (`source_transaction`), refunds, transfer reversals, webhooks; balance transactions for statement reconciliation | Implemented for GB/US routes; **not tested against Stripe test mode in this change** |
> | Stripe Global Payouts | none | — | `NOT_IMPLEMENTED`; `REQUIRES_PROVIDER_CONFIRMATION` (Treasury + licensing) |
> | Flutterwave | none | — | `NOT_IMPLEMENTED`; GB-entity eligibility `REQUIRES_PROVIDER_CONFIRMATION` |
> | Chapa | none (`payment_providers` row only) | — | `NOT_IMPLEMENTED`; GB-entity eligibility `REQUIRES_PROVIDER_CONFIRMATION` |
> | Paystack | none | — | `NOT_IMPLEMENTED`; needs a local entity in NG/GH/KE (`NOT_SUPPORTED` for a GB platform) |
> | Pesapal | none | — | `NOT_SUPPORTED` for seller payouts (no split/payout API) |
> | M-Pesa (Daraja / Safaricom ET) | none | — | `REQUIRES_PROVIDER_CONFIRMATION` (docs could not be retrieved) |
> | Manual bank transfer | `billing/.../ManualPaymentProvider` | Subscription billing only (staff-verified proof) | Not used by the marketplace |
> | Stripe (subscriptions) | `billing/.../StripeBillingPaymentProvider` | Prepaid Premium terms by card through hosted Checkout Sessions; signed, deduplicated webhook at `/api/v1/billing/webhooks/stripe`; settled by re-fetching the session | Implemented (V110); unavailable until `STRIPE_SECRET_KEY`, `STRIPE_BILLING_WEBHOOK_SECRET` and `DIASPORUM_BILLING_STRIPE_RETURN_URL` are set and `STRIPE` is active; no auto-renewing Stripe subscriptions; **not tested against Stripe test mode** |
> | ArifPay (ET) | `shopmarketplace/.../arifpay/ArifPayShopPaymentProvider` | Hosted checkout in ETB confirmed by API re-query; refunds sent by hand; sellers paid on the manual rail (see `arifpay.md`) | Implemented; **not tested against an ArifPay sandbox** |
>
> To activate a route: verify the capability (admin `PUT /api/v1/admin/payments/capabilities`
> with source URL + date), implement and register the adapter, create and approve the provider
> account, create and activate routes and the settlement funding route. See
> `deployment-and-migration.md`.

## Research record

**Research date:** 2026-11-17 (every row below is "verified 2026-11-17" unless marked otherwise)
**Assumption:** the platform is a UK-registered entity (GB) and the likely merchant of record. It collects buyer payments and pays out to third-party sellers in GB, ET, KE, NG and GH. US is included as a reference.
**Method:** official provider docs only. Third-party pages were used only to find official URLs and are never cited as evidence.

## How to read the Status column

The Status refers to **the seller-payout route in that country, as the docs describe it**. Caveats about who is allowed to hold the platform account are noted inside the cells and in section 3.

| Status | Meaning |
|---|---|
| `VERIFIED_SUPPORTED` | The official docs explicitly document the capability. |
| `NOT_SUPPORTED` | The docs explicitly exclude it, or the docs give a definitive list that omits it. |
| `REQUIRES_PROVIDER_CONFIRMATION` | The docs are silent or ambiguous, the capability is gated behind a request, or the page could not be fetched. |

## How the sources were retrieved (read this first)

- **Stripe:** fetched directly from docs.stripe.com and stripe.com.
- **Flutterwave:** some public pages returned 404 or rendered without content (for example, the coverage table is a template tag that does not render). Where that happened, the text came from Flutterwave's official docs dump at `https://developer.flutterwave.com/llms-full.txt`. Its `Source:` lines point to an internal host, `flutterwave-developer-docs-v4-prod.f4b-flutterwave.com`. This document cites the matching public `developer.flutterwave.com` path instead. The two pages fetched directly were `/docs/split-payments` and `/docs/payout-subaccount`.
- **Paystack:** WebFetch returned HTTP 403 for paystack.com/docs. The pages were downloaded with a browser user-agent (HTTP 200) and read as text. The cited URLs are the canonical ones.
- **Chapa:** fetched directly from developer.chapa.co.
- **Pesapal:** fetched directly from developer.pesapal.com, plus the business FAQ at pesapal.com.
- **Safaricom Daraja (Kenya):** developer.safaricom.co.ke is a client-rendered Next.js app. Each API page returns only its title, for example "Business To Customer By Safaricom" at `/apis/BusinessToCustomer`. The documentation body loads through an internal GraphQL call, which was not used. **The content of the Daraja API docs could not be retrieved.**
- **Safaricom Ethiopia M-PESA developer portal:** `https://developer.safaricom.et/` could not be reached (DNS failure / "Socket is closed"). **The page could not be fetched.**
- **Safaricom bulk-payment PDF:** `https://www.safaricom.co.ke/images/Downloads/M-PESA-bulk-payment-b2c.pdf` returned HTTP 403.

---

## 1. Capability matrix

Each row covers one provider in one country.

| Provider | Country | Currency | Collection | Connected accounts / subaccounts | Bank payout | Mobile-money payout | Cross-border corridor | Verification source (URL) | Status |
|---|---|---|---|---|---|---|---|---|---|
| Stripe Connect | GB (platform home) | GBP (+ other presentment currencies) | Cards; Apple Pay and Google Pay ("most currencies"); Bacs Direct Debit (GBP, GB businesses); Pay by Bank (EUR/GBP, GB businesses). | GB is on the list of regions supported for separate charges and transfers. GB connected accounts are supported. | Yes: payouts to the connected account's bank. Global Payouts from a GB sender to GB recipients uses FPS, real-time. | Not offered by Stripe. | GB platform → connected accounts in US, UK, EEA, CA, CH ("A platform in the UK can pay out to a seller in the US"). Allowed flows: separate charges and transfers or destination charges **without** `on_behalf_of`. Not allowed to accounts on the `recipient` service agreement. | https://stripe.com/global ; https://docs.stripe.com/payments/payment-methods/payment-method-support ; https://docs.stripe.com/connect/separate-charges-and-transfers ; https://docs.stripe.com/connect/cross-border-payouts (verified 2026-11-17) | VERIFIED_SUPPORTED |
| Stripe Connect | US (reference) | USD | Cards, wallets, etc. (US is a Stripe country). | US is on the separate-charges-and-transfers region list. | Yes. | Not offered. | GB → US is a self-serve cross-border payout. | https://stripe.com/global ; https://docs.stripe.com/connect/cross-border-payouts (verified 2026-11-17) | VERIFIED_SUPPORTED |
| Stripe Connect | ET | ETB | Stripe account in ET: **no**. Ethiopia is not on stripe.com/global. | **No.** ET is not on the separate-charges-and-transfers region list and is outside the US/UK/EEA/CA/CH cross-border region. "Stripe doesn't support self-serve cross-border payouts to countries outside the listed regions." | Not available via Connect. | No. | Not available via Connect. | https://stripe.com/global ; https://docs.stripe.com/connect/cross-border-payouts ; https://docs.stripe.com/connect/separate-charges-and-transfers (verified 2026-11-17) | NOT_SUPPORTED |
| Stripe **Global Payouts** | ET | ETB | n/a (payouts only) | Not Connect. Recipients are Global Payouts recipients (company or individual). | **Yes: GB sender → ET recipient, ETB, SWIFT wire.** Required: email, name, address (not a PO box). Minimum 1 ETB. Arrival typically 1–7 business days. | No. Methods are bank, debit card (US/UK only) and crypto (US senders only). | GB → ET supported. **Caveats:** it requires Stripe Treasury (a financial account); payouts are "decoupled from payments"; it is "best for businesses that already hold the licenses required to move money". The compare page says it fits "marketplaces that have the necessary Money Transmitter Licenses". | https://docs.stripe.com/global-payouts ; https://docs.stripe.com/global-payouts/recipient-requirements ; https://docs.stripe.com/global-payouts/payout-methods ; https://docs.stripe.com/connect/cross-border-payouts-to-recipients/compare-global-payouts (verified 2026-11-17) | VERIFIED_SUPPORTED (payout rail). Whether a marketplace may use it legally and commercially: REQUIRES_PROVIDER_CONFIRMATION |
| Stripe Connect | KE | KES | Kenya is on stripe.com/global but labelled **"Extended network"**, and the link goes to paystack.com, not Stripe sign-up. The label is not defined on the page. | **No.** KE is not on the separate-charges-and-transfers region list and is outside the cross-border region. | Not via Connect. | No. | Not via Connect. | https://stripe.com/global ; https://docs.stripe.com/connect/separate-charges-and-transfers ; https://docs.stripe.com/connect/cross-border-payouts (verified 2026-11-17) | NOT_SUPPORTED |
| Stripe **Global Payouts** | KE | KES | n/a | Global Payouts recipient (company or individual). | **Yes: GB sender → KE, KES, wire.** Minimum 20 KES; maximum 1,000,000 KES per payout. | No (no M-Pesa). | GB → KE supported, with the same Treasury and licensing caveats as the ET row. | https://docs.stripe.com/global-payouts/recipient-requirements ; https://docs.stripe.com/global-payouts/payout-methods (verified 2026-11-17) | VERIFIED_SUPPORTED (payout rail). Fit for a marketplace: REQUIRES_PROVIDER_CONFIRMATION |
| Stripe | NG | NGN | "Extended network", linking to Paystack. | **No.** NG is not on the separate-charges-and-transfers list. | **No.** NG is absent from the Global Payouts recipient-country tables for both US and GB senders. | No. | None documented. | https://stripe.com/global ; https://docs.stripe.com/global-payouts/recipient-requirements ; https://docs.stripe.com/connect/separate-charges-and-transfers (verified 2026-11-17) | NOT_SUPPORTED |
| Stripe | GH | GHS | "Extended network", linking to Paystack. | **No.** | **No.** GH is absent from the Global Payouts recipient tables. | No. | None documented. | Same URLs as the NG row (verified 2026-11-17) | NOT_SUPPORTED |
| Flutterwave | GB | GBP | Region table: GBP → `card`, `account`. UK "pay with bank" charge exists. Apple Pay and Google Pay are not in the `payment_options` list. | Split examples cover NG, US, GH, TZ, RW, UG and SEPA. **UK is not shown.** The `country` field is "The country the bank account is in." | Yes: GBP → UK bank accounts ("International (USD, EUR, & GBP)" guide). | No. | Cross-currency payouts are allowed: the amount is debited from the `debit_currency` wallet and the fee from the destination-currency wallet. **Whether a GB entity can hold a Flutterwave merchant account is not documented.** | https://developer.flutterwave.com/docs/collections-inflow/payment-methods ; https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer ; https://developer.flutterwave.com/docs/split-payments (verified 2026-11-17; the first two via llms-full.txt) | REQUIRES_PROVIDER_CONFIRMATION (platform onboarding, and UK subaccounts) |
| Flutterwave | NG | NGN (USD domiciliary) | `card`, `ussd`, `banktransfer`, `account`, `internetbanking`, `nqr`, `enaira`, `opay`. | **Yes:** collection subaccounts. Examples use NG and NGN. "subaccounts work the same regardless of the currency". 7.5% VAT on the fee for split payments; NGN 50 CBN stamp duty above NGN 10,000. Payout subaccounts (wallets) are **NGN-only**. | **Yes:** NGN to Nigerian banks; USD to Nigerian domiciliary accounts. | Not listed for NG. | Payout from another currency wallet is possible via `debit_currency`. | https://developer.flutterwave.com/docs/collections-inflow/payment-methods ; https://developer.flutterwave.com/docs/split-payments ; https://developer.flutterwave.com/docs/payout-subaccount ; https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer (verified 2026-11-17) | VERIFIED_SUPPORTED |
| Flutterwave | GH | GHS | `card`, Ghana mobile money (`mobilemoneyghana`). GHS bank transfer and virtual accounts also exist. | **Yes:** the split page shows Ghana subaccounts (they need a `branch_code`). | **Yes:** GHS to Ghanaian banks (requires KYC and "Transfer via API" turned on). | **Yes:** GHS via `AIRTELTIGO`, `MTN`, `Telecel (Vodafone)`. | Cross-currency via `debit_currency`. | https://developer.flutterwave.com/docs/split-payments ; https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer ; https://developer.flutterwave.com/docs/payout-outflow/mobile-money-transfer (verified 2026-11-17) | VERIFIED_SUPPORTED |
| Flutterwave | KE | KES | `card`, `mpesa` ("`mpesa` is only available for `KES`"). | Kenya is not among the split-page examples. REQUIRES_PROVIDER_CONFIRMATION. | **Gated:** "Transfers to Kenyan bank accounts are not available by default. To enable this feature, submit a request." | **Yes:** KES to M-Pesa (`MPS`). The `meta` object must include the sender's name, country and mobile number. | Cross-currency via `debit_currency`; the fee is taken from the KES wallet. | https://developer.flutterwave.com/docs/collections-inflow/payment-methods ; https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer ; https://developer.flutterwave.com/docs/payout-outflow/mobile-money-transfer (verified 2026-11-17) | VERIFIED_SUPPORTED (M-Pesa payout). Bank payout and subaccounts: REQUIRES_PROVIDER_CONFIRMATION |
| Flutterwave | ET | ETB | **Not in** the payment-methods-by-region table. | Not documented. | **Not in** the bank-transfer currency/country table. | **Not in** the mobile-money network table. | The payouts intro lists named countries "and over 30 other Countries" and links to a support page, so ET is inconclusive. ETB appears only as an allowed ISO code in v4 API enums. | https://developer.flutterwave.com/docs/collections-inflow/payment-methods ; https://developer.flutterwave.com/docs/payout-outflow/introduction ; https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer (verified 2026-11-17) | REQUIRES_PROVIDER_CONFIRMATION (collection in ET: NOT_SUPPORTED per the docs) |
| Flutterwave | US | USD | `card`, `account`. | The split page shows US subaccounts (they need a SWIFT code and routing number). | Yes: USD to US banks. | No. | Cross-currency via `debit_currency`. | https://developer.flutterwave.com/docs/collections-inflow/payment-methods ; https://developer.flutterwave.com/docs/split-payments ; https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer (verified 2026-11-17) | VERIFIED_SUPPORTED |
| Chapa | ET | ETB (USD also listed for transfers) | telebirr, CBEBirr, AwashBirr, Awash Bank, Coopay-Ebirr, **M-Pesa** (min 20 / max 75,000 ETB), PayPal (10–500,000 ETB), Amole, Enat, Amhara, credit/debit card (10–500,000 ETB), CBE transfer, COOP. Apple Pay and Google Pay are not listed. | **Yes:** subaccounts (`POST /v1/subaccount`) with a `bank_code` and `account_number`, split `percentage` or `flat`. "Subaccounts are working with `ETB` currency as a default settlement." Payments are converted to ETB when a subaccount is present. Whether wallets can be subaccounts is not stated. | **Yes:** `POST /v1/transfers` to bank accounts, in ETB (the default) or USD. | **Documented as a payout method:** payout limits are listed for telebirr (1–75,000), CBEBirr (1–300,000), M-Pesa (1–75,000), Amole (1–250,000) and others. How to address a wallet through the transfer API (via `bank_code`) is not shown. | **None documented.** All limits are in ETB, and no cross-border payout is described. | https://developer.chapa.co/payment-methods ; https://developer.chapa.co/integrations/split-payment ; https://developer.chapa.co/transfer/transfers ; https://developer.chapa.co/integrations/currency-supported (verified 2026-11-17) | VERIFIED_SUPPORTED (for a Chapa merchant). Whether a GB entity can be the merchant: REQUIRES_PROVIDER_CONFIRMATION |
| Chapa | GB / KE / NG / GH / US | — | International buyers can pay an Ethiopian merchant by card or PayPal. The quick-start describes "Ethiopian businesses" serving "international and local customers". | Not documented outside Ethiopia. | Not documented. | Not documented. | Not documented. | https://developer.chapa.co/dashboard/quick-start ; https://developer.chapa.co/payment-methods (verified 2026-11-17) | NOT_SUPPORTED (seller payout outside ET is not documented) |
| Paystack | NG | NGN (USD for NG and KE) | Cards (Verve is NG-only); Pay with Bank ("available to businesses in Nigeria"); Pay with Transfer (NG and GH); USSD ("specifically for Nigerian customers"); Apple Pay page exists, but its country list was not shown in the text. Minimum ₦50. | **Yes:** split payments with subaccounts (`POST /subaccount`, `percentage_charge`, `transaction_charge`, `bearer`), plus multi-split. Examples are NGN. | **Yes:** `nuban` recipients (NGN). | Not available. Mobile-money transfer is "currently available to businesses in Ghana and Kenya". | Not documented. Each transfer recipient type is tied to one domestic currency. | https://paystack.com/docs/api/ ; https://paystack.com/docs/payments/payment-channels/ ; https://paystack.com/docs/payments/split-payments/ ; https://paystack.com/docs/transfers/creating-transfer-recipients/ (verified 2026-11-17; fetched with a browser user-agent) | VERIFIED_SUPPORTED (for a Paystack merchant registered in NG) |
| Paystack | GH | GHS | Cards; mobile money: MTN (`mtn`), AT/Airtel (`atl`), Telecel (`vod`); Pay with Transfer. Minimum ₵0.10. | Subaccounts exist, but the docs show only NGN examples, so country scope REQUIRES_PROVIDER_CONFIRMATION. | **Yes:** `ghipss` recipients (GHS). "Transfers can't be made to the Bank of Ghana." | **Yes:** `mobile_money` recipients in GHS. | Not documented. | https://paystack.com/docs/payments/payment-channels/ ; https://paystack.com/docs/transfers/creating-transfer-recipients/ ; https://paystack.com/docs/api/ (verified 2026-11-17) | VERIFIED_SUPPORTED (payouts, for a GH-registered merchant) |
| Paystack | KE | KES, USD | Cards (including Amex); M-PESA STK push, M-PESA Offline and M-PESA Till ("Kenya-based businesses"); Airtel Money. Minimum Ksh 3. | Subaccounts: country scope REQUIRES_PROVIDER_CONFIRMATION. | **Yes:** `kepss` recipients ("KES and USD bank accounts in Kenya"). | **Yes:** `mobile_money` with `MPESA`; `mobile_money_business` with `MPPAYBILL` / `MPTILL`. | Not documented. | https://paystack.com/docs/payments/payment-channels/ ; https://paystack.com/docs/transfers/creating-transfer-recipients/ (verified 2026-11-17) | VERIFIED_SUPPORTED (for a KE-registered merchant) |
| Paystack | ET | — | ETB is not in the supported-currency table. That table lists NGN, USD, GHS, ZAR, KES and XOF, available in NG, KE, GH, ZA and CI. | No. | No. | No. | No. | https://paystack.com/docs/api/ (verified 2026-11-17) | NOT_SUPPORTED |
| Paystack | GB (platform) | — | GB is not a Paystack availability country per the currency table. | n/a | No GBP transfer recipient type. | No. | **No GB → Africa corridor documented.** | https://paystack.com/docs/api/ ; https://paystack.com/docs/transfers/creating-transfer-recipients/ (verified 2026-11-17) | NOT_SUPPORTED (GB entity as a Paystack merchant: not documented) |
| Pesapal | KE (also UG, TZ, RW, MW, ZM, ZW per the site navigation) | KES (example); any ISO currency code is accepted in the field | Hosted payment page. `payment_method` examples: "CARD, MPESA, MTN, TIGO". No API parameter selects the method. | **None documented.** API 3.0 offers only a `branch` label for multi-store merchants. | **Only the merchant's own settlement:** "we only settle to bank accounts in your country of registration". No payout or transfer API to third parties. | No B2C or payout API documented. | None. | https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/submitorderrequest ; https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/additional-api3-endpoints ; https://www.pesapal.com/business/faqs (verified 2026-11-17) | NOT_SUPPORTED (seller payouts). Buyer collection in KE: VERIFIED_SUPPORTED |
| Pesapal | GB / ET / NG / GH | — | Not among Pesapal's countries (site navigation lists KE, MW, TZ, RW, UG, ZM, ZW). | — | — | — | — | https://www.pesapal.com/business/faqs (verified 2026-11-17) | NOT_SUPPORTED |
| M-Pesa via Safaricom Daraja | KE | KES | API pages exist on the portal (titles only), for example "Business To Customer", M-Pesa Express (`/apis/MpesaExpressSimulate`), Reversal, TransactionStatus and C2B Register URL. **Their content could not be fetched.** | No marketplace or split model. Daraja is the merchant's own shortcode. | n/a | B2C (business to customer) API page exists; **content not retrievable**. | KE only. | https://developer.safaricom.co.ke/apis/BusinessToCustomer ; https://developer.safaricom.co.ke/apis/MpesaExpressSimulate (titles verified 2026-11-17; body not fetched) | REQUIRES_PROVIDER_CONFIRMATION |
| M-Pesa (Safaricom Ethiopia) direct | ET | ETB | Developer portal https://developer.safaricom.et/ **could not be fetched** (socket closed / DNS). | Unknown. | Unknown. | Unknown. | Unknown. | https://developer.safaricom.et/ (fetch failed 2026-11-17) | REQUIRES_PROVIDER_CONFIRMATION |
| M-Pesa (ET) via Chapa | ET | ETB | M-Pesa pay-in 20–75,000 ETB. | Via Chapa subaccounts (bank-based). | — | M-Pesa payout 1–75,000 ETB is listed. | ET only. | https://developer.chapa.co/payment-methods (verified 2026-11-17) | VERIFIED_SUPPORTED (as a Chapa method) |

### Seller-payout routes, condensed

| Seller country | Verified route(s), all verified 2026-11-17 | Main caveat |
|---|---|---|
| **GB** | Stripe Connect (GB platform → GB connected account). Stripe Global Payouts (FPS). | None. This is the native path. |
| **US** | Stripe Connect cross-border (GB → US). | Use separate charges and transfers or destination charges without `on_behalf_of`. |
| **ET** | Stripe Global Payouts (GB → ETB wire). Chapa (domestic ETB bank, telebirr/M-Pesa/CBEBirr payouts). | Global Payouts needs Treasury and possibly money-transmission licensing. Chapa onboarding of a GB entity is unconfirmed. Stripe Connect: NOT_SUPPORTED. Flutterwave: inconclusive. |
| **KE** | Stripe Global Payouts (KES wire). Flutterwave (M-Pesa payout; bank payout on request). Paystack (kepss bank, M-Pesa, Paybill/Till) for a KE-registered merchant. | Paystack needs a Kenyan merchant entity. Daraja docs could not be fetched. Stripe Connect: NOT_SUPPORTED. |
| **NG** | Flutterwave (NGN bank, subaccounts). Paystack (nuban, subaccounts) for an NG-registered merchant. | **No Stripe route** (neither Connect nor Global Payouts). Flutterwave onboarding of a GB entity is unconfirmed. |
| **GH** | Flutterwave (GHS bank, MTN/AirtelTigo/Telecel MoMo, subaccounts). Paystack (ghipss, MoMo) for a GH-registered merchant. | **No Stripe route.** Flutterwave onboarding of a GB entity is unconfirmed. |

---

## 2. Per-provider notes

### 2.1 Stripe and Stripe Connect

**Marketplace model**
- **Separate charges and transfers:** the charge is created on the platform, then `Transfer`s go to connected accounts.
  - "Your account balance is debited for the cost of the Stripe fees, refunds, and chargebacks."
  - `transfer_group` only links related objects.
  - Use `source_transaction` so the transfer is not executed until the charge's funds are available.
  - Transfer reversals can be full or partial, and only while the connected account has enough balance.
  - Supported regions: AE AT AU BE BG BR CA CH CY CZ DE DK EE ES FI FR **GB** GI GR HK HR HU IE IT JP LI LT LU LV MT MX MY NL NO NZ PL PT RO SE SG SI SK US. **No African country is on the list.**
  - "Stripe supports cross-border transfers on the payments balance between the United States, Canada, United Kingdom, EEA, and Switzerland. In other scenarios, your platform and any connected account must be in the same region."
  - Source: https://docs.stripe.com/connect/separate-charges-and-transfers.md?platform=web&integration=custom&ui=elements&api-integration=paymentintents
- **Cross-border payouts:**
  - Limited to US, UK, EEA, CA and CH.
  - Not available to accounts on the `recipient` service agreement ("use Global Payouts").
  - Allowed flows: separate charges and transfers without `on_behalf_of`, top-ups and transfers, and destination charges without `on_behalf_of`.
  - Source: https://docs.stripe.com/connect/cross-border-payouts
- **Global Payouts** (GB and US senders are generally available; EEA and AU senders are private preview):
  - Pays to more than 160 markets, funded from a Treasury financial account and "decoupled from payments".
  - GB sender rails: FPS (UK), local bank, SWIFT, and debit card (UK).
  - ET (ETB wire) and KE (KES wire) are listed. **NG and GH are not listed.**
  - Comparison: Global Payouts suits "Marketplaces that have the necessary Money Transmitter Licenses (MTLs)…". "If you manage your customers' funds, you might need a license such as an MTL", whereas Connect is "Covered by Stripe's licensing".
  - Sources: https://docs.stripe.com/global-payouts ; https://docs.stripe.com/global-payouts/recipient-requirements ; https://docs.stripe.com/global-payouts/payout-methods ; https://docs.stripe.com/connect/cross-border-payouts-to-recipients/compare-global-payouts
- **Platform account countries:** 51 countries. KE, NG, GH and CI are tagged "Extended network" and link to Paystack. Ethiopia is absent. Source: https://stripe.com/global

**Webhook signature**
- Header: `Stripe-Signature: t=<unix>,v1=<sig>[,v1=…][,v0=…][,secret=…,destination=…,payload=…]`
- Algorithm: HMAC-SHA256 over `"{t}.{raw_body}"`, keyed with the endpoint secret (`whsec_…`).
- Only `v1` counts. Accept unknown entries, and compare in constant time.
- The libraries' default tolerance is 5 minutes. A tolerance of 0 disables the recency check.
- Retries run for up to 3 days in live mode. Delivery order is not guaranteed, so deduplicate by event ID.
- Sources: https://docs.stripe.com/webhooks ; https://docs.stripe.com/webhooks/signature (redirects to manage-webhook-endpoints)

**Idempotency**
- Header: `Idempotency-Key`. Keys can be up to 255 characters.
- In API v1, every `POST` accepts it. Keys are pruned once they are at least 24 hours old.
- Reusing a key with different parameters returns an error.
- Source: https://docs.stripe.com/api/idempotent_requests

**Refunds and disputes**
- With separate charges and transfers, the platform balance bears refunds and chargebacks. Recover funds from the seller with a transfer reversal.
- Source: https://docs.stripe.com/connect/separate-charges-and-transfers (see "Disputes on Connect platforms" linked from that page).

**Payment methods (GB)**
- Cards; Apple Pay and Google Pay ("most currencies"); Bacs Direct Debit (GBP, business location GB); Pay by Bank (EUR, GBP).
- **No African mobile-money method was found in Stripe's payment-method table.**
- Source: https://docs.stripe.com/payments/payment-methods/payment-method-support

### 2.2 Flutterwave

**Marketplace model**
- **Collection subaccounts** (`POST /v3/subaccounts`):
  - Fields: `split_type` (percentage or flat), `split_value`; per-transaction `transaction_charge_type` / `transaction_charge`; multiple subaccounts via `transaction_split_ratio`.
  - Supported in Inline, Checkout, HTML Checkout and direct card charge.
  - "Any funds you direct to them will be settled into their account based on your settlement cycle."
  - **"You are responsible for vetting merchants, and disputes or chargebacks are logged against your account."**
  - Examples cover NG, US, GH, TZ, RW, UG and SEPA. There is no full country list.
  - Source: https://developer.flutterwave.com/docs/split-payments
- **Payout subaccounts:** wallets for end users, funded by a static virtual account. "These wallets only support payments in NGN." Source: https://developer.flutterwave.com/docs/payout-subaccount

**Payouts**
- Bank payout currencies: EUR (SEPA), GBP (UK), GHS, KES (on request), MWK, NGN, SLL, TZS, UGX, USD (US, and NG domiciliary accounts), XAF, XOF, ZAR, ZMW.
- Mobile money payouts: GHS (AirtelTigo, MTN, Telecel), KES (M-Pesa `MPS`), RWF, UGX, XAF, XOF, ZMW.
- Prerequisites: KYC, "Transfer via API" turned on, and IP whitelisting.
- Registration gating example: "Payouts to Tanzania are only available to businesses registered in Tanzania."
- Sources: https://developer.flutterwave.com/docs/payout-outflow/introduction ; https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer ; https://developer.flutterwave.com/docs/payout-outflow/mobile-money-transfer

**Webhook signature**
- **v3:** the header `verif-hash` carries the **plain secret hash** you set on the dashboard. Compare it directly. This is not an HMAC. Source: https://developer.flutterwave.com/docs/webhooks
- **v4:** the header `flutterwave-signature` is a base64 HMAC-SHA256 of the raw body, keyed with the secret hash. Source: https://developer.flutterwave.com/v4/docs/webhooks

**Idempotency**
- **v4:** header `X-Idempotency-Key` on all `POST` endpoints. A replayed request returns the original response with `X-Idempotency-Cache-Hit: true`. Source: https://developer.flutterwave.com/v4/docs/idempotency
- **v3 transfers:** use a unique `reference`. Source: https://developer.flutterwave.com/docs/payout-outflow/introduction

**Refunds**
- Endpoint: `POST /v3/transactions/{id}/refund`. Partial refunds via `amount`.
- Minimum NGN 100 or KES 10.
- Timing: cards 3–15 days, mobile money 3–5 days, bank within 24 hours.
- v4 endpoint: `POST /refunds`.
- Sources: https://developer.flutterwave.com/docs/payment-operations/refunds ; https://developer.flutterwave.com/v4/docs/(operations)/refunds

**Chargebacks**
- v3: list, accept/decline and upload-proof APIs. v4: chargeback endpoints.
- Sources: https://developer.flutterwave.com/docs/payment-operations/chargebacks ; https://developer.flutterwave.com/api/chargebacks/acceptdecline-a-chargeback

**Restrictions**
- No published list of merchant-account (platform) countries; the coverage page's table did not render.
- Ethiopia is not in any developer-docs coverage table.

### 2.3 Chapa (Ethiopia)

**Marketplace model**
- Subaccounts: `POST https://api.chapa.co/v1/subaccount` with `bank_code`, `account_number`, `business_name`, `account_name`, `split_type` (`percentage` or `flat`) and `split_value`.
- Pass the subaccount ID in `subaccounts` on `/v1/transaction/initialize` or Direct Charge. Per-transaction override is allowed.
- Settlement defaults to ETB, and payments are converted to ETB when a subaccount is present.
- "Knowing your vendors/sub-accounts is your responsibility". Disputes and chargebacks are taken from the main account. Chapa fees are never taken from the subaccount.
- Source: https://developer.chapa.co/integrations/split-payment

**Transfers**
- `POST /v1/transfers` with `account_number`, `amount`, `bank_code`, and optional `currency` (ETB by default; USD also listed) and `reference`.
- Optional OTP or server-URL approval step.
- Sources: https://developer.chapa.co/transfer/transfers ; https://developer.chapa.co/payment-methods (per-method payout limits)

**Webhook signature**
- `x-chapa-signature`: HMAC-SHA256 of the event payload, keyed with your secret key.
- `chapa-signature`: HMAC-SHA256 of your secret key, keyed with your secret key.
- The page contradicts itself on whether one valid header is enough.
- Retries every 10 minutes, up to 10 attempts over 72 hours.
- Events: `charge.success`, `charge.refunded`, `charge.reversed`, `charge.failed/cancelled`, `payout.success`, `payout.failed/cancelled`.
- Source: https://developer.chapa.co/integrations/webhooks

**Idempotency**
- **No idempotency header is documented.**
- Use unique `tx_ref` for charges and unique `reference` for transfers and refunds ("Must be unique within your business").
- Source: https://developer.chapa.co/transfer/transfers

**Refunds**
- `POST /v1/refund/<tx_ref>`, with an optional `amount` for a partial refund. Check status with `GET /v1/refund/:ref_id/verify`.
- "Chapa charges are non-refundable."
- Statuses: initiated → processing → refunded or reversed.
- Source: https://developer.chapa.co/refund

**Disputes**
- Handled in the dashboard. A `charge.dispute.create` webhook fires, and the amount is deducted from the balance immediately.
- Source: https://developer.chapa.co/disputes/responding-to-disputes

**Restrictions**
- Live mode requires an approved compliance form. The docs do not say whether a foreign (GB) entity is eligible.
- Source: https://developer.chapa.co/dashboard/quick-start

### 2.4 Paystack

**Marketplace model**
- Subaccounts: `POST /subaccount` with `business_name`, `bank_code`, `account_number`, `percentage_charge`.
- Transaction initialize takes `subaccount`, an optional flat `transaction_charge`, and `bearer` (`account` or `subaccount`). Multi-split is also available.
- "Paystack won't be liable for payouts to the wrong bank account."
- Sources: https://paystack.com/docs/payments/split-payments/ ; https://paystack.com/docs/payments/multi-split-payments/

**Transfers**
- Recipient types:

  | Type | Country | Currency |
  |---|---|---|
  | `nuban` | Nigeria | NGN |
  | `ghipss` | Ghana | GHS |
  | `kepss` | Kenya | KES / USD |
  | `basa` | South Africa | ZAR |
  | `mobile_money` | Ghana, Kenya | GHS / KES |
  | `mobile_money_business` | Kenya (Paybill / Till) | KES |
  | `authorization` | any | — |

- Transfers need the amount plus the fee in your Paystack balance. Optional OTP or URL approval.
- Statuses include `otp`, `abandoned` (30 minutes), `pending`, `failed` and `reversed`.
- Sources: https://paystack.com/docs/transfers/creating-transfer-recipients/ ; https://paystack.com/docs/transfers/how-transfers-work/

**Webhook signature**
- **New scheme:** header `Paystack-Signature: t=<unix>,v1=<kid>:<hex>`. The signature is a lowercase-hex HMAC-SHA512 of `t + "." + raw_body`, keyed with the signing secret (`whsec_…`). Multiple `v1` values can be present during key rotation.
- **Legacy scheme:** `x-paystack-signature` is an HMAC-SHA512 of the raw body keyed with the secret key, with no timestamp. It is sent while a secret key exists.
- "Resending isn't idempotent", so deduplicate events.
- Source: https://paystack.com/docs/payments/webhooks/

**Idempotency**
- **No idempotency header is documented** on the API overview.
- Transfers use a client-generated `reference`: 16–50 characters, lowercase a–z, digits, `_` and `-`. It "prevent[s] double crediting as you can retry a non-conclusive transfer".
- Sources: https://paystack.com/docs/transfers/single-transfers/ ; https://paystack.com/docs/api/

**Refunds and disputes**
- Refund API: `amount` is optional, defaults to the full amount, and cannot exceed the original. The response includes `deducted_amount` and `fully_deducted`.
- Dispute API: list, fetch, add evidence, get upload URL, resolve. Statuses: `awaiting-merchant-feedback`, `awaiting-bank-feedback`, `pending`, `resolved`.
- Sources: https://paystack.com/docs/api/refund/ ; https://paystack.com/docs/payments/refunds/ ; https://paystack.com/docs/api/dispute/

**Currencies and minimums**

| Currency | Minimum | Available in |
|---|---|---|
| NGN | ₦50 | NG |
| USD | $2 | KE, NG |
| GHS | ₵0.10 | GH |
| ZAR | R1 | ZA |
| KES | Ksh 3 | KE |
| XOF | 1 | CI |

Source: https://paystack.com/docs/api/

### 2.5 Pesapal

**Marketplace model**
- None documented. SubmitOrderRequest has no split or sub-merchant fields; only `branch`.
- The "Additional API3 Endpoints" are restricted and list only a customer-transaction query.
- Settlement goes only to the merchant's own bank account in the country of registration.
- Sources: https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/submitorderrequest ; https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/additional-api3-endpoints ; https://www.pesapal.com/business/faqs

**Webhook / IPN**
- Registered via RegisterIPNURL with `ipn_notification_type` set to GET or POST.
- **No signature or HMAC is documented.**
- On notification, call GetTransactionStatus with `OrderTrackingId`. `status_code`: 0 INVALID, 1 COMPLETED, 2 FAILED, 3 REVERSED.
- Sources: https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/registeripnurl ; https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/gettransactionstatus

**Idempotency**
- No header documented. The merchant reference `id` "should be unique at all times" (at most 50 characters).

**Refunds**
- RefundRequest takes `confirmation_code`, `amount`, `username` and `remarks`.
- Cards can be refunded partially or fully; mobile money only fully. Only COMPLETED payments qualify, there is one refund per payment, and the merchant must approve it.
- Source: https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/refund-request

**Disputes**
- Not documented in API 3.0. The FAQ covers refunds only.

### 2.6 M-Pesa via Safaricom Daraja (Kenya), and M-Pesa Ethiopia

- **Daraja (KE):** the portal https://developer.safaricom.co.ke/ calls itself "Daraja 3.0 … access to Safaricom and M-PESA APIs". Page titles confirm these API docs exist:
  - Business To Customer: `/apis/BusinessToCustomer`
  - M-Pesa Express: `/apis/MpesaExpressSimulate`
  - Reversal: `/apis/Reversal`
  - Transaction Status: `/apis/TransactionStatus`
  - C2B Register URL: `/apis/CustomerToBusinessRegisterURL`
  - B2C Account Top Up: `/apis/B2CAccountTopUp`
- **Their bodies are client-rendered and were NOT retrieved.** The following therefore remain **REQUIRES_PROVIDER_CONFIRMATION** from official docs:
  - field names (for example `OriginatorConversationID` as the B2C de-duplication key, which non-official sources describe)
  - callback security (whether callbacks are signed, or only IP-allowlisted)
  - go-live requirements (shortcode, bulk-disbursement account, Kenyan business registration)
  - limits
- The portal FAQ page shows "No FAQs Found": https://developer.safaricom.co.ke/faqs
- **There is no marketplace or split model.** Each merchant uses its own shortcode, so a platform paying sellers would use its own B2C shortcode and hold the funds itself, which has regulatory implications.
- **M-Pesa Ethiopia (Safaricom Ethiopia):** https://developer.safaricom.et/ was **unreachable**, so nothing is verified. M-Pesa ET **is** available indirectly as a Chapa pay-in and payout method (see the matrix).

### 2.7 Adapter-design summary (webhooks and idempotency)

| Provider | Webhook header | Algorithm and signed content | Replay protection | Idempotency |
|---|---|---|---|---|
| Stripe | `Stripe-Signature` | HMAC-SHA256(`t.raw_body`); hex `v1` | Timestamp `t`, 5 min default | `Idempotency-Key` header (≤255 chars, ≥24 h retention) |
| Flutterwave v3 | `verif-hash` | Static secret-hash equality (no HMAC) | None | `reference` on transfers / `tx_ref` on charges |
| Flutterwave v4 | `flutterwave-signature` | base64 HMAC-SHA256(raw_body), keyed with secret hash | None documented | `X-Idempotency-Key` header; response `X-Idempotency-Cache-Hit: true` |
| Paystack (new) | `Paystack-Signature` | hex HMAC-SHA512(`t.raw_body`), keyed with `whsec_`; `v1=<kid>:<sig>` | Timestamp `t` | No header. Transfer `reference` (16–50 chars) |
| Paystack (legacy) | `x-paystack-signature` | hex HMAC-SHA512(raw_body), keyed with secret key | None | — |
| Chapa | `x-chapa-signature` (and `chapa-signature`) | HMAC-SHA256(payload), keyed with secret key | None documented | No header. Unique `tx_ref` / `reference` |
| Pesapal | None (IPN) | Not signed. Re-query GetTransactionStatus | — | No header. Unique merchant `id` |
| Daraja | Not retrievable | REQUIRES_PROVIDER_CONFIRMATION | — | REQUIRES_PROVIDER_CONFIRMATION |

**Implication:** the adapter interface should make signature verification pluggable per provider, including a "no signature, verify by re-query" mode for Pesapal and Flutterwave v3. It should also treat idempotency as either a header or a provider-side unique-reference field.

---

## 3. Open questions needing commercial or legal confirmation

1. **Stripe Global Payouts for a marketplace (ET, KE).**
   - Will Stripe approve a GB marketplace to fund Global Payouts from buyer proceeds?
   - Does the platform need its own FCA authorisation (an EMI/PI licence, or an agent arrangement)? The docs say Global Payouts is for "businesses that already hold the licenses required to move money" and that "If you manage your customers' funds, you might need a license".
   - Is a Treasury financial account available to a GB entity for this purpose?
2. **Stripe "Extended network" (KE, NG, GH).**
   - What does the label mean in product terms?
   - Can a GB Stripe platform reach Paystack-onboarded sellers through Connect or another Stripe product?
   - The term is undefined on https://stripe.com/global.
3. **Stripe Connect via sales.** For corridors outside US/UK/EEA/CA/CH, the docs say "Contact sales to discuss alternatives". Ask Stripe sales whether any non-self-serve option covers ET, KE, NG or GH connected accounts.
4. **Flutterwave platform eligibility.**
   - Can a UK-registered company open a Flutterwave merchant account?
   - Which currencies and wallets would it hold?
   - Can it create subaccounts for sellers in NG, GH, KE and ET from that account?
   - Registration gating exists for some corridors (for example, Tanzania payouts are only for Tanzania-registered businesses).
5. **Flutterwave Kenya bank payouts.** These are "not available by default", so the account needs to be enabled. Are Kenyan subaccounts supported at all?
6. **Flutterwave Ethiopia.** Are ETB collections and payouts (bank, Amole, telebirr) available? They are absent from the developer docs; the payouts page says only "over 30 other Countries" and links to a support page.
7. **Chapa platform eligibility.**
   - Can a GB entity (with no Ethiopian trade licence or TIN) become a Chapa merchant?
   - If not, can a local Ethiopian entity or partner act as merchant of record for the ET leg?
   - Can buyer funds collected abroad in USD be settled to Ethiopian sellers in ETB, given National Bank of Ethiopia FX rules?
8. **Chapa wallet subaccounts and payouts.** Can subaccounts or transfers target telebirr, M-Pesa or CBEBirr wallets? Which `bank_code` values identify them? Payout limits are published, but the API mechanics are not.
9. **Paystack.** Paystack availability is limited to NG, GH, KE, ZA and CI businesses, so a GB entity apparently cannot be the merchant. Would a local subsidiary in each country be required? Can subaccounts in GH and KE settle in GHS and KES, given that the docs show only NGN?
10. **Merchant-of-record and licensing.**
    - If the GB platform collects funds and later pays sellers (separate charges and transfers, Global Payouts, Flutterwave or Paystack transfers), does it hold client money? That may trigger FCA safeguarding or payment-services authorisation (UK PSRs 2017 commercial-agent exclusion analysis).
    - Equivalent questions apply under local rules (CBN, BoG, CBK, NBE).
11. **Daraja.**
    - Full B2C and M-Pesa Express field documentation, and callback authentication.
    - Whether a non-Kenyan entity can obtain a B2C shortcode or bulk-disbursement account.
    - The portal docs could not be retrieved.
12. **Safaricom Ethiopia M-PESA APIs.** Portal availability, onboarding requirements (an Ethiopian entity is likely required), and whether B2C disbursement exists. https://developer.safaricom.et/ could not be fetched.
13. **Pesapal.** Is there any undocumented or restricted payout or split product? Public API 3.0 shows none, and the "Additional API3 Endpoints are restricted".
14. **Chargeback liability on split models.** Flutterwave, Chapa and Stripe (separate charges and transfers) all place disputes on the platform account. Recovery from sellers must be contractual and operational, for example reserves, transfer reversals or delayed payouts.
15. **FX.** Who bears FX on GBP → ETB/KES conversion (Stripe Global Payouts; Flutterwave `debit_currency` cross-currency)? What are the rates and spreads? The docs do not give pricing beyond fee-page links.
