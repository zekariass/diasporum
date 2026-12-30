import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminOnly } from "@/components/console/admin-only";
import { FilterBar } from "@/components/console/filter-bar";
import {
  DeactivateFeeRule,
  FeeRuleForm,
  ManualRefundForm,
  OverrideRefundForm,
  PayoutAccountReview,
  PayoutActions,
  RevealPayoutAccount,
} from "@/components/console/ticketing-forms";
import { ApiProblem, Badge, EmptyState, Facts, Mono, Notice, PageHeader, Panel, SkeletonRows } from "@/components/console/ui";
import { formatDateTime, humanize, type Tone } from "@/lib/ads/format";
import { adminLoad } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import { listActiveCountries } from "@/lib/taxonomy/api";
import {
  getEventCategories,
  getFeeRules,
  getManualRefunds,
  getPayoutAccounts,
  getPayouts,
} from "@/lib/ticketing/api";
import {
  deactivateImpact,
  feeModelText,
  feeRuleScope,
  feeText,
  formatAmount,
  maskedAccountLine,
  PAYOUT_STATUS_TONE,
  payoutActions,
  ticketCounts,
} from "@/lib/ticketing/describe";
import {
  PAYOUT_ACCOUNT_STATUSES,
  PAYOUT_STATUSES,
  type FeeRule,
  type ManualRefund,
  type OrganiserPayout,
  type PayoutAccount,
} from "@/lib/ticketing/types";

export const metadata: Metadata = { title: "Ticketing" };

type Tab = "payouts" | "accounts" | "refunds" | "fees";

const TABS: { tab: Tab; label: string }[] = [
  { tab: "payouts", label: "Organiser payouts" },
  { tab: "accounts", label: "Payout accounts" },
  { tab: "refunds", label: "Refunds" },
  { tab: "fees", label: "Fee rules" },
];

const ACCOUNT_TONE: Record<string, Tone> = { PENDING: "warning", VERIFIED: "success", REJECTED: "danger" };

type SearchParams = PageProps<"/admin-console/ticketing">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default function TicketingPage({ searchParams }: PageProps<"/admin-console/ticketing">) {
  return (
    <>
      <PageHeader
        title="Ticketing"
        description="Paid event tickets: approve and record organiser payouts, verify the accounts they are paid to, pay refunds back by hand or force one, and set the ticket fee of each market."
      />
      <div className="space-y-5 px-5 py-8 sm:px-8">
        <Suspense fallback={<SkeletonRows />}>
          <AdminOnly>
            <Ticketing searchParams={searchParams} />
          </AdminOnly>
        </Suspense>
      </div>
    </>
  );
}

