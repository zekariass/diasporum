import { connection } from "next/server";
import { appleAppSiteAssociation } from "@/lib/share/verification";
import { verificationResponse } from "@/lib/share/respond";

/** iOS Universal Links for the share paths. 404 until APPLE_TEAM_ID is set. */
export async function GET() {
  // Read env per request, not at build: the deployment's config decides whether this file exists.
  await connection();
  return verificationResponse(appleAppSiteAssociation());
}
