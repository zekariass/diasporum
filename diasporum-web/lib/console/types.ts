/** `AdminAccessService.AdminAccessView` — `GET /admin/access` (200 for PLATFORM_ADMIN, else 403). */
export interface AdminAccess {
  userId: string;
  email: string | null;
  /** Null until the admin completes profile onboarding. */
  displayName: string | null;
  /** Active GLOBAL-scope roles, e.g. ["PLATFORM_ADMIN", "SUPPORT_AGENT"]. */
  roles: string[];
}

export type ConsoleAccess =
  | { kind: "admin"; admin: AdminAccess }
  /** Signed in, but not a platform admin. `email` is best-effort, for the no-access screen. */
  | { kind: "forbidden"; email: string | null };
