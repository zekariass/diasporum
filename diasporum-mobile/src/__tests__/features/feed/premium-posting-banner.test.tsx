import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import { PremiumPostingBanner } from "@/features/feed/components/premium-posting-banner";

const mockSession: { access: unknown } = { access: null };
const mockSubscription = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ session: mockSession }),
}));
jest.mock("@/features/billing/hooks/use-billing-api", () => ({
  useBillingApi: () => ({ subscription: mockSubscription }),
}));

const extended = {
  activeCommunityId: "c1",
  communities: [{ communityId: "c1", accessType: "ORIGIN_EXTENDED", modules: {} }],
};

describe("PremiumPostingBanner", () => {
  beforeEach(() => {
    mockSubscription.mockReset();
  });

  it("shows for an extended community without a subscription", async () => {
    mockSession.access = extended;
    mockSubscription.mockResolvedValue(null);
    const { findByText } = await render(<PremiumPostingBanner />);
    expect(await findByText("Posting here needs Premium")).toBeTruthy();
  });

  it("hides for active subscribers", async () => {
    mockSession.access = extended;
    mockSubscription.mockResolvedValue({ status: "ACTIVE" });
    const { queryByTestId } = await render(<PremiumPostingBanner />);
    await waitFor(() => expect(mockSubscription).toHaveBeenCalled());
    expect(queryByTestId("premium-posting-banner")).toBeNull();
  });

  it("hides in the default community without fetching", async () => {
    mockSession.access = {
      activeCommunityId: "c1",
      communities: [{ communityId: "c1", accessType: "DEFAULT", modules: {} }],
    };
    const { queryByTestId } = await render(<PremiumPostingBanner />);
    expect(queryByTestId("premium-posting-banner")).toBeNull();
    expect(mockSubscription).not.toHaveBeenCalled();
  });
});
