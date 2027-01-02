import "server-only";
import { cache } from "react";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { apiFetch } from "@/lib/api/server";
import { ApiError, isApiError } from "@/lib/api/types";
import { hasSession } from "@/lib/auth/session";
import type { CampaignView } from "@/lib/ads/types";
import { problemText } from "./messages";
import { BUSINESS_PREFIX, PERSONAL_ACCOUNT, TIMEZONE_COOKIE, isUuid, loginPath, safeTimezone } from "./paths";
import { isFull } from "./team";
import type { BusinessAccount, BusinessPlan, Capability, EventDetail, ProfileDetail, SellerOnboarding, SellerShop } from "./types";

/** One entry of the account switcher: the signed-in person, or a business they work for. */
export interface Account {
  /** "personal" or the business account id; the first path segment of its pages. */
  id: string;
  name: string;
  kind: "Personal" | "Business";
  /** Null for the personal account. */
  role: string | null;
  businessAccountId: string | null;
  shops: SellerShop[];
}

interface Profile {
  displayName: string | null;
  username: string | null;
  currentCountryId: string | null;
}

export interface Workspace {
  /** Null while the person has no profile. */
  name: string | null;
  /** Where the person lives now, as on their profile. */
  countryId: string | null;
  accounts: Account[];
}

/**
 * Everything the signed-in person can run, once per request (React `cache`). Redirects to the
 * sign-in page when signed out. Roles only decide what is shown: the backend checks every call.
 */
export const getWorkspace = cache(async (): Promise<Workspace> => {
  if (!(await hasSession())) redirect(loginPath());
  const [profile, businesses, seller] = await signedIn(() => Promise.all([
    apiFetch<Profile>("/me/profile").catch((e: unknown): Profile => {
      // Signed up but never finished the profile in the app; they may still work for a business.
      if (isApiError(e) && e.code === "PROFILE_NOT_FOUND") return { displayName: null, username: null, currentCountryId: null };
      throw e;
    }),
    apiFetch<{ items: BusinessAccount[] }>("/business-accounts"),
    apiFetch<SellerOnboarding>("/shop/seller/onboarding"),
  ]));
  const ownerOf = new Map(seller.sellers.map((s) => [s.seller.id, s.seller.businessAccountId]));
  const shopsOf = (businessAccountId: string | null) =>
    seller.shops.filter((s) => ownerOf.has(s.sellerId) && ownerOf.get(s.sellerId) === businessAccountId);
  const name = profile.displayName ?? profile.username;
  return {
    name,
    countryId: profile.currentCountryId,
    accounts: [
      ...businesses.items.filter((b) => b.status === "ACTIVE").map((b): Account => ({
        id: b.id, name: b.accountName, kind: "Business", role: b.role, businessAccountId: b.id, shops: shopsOf(b.id),
      })),
      { id: PERSONAL_ACCOUNT, name: name ?? "You", kind: "Personal", role: null, businessAccountId: null, shops: shopsOf(null) },
    ],
  };
});

/** The account to open first: one with a shop, else the first business, else the person. */
export function defaultAccount({ accounts }: Workspace): Account {
  return accounts.find((a) => a.shops.length > 0) ?? accounts[0];
}

export async function requireAccount(id: string): Promise<Account> {
  const { accounts } = await getWorkspace();
  return accounts.find((a) => a.id === id) ?? notFound();
}

/** The shop asked for, when it belongs to the account; otherwise its first one. */
export function pickShop(account: Account, shopId: unknown): SellerShop | null {
  return account.shops.find((s) => s.id === shopId) ?? account.shops[0] ?? null;
}

export function can(shop: SellerShop | null, capability: Capability): boolean {
  return shop !== null && shop.capabilities.includes(capability);
}

/** Same roles as the backend's EventAuthorization, which checks every call. */
export function managesEvents({ role }: Account): boolean {
  return role === null || ["OWNER", "ADMINISTRATOR", "EDITOR"].includes(role);
}

/** Same roles as the backend's DirectoryAuthorization. */
export const managesDirectory = managesEvents;

/** Roles that may decide about an event's money, such as refunds. */
export function managesEventMoney({ role }: Account): boolean {
  return role === null || ["OWNER", "ADMINISTRATOR"].includes(role);
}

