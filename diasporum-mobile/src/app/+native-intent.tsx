/**
 * Rewrites links the OS opens the app with before Expo Router resolves them:
 * the website's share links (/p/<id>, /invite?c=<id>) map onto app routes.
 * Must never throw: a bad link falls back to the home screen.
 */
import { sharedLinkPath } from "@/core/linking/shared-link-path";

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return sharedLinkPath(path);
  } catch {
    return "/";
  }
}
