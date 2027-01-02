import type { NextRequest } from "next/server";
import { apiFetch } from "@/lib/api/server";
import { isApiError } from "@/lib/api/types";
import { seg } from "@/lib/business/access";
import { FILE_TYPES } from "@/lib/business/chats";
import { problemText } from "@/lib/business/messages";

/**
 * Photos for products, shops, events, directory profiles and messages (`?for=`), and files for messages. The browser sends the file (pictures already shrunk) here and gets its media id back;
 * the access token and the storage address stay on the server.
 */

const PURPOSES = new Map([["product", "PRODUCT"], ["event", "EVENT"], ["business", "BUSINESS"], ["shop", "SHOP"]]);
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** What the backend files this under, or null when it isn't accepted here. */
function purposeOf(target: string, mimeType: string): string | null {
  if (target !== "message") return TYPES.has(mimeType) ? PURPOSES.get(target) ?? null : null;
  return TYPES.has(mimeType) ? "MESSAGE_IMAGE" : FILE_TYPES.includes(mimeType) ? "MESSAGE_DOCUMENT" : null;
}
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
  const target = request.nextUrl.searchParams.get("for") ?? "";
  const message = target === "message";
  const it = message ? "file" : "photo";
  if (!message && !PURPOSES.has(target)) return problem(400, "The photo couldn't be saved. Reload the page and try again.");
  const mimeType = request.headers.get("content-type") ?? "";
  const purpose = purposeOf(target, mimeType);
  if (!purpose) return problem(415, message ? "Send a photo, a PDF, or a Word, Excel, PowerPoint or text file." : "Use a JPEG, PNG or WebP photo.");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return problem(413, `This ${it} is too large.`);
  const photo = await request.arrayBuffer();
  if (photo.byteLength === 0 || photo.byteLength > MAX_BYTES) return problem(413, `This ${it} is empty or too large.`);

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
    return problem(502, `The ${it} couldn't be saved. Try again.`);
  }
}