async function Ticketing({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab: Tab = TABS.find((t) => t.tab === sp.tab)?.tab ?? "payouts";
  const base = consolePath("/ticketing");

  return (
    <>
      <nav aria-label="Ticketing" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.tab}
            href={t.tab === "payouts" ? base : `${base}?tab=${t.tab}`}
            aria-current={t.tab === tab ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${t.tab === tab ? "bg-ink text-white" : "bg-white text-ink-soft ring-1 ring-inset ring-line hover:bg-brand-50"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "payouts" && <Payouts base={base} status={one(sp.status)} />}
      {tab === "accounts" && <Accounts base={base} status={one(sp.status)} />}
      {tab === "refunds" && <Refunds />}
      {tab === "fees" && <FeeRules base={base} countryId={one(sp.country)} history={sp.history === "1"} />}
    </>
  );
}

/** Status chips for a tab; `all` is the chip without a status. */
function StatusChips({ href, statuses, current, all }: { href: (s: string | null) => string; statuses: readonly string[]; current: string | null; all?: string }) {
  return (
    <nav aria-label="Status" className="flex flex-wrap gap-2">
      {all && (
        <Link
          href={href(null)}
          aria-current={current === null ? "page" : undefined}
          className={`rounded-full px-3 py-1 text-xs font-semibold ${current === null ? "bg-brand-600 text-white" : "bg-white text-ink-soft ring-1 ring-inset ring-line hover:bg-brand-50"}`}
        >
          {all}
        </Link>
      )}
      {statuses.map((s) => (
        <Link
          key={s}
          href={href(s)}
          aria-current={current === s ? "page" : undefined}
          className={`rounded-full px-3 py-1 text-xs font-semibold ${current === s ? "bg-brand-600 text-white" : "bg-white text-ink-soft ring-1 ring-inset ring-line hover:bg-brand-50"}`}
        >
          {humanize(s)}
        </Link>
      ))}
    </nav>
  );
}

/* ---------------------------------------------------------------- payouts */

async function Payouts({ base, status: raw }: { base: string; status: string | undefined }) {
  const status = PAYOUT_STATUSES.find((s) => s === raw) ?? null;
  const result = await adminLoad(() => Promise.all([getPayouts(status), getPayoutAccounts()]));
  const href = (s: string | null) => (s ? `${base}?status=${s}` : base);

  return (
    <>
      <StatusChips href={href} statuses={PAYOUT_STATUSES} current={status} all="Open" />
      <Notice tone="info">
        Organisers request payouts of an event&apos;s ticket revenue after the event. Approve a request once its payout account is
        verified, transfer the money outside Diasporum, then record the transfer reference: that debits the event&apos;s balance.
        Account numbers are masked; reveal them only when you make the transfer.
      </Notice>
      {!result.ok ? (
        <ApiProblem error={result.error} />
      ) : result.data[0].length === 0 ? (
        <EmptyState
          title={status ? `No ${humanize(status).toLowerCase()} payouts` : "No open payouts"}
          body="Payout requests appear here as soon as organisers send them."
        />
      ) : (
        <PayoutList payouts={result.data[0]} accounts={new Map(result.data[1].map((a) => [a.id, a]))} />
      )}
    </>
  );
}

function PayoutList({ payouts, accounts }: { payouts: OrganiserPayout[]; accounts: Map<string, PayoutAccount> }) {
  return (
    <>
      <p className="text-sm text-muted">
        {payouts.length} {payouts.length === 1 ? "payout" : "payouts"}, oldest first
      </p>
      <ul className="space-y-4">
        {payouts.map((p) => (
          <li key={p.id}>
            <PayoutCard payout={p} account={accounts.get(p.payoutAccountId)} />
          </li>
        ))}
      </ul>
    </>
  );
}

function PayoutCard({ payout: p, account }: { payout: OrganiserPayout; account: PayoutAccount | undefined }) {
  const actions = payoutActions(p.status);
  const amount = formatAmount(p.netPayoutAmount, p.currencyCode);
  const verified = account?.verificationStatus === "VERIFIED";
  const canTransfer = p.status === "PROCESSING" || actions.includes("approve");

  return (
    <article className="space-y-4 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-ink">{amount}</p>
          <p className="text-sm text-ink-soft">
            {account ? maskedAccountLine(account) : "Payout account not found"} · {humanize(p.disbursementMethod)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={PAYOUT_STATUS_TONE[p.status] ?? "neutral"}>{humanize(p.status)}</Badge>
          {account && (
            <Badge tone={ACCOUNT_TONE[account.verificationStatus] ?? "neutral"}>
              Account {humanize(account.verificationStatus).toLowerCase()}
            </Badge>
          )}
        </div>
      </div>
      <Facts
        items={[
          { label: "Gross ticket revenue", value: formatAmount(p.grossRevenue, p.currencyCode) },
          { label: "Platform fees", value: formatAmount(p.totalPlatformFees, p.currencyCode) },
          { label: "Refunds deducted", value: formatAmount(p.totalRefundsDeducted, p.currencyCode) },
          { label: "Tickets", value: ticketCounts(p) },
          { label: "Period", value: `${formatDateTime(p.periodStart)} to ${formatDateTime(p.periodEnd)}` },
          { label: "Requested", value: formatDateTime(p.createdAt) },
          ...(p.approvedAt ? [{ label: "Approved", value: formatDateTime(p.approvedAt) }] : []),
          ...(p.completedAt ? [{ label: "Completed", value: formatDateTime(p.completedAt) }] : []),
          ...(p.transferReference ? [{ label: "Transfer reference", value: <Mono>{p.transferReference}</Mono> }] : []),
          ...(p.failureReason ? [{ label: "Reason", value: p.failureReason }] : []),
        ]}
      />
      <p className="text-xs text-muted">
        Event <Mono>{p.eventId}</Mono> · payout <Mono>{p.id}</Mono>
      </p>
      {canTransfer && account && <RevealPayoutAccount accountId={account.id} />}
      {canTransfer && account && !verified && (
        <p className="text-sm text-amber-800">
          The payout account is not verified. Verify it under Payout accounts before approving or paying this payout.
        </p>
      )}
      {actions.length > 0 && (
        <div className="border-t border-line pt-4">
          <PayoutActions id={p.id} actions={actions} amount={amount} />
        </div>
      )}
    </article>
  );
}

/* --------------------------------------------------------- payout accounts */

async function Accounts({ base, status: raw }: { base: string; status: string | undefined }) {
  const status = PAYOUT_ACCOUNT_STATUSES.find((s) => s === raw) ?? (raw === "all" ? null : "PENDING");
  const result = await adminLoad(() => Promise.all([getPayoutAccounts(status), listActiveCountries()]));
  const href = (s: string | null) => `${base}?tab=accounts&status=${s ?? "all"}`;

  return (
    <>
      <StatusChips href={href} statuses={PAYOUT_ACCOUNT_STATUSES} current={status} all="All" />
      {!result.ok ? (
        <ApiProblem error={result.error} />
      ) : result.data[0].length === 0 ? (
        <EmptyState
          title={status ? `No ${humanize(status).toLowerCase()} accounts` : "No payout accounts yet"}
          body="Organisers add a payout account in the app before they request their first payout. Any change to an account sends it back for verification."
        />
      ) : (
        <ul className="space-y-4">
          {result.data[0].map((a) => (
            <li key={a.id}>
              <AccountCard account={a} countries={new Map(result.data[1].map((c) => [c.id, c.name]))} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function AccountCard({ account: a, countries }: { account: PayoutAccount; countries: Map<string, string> }) {
  return (
    <article className="space-y-4 rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">{maskedAccountLine(a)}</p>
          <p className="text-sm text-ink-soft">
            {(a.countryId && countries.get(a.countryId)) ?? "Unknown country"} · {a.currencyCode} ·{" "}
            {a.businessAccountId ? "Business organiser" : "Individual organiser"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={ACCOUNT_TONE[a.verificationStatus] ?? "neutral"}>{humanize(a.verificationStatus)}</Badge>
          {a.isDefault && <Badge tone="info">Default</Badge>}
        </div>
      </div>
      <p className="text-xs text-muted">
        Added {formatDateTime(a.createdAt)}
        {a.verifiedAt ? ` · verified ${formatDateTime(a.verifiedAt)}` : ""} · account <Mono>{a.id}</Mono>
      </p>
      {a.verificationNotes && <p className="text-sm text-ink-soft">Notes: {a.verificationNotes}</p>}
      <RevealPayoutAccount accountId={a.id} />
      <div className="border-t border-line pt-4">
        <PayoutAccountReview id={a.id} current={a.verificationStatus} />
      </div>
    </article>
  );
}

/* ---------------------------------------------------------------- refunds */

async function Refunds() {
  const result = await adminLoad(getManualRefunds);
  return (
    <>
      <Panel title="Refunds paid by hand">
        <p className="mb-4 text-sm text-muted">
          Refunds the payment provider can&apos;t pay: providers without a refund API, or refunds the provider sent back. Pay the
          buyer outside Diasporum (ask them for their details by email), then record the transfer reference.
        </p>
        {!result.ok ? (
          <ApiProblem error={result.error} />
        ) : result.data.length === 0 ? (
          <EmptyState title="Nothing to pay back" body="Refunds that need a manual transfer appear here." />
        ) : (
          <ul className="space-y-4">
            {result.data.map((r) => (
              <li key={r.id}>
                <ManualRefundCard refund={r} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Force a refund">
        <p className="mb-4 text-sm text-muted">
          An admin-override refund of a paid order, for example after a complaint the organiser won&apos;t handle. The buyer gets
          the ticket price and the buyer fee back, and the organiser&apos;s balance is reduced.
        </p>
        <OverrideRefundForm />
      </Panel>
    </>
  );
}

function ManualRefundCard({ refund: r }: { refund: ManualRefund }) {
  const amount = formatAmount(r.refundAmount, r.currencyCode);
  const buyer = r.buyerName ?? r.buyerEmail ?? "the buyer";
  return (
    <article className="space-y-3 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">{amount}</p>
          <p className="text-sm text-ink-soft">
            {r.eventTitle ?? "Event"} · order {r.orderNumber ?? r.orderId}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {r.providerFailedAt ? <Badge tone="danger">Returned by provider</Badge> : <Badge tone="warning">No provider refund</Badge>}
          {r.paymentProvider && <Badge>{humanize(r.paymentProvider)}</Badge>}
        </div>
      </div>
      <p className="text-sm text-ink-soft">
        Buyer: {r.buyerName ?? "unknown"}
        {r.buyerEmail ? ` · ${r.buyerEmail}` : " · no verified email"}
      </p>
      {r.reason && <p className="text-sm text-ink-soft">Reason: {r.reason}</p>}
      <p className="text-xs text-muted">
        Requested {formatDateTime(r.createdAt)}
        {r.providerFailedAt ? ` · returned ${formatDateTime(r.providerFailedAt)}${r.providerFailureCode ? ` (${r.providerFailureCode})` : ""}` : ""} ·
        refund <Mono>{r.id}</Mono>
      </p>
      <ManualRefundForm id={r.id} amount={amount} buyer={buyer} />
    </article>
  );
}

/* --------------------------------------------------------------- fee rules */

async function FeeRules({ base, countryId: rawCountry, history }: { base: string; countryId: string | undefined; history: boolean }) {
  const result = await adminLoad(async () => {
    const countries = await listActiveCountries();
    const countryId = countries.find((c) => c.id === rawCountry)?.id ?? null;
    const [rules, globalCategories] = await Promise.all([
      getFeeRules({ countryId, includeInactive: history }),
      getEventCategories(null),
    ]);
    return { countries, countryId, rules, globalCategories };
  });
  if (!result.ok) return <ApiProblem error={result.error} />;
  const { countries, countryId, rules, globalCategories } = result.data;
  const names = new Map(countries.map((c) => [c.id, `${c.name} (${c.iso2})`]));
  const options = [...countries].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: `${c.name} (${c.iso2})` }));

  return (
    <>
      <Notice tone="info">
        Paid tickets need a fee rule: the most specific active one wins (country and category, then country, then global). Rules
        are never edited in place: publishing a rule for a scope replaces its active rule and keeps the old one in the history.
        Orders keep the fee they were priced with; payout delay and minimum payout apply when a payout is requested.
      </Notice>
      <FilterBar
        action={base}
        clearHref={`${base}?tab=fees`}
        hidden={{ tab: "fees" }}
        fields={[
          { name: "country", label: "Market", value: countryId ?? undefined, any: "Every market", options },
          {
            name: "history",
            label: "Rules",
            value: history ? "1" : undefined,
            any: "Active only",
            options: [{ value: "1", label: "Active and replaced" }],
          },
        ]}
      />
      {rules.length === 0 ? (
        <EmptyState
          title={history ? "No fee rules" : "No active fee rules"}
          body="Without an active rule, paid ticket sales in a market are refused. Publish one below."
        />
      ) : (
        <ul className="space-y-3">
          {rules.map((r) => (
            <li key={r.id}>
              <FeeRuleCard rule={r} names={names} />
            </li>
          ))}
        </ul>
      )}
      <Panel title="Publish a fee rule">
        <FeeRuleForm countries={options} globalCategories={globalCategories} />
      </Panel>
    </>
  );
}

function FeeRuleCard({ rule: r, names }: { rule: FeeRule; names: Map<string, string> }) {
  const scope = feeRuleScope(r, names);
  return (
    <article className={`space-y-3 rounded-2xl border border-line p-5 ${r.active ? "bg-white" : "bg-slate-50/60"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">{scope.market}</p>
          <p className="text-sm text-ink-soft">{scope.category}</p>
        </div>
        <Badge tone={r.active ? "success" : "neutral"}>{r.active ? "Active" : "Replaced or deactivated"}</Badge>
      </div>
      <Facts
        items={[
          { label: "Fee", value: feeText(r) },
          { label: "Who pays", value: feeModelText(r) },
          { label: "Minimum payout", value: r.minPayoutAmount === null ? "None" : formatAmount(r.minPayoutAmount, r.currencyCode) },
          { label: "Payout delay", value: `${r.payoutDelayDays} ${r.payoutDelayDays === 1 ? "day" : "days"} after the event ends` },
        ]}
      />
      <p className="text-xs text-muted">
        Published {formatDateTime(r.createdAt)}
        {r.active ? "" : ` · inactive since ${formatDateTime(r.updatedAt)}`} · rule <Mono>{r.id}</Mono>
      </p>
      {r.active && (
        <div className="border-t border-line pt-3">
          <DeactivateFeeRule id={r.id} impact={deactivateImpact(r)} />
        </div>
      )}
    </article>
  );
}
