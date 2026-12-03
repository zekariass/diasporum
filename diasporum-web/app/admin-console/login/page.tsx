import type { Metadata } from "next";
import { Suspense } from "react";
import { LogoMark } from "@/components/site/logo";
import { LoginForm } from "@/components/console/login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function ConsoleLoginPage({ searchParams }: PageProps<"/admin-console/login">) {
  return (
    <main className="flex flex-1 items-center justify-center bg-gradient-to-b from-brand-50 to-[#f6f5fa] px-4 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoMark className="size-11" />
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-600">Admin console</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">Sign in</h1>
          <p className="mt-1 text-sm text-muted">Use your Diasporum account. Platform admins only.</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-6 shadow-sm">
          <Suspense fallback={<div className="h-[244px]" aria-hidden="true" />}>
            <ServerRenderedForm searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

/** Resolves the query on the server so the form is in the HTML (works before/without JS). */
async function ServerRenderedForm({ searchParams }: Pick<PageProps<"/admin-console/login">, "searchParams">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "";
  return <LoginForm next={next} expired={sp.reason === "expired"} />;
}
