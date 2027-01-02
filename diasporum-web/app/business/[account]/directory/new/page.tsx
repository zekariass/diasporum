import type { Metadata } from "next";
import { Suspense } from "react";
import { NotYourRole } from "@/components/business/no-shop";
import { ProfileEditor } from "@/components/business/profile-editor";
import { Card, Empty, PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { managesDirectory, planIsFull, requireAccount } from "@/lib/business/access";
import { accountPath } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Create directory profile" };

type Props = PageProps<"/business/[account]/directory/new">;

export default function NewProfilePage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewProfile {...props} />
    </Suspense>
  );
}

async function NewProfile({ params }: Props) {
  const account = await requireAccount((await params).account);
  if (!managesDirectory(account)) return <NotYourRole title="Create directory profile" what="the directory" />;
  const full = await planIsFull(account, "BUSINESS_PROFILE_CREATE");
  return (
    <>
      <PageHeader
        title="Create directory profile"
        description={`For ${account.role ? account.name : "yourself"}`}
        back={{ href: accountPath(account.id, "directory"), label: "Back to the directory" }}
      />
      <PageBody>
        {full ? (
          <Card flush>
            <Empty title="Your plan has no room for another profile">Contact Diasporum for a bigger plan. What you have stays as it is.</Empty>
          </Card>
        ) : <ProfileEditor account={account} stored={null} />}
      </PageBody>
    </>
  );
}
