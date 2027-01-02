/**
 * Addresses of the business dashboard. Shared by proxy.ts, server and client code.
 * No imports: unit-tested directly by Node's test runner.
 */

export const BUSINESS_PREFIX = "/business";
export const BUSINESS_LOGIN = `${BUSINESS_PREFIX}/login`;
/** Account segment of the signed-in person's own things, next to business account ids. */
export const PERSONAL_ACCOUNT = "personal";
/** Browser timezone, set by the dashboard so that days start at the viewer's midnight. */
export const TIMEZONE_COOKIE = "dsp_tz";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every id that goes into an API path passes here first. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function isBusinessPath(pathname: string): boolean {
  return pathname === BUSINESS_PREFIX || pathname.startsWith(`${BUSINESS_PREFIX}/`);
}

export function isBusinessLogin(pathname: string): boolean {
  return pathname === BUSINESS_LOGIN || pathname.startsWith(`${BUSINESS_LOGIN}/`);
}

export function loginPath(reason?: "expired"): string {
  return reason ? `${BUSINESS_LOGIN}?reason=${reason}` : BUSINESS_LOGIN;
}

type Query = Record<string, string | number | null | undefined>;

/** Path inside an account, e.g. ("personal", "orders", {filter: "PLACED"}); empty values are left out. */
export function accountPath(account: string, page = "", query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== "") params.set(key, String(value));
  }
  const search = params.toString();
  return `${BUSINESS_PREFIX}/${encodeURIComponent(account)}${page ? `/${page}` : ""}${search ? `?${search}` : ""}`;
}

/** One query value as text; "" when it is missing. Repeated values: the first one. */
export function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** A page number from the address, counted from 0; anything odd is the first page. */
export function parsePage(value: string): number {
  return /^\d{1,4}$/.test(value) ? Number(value) : 0;
}

/** Where to go after signing in: only pages of the dashboard itself. */
export function safeBusinessRedirect(next: unknown): string | null {
  if (typeof next !== "string" || next.includes("\\")) return null;
  let url: URL;
  try {
    url = new URL(next, "https://local.invalid");
  } catch {
    return null;
  }
  // Checked after parsing: "/business/../x" and "//host/business" must not pass.
  if (url.origin !== "https://local.invalid" || !isBusinessPath(url.pathname) || isBusinessLogin(url.pathname)) return null;
  return `${url.pathname}${url.search}`;
}

/** The value when it names a timezone this server knows, else UTC. */
export function safeTimezone(value: string | null | undefined): string {
  if (!value || !/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(value)) return "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value });
    return value;
  } catch {
    return "UTC";
  }
}
