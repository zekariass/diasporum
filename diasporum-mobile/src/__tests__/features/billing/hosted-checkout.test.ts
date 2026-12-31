import { createBillingApi } from "@/features/billing/services/billing-api";
import type { CheckoutResult } from "@/features/billing/types/billing-types";
import {
  hostedCheckoutUrl,
  isReturnUrl,
  opensOutsideWebView,
  pollPaymentState,
  returnHint,
} from "@/features/billing/utils/hosted-checkout";

const result = (over: Partial<CheckoutResult>): CheckoutResult => ({
  orderId: "o",
  paymentId: "pay-1",
  subscriptionId: null,
  providerKey: "ARIFPAY",
  status: "REQUIRES_ACTION",
  instructions: null,
  details: { paymentUrl: "https://checkout.arifpay.net/S-1" },
  ...over,
});

describe("hosted checkout", () => {
  it("opens only an https page the provider asked for", () => {
    expect(hostedCheckoutUrl(result({}))).toBe("https://checkout.arifpay.net/S-1");
    expect(hostedCheckoutUrl(result({ status: "PENDING" }))).toBeNull();
    expect(hostedCheckoutUrl(result({ details: { paymentUrl: "http://evil.test" } }))).toBeNull();
    expect(hostedCheckoutUrl(result({ details: null }))).toBeNull();
  });

  it("recognises our return page by prefix or path, whatever the result says", () => {
    const prefix = "https://api.diasporum.com/api/v1/billing/checkout/return";
    expect(isReturnUrl(`${prefix}?paymentId=pay-1&result=success`, prefix)).toBe(true);
    expect(isReturnUrl("https://other.host/api/v1/billing/checkout/return?result=error")).toBe(true);
    expect(isReturnUrl("https://checkout.arifpay.net/S-1")).toBe(false);
    expect(returnHint(`${prefix}?result=cancelled`)).toBe("cancelled");
    expect(returnHint(`${prefix}?result=error`)).toBe("error");
    expect(returnHint(`${prefix}?result=whatever`)).toBe("success");
  });

  it("sends wallet and bank app links to the OS", () => {
    expect(opensOutsideWebView("telebirr://pay?x=1")).toBe(true);
    expect(opensOutsideWebView("intent://pay#Intent;scheme=cbebirr;end")).toBe(true);
    expect(opensOutsideWebView("tel:+251911223344")).toBe(true);
    expect(opensOutsideWebView("https://checkout.arifpay.net/S-1")).toBe(false);
    expect(opensOutsideWebView("about:blank")).toBe(false);
  });

  it("keeps asking while the provider has not confirmed, then stops", async () => {
    const states = ["PENDING", "PENDING", "SUCCEEDED"];
    const confirm = jest.fn(async () => ({
      paymentId: "pay-1",
      status: states.shift() ?? "SUCCEEDED",
      subscriptionId: null,
    }));
    const sleep = jest.fn(async () => undefined);
    await expect(pollPaymentState(confirm, { attempts: 5, delayMs: 10, sleep })).resolves.toMatchObject({
      status: "SUCCEEDED",
    });
    expect(confirm).toHaveBeenCalledTimes(3);

    const stillPending = jest.fn(async () => ({ paymentId: "p", status: "PENDING", subscriptionId: null }));
    await expect(pollPaymentState(stillPending, { attempts: 2, sleep })).resolves.toMatchObject({
      status: "PENDING",
    });
    expect(stillPending).toHaveBeenCalledTimes(2);
  });

  it("asks the backend, not the provider, to confirm", async () => {
    const client = { get: jest.fn(), post: jest.fn(() => Promise.resolve({})) };
    const api = createBillingApi(client as never);
    await api.confirmPayment("pay 1");
    expect(client.post).toHaveBeenCalledWith("/api/v1/me/billing/payments/pay%201/confirm", {}, {
      authenticated: true,
    });
  });
});
