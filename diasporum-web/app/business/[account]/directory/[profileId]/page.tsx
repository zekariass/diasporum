import type { Metadata } from "next";
import { Suspense } from "react";
import { NotYourRole } from "@/components/business/no-shop";
import { ProfileEditor } from "@/components/business/profile-editor";
import { PageBody, PageHeader, PageSkeleton } from "@/components/business/ui";
import { managesDirectory, requireAccount, requireProfile } from "@/lib/business/access";
import { accountPath } from "@/lib/business/paths";

export const metadata: Metadata = { title: "Edit directory profile" };

type Props = PageProps<"/business/[account]/directory/[profileId]">;

export default function EditProfilePage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditProfile {...props} />
    </Suspense>
  );
}

async function EditProfile({ params }: Props) {
  const { account: accountId, profileId } = await params;
  const account = await requireAccount(accountId);
  if (!managesDirectory(account)) return <NotYourRole title="Edit profile" what="the directory" />;
  const stored = await requireProfile(account, profileId);
  const { business } = stored;
  return (
    <>
      <PageHeader title="Edit profile" description={business.name} back={{ href: accountPath(account.id, "directory", { profile: business.id }), label: "Back to the profile" }} />
      <PageBody>
        <ProfileEditor account={account} stored={stored} />
        <p className="text-[13px] text-muted">To have the business verified, or to delete this profile, open it in the Diasporum app.</p>
      </PageBody>
    </>
  );
}
