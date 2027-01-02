import { chatFile } from "@/lib/business/api";
import { isApiError } from "@/lib/api/types";

/** Sends the browser on to a photo or file of a message. The address it goes to only works for a few minutes. */
export async function GET(_request: Request, { params }: RouteContext<"/business/file/[chatId]/[messageId]/[assetId]">): Promise<Response> {
  const { chatId, messageId, assetId } = await params;
  try {
    const url = await chatFile(chatId, messageId, assetId);
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (e) {
    if (!isApiError(e)) throw e;
    const gone = e.status === 401 || e.status === 403 || e.status === 404;
    return new Response(gone ? "This file isn't available to you any more." : "This file can't be opened right now. Try again later.", {
      status: gone ? e.status : 503,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
