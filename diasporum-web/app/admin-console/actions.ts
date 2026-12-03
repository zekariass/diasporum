"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { apiFetch } from "@/lib/api/server";
import { isApiError, type ApiError } from "@/lib/api/types";
import { clearSession, setSession } from "@/lib/auth/session";
import type { AuthTokens } from "@/lib/auth/types";
import { consolePath, safeConsoleRedirect } from "@/lib/console/config";

export interface SignInState {
  error?: string;
  email?: string;
}

/** Console sign-in: first-party `POST /auth/login`; tokens go straight into httpOnly cookies. */
export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password.", email };

  // The backend derives the session's client type and device label from these headers.
  const incoming = await headers();
  const forwarded: Record<string, string> = { "X-Device-Name": "Diasporum admin console (web)" };
  const userAgent = incoming.get("user-agent");
  if (userAgent) forwarded["User-Agent"] = userAgent;

  let tokens: AuthTokens;
  try {
    tokens = await apiFetch<AuthTokens>("/auth/login", {
      method: "POST",
      auth: false,
      body: { email, password },
      headers: forwarded,
    });
  } catch (e) {
    if (isApiError(e)) return { error: signInMessage(e), email };
    throw e;
  }

  await setSession(tokens);
  redirect(safeConsoleRedirect(formData.get("next")) ?? consolePath());
}

function signInMessage(e: ApiError): string {
  switch (e.code) {
    case "INVALID_CREDENTIALS":
      return "Invalid email or password.";
    case "ACCOUNT_RESTRICTED":
      return "This account is restricted.";
    case "API_UNREACHABLE":
      return e.message;
  }
  if (e.status === 400) return "Enter a valid email address and password.";
  if (e.status === 429) return "Too many attempts. Wait a moment and try again.";
  return "Sign-in failed. Try again shortly.";
}

/** Revokes the backend session (best effort), clears cookies, returns to the console login. */
export async function signOut(): Promise<void> {
  try {
    await apiFetch<void>("/auth/logout", { method: "POST" });
  } catch {
    // Already expired or revoked — clearing the cookies is what matters.
  }
  await clearSession();
  redirect(consolePath("/login"));
}
