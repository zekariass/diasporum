import { createBillingApi } from "@/features/billing/services/billing-api";
import type { CheckoutResult } from "@/features/billing/types/billing-types";
import * as hostedCheckout from "@/features/billing/utils/hosted-checkout";
import { handedOffPaymentPage, resetPaymentPagesForTests } from "@/shared/payments/payment-page-handoff";
import {
  hostedCheckoutUrl,
  pollPaymentState,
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

  it("opens the hosted page screen by payment id only, the page handed off in memory", () => {
    resetPaymentPagesForTests();
    const route = hostedCheckout.handOffHostedCheckout(result({
      details: { paymentUrl: "https://checkout.arifpay.net/S-1", returnUrlPrefix: "https://api.test/api/v1/billing/checkout/return" },
    }));
    expect(route).toEqual({ pathname: "/(app)/billing/hosted/[paymentId]", params: { paymentId: "pay-1" } });
    expect(handedOffPaymentPage("billing", "pay-1")).toEqual({
      url: "https://checkout.arifpay.net/S-1",
      returnUrlPrefix: "https://api.test/api/v1/billing/checkout/return",
    });
    expect(hostedCheckout.handOffHostedCheckout(result({ status: "PENDING" }))).toBeNull();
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
