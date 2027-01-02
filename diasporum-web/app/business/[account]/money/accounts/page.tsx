import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { payFirst, removeShopAccount, removeTicketAccount } from "./actions";
import { NotYourRole } from "@/components/business/no-shop";
import { AccountButtons, SetupButton } from "@/components/business/payout-accounts";
import { Card, Empty, Notice, PageBody, PageHeader, PageSkeleton, SECONDARY, ShopPicker, Status } from "@/components/business/ui";
import { attempt, can, managesEventMoney, pickShop, requireAccount, signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import type { StatusLook } from "@/lib/business/labels";
import { accountLabel } from "@/lib/business/money";
import { accountPath, param } from "@/lib/business/paths";
import { hostedSetup, shopAccountKinds, shopAccountNote, shopAccountStatus, ticketAccountStatus, unfinished } from "@/lib/business/payout-accounts";
import type { EventPayoutAccount, SellerShop } from "@/lib/business/types";

export const metadata: Metadata = { title: "Payout accounts" };

type Props = PageProps<"/business/[account]/money/accounts">;

export default function PayoutAccountsPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PayoutAccounts {...props} />
    </Suspense>
  );
}

async function PayoutAccounts({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  const shops = account.shops.filter((s) => can(s, "PAYMENTS"));
  const shop = pickShop({ ...account, shops }, param(query.shop));
  const tickets = managesEventMoney(account);
  if (!shop && !tickets) return <NotYourRole title="Payout accounts" what="payout accounts" />;
  const keep = shops.length > 1 && shop ? shop.id : null;
  const [forShop, forTickets] = await signedIn(() => Promise.all([shop && shopAccounts(shop), tickets ? api.eventPayoutAccounts(account.businessAccountId) : null]));
  const setup = param(query.setup);
  return (
    <>
      <PageHeader title="Payout accounts" description="Where the money you earn is sent" back={{ href: accountPath(account.id, "money", { shop: keep }), label: "Money" }}>
        {shop && <ShopPicker shops={shops} current={shop.id} href={(id) => accountPath(account.id, "money/accounts", { shop: id })} />}
      </PageHeader>
      <PageBody>
        {param(query.saved) === "yes" && <Notice tone="green" role="status">Saved. Dyaspor checks the account before the first payout.</Notice>}
        {setup === "back" && <Notice role="status">You&apos;re back from the payment company. Below you see how your account stands.</Notice>}
        {setup === "again" && <Notice tone="amber" role="status">That page had closed. Open it again below.</Notice>}
        {shop && forShop && <ShopAccounts shop={shop} {...forShop} add={accountPath(account.id, "money/accounts/new", { for: "shop", shop: keep })} />}
        {forTickets && <TicketAccounts accounts={forTickets} add={accountPath(account.id, "money/accounts/new", { for: "tickets" })} />}
        <p className="text-[13px] leading-[18px] text-muted">Account numbers are stored encrypted. Here you only see their last digits.</p>
      </PageBody>
    </>
  );
}

async function shopAccounts(shop: SellerShop) {
  const settings = await api.shopPayoutSettings(shop.id);
  if (!unfinished(settings.accounts)) return { settings, needs: 0 };
  // The payment company may know more by now. When it can't be reached, the last known state is shown.
  const state = await attempt(() => api.shopPaymentAccount(shop.id));
  return state.ok ? { settings: await api.shopPayoutSettings(shop.id), needs: state.data?.requirementsDue?.length ?? 0 } : { settings, needs: 0 };
}

function ShopAccounts({ shop, settings, needs, add }: { shop: SellerShop; add: string } & Awaited<ReturnType<typeof shopAccounts>>) {
  const { accounts, availableMethods } = settings;
  const byHand = shopAccountKinds(availableMethods).length > 0;
  const setup = hostedSetup(availableMethods, accounts);
  return (
    <Card flush title="For shop sales" aside={byHand && <Link href={add} className={SECONDARY}>Add account<span className="sr-only"> for shop sales</span></Link>}>
      {accounts.length === 0 && (
        <Empty title="No account for shop sales yet">
          {byHand || setup ? "Buyers can order once Dyaspor knows where to send your money." : "There is no way to be paid in your shop's country yet, so buyers can't order from it."}
        </Empty>
      )}
      <ul className="divide-y divide-line">
        {accounts.map((a) => {
          const name = a.displayLabel || a.providerDisplayName;
          return (
            <AccountRow
              key={a.id}
              name={name}
              detail={[a.currencyCode, a.isDefault && "used first"]}
              note={shopAccountNote(a, needs)}
              look={shopAccountStatus(a)}
            >
              <AccountButtons
                name={name}
                prefer={a.eligibleForPayout && !a.isDefault ? payFirst.bind(null, shop.id, a.id) : undefined}
                remove={removeShopAccount.bind(null, shop.id, a.id)}
                detail={
                  accounts.length === 1 ? "This is your only account. Without one, nothing can be paid out and buyers can't order."
                    : accounts.some((o) => o.id !== a.id && o.eligibleForPayout) ? "Your next payouts go to another account."
                      : "None of your other accounts is ready yet, so nothing can be paid out until one is."
                }
              />
            </AccountRow>
          );
        })}
      </ul>
      {setup && (
        <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-5 ${accounts.length > 0 ? "border-t border-line" : ""}`}>
          <p className="min-w-0 flex-[1_1_280px] text-sm leading-[22px] text-ink-soft">
            {setup.started
              ? `Go on where you left off, or change what ${setup.name} knows about you.`
              : `${setup.name} pays you automatically. You give it your bank details on its own secure page.`}
          </p>
          <SetupButton shopId={shop.id} label={setup.started ? `Continue with ${setup.name}` : `Set up with ${setup.name}`} primary={accounts.length === 0 || needs > 0} />
        </div>
      )}
    </Card>
  );
}

function TicketAccounts({ accounts, add }: { accounts: EventPayoutAccount[]; add: string }) {
  return (
    <Card flush title="For ticket sales" aside={<Link href={add} className={SECONDARY}>Add account<span className="sr-only"> for ticket sales</span></Link>}>
      {accounts.length === 0 && <Empty title="No account for ticket sales yet">Add one to be paid for the tickets you sell. You choose the account when you ask for a payout.</Empty>}
      <ul className="divide-y divide-line">
        {accounts.map((a) => (
          <AccountRow
            key={a.id}
            name={accountLabel(a)}
            detail={[a.currencyCode, a.isDefault && "suggested first"]}
            note={a.verificationStatus === "REJECTED" ? a.verificationNotes ?? "Remove it and add the right details." : null}
            look={ticketAccountStatus(a)}
          >
            <AccountButtons name={accountLabel(a)} remove={removeTicketAccount.bind(null, a.id)} detail="You can't choose it for payouts any more." />
          </AccountRow>
        ))}
      </ul>
    </Card>
  );
}

function AccountRow({ name, detail, note, look, children }: {
  name: string;
  detail: (string | null | false)[];
  note: string | null;
  look: StatusLook;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{name}</h3>
          <p className="text-[13px] leading-[18px] text-muted">{detail.filter(Boolean).join(", ")}</p>
        </div>
        <Status look={look} />
      </div>
      {note && <p className="text-sm leading-[22px] text-ink-soft [overflow-wrap:anywhere]">{note}</p>}
      {children}
    </li>
  );
}
