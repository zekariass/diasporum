import type { Metadata } from "next";
import { Suspense } from "react";
import { PromoEditor } from "@/components/business/promo-editor";
import { PageSkeleton } from "@/components/business/ui";
import { requireAccount } from "@/lib/business/access";

export const metadata: Metadata = { title: "New code" };

type Props = PageProps<"/business/[account]/events/[eventId]/codes/new">;

export default function NewPromoCodePage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewPromoCode {...props} />
    </Suspense>
  );
}

async function NewPromoCode({ params }: Props) {
  const { account, eventId } = await params;
  return <PromoEditor account={await requireAccount(account)} eventId={eventId} codeId={null} />;
}
