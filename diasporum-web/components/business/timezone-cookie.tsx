"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { TIMEZONE_COOKIE } from "@/lib/business/paths";

/**
 * Tells the server the browser's timezone, so that days and times are the viewer's own. Refreshes
 * the page only when the cookie changes, never because the server doesn't know the timezone.
 */
export function TimezoneCookie() {
  const router = useRouter();
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const entry = `${TIMEZONE_COOKIE}=${encodeURIComponent(zone ?? "")}`;
    if (!zone || document.cookie.split("; ").includes(entry)) return;
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${entry}; path=/business; max-age=31536000; samesite=lax${secure}`;
    // Cookies may be blocked: without this check the page would refresh on every visit.
    if (document.cookie.split("; ").includes(entry)) router.refresh();
  }, [router]);
  return null;
}
