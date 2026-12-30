import { connection } from "next/server";
import { assetLinks } from "@/lib/share/verification";
import { verificationResponse } from "@/lib/share/respond";

/** Android App Links. 404 until ANDROID_SHA256_CERT_FINGERPRINTS is set. */
export async function GET() {
  // Read env per request, not at build: the deployment's config decides whether this file exists.
  await connection();
  return verificationResponse(assetLinks());
}
