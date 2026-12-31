/** Boosting your own post: free with Premium, paid where it is sold, and the stats under the post. */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import { PostStatsBanner } from "@/features/ads/components/post-stats-banner";
import BoostScreen from "@/features/ads/screens/boost-screen";
import type { BoostOptions } from "@/features/ads/types/advertiser-types";
import type { PostStats } from "@/features/feed/types/feed-types";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const mockClient = { get: jest.fn(), post: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  router: { push: (...args: unknown[]) => mockRouter.push(...args) },
  useLocalSearchParams: () => ({ postId: "post-1", postTitle: "Coffee morning" }),
}));
const mockStore = { products: {} as Record<string, unknown>, loading: false, purchase: jest.fn() };
jest.mock("@/features/billing/hooks/use-store-products", () => ({ useStoreProducts: () => mockStore }));
jest.mock("@/core/session/session-provider", () => ({ useSession: () => ({ apiClient: mockClient }) }));

const options = (over: Partial<BoostOptions> = {}): BoostOptions => ({
  postId: "post-1",
  communityName: "Ethiopians in the UK",
  audiences: [
    { key: "COMMUNITY", name: "Ethiopians in the UK", communities: 1, members: 1200 },
    { key: "ORIGIN", name: "Ethiopia", communities: 14, members: 30000 },
    { key: "COUNTRY", name: "United Kingdom", communities: 1, members: 1200 },
  ],
  rateMinor: 500,
  currencyCode: "GBP",
  paidAvailable: true,
  free: { included: true, remaining: 1, limit: 1, views: 2000, days: 3 },
  runningCampaignId: null,
  payWith: "LOCAL",
  packs: [],
  ...over,
});

const mount = (node: React.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}
    >
      {node}
    </SafeAreaProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.products = {};
  mockClient.post.mockResolvedValue({ id: "campaign-1" });
});

