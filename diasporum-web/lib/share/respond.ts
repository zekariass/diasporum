/**
 * Response for an app-link verification file: JSON with an explicit `application/json` type (Apple
 * requires it for the extension-less AASA path), or a plain 404 when the file is not configured.
 */
export function verificationResponse(body: unknown): Response {
  if (body === null) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
