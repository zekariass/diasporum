import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { RuleForm } from "@/components/business/shop-settings-forms";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { shopRule } from "@/lib/business/shop-settings";

export const metadata: Metadata = { title: "Shop rules" };

export default function RulePage(props: PageProps<"/business/[account]/products/settings/rules/[rule]">) {
  return (
    <ShopAdmin title="Shop rules" page={props}>
      {async ({ account, shop, href }) => {
        const rule = shopRule((await props.params).rule) ?? notFound();
        const { policies } = await signedIn(() => api.shopDetail(shop.id));
        return (
          <SettingPage title={rule.label} description={rule.detail} back={href("")}>
            <RuleForm
              target={{ account: account.id, shopId: shop.id }}
              slug={rule.slug}
              label={rule.label}
              start={policies.find((p) => p.policyType === rule.type)?.text ?? ""}
              back={href("")}
            />
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
