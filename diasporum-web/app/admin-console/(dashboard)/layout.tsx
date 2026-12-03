import { Suspense, type ReactNode } from "react";
import { ConsoleSidebar } from "@/components/console/sidebar";
import { NoAccessPanel } from "@/components/console/ui";
import { signOut } from "@/app/admin-console/actions";
import { getConsoleAccess } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";

/**
 * Console shell. The access probe reads the session, so the whole shell streams in behind
 * Suspense; the static fallback is a neutral skeleton. Pages repeat the check themselves
 * (`AdminOnly`), since Next.js renders layouts and pages in parallel.
 */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <ConsoleShell>{children}</ConsoleShell>
    </Suspense>
  );
}

async function ConsoleShell({ children }: { children: ReactNode }) {
  const access = await getConsoleAccess();

  if (access.kind === "forbidden") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-20">
        <NoAccessPanel email={access.email} />
        <form action={signOut}>
          <button type="submit" className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
            Sign out and use another account
          </button>
        </form>
      </main>
    );
  }

  const { admin } = access;
  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <ConsoleSidebar
        base={consolePath()}
        identity={{ name: admin.displayName ?? admin.email ?? "Platform admin", email: admin.email, roles: admin.roles }}
      />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function ShellFallback() {
  return (
    <div className="flex min-h-screen flex-1" aria-busy="true">
      <div className="hidden w-64 shrink-0 border-r border-line bg-white lg:block" />
      <div className="flex-1 p-8">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-white ring-1 ring-line" />
      </div>
    </div>
  );
}
