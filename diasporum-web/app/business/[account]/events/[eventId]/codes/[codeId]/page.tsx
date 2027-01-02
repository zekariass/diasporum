import type { Metadata } from "next";
import { Suspense } from "react";
import { PromoEditor } from "@/components/business/promo-editor";
import { PageSkeleton } from "@/components/business/ui";
import { requireAccount } from "@/lib/business/access";

export const metadata: Metadata = { title: "Change code" };

type Props = PageProps<"/business/[account]/events/[eventId]/codes/[codeId]">;

export default function ChangePromoCodePage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ChangePromoCode {...props} />
    </Suspense>
  );
}

async function ChangePromoCode({ params }: Props) {
  const { account, eventId, codeId } = await params;
  return <PromoEditor account={await requireAccount(account)} eventId={eventId} codeId={codeId} />;
}
