/**
 * Advertiser screen tests â€” campaign detail actions and campaign editor
 * validation, against a mocked api client (no network).
 */

import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import AdsManagerScreen from "@/features/ads/screens/ads-manager-screen";
import CampaignDetailScreen from "@/features/ads/screens/campaign-detail-screen";
import CampaignEditorScreen from "@/features/ads/screens/campaign-editor-screen";
import CreativeEditorScreen from "@/features/ads/screens/creative-editor-screen";
import CreativeListScreen from "@/features/ads/screens/creative-list-screen";
import { PROMOTABLE_SOURCES } from "@/features/ads/services/advertiser-api";
import type { CampaignView } from "@/features/ads/types/advertiser-types";

// Screen suites render several full screens; the first test also pays the
// module cold-start cost, which can exceed 5s when suites run in parallel.
jest.setTimeout(20_000);

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};
let mockParams: Record<string, string> = {};
const mockApiClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
};

jest.mock("@/global.css", () => ({}));
jest.mock("@/core/navigation/app-tab-bar", () => ({ AppTabBar: () => null }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@react-native-community/datetimepicker", () => ({ __esModule: true, default: () => null }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: false })),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock("@/shared/services/media-upload", () => ({ uploadMedia: jest.fn() }));
jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    get router() {
      return mockRouter;
    },
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams,
    // Run focus effects like a mount effect.
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockApiClient, session: null }),
}));

function mount(component: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {component}
    </SafeAreaProvider>,
  );
}

function campaign(over: Partial<CampaignView> = {}): CampaignView {
  return {
    id: "c1",
    individualUserId: "u1",
    businessAccountId: null,
    name: "Diwali offers",
    description: null,
    campaignKind: "STANDARD",
    objective: "AWARENESS",
    pricingModel: "PREPAID_BUDGET",
    chargeModel: "CPM",
    bidAmountMinor: 500,
    currencyCode: "GBP",
    fixedFeeAmountMinor: null,
    budgetLimitMinor: 10000,
    dailyBudgetLimitMinor: null,
    startsAt: "2026-11-17T00:00:00Z",
    endsAt: "2026-11-24T00:00:00Z",
    timezone: "Europe/London",
    frequencyCapCount: null,
    frequencyCapWindowHours: null,
    status: "DRAFT",
    rejectionReason: null,
    totalImpressions: 0,
    totalClicks: 0,
    totalSpendMinor: 0,
    fundedMinor: 0,
    availableMinor: 0,
    createdAt: "2026-11-17T00:00:00Z",
    updatedAt: "2026-11-17T00:00:00Z",
    placements: ["FEED_NATIVE"],
    targets: [
      { id: "t1", dimension: "COMMUNITY", mode: "INCLUDE", communityId: "k1", countryId: null, interestId: null },
    ],
    creatives: [
      {
        id: "cr1",
        campaignId: "c1",
        name: "Card A",
        creativeType: "DEDICATED",
        format: "NATIVE_CARD",
        headline: "Fresh injera",
        primaryText: null,
        description: null,
        callToActionCode: null,
        callToActionUrl: null,
        languageCode: null,
        attributes: {},
        status: "DRAFT",
        rejectionReason: null,
        assets: [],
        sourceType: null,
        sourceId: null,
      },
    ],
    ...over,
  };
}

/** Routes GETs by URL; anything unexpected resolves to an empty page. */
function routeGets(c: CampaignView) {
  mockApiClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/ads/campaigns/c1") return Promise.resolve(c);
    if (url === "/api/v1/ads/campaigns") return Promise.resolve({ items: [c] });
    if (url.startsWith("/api/v1/ads/campaigns/c1/metrics"))
      return Promise.resolve({
        items: [
          // Today, so it falls inside the default seven-day period.
          { date: new Date().toISOString().slice(0, 10), creativeId: "cr1", placementCode: "FEED_NATIVE", communityId: "k1", impressions: 1000, clicks: 12, invalidClicks: 2, costMinor: 500 },
        ],
      });
    if (url === "/api/v1/ads/placements")
      return Promise.resolve({
        items: [{ code: "FEED_NATIVE", name: "Feed Native Ad", surface: "FEED", format: "NATIVE_CARD" }],
      });
    if (url === "/api/v1/ads/pricing")
      return Promise.resolve({
        countryId: "gb",
        countryName: "United Kingdom",
        rates: [
          { chargeModel: "FLAT", rateMinor: 1000, currencyCode: "GBP" },
          { chargeModel: "CPM", rateMinor: 500, currencyCode: "GBP" },
          { chargeModel: "CPC", rateMinor: 50, currencyCode: "GBP" },
        ],
      });
    if (url === "/api/v1/me/billing/options")
      return Promise.resolve({ defaultCurrency: "GBP", supportedCurrencies: ["GBP"] });
    return Promise.resolve({ items: [] });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});

