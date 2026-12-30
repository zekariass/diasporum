/**
 * A shared link opened by someone who can't see it yet (signed out, or still
 * setting up): kept on the phone while they sign in or sign up, then opened
 * from Home. Stored, not just held in memory, because confirming an email
 * address takes them out of the app.
 */
import { useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { usePathname, useRouter } from "expo-router";

export const PENDING_LINK_KEY = "diasporum:pending-link";
/** After this it would be a surprise rather than what they came for. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** What people share: a post, an event or a community. */
const SHARED =
  /^\/(?:posts|events|community)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function savePendingLink(path: string): Promise<void> {
  if (!SHARED.test(path)) return;
  await AsyncStorage.setItem(PENDING_LINK_KEY, JSON.stringify({ path, at: Date.now() })).catch(
    () => {},
  );
}

let taking = false;

/** The saved link, once: null when there is none, it is too old or unreadable. */
export async function takePendingLink(): Promise<string | null> {
  if (taking) return null;
  taking = true;
  try {
    const raw = await AsyncStorage.getItem(PENDING_LINK_KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(PENDING_LINK_KEY);
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    const fresh = typeof at === "number" && Date.now() - at < MAX_AGE_MS;
    return fresh && typeof path === "string" && SHARED.test(path) ? path : null;
  } catch {
    return null;
  } finally {
    taking = false;
  }
}

/**
 * Remembers the current screen when the app is about to send its visitor to
 * sign in or onboarding instead. Not after signing out: that screen belonged to
 * the person who just left.
 */
export function useRememberBlockedLink(access: "pending" | "blocked" | "open"): void {
  const pathname = usePathname();
  const wasOpen = useRef(false);
  useEffect(() => {
    if (access === "open") wasOpen.current = true;
    if (access === "blocked" && !wasOpen.current) void savePendingLink(pathname);
  }, [access, pathname]);
}

/** Opens the remembered link on top of Home, so Back leads to Home. */
export function useOpenPendingLink(): void {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (pathname !== "/") return;
    void takePendingLink().then((path) => {
      if (path) router.push(path as never);
    });
  }, [pathname, router]);
}
