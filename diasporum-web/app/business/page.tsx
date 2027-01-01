import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PageSkeleton } from "@/components/business/ui";
import { defaultAccount, getWorkspace } from "@/lib/business/access";
import { accountPath } from "@/lib/business/paths";

export default function BusinessHome() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OpenFirstAccount />
    </Suspense>
  );
}

async function OpenFirstAccount(): Promise<never> {
  redirect(accountPath(defaultAccount(await getWorkspace()).id));
}
