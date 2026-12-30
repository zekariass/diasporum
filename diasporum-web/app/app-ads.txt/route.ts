import { connection } from "next/server";
import { appAdsTxt } from "@/lib/ads/app-ads";

/** AdMob's app-ads.txt. 404 until ADMOB_PUBLISHER_ID is set. */
export async function GET() {
  // Read env per request, not at build: the deployment's config decides whether this file exists.
  await connection();
  const body = appAdsTxt();
  if (body === null) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
