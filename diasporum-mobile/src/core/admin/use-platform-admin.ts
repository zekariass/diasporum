/**
 * Whether the signed-in user is a platform admin, from the admin-console
 * probe GET /api/v1/admin/access (200 = admin, 403 PLATFORM_ADMIN_REQUIRED
 * otherwise). Used only to show admin entry points — every admin endpoint is
 * enforced server-side. One probe per API client (i.e. per signed-in session).
 */

import { useEffect, useState } from "react";

import type { ApiClient } from "@/core/api/api-client";
import { useSession } from "@/core/session/session-provider";

const cache = new WeakMap<ApiClient, Promise<boolean>>();

export function probePlatformAdmin(client: ApiClient): Promise<boolean> {
  let pending = cache.get(client);
  if (!pending) {
    pending = client
      .get<unknown>("/api/v1/admin/access", { authenticated: true })
      .then(() => true)
      .catch(() => false);
    cache.set(client, pending);
  }
  return pending;
}

/** null while checking; false for everyone who isn't a platform admin. */
export function usePlatformAdmin(): boolean | null {
  const { apiClient } = useSession();
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void probePlatformAdmin(apiClient).then((v) => {
      if (!cancelled) setAdmin(v);
    });
    return () => {
      cancelled = true;
    };
  }, [apiClient]);
  return admin;
}
