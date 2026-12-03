import type { ReactNode } from "react";
import { getConsoleAccess } from "@/lib/console/access";
import { NoAccessPanel } from "./ui";

/**
 * Per-page access check. Children are only rendered (and their admin API calls only made)
 * for platform admins; the probe result is shared with the layout via React `cache`.
 * Must sit inside a Suspense boundary — it reads the session.
 */
export async function AdminOnly({ children }: { children: ReactNode }) {
  const access = await getConsoleAccess();
  if (access.kind !== "admin") return <NoAccessPanel email={access.email} />;
  return <>{children}</>;
}
