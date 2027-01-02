import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { deleteArea } from "../../actions";
import { RemoveButton } from "@/components/business/remove-button";
import { SettingPage, ShopAdmin } from "@/components/business/shop-admin";
import { AreaForm } from "@/components/business/shop-settings-forms";
import { signedIn } from "@/lib/business/access";
import * as api from "@/lib/business/api";

export const metadata: Metadata = { title: "Delivery area" };

export default function AreaPage(props: PageProps<"/business/[account]/products/settings/delivery/[zoneId]">) {
  return (
    <ShopAdmin title="Delivery area" page={props}>
      {async ({ account, shop, href }) => {
        const { zoneId } = await props.params;
        const [active, { zones }] = await signedIn(() => Promise.all([api.countries(), api.shippingConfig(shop.id)]));
        const zone = zones.find((z) => z.id === zoneId) ?? notFound();
        const known = new Set(active.map((c) => c.id));
        return (
          <SettingPage title={zone.name} description="Countries you send to for the same price" back={href("")}>
            <AreaForm
              target={{ account: account.id, shopId: shop.id }}
              zoneId={zone.id}
              start={{ name: zone.name, countryIds: zone.countries.map((c) => c.id) }}
              // Saved countries stay a choice, also when they aren't offered any more.
              countries={[...zone.countries.filter((c) => !known.has(c.id)), ...active]}
              back={href("")}
            />
            <RemoveButton
              label="Delete area"
              busyLabel="Deleting…"
              question={`Delete ${zone.name}?`}
              detail="Its ways to deliver go too, and buyers in these countries can't order unless another area covers them. Orders already placed stay as they are."
              note="Stop sending to these countries."
              action={deleteArea.bind(null, shop.id, zone.id)}
              next={href("")}
            />
          </SettingPage>
        );
      }}
    </ShopAdmin>
  );
}