describe("BoostScreen", () => {
  it("sends the free boost with the chosen audience and no price", async () => {
    mockClient.get.mockResolvedValue(options());
    await mount(<BoostScreen />);

    await screen.findByText("Use your free boost");
    expect(screen.getByText("Free")).toBeTruthy();
    // The country has only this one community, so it is not offered as a wider audience.
    expect(screen.queryByText("Everyone in United Kingdom")).toBeNull();
    expect(screen.queryByText(/can open this post/)).toBeNull();

    await fireEvent.press(screen.getByText("Everyone from Ethiopia"));
    expect(screen.getByText(/people outside Ethiopians in the UK can open this post/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Boost post"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/ads/boosts",
        { postId: "post-1", audience: "ORIGIN", free: true },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("Boost sent")).toBeTruthy();
  });

  it("prices a paid boost from the market's own rate", async () => {
    mockClient.get.mockResolvedValue(options({ free: { included: false, remaining: 0, limit: null, views: 0, days: 0 } }));
    await mount(<BoostScreen />);

    // Without Premium the benefit is named, and the paid boost still works.
    expect(await screen.findByText("Boost for free with Premium")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/£25.00, about 5,000 views/));
    await fireEvent.press(screen.getByLabelText("Boost post"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/ads/boosts",
        { postId: "post-1", audience: "COMMUNITY", free: false, budgetMinor: 2500, days: 7 },
        { authenticated: true },
      ),
    );
  });

  it("sells view packs at the store's price where the app store takes the payment", async () => {
    mockStore.products = { boost_1k: { priceString: "£4.99" }, boost_5k: { priceString: "£19.99" } };
    mockClient.get.mockResolvedValue(
      options({
        payWith: "STORE",
        packs: [
          { id: "small", views: 1000, days: 3, storeProductId: "boost_1k" },
          { id: "big", views: 5000, days: 7, storeProductId: "boost_5k" },
          { id: "unsold", views: 9000, days: 7, storeProductId: "boost_9k" },
        ],
        free: { included: false, remaining: 0, limit: null, views: 0, days: 0 },
      }),
    );
    await mount(<BoostScreen />);

    await fireEvent.press(await screen.findByText("5,000 views"));
    expect(screen.queryByText("9,000 views")).toBeNull();
    expect(screen.queryByText("BUDGET")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Boost post"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/ads/boosts",
        { postId: "post-1", audience: "COMMUNITY", free: false, packId: "big" },
        { authenticated: true },
      ),
    );
    // Paying comes after approval; nothing is bought here.
    expect(mockStore.purchase).not.toHaveBeenCalled();
    expect(await screen.findByText(/you pay for it through App Store/)).toBeTruthy();
  });

  it("keeps the free boost and hides paid ones where nothing can be paid", async () => {
    mockClient.get.mockResolvedValue(options({ paidAvailable: false, payWith: null }));
    const premium = await mount(<BoostScreen />);
    expect(await screen.findByText("Use your free boost")).toBeTruthy();
    expect(screen.queryByText("Set your own budget")).toBeNull();
    await premium.unmount();

    mockClient.get.mockResolvedValue(options({ paidAvailable: false, payWith: null, free: { included: false, remaining: 0, limit: null, views: 0, days: 0 } }));
    await mount(<BoostScreen />);
    expect(await screen.findByText("Boost for free with Premium")).toBeTruthy();
    expect(screen.queryByText("BUDGET")).toBeNull();
    expect(screen.queryByText("Total")).toBeNull();
  });

  it("offers nothing to press when neither way is open", async () => {
    mockClient.get.mockResolvedValue(
      options({ paidAvailable: false, free: { included: true, remaining: 0, limit: 1, views: 2000, days: 3 } }),
    );
    await mount(<BoostScreen />);
    expect(await screen.findByText("You've used your free boosts for now.")).toBeTruthy();
    expect(screen.queryByText("WHO SEES IT")).toBeNull();
    expect(screen.queryByText("Total")).toBeNull();
  });

  it("leads to the running boost instead of starting a second one", async () => {
    mockClient.get.mockResolvedValue(options({ runningCampaignId: "campaign-9" }));
    await mount(<BoostScreen />);
    await fireEvent.press(await screen.findByText("See how it's doing"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/ads/campaigns/campaign-9");
  });

  it("explains a refusal in plain words", async () => {
    mockClient.get.mockResolvedValue(options());
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode: "AD_BOOST_ALREADY_OPEN" }),
    );
    await mount(<BoostScreen />);
    await screen.findByText("Use your free boost");
    await fireEvent.press(screen.getByLabelText("Boost post"));
    expect(await screen.findByText("This post is already being boosted.")).toBeTruthy();
  });
});

describe("PostStatsBanner", () => {
  const stats = (over: Partial<PostStats> = {}): PostStats => ({
    postId: "post-1",
    views: 1500,
    boostViews: 300,
    reactions: 2,
    comments: 1,
    shares: 0,
    breakdownIncluded: true,
    communities: [{ id: "c1", name: "Ethiopians in the UK", views: 1200 }],
    countries: [{ id: "gb", name: "United Kingdom", views: 1400 }],
    ...over,
  });
  const banner = <PostStatsBanner postId="post-1" reactionCount={2} commentCount={1} shareCount={0} />;

  it("shows where a Premium member's post was seen", async () => {
    mockClient.get.mockResolvedValue(stats());
    await mount(banner);
    expect(await screen.findByLabelText("1500 views")).toBeTruthy();
    expect(screen.getByLabelText("United Kingdom, 1400 views")).toBeTruthy();
    expect(screen.getByText("300 of them from your boost")).toBeTruthy();
    expect(screen.queryByText("See where your post was seen")).toBeNull();
  });

  it("names the benefit to everyone else, and keeps the counts if stats fail", async () => {
    mockClient.get.mockResolvedValue(stats({ breakdownIncluded: false, communities: [], countries: [] }));
    const view = await mount(banner);
    await fireEvent.press(await screen.findByText("See where your post was seen"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/billing/plans");
    await view.unmount();

    mockClient.get.mockRejectedValue(new Error("offline"));
    await mount(banner);
    expect(await screen.findByLabelText("2 reactions")).toBeTruthy();
    expect(screen.queryByLabelText(/views/)).toBeNull();
  });
});
