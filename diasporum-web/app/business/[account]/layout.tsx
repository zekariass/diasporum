import { Suspense } from "react";
import { signOut } from "@/app/business/actions";
import { AccountSwitcher, Pages, type AccountChoice } from "@/components/business/shell-nav";
import { TimezoneCookie } from "@/components/business/timezone-cookie";
import { PageSkeleton } from "@/components/business/ui";
import { LogoMark } from "@/components/site/logo";
import { getWorkspace, requireAccount } from "@/lib/business/access";
import { roleLabel } from "@/lib/business/labels";

/**
 * The dashboard's frame. It reads the session, so it streams in behind Suspense. Pages check the
 * account themselves too, since Next.js renders layouts and pages in parallel.
 */
export default function AccountLayout({ children, params }: LayoutProps<"/business/[account]">) {
  return (
    <Suspense fallback={<FrameFallback />}>
      <Frame params={params}>{children}</Frame>
    </Suspense>
  );
}

async function Frame({ children, params }: Pick<LayoutProps<"/business/[account]">, "children" | "params">) {
  const account = await requireAccount((await params).account);
  const { accounts } = await getWorkspace();
  const choices: AccountChoice[] = accounts.map((a) => ({
    id: a.id,
    name: a.name,
    detail: a.role ? `${a.kind}, ${roleLabel(a.role)}` : a.kind,
  }));
  const switcher = <AccountSwitcher accounts={choices} current={account.id} />;

  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <TimezoneCookie />
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col gap-5 border-r border-line bg-white px-4 py-5 lg:flex">
        <div className="flex items-center gap-2.5 px-1">
          <LogoMark className="size-7" />
          <p className="flex flex-col">
            <span className="text-[15px] font-bold leading-[18px] text-ink">diasporum</span>
            <span className="text-xs font-semibold text-brand-700">Business</span>
          </p>
        </div>
        {switcher}
        <div className="flex flex-1 flex-col gap-5">
          <Pages account={account.id} variant="sidebar" />
          <p className="px-3 text-[13px] leading-5 text-muted">
            Events, ads, your directory page and your team are in the app for now.
          </p>
        </div>
        <SignOut className="w-full" />
      </aside>

      <div className="sticky top-0 z-30 flex flex-col gap-1 border-b border-line bg-white px-4 pt-3 lg:hidden">
        <div className="flex items-center gap-3">
          <LogoMark className="size-7 shrink-0" />
          <div className="min-w-0 flex-1">{switcher}</div>
          <SignOut />
        </div>
        <Pages account={account.id} variant="tabs" />
      </div>

      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}

function SignOut({ className = "" }: { className?: string }) {
  return (
    <form action={signOut}>
      <button type="submit" className={`min-h-11 whitespace-nowrap rounded-[10px] border border-line px-3 text-sm font-semibold text-ink-soft hover:bg-background ${className}`}>
        Sign out
      </button>
    </form>
  );
}

function FrameFallback() {
  return (
    <div className="flex min-h-screen flex-1">
      <div className="hidden w-[248px] shrink-0 border-r border-line bg-white lg:block" />
      <div className="min-w-0 flex-1">
        <PageSkeleton />
      </div>
    </div>
  );
}