describe("CampaignDetailScreen", () => {
  it("shows status, performance and submits a draft for review", async () => {
    mockParams = { id: "c1" };
    routeGets(campaign());
    mockApiClient.post.mockResolvedValue(campaign({ status: "PENDING_REVIEW" }));
    await mount(<CampaignDetailScreen />);

    // Campaign and its creative are both drafts.
    expect(await screen.findByText("1.00%")).toBeTruthy();
    expect(screen.getByText("1,000 · 1.00% CTR")).toBeTruthy();
    expect(await screen.findAllByText("Draft")).toHaveLength(2);
    expect(screen.getByText("Card A")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Submit for review"));
    await waitFor(() =>
      expect(mockApiClient.post).toHaveBeenCalledWith(
        "/api/v1/ads/campaigns/c1/submit",
        {},
        expect.objectContaining({ authenticated: true }),
      ),
    );
    expect(await screen.findByText("In review")).toBeTruthy();
    expect(screen.getByLabelText("Withdraw from review")).toBeTruthy();
  });

  it("reloads delivery for the chosen period", async () => {
    mockParams = { id: "c1" };
    routeGets(campaign({ status: "ACTIVE" }));
    await mount(<CampaignDetailScreen />);
    await screen.findByText("1.00%");
    const metricCalls = () => mockApiClient.get.mock.calls.map((c) => String(c[0])).filter((u) => u.includes("/metrics"));
    const first = metricCalls().at(-1)!;

    await fireEvent.press(screen.getByLabelText("30 days"));
    await waitFor(() => expect(metricCalls().at(-1)).not.toBe(first));
  });

  it("explains entitlement failures without exposing the code", async () => {
    mockParams = { id: "c1" };
    routeGets(campaign());
    mockApiClient.post.mockRejectedValue(
      ApiError.fromHttpResponse(403, { code: "ENTITLEMENT_NOT_CONFIGURED", message: "ENTITLEMENT_NOT_CONFIGURED" }),
    );
    await mount(<CampaignDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("Submit for review"));
    expect(await screen.findByText(/plan doesn't include ad campaigns/)).toBeTruthy();
    expect(screen.queryByText(/ENTITLEMENT_NOT_CONFIGURED/)).toBeNull();
  });

  it("asks for confirmation before cancelling a running campaign", async () => {
    mockParams = { id: "c1" };
    routeGets(campaign({ status: "ACTIVE", fundedMinor: 10000, availableMinor: 9500 }));
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await mount(<CampaignDetailScreen />);

    expect(await screen.findByLabelText("Pause")).toBeTruthy();
    expect(screen.queryByLabelText("Edit campaign")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Cancel campaign"));
    expect(alert).toHaveBeenCalled();
    expect(mockApiClient.post).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});

describe("CampaignEditorScreen", () => {
  it("shows inline errors and does not call the API for an incomplete first step", async () => {
    routeGets(campaign());
    await mount(<CampaignEditorScreen />);

    await fireEvent.press(await screen.findByLabelText("Continue"));
    expect(await screen.findByText("Give your campaign a name.")).toBeTruthy();
    expect(mockApiClient.post).not.toHaveBeenCalled();
  });

  it("starts simple; Advanced adds goals that explain themselves, with notes hidden until asked for", async () => {
    routeGets(campaign());
    await mount(<CampaignEditorScreen />);

    expect(await screen.findByText(/We’ll set the goal and type automatically/)).toBeTruthy();
    expect(screen.queryByLabelText("Traffic")).toBeNull();
    await fireEvent.press(screen.getByText("Advanced"));
    await fireEvent.press(screen.getByLabelText("Traffic"));
    expect(screen.getByText("Encourage people to visit a destination.")).toBeTruthy();
    expect(screen.queryByLabelText(/Private notes/)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Add private notes"));
    expect(screen.getByLabelText(/Private notes/)).toBeTruthy();
  });

  it("loads an existing campaign for editing and saves it before the creative step", async () => {
    mockParams = { id: "c1" };
    routeGets(campaign({ pricingModel: "FIXED_FEE", chargeModel: "FLAT", bidAmountMinor: null, fixedFeeAmountMinor: 2500, budgetLimitMinor: null, endsAt: "2099-01-01T00:00:00Z" }));
    mockApiClient.put.mockResolvedValue(campaign());
    await mount(<CampaignEditorScreen />);

    expect(await screen.findByDisplayValue("Diwali offers")).toBeTruthy();
    // Campaign details, then budget and pricing: leaving that step saves the
    // editable server-side draft.
    await fireEvent.press(await screen.findByLabelText("Continue"));
    expect(await screen.findByText("Step 2 of 4 · Budget & pricing")).toBeTruthy();
    expect(screen.getByLabelText(/^Fixed daily, .*10\.00 \/ day$/).props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByLabelText("Continue"));
    await waitFor(() =>
      expect(mockApiClient.put).toHaveBeenCalledWith(
        "/api/v1/ads/campaigns/c1",
        expect.objectContaining({
          name: "Diwali offers",
          pricingModel: "FIXED_FEE",
          chargeModel: "FLAT",
          targets: [{ dimension: "COMMUNITY", mode: "INCLUDE", id: "k1" }],
        }),
        expect.objectContaining({ authenticated: true }),
      ),
    );
  });
});

describe("Campaign pricing step", () => {
  it("offers the market's three prices and estimates what a budget buys", async () => {
    routeGets(campaign());
    await mount(<CampaignEditorScreen />);
    await fireEvent.changeText(await screen.findByLabelText(/Campaign name/), "Pantry");
    await fireEvent.press(screen.getByLabelText("Continue"));

    await fireEvent.press(await screen.findByLabelText(/^Per 1,000 views, .*5\.00 \/ 1k$/));
    await fireEvent.changeText(screen.getByLabelText(/Total budget/), "150");
    expect(screen.getByText(/≈ 30,000 impressions · over 7 days/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Continue"));
    expect(await screen.findByText(/Include at least one community/)).toBeTruthy();
    expect(mockApiClient.post).not.toHaveBeenCalled();
  });
});

describe("AdsManagerScreen", () => {
  it("lists campaigns and opens one", async () => {
    routeGets(campaign({ status: "ACTIVE", totalImpressions: 1234 }));
    await mount(<AdsManagerScreen />);
    await fireEvent.press(await screen.findByLabelText("Diwali offers, Active"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/ads/campaigns/c1");
  });

  it("shows the unspent balance, spend against budget and filters by status", async () => {
    routeGets(campaign({ status: "PENDING_REVIEW", availableMinor: 12640, budgetLimitMinor: 6000 }));
    await mount(<AdsManagerScreen />);

    expect(await screen.findByLabelText(/Ad balance .*126\.40, All accounts/)).toBeTruthy();
    expect(screen.getByText(/of .*60\.00 spent · starts after approval/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Ended"));
    expect(screen.getByText("No campaigns here.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("In review"));
    expect(screen.getByText("Diwali offers")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("New campaign"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/ads/campaigns/new");
  });
});

describe("CreativeListScreen", () => {
  it("lists creatives with their review status, previews one and adds to its campaign", async () => {
    mockParams = { campaignId: "c1" };
    routeGets(campaign());
    await mount(<CreativeListScreen />);

    expect(await screen.findByLabelText("Card A, Draft")).toBeTruthy();
    expect(screen.getByText("SPONSORED POST · PREVIEW")).toBeTruthy();
    expect(screen.getByText("Fresh injera")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Add creative"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/ads/campaigns/c1/creative");

    await fireEvent.press(screen.getByLabelText("More actions for Card A"));
    await fireEvent.press(await screen.findByLabelText("View details"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/ads/creatives/cr1?campaignId=c1");
  });

  it("offers nothing to add once the campaign has ended", async () => {
    mockParams = { campaignId: "c1" };
    routeGets(campaign({ status: "COMPLETED" }));
    await mount(<CreativeListScreen />);
    await screen.findByLabelText("Card A, Draft");
    expect(screen.queryByLabelText("Add creative")).toBeNull();
  });
});

describe("CreativeEditorScreen", () => {
  const uriOf = (testID: string) => {
    const source = screen.getByTestId(testID).props.source;
    return Array.isArray(source) ? source[0]?.uri : source?.uri;
  };

  it("resolves saved images so the tiles and live preview show the real image and logo", async () => {
    mockParams = { id: "c1", creativeId: "cr1" };
    const base = campaign();
    routeGets(
      campaign({
        creatives: [
          {
            ...base.creatives[0],
            assets: [
              { mediaId: "m1", role: "PRIMARY_IMAGE", displayOrder: 0 },
              { mediaId: "m2", role: "LOGO", displayOrder: 1 },
            ],
          },
        ],
      }),
    );
    mockApiClient.post.mockImplementation((url: string) =>
      Promise.resolve({ downloadUrl: `https://cdn.example${url.replace("/download-url", "")}.jpg` }),
    );
    await mount(<CreativeEditorScreen />);

    await waitFor(() =>
      expect(uriOf("sponsored-image")).toBe("https://cdn.example/api/v1/media/m1.jpg"),
    );
    expect(uriOf("sponsored-logo-image")).toBe("https://cdn.example/api/v1/media/m2.jpg");
    expect(screen.getByLabelText("Replace main image")).toBeTruthy();
    expect(screen.getByLabelText("Remove logo")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Remove logo"));
    expect(screen.getByLabelText("Add logo")).toBeTruthy();
    expect(screen.getByTestId("sponsored-logo-fallback")).toBeTruthy();
  });

  it("offers every promotable listing type and requires a listing before saving", async () => {
    mockParams = { id: "c1" };
    routeGets(campaign());
    await mount(<CreativeEditorScreen />);

    await fireEvent.press(await screen.findByLabelText("Promote content"));
    await fireEvent.press(screen.getByLabelText("Content type"));
    for (const source of PROMOTABLE_SOURCES) {
      expect(screen.getByLabelText(source.label)).toBeTruthy();
    }
    await fireEvent.press(screen.getByLabelText("Feed post"));
    await fireEvent.changeText(
      screen.getByLabelText("Creative name (only you see this) (required)"),
      "Promo",
    );
    await fireEvent.press(screen.getByLabelText("Add creative"));

    expect(await screen.findByText("Choose the listing to promote.")).toBeTruthy();
    expect(mockApiClient.post).not.toHaveBeenCalled();
  });
});
