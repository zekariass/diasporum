import type { NextRequest } from "next/server";
import { apiFetch } from "@/lib/api/server";
import { isApiError } from "@/lib/api/types";
import { seg } from "@/lib/business/access";
import { problemText } from "@/lib/business/messages";

/**
 * Photos for products, events and directory profiles (`?for=`). The browser sends the (already shrunk) picture here and gets its media id back;
 * the access token and the storage address stay on the server.
 */

const PURPOSES = new Map([["product", "PRODUCT"], ["event", "EVENT"], ["business", "BUSINESS"]]);
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BYTES = 8 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 60_000;

const problem = (status: number, error: string) => Response.json({ error }, { status });

/** Cookies alone must not be enough: another site's page could otherwise post here for the viewer. */
function fromThisSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  return origin !== null && URL.canParse(origin) && new URL(origin).host === host;
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!fromThisSite(request)) return problem(403, "Photos can only be added from the dashboard.");
  const purpose = PURPOSES.get(request.nextUrl.searchParams.get("for") ?? "");
  if (!purpose) return problem(400, "The photo couldn't be saved. Reload the page and try again.");
  const mimeType = request.headers.get("content-type") ?? "";
  if (!TYPES.has(mimeType)) return problem(415, "Use a JPEG, PNG or WebP photo.");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return problem(413, "This photo is too large.");
  const photo = await request.arrayBuffer();
  if (photo.byteLength === 0 || photo.byteLength > MAX_BYTES) return problem(413, "This photo is empty or too large.");

  try {
    const { assetId, uploadUrl } = await apiFetch<{ assetId: string; uploadUrl: string }>("/media/uploads", {
      method: "POST",
      body: { purpose, mimeType, declaredSizeBytes: photo.byteLength },
    });
    const stored = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": mimeType },
      body: photo,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    if (!stored.ok) throw new Error(`Storage answered ${stored.status}`);
    await apiFetch(`/media/uploads/${seg(assetId)}/complete`, { method: "POST", body: { declaredSizeBytes: photo.byteLength } });
    return Response.json({ mediaId: assetId });
  } catch (e) {
    if (isApiError(e)) {
      if (e.status === 401) return problem(401, "Your session ended. Sign in again in another tab, then try once more.");
      return problem(e.status, problemText(e));
    }
    console.error("Photo upload failed:", e instanceof Error ? e.message : "unknown error");
    return problem(502, "The photo couldn't be saved. Try again.");
  }
}
