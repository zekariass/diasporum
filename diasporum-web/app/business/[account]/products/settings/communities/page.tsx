import type { Metadata } from "next";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { ShopCommunitiesForm } from "@/components/business/shop-settings-forms";
import { Card, Empty } from "@/components/business/ui";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { communityChoices, draftFromCommunities } from "@/lib/business/shop-settings";

export const metadata: Metadata = { title: "Communities of your shop" };

export default function ShopCommunitiesPage(props: PageProps<"/business/[account]/products/settings/communities">) {
  return (
    <ShopAdmin title="Communities" page={props}>
      {async ({ account, shop, href }) => {
        const [stored, mine, premium] = await signedIn(() => Promise.all([api.shopCommunities(shop.id), api.myCommunities(), api.hasPremium()]));
        const choices = communityChoices(mine, stored, premium);
        return (
          <SettingPage title="Communities" description="Where buyers come across your shop" back={href("")}>
            {choices.length === 0 ? (
              <Card flush><Empty title="Join a community first">Your shop can be in the communities you belong to. Finish your profile in the Dyaspor app, then come back here.</Empty></Card>
            ) : (
              <ShopCommunitiesForm
                target={{ account: account.id, shopId: shop.id }}
                start={draftFromCommunities(stored)}
                choices={choices}
                back={href("")}
              />
            )}
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
