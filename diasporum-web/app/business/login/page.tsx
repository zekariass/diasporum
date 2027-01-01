import type { Metadata } from "next";
import { Suspense } from "react";
import { BusinessLoginForm } from "@/components/business/login-form";
import { Logo } from "@/components/site/logo";

export const metadata: Metadata = { title: "Sign in" };

export default function BusinessLoginPage({ searchParams }: PageProps<"/business/login">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <h1 className="mt-6 text-2xl font-bold tracking-tight text-ink">Sign in to your business</h1>
          <p className="mt-1 text-sm text-muted">Use the same email and password as in the Diasporum app.</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-6">
          <Suspense fallback={<div className="h-[244px]" aria-hidden="true" />}>
            <ServerRenderedForm searchParams={searchParams} />
          </Suspense>
        </div>
        <p className="mt-5 text-center text-sm text-muted">
          Forgot your password, or do you sign in with Google or Apple? Choose &quot;Forgot password&quot; in the app to set one.
        </p>
      </div>
    </main>
  );
}

/** Resolves the query on the server so the form is in the HTML (works before JavaScript loads). */
async function ServerRenderedForm({ searchParams }: Pick<PageProps<"/business/login">, "searchParams">) {
  const sp = await searchParams;
  return <BusinessLoginForm next={typeof sp.next === "string" ? sp.next : ""} expired={sp.reason === "expired"} />;
}