/** Same roles as the backend's AdAccess. */
export function managesAds({ role }: Account): boolean {
  return role === null || ["OWNER", "ADMINISTRATOR", "EDITOR", "LISTING_MANAGER"].includes(role);
}

/** Roles that read and answer the messages of a business; same as the backend's. */
export const managesMessages = managesAds;

/** Same roles as the backend's BusinessAccountAuthorization. */
export function managesTeam({ role }: Account): boolean {
  return role !== null && ["OWNER", "ADMINISTRATOR"].includes(role);
}

export async function viewerTimezone(): Promise<string> {
  return safeTimezone((await cookies()).get(TIMEZONE_COOKIE)?.value);
}

/** Runs API calls for a page or action; an ended session goes to the sign-in page. */
export async function signedIn<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (!isApiError(e) || e.status !== 401) throw e;
  }
  redirect(loginPath("expired"));
}

/** Like `signedIn`, but null when the member's role doesn't include this (403). */
export async function ifAllowed<T>(call: () => Promise<T>): Promise<T | null> {
  return signedIn(async () => {
    try {
      return await call();
    } catch (e) {
      if (isApiError(e) && e.status === 403) return null;
      throw e;
    }
  });
}

/** Like `signedIn`, but the normal 404 page when the record is gone or belongs to someone else. */
export async function orNotFound<T>(call: () => Promise<T>): Promise<T> {
  let missing = false;
  const result = await signedIn(async () => {
    try {
      return await call();
    } catch (e) {
      if (!isApiError(e) || e.status !== 404) throw e;
      missing = true;
      return null;
    }
  });
  if (missing) notFound();
  return result as T;
}

/** An event of this account; the 404 page for anyone else's. */
export async function requireEvent(account: Account, eventId: string): Promise<EventDetail> {
  const event = await orNotFound(() => apiFetch<EventDetail>(`/events/${seg(eventId)}`));
  if (!event.canManage || event.event.businessAccountId !== account.businessAccountId) notFound();
  return event;
}

/** A directory profile of this account; the 404 page for anyone else's. */
export async function requireProfile(account: Account, profileId: string): Promise<ProfileDetail> {
  const profile = await orNotFound(() => apiFetch<ProfileDetail>(`/businesses/${seg(profileId)}`));
  if (!profile.business.canManage || profile.business.businessAccountId !== account.businessAccountId) notFound();
  return profile;
}

/** What the plan of this business allows and how much of it is used. Null when the member can't see it, and for the personal account. */
export const businessPlan = cache(async (businessAccountId: string | null): Promise<BusinessPlan | null> =>
  businessAccountId === null ? null : ifAllowed(() => apiFetch<BusinessPlan>(`/business-accounts/${seg(businessAccountId)}/billing`)));

/** Whether the plan of this business has no room for another one. False when the member can't see the plan: saving then tells. */
export async function planIsFull(account: Account, featureKey: "BUSINESS_PROFILE_CREATE" | "BUSINESS_LOCATION_CREATE"): Promise<boolean> {
  const plan = await businessPlan(account.businessAccountId);
  return plan?.limits.some((l) => l.featureKey === featureKey && isFull(l)) ?? false;
}

/** A campaign of this account; the 404 page for anyone else's. */
export async function requireCampaign(account: Account, campaignId: string): Promise<CampaignView> {
  const campaign = await orNotFound(() => apiFetch<CampaignView>(`/ads/campaigns/${seg(campaignId)}`));
  if (campaign.businessAccountId !== account.businessAccountId) notFound();
  return campaign;
}

export type Outcome<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

/** Runs an API call for a Server Action: known problems come back as words to show next to the button. */
export async function attempt<T>(call: () => Promise<T>): Promise<Outcome<T>> {
  return signedIn(async () => {
    try {
      return { ok: true as const, data: await call() };
    } catch (e) {
      if (!isApiError(e) || e.status === 401) throw e;
      return { ok: false as const, error: problemText(e), code: e.code };
    }
  });
}

/**
 * After a change: fetch the open page again and drop the other pages the browser prepared, so that
 * no count or list is out of date. Server Actions only.
 */
export function refreshDashboard(): void {
  revalidatePath(BUSINESS_PREFIX, "layout");
}

/** Path part for an id. Anything that isn't a UUID is refused before it can reach a URL. */
export function seg(id: string): string {
  if (!isUuid(id)) throw new ApiError({ status: 404, code: "NOT_FOUND", message: "Not found." });
  return id;
}
