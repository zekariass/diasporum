import { ApiError } from "@/core/api/api-error";
import { friendlyBillingMessage } from "@/features/billing/utils/billing-errors";
import {
  canRenew,
  formatInterval,
  isNearExpiry,
} from "@/features/billing/utils/billing-format";
import type { SubscriptionView } from "@/features/billing/types/billing-types";

describe("billing format", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const sub = (over: Partial<SubscriptionView>): SubscriptionView =>
    ({
      status: "ACTIVE",
      billingArrangement: "PREPAID",
      currentPeriodEnd: "2026-01-10T00:00:00Z",
      ...over,
    }) as SubscriptionView;

  it("detects near expiry", () => {
    expect(isNearExpiry("2026-01-10T00:00:00Z", now)).toBe(true);
    expect(isNearExpiry("2026-03-01T00:00:00Z", now)).toBe(false);
    expect(isNearExpiry(null, now)).toBe(false);
  });
  it("offers renewal only for prepaid near expiry or expired", () => {
    expect(canRenew(sub({}), now)).toBe(true);
    expect(canRenew(sub({ currentPeriodEnd: "2026-06-01T00:00:00Z" }), now)).toBe(false);
    expect(canRenew(sub({ billingArrangement: "RECURRING" }), now)).toBe(false);
    expect(canRenew(sub({ status: "EXPIRED", currentPeriodEnd: "2025-12-01T00:00:00Z" }), now)).toBe(true);
    expect(canRenew(null, now)).toBe(false);
  });
  it("formats intervals", () => {
    expect(formatInterval("MONTH", 1)).toBe("1 month");
    expect(formatInterval("YEAR", 2)).toBe("2 years");
  });
});

describe("friendlyBillingMessage", () => {
  const apiErr = (backendCode: string) =>
    ApiError.fromHttpResponse(409, { code: backendCode, message: backendCode });

  it("maps known codes without leaking the raw code", () => {
    const msg = friendlyBillingMessage(apiErr("PAYMENT_PROVIDER_NOT_AVAILABLE"));
    expect(msg).not.toContain("PAYMENT_PROVIDER_NOT_AVAILABLE");
    expect(msg.length).toBeGreaterThan(10);
  });
  it("falls back for unknown codes and non-API errors", () => {
    expect(friendlyBillingMessage(apiErr("SOMETHING_NEW"), "fallback")).toBe("fallback");
    expect(friendlyBillingMessage(new Error("x"), "fallback")).toBe("fallback");
  });
});
