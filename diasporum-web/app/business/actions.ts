"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api/server";
import { isApiError, type ApiError } from "@/lib/api/types";
import { clearSession, setSession } from "@/lib/auth/session";
import type { AuthTokens } from "@/lib/auth/types";
import { BUSINESS_LOGIN, BUSINESS_PREFIX, safeBusinessRedirect } from "@/lib/business/paths";

export interface SignInState {
  error?: string;
  email?: string;
}

/** Signs in with the app's email and password; the tokens go straight into httpOnly cookies. */
export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password.", email };

  // The backend names the session after these headers in the app's list of signed-in devices.
  const forwarded: Record<string, string> = { "X-Device-Name": "Diasporum business dashboard (web)" };
  const userAgent = (await headers()).get("user-agent");
  if (userAgent) forwarded["User-Agent"] = userAgent;

  let tokens: AuthTokens;
  try {
    tokens = await apiFetch<AuthTokens>("/auth/login", { method: "POST", auth: false, body: { email, password }, headers: forwarded });
  } catch (e) {
    if (isApiError(e)) return { error: signInMessage(e), email };
    throw e;
  }

  await setSession(tokens);
  redirect(safeBusinessRedirect(formData.get("next")) ?? BUSINESS_PREFIX);
}

function signInMessage(e: ApiError): string {
  if (e.code === "INVALID_CREDENTIALS") return "That email and password don't match.";
  if (e.code === "ACCOUNT_RESTRICTED") return "This account is restricted.";
  if (e.code === "API_UNREACHABLE") return "Diasporum can't be reached right now. Try again shortly.";
  if (e.status === 400) return "Enter a valid email address and password.";
  if (e.status === 429) return "Too many attempts. Wait a moment and try again.";
  return "Signing in didn't work. Try again shortly.";
}

export async function signOut(): Promise<void> {
  try {
    await apiFetch<void>("/auth/logout", { method: "POST" });
  } catch {
    // Already expired or revoked: clearing the cookies is what matters.
  }
  await clearSession();
  redirect(BUSINESS_LOGIN);
}
