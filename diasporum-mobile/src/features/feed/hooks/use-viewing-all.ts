import { useSyncExternalStore } from "react";

import { getViewingAll, subscribeViewingAll } from "@/core/session/feed-scope";
import { useSession } from "@/core/session/session-provider";

/** True when Home merges all communities; needs at least two to mean anything. */
export function useViewingAll(): boolean {
  const { session } = useSession();
  const chosen = useSyncExternalStore(subscribeViewingAll, getViewingAll, getViewingAll);
  return chosen && (session?.memberships?.length ?? 0) > 1;
}
