import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { openShop, pauseShop } from "./actions";
import { ActionForm } from "@/components/business/action-form";
import { ShopAdmin } from "@/components/business/shop-admin";
import { Card, Empty, Notice, PRIMARY, PageBody, PageHeader, SECONDARY, ShopPicker, Status, Thumb } from "@/components/business/ui";
import { signedIn, viewerTimezone } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { shortDate } from "@/lib/business/format";
import { accountPath, param } from "@/lib/business/paths";
import {
  SHOP_RULES, addressLines, countryList, daysText, methodDays, methodPrice, missingSteps, setupIsDone, shopMove, shopStatus,
} from "@/lib/business/shop-settings";
import type { SellerShopDetail, ShippingProfile, ShippingZone, ShopCommunity } from "@/lib/business/types";

export const metadata: Metadata = { title: "Shop settings" };

export default function ShopSettingsPage(props: PageProps<"/business/[account]/products/settings">) {
  return (
    <ShopAdmin title="Shop settings" page={props}>
      {async ({ account, shop, href }) => {
        const [detail, { zones }, communities, market, timezone] = await signedIn(() => Promise.all([
          api.shopDetail(shop.id), api.shippingConfig(shop.id), api.shopCommunities(shop.id), api.market(shop.primaryMarketCountryId), viewerTimezone(),
        ]));
        const move = shopMove(detail.shop);
        const payoutAccounts = accountPath(account.id, "money/accounts", { shop: account.shops.length > 1 ? shop.id : null });
        const now = new Date();
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2.5">Shop settings <Status look={shopStatus(detail.shop.status)} /></span>}
              description={detail.shop.name}
              back={{ href: accountPath(account.id, "products", { shop: account.shops.length > 1 ? shop.id : null }), label: "Products" }}
            >
              <ShopPicker shops={account.shops} current={shop.id} href={(id) => accountPath(account.id, "products/settings", { shop: id })} />
              {move === "pause" && <ActionForm action={pauseShop.bind(null, shop.id)} label="Pause shop" busy="Pausing…" />}
              {move && move !== "pause" && setupIsDone(detail) && (
                <ActionForm action={openShop.bind(null, shop.id)} label={move === "open" ? "Open shop again" : "Send for review"} busy="Saving…" primary />
              )}
            </PageHeader>
            <PageBody>
              <Saved saved={param((await props.searchParams).saved)} status={detail.shop.status} />
              <Situation shop={detail.shop} />
              <Missing detail={detail} zones={zones} href={href} payoutAccounts={payoutAccounts} />
              <div className="grid gap-5 xl:grid-cols-2">
                <About detail={detail} href={href("details")} />
                <Dispatch profile={detail.shippingProfile} showTown={detail.shop.showOriginTown} href={href("dispatch")} />
              </div>
              <Card flush title="Delivery" aside={<Link href={href("delivery/new")} className={SECONDARY}>Add area</Link>}>
                {zones.length === 0 ? (
                  <Empty title="No delivery areas yet">An area is a group of countries you send to, with its own ways to deliver. Buyers outside your areas can&apos;t order.</Empty>
                ) : (
                  <ul className="divide-y divide-line">
                    {zones.map((z) => <Area key={z.id} zone={z} currency={market.defaultCurrency} href={href} />)}
                  </ul>
                )}
              </Card>
              <Communities list={communities} href={href("communities")} />
              <Card flush title="Rules buyers can read">
                <ul className="divide-y divide-line">
                  {SHOP_RULES.map((rule) => {
                    const written = detail.policies.find((p) => p.policyType === rule.type);
                    return (
                      <li key={rule.slug} className="flex items-center justify-between gap-4 px-5 py-3.5">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-ink">{rule.label}</h3>
                          <p className="line-clamp-2 text-[13px] leading-[18px] text-muted [overflow-wrap:anywhere]">{written ? written.text : rule.detail}</p>
                          {written && <p className="mt-0.5 text-[13px] text-muted">Since {shortDate(written.effectiveFrom, timezone, now)}</p>}
                        </div>
                        <Link href={href(`rules/${rule.slug}`)} className={`shrink-0 ${SECONDARY}`}>
                          {written ? "Change" : "Write"}<span className="sr-only"> {rule.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
              <p className="text-sm text-muted">
                Where your money goes is under <Link href={payoutAccounts} className="font-semibold text-brand-700 hover:underline">Payout accounts</Link>.
              </p>
            </PageBody>
          </>
        );
      }}
    </ShopAdmin>
  );
}

/** What the last save did, from the address it opened (see actions.ts). */
function Saved({ saved, status }: { saved: string; status: string }) {
  if (saved !== "yes" && saved !== "details") return null;
  return (
    <Notice tone="green" role="status">
      Saved.{saved === "details" && status === "PENDING_REVIEW" ? " Dyaspor checks the changes before buyers see your shop." : ""}
    </Notice>
  );
}

function Situation({ shop }: { shop: SellerShopDetail["shop"] }) {
  const text: Record<string, string> = {
    PENDING_REVIEW: "Dyaspor is checking your shop. Buyers see it once it is approved.",
    REJECTED: "Dyaspor didn't approve your shop. Change what needs changing, then send it for review again.",
    PAUSED: shop.publishedAt
      ? "Your shop is paused. Buyers can't find it or order from it until you open it again."
      : "Your shop is paused and has changed since it was approved. Send it for review to open it again.",
    SUSPENDED: "Dyaspor stopped this shop. Contact support in the app to find out why.",
  };
  return text[shop.status] ? <Notice tone={["REJECTED", "SUSPENDED"].includes(shop.status) ? "red" : "amber"}>{text[shop.status]}</Notice> : null;
}

function Missing({ detail, zones, href, payoutAccounts }: { detail: SellerShopDetail; zones: ShippingZone[]; href: (page: string) => string; payoutAccounts: string }) {
  const steps = missingSteps(detail);
  if (steps.length === 0) return null;
  return (
    <Notice tone="amber">
      <p className="font-semibold">Before buyers can order:</p>
      <ul className="mt-1 list-disc pl-5">
        {steps.map((s) => {
          // An area that is there already only misses its way to deliver.
          const toArea = s.key === "SHIPPING_METHODS" && zones.length > 0;
          return (
            <li key={s.key} className="py-0.5">
              {s.text}{" "}
              {s.key === "PAYMENT_ACCOUNT" && <Link href={payoutAccounts} className="font-semibold underline">{s.link}</Link>}
              {s.page && <Link href={href(toArea ? `delivery/${zones[0].id}/new` : s.page)} className="font-semibold underline">{toArea ? "Add delivery" : s.link}</Link>}
            </li>
          );
        })}
      </ul>
    </Notice>
  );
}

function About({ detail, href }: { detail: SellerShopDetail; href: string }) {
  const photos = [detail.coverUrl, ...detail.gallery.map((g) => g.url)].filter((url) => url !== null);
  return (
    <Card title="Your shop" aside={<Link href={href} className={SECONDARY}>Change<span className="sr-only"> your shop</span></Link>}>
      <div className="flex items-start gap-4">
        <Thumb url={detail.logoUrl} className="size-16" />
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{detail.shop.name}</h3>
          <p className="mt-0.5 line-clamp-4 text-sm leading-[22px] text-ink-soft [overflow-wrap:anywhere]">{detail.shop.description ?? "No description yet."}</p>
        </div>
      </div>
      {photos.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {photos.map((url) => <Thumb key={url} url={url} className="size-16" />)}
        </div>
      )}
    </Card>
  );
}

function Dispatch({ profile: p, showTown, href }: { profile: ShippingProfile | null; showTown: boolean; href: string }) {
  const sides = p ? [p.defaultLengthMm, p.defaultWidthMm, p.defaultHeightMm] : [];
  const parcel = p && [
    p.defaultWeightGrams !== null && `${p.defaultWeightGrams / 1000} kg`,
    sides.every((s) => s !== null) && sides.length > 0 && `${sides.map((s) => s / 10).join(" × ")} cm`,
  ].filter(Boolean).join(", ");
  return (
    <Card title="Sending orders" aside={<Link href={href} className={p ? SECONDARY : PRIMARY}>{p ? "Change" : "Add address"}{p && <span className="sr-only"> sending orders</span>}</Link>}>
      {p === null ? <p className="text-sm text-muted">Say where you send parcels from and how long you need.</p> : (
        <dl className="flex flex-col gap-3 text-sm">
          <Row term="Parcels leave from">{addressLines(p)}</Row>
          <Row term="Sent within">{daysText(p.handlingMinDays, p.handlingMaxDays)}</Row>
          {parcel && <Row term="Usual parcel">{parcel}</Row>}
          <Row term="Town on product pages">{showTown ? "Shown" : "Not shown"}</Row>
        </dl>
      )}
    </Card>
  );
}

function Communities({ list, href }: { list: ShopCommunity[]; href: string }) {
  return (
    <Card title="Communities" aside={<Link href={href} className={SECONDARY}>{list.length > 0 ? "Change" : "Choose"}<span className="sr-only"> communities</span></Link>}>
      {list.length === 0 ? <p className="text-sm text-muted">Your shop isn&apos;t in a community yet, so it doesn&apos;t come up when buyers choose to see only one community.</p> : (
        <ul className="flex flex-wrap gap-2">
          {list.map((c) => (
            <li key={c.communityId} className="max-w-full rounded-full border border-line px-3.5 py-1.5 text-sm text-ink [overflow-wrap:anywhere]">
              {c.name}{c.home && <span className="text-muted">, home</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{term}</dt>
      <dd className="text-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Area({ zone: z, currency, href }: { zone: ShippingZone; currency: string; href: (page: string) => string }) {
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_220px]">
          <h3 className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{z.name}</h3>
          <p className="text-[13px] leading-[18px] text-muted">{countryList(z.countries.map((c) => c.name)) || "No countries"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={href(`delivery/${z.id}`)} className={SECONDARY}>Change<span className="sr-only"> {z.name}</span></Link>
          <Link href={href(`delivery/${z.id}/new`)} className={SECONDARY}>Add delivery<span className="sr-only"> to {z.name}</span></Link>
        </div>
      </div>
      {z.methods.length === 0 ? <p className="mt-3 text-sm text-amber-800">No way to deliver yet, so buyers here can&apos;t order.</p> : (
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
          {z.methods.map((m) => {
            const days = methodDays(m);
            return (
              <li key={m.id}>
                <Link href={href(`delivery/${z.id}/${m.id}`)} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm hover:bg-background">
                  <span className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">{m.name}</span>
                  <span className="text-ink-soft">{methodPrice(m, currency)}{days && `, ${days}`}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
