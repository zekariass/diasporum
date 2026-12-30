import type { Metadata } from "next";
import { Suspense } from "react";
import { APP_HOME_LINK, inviteAppLink } from "@/lib/share/links";
import { OpenInAppButton, ShareLanding } from "@/components/share/share-landing";

/**
 * Invitation link shared from the app: `/invite`, or `/invite?c={communityId}` for a community.
 * Generic copy only — the query string is never rendered (no inviter names or messages from the
 * URL, so links can't be spoofed); a valid community id only changes where the app opens.
 * Noindex: the landing page is the canonical introduction to Diasporum.
 */
const TITLE = "You're invited to Diasporum";
const DESCRIPTION = "Join your diaspora community on Diasporum — matched by where you're from and where you live now.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  robots: { index: false, follow: true },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/invite" },
  twitter: { title: TITLE, description: DESCRIPTION },
};

async function OpenInvite({ searchParams }: Pick<PageProps<"/invite">, "searchParams">) {
  const { c } = await searchParams;
  return <OpenInAppButton href={inviteAppLink(c)} />;
}

export default function InvitePage({ searchParams }: PageProps<"/invite">) {
  return (
    <ShareLanding
      eyebrow="An invitation"
      title={TITLE}
      body={
        <>
          <p>
            Tell us where you&apos;re from and where you live now — Diasporum places you in your community
            automatically. Then the conversations, the marketplace, the events and the people who understand both
            of your homes are all in one place.
          </p>
          <p>It&apos;s free to join your home community.</p>
        </>
      }
      action={
        <Suspense fallback={<OpenInAppButton href={APP_HOME_LINK} />}>
          <OpenInvite searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}
