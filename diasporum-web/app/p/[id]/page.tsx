import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { APP_HOME_LINK, isPostId, postAppLink } from "@/lib/share/links";
import { OpenInAppButton, ShareLanding } from "@/components/share/share-landing";

/**
 * A post shared from the app. Posts are visible to community members only, so this page never
 * fetches or shows the post: it only hands the visitor to the app (which checks membership).
 * The metadata is fixed — the same for every post — and the page is kept out of search.
 */
const TITLE = "A post shared from Diasporum";
const DESCRIPTION = "Open it in the Diasporum app — the home for diaspora communities.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  robots: { index: false, follow: true },
  openGraph: { title: TITLE, description: DESCRIPTION },
  twitter: { title: TITLE, description: DESCRIPTION },
};

async function OpenPost({ params }: Pick<PageProps<"/p/[id]">, "params">) {
  const { id } = await params;
  if (!isPostId(id)) notFound();
  return <OpenInAppButton href={postAppLink(id)} />;
}

export default function SharedPostPage({ params }: PageProps<"/p/[id]">) {
  return (
    <ShareLanding
      eyebrow="Shared from Diasporum"
      title={TITLE}
      body={
        <>
          <p>Posts live inside the community they were shared in. Open the app to see this one.</p>
          <p>
            Diasporum places you in your diaspora community automatically — by where you&apos;re from and where
            you live now.
          </p>
        </>
      }
      action={
        <Suspense fallback={<OpenInAppButton href={APP_HOME_LINK} />}>
          <OpenPost params={params} />
        </Suspense>
      }
    />
  );
}
