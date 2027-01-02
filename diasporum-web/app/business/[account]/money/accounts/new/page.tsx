import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NotYourRole } from "@/components/business/no-shop";
import { ShopAccountForm, TicketAccountForm } from "@/components/business/payout-account-forms";
import { PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { can, getWorkspace, managesEventMoney, pickShop, requireAccount, signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { accountPath, param } from "@/lib/business/paths";
import { currencyChoices, shopAccountKinds } from "@/lib/business/payout-accounts";

export const metadata: Metadata = { title: "Add a payout account" };

type Props = PageProps<"/business/[account]/money/accounts/new">;

export default function NewPayoutAccountPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewPayoutAccount {...props} />
    </Suspense>
  );
}

async function NewPayoutAccount({ params, searchParams }: Props) {
  const account = await requireAccount((await params).account);
  const query = await searchParams;
  if (param(query.for) === "tickets") {
    if (!managesEventMoney(account)) return <NotYourRole title="Add a payout account" what="payout accounts" />;
    const [{ countryId }, countries, accounts] = await signedIn(() => Promise.all([getWorkspace(), api.countries(), api.eventPayoutAccounts(account.businessAccountId)]));
    const home = countries.some((c) => c.id === countryId) ? countryId : null;
    const fields = home ? await signedIn(() => api.payoutFields(home)) : [];
    const currencies = currencyChoices();
    const asked = param(query.currency);
    const back = accountPath(account.id, "money/accounts");
    return (
      <Frame description="For the money from your ticket sales" back={back}>
        <TicketAccountForm
          account={account.id}
          countries={countries}
          currencies={currencies}
          start={{ countryId: home ?? "", fields, currency: currencies.some((c) => c.code === asked) ? asked : accounts[0]?.currencyCode ?? "" }}
          isFirst={accounts.length === 0}
          back={back}
        />
      </Frame>
    );
  }
  const shops = account.shops.filter((s) => can(s, "PAYMENTS"));
  const shop = pickShop({ ...account, shops }, param(query.shop));
  if (!shop) return <NotYourRole title="Add a payout account" what="payout accounts" />;
  const back = accountPath(account.id, "money/accounts", { shop: account.shops.length > 1 ? shop.id : null });
  const kinds = shopAccountKinds((await signedIn(() => api.shopPayoutSettings(shop.id))).availableMethods);
  if (kinds.length === 0) redirect(back);
  return (
    <Frame description={`For the sales of ${shop.name}`} back={back}>
      <ShopAccountForm account={account.id} shopId={shop.id} kinds={kinds} back={back} />
    </Frame>
  );
}

function Frame({ description, back, children }: { description: string; back: string; children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Add a payout account" description={description} back={{ href: back, label: "Payout accounts" }} />
      <PageBody>{children}</PageBody>
    </>
  );
}
