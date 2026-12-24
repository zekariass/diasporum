import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert, Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import { BusinessReviews } from "@/features/business-directory/components/business-reviews";
import BusinessesScreen from "@/features/business-directory/screens/businesses-screen";
import BusinessCollectionScreen from "@/features/business-directory/screens/business-collection-screen";
import BusinessDetailScreen from "@/features/business-directory/screens/business-detail-screen";
import BusinessFormScreen from "@/features/business-directory/screens/business-form-screen";
import ManageBusinessScreen from "@/features/business-directory/screens/manage-business-screen";
import BranchFormScreen, {
  validateBranchForm,
} from "@/features/business-directory/screens/branch-form-screen";
import type {
  Business,
  BusinessBranch,
  BusinessDetail,
  BusinessReview,
} from "@/features/business-directory/types/directory-types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// The first render of each screen pays a one-time module-load cost on a cold
// run; give tests headroom over Jest's 5 s default.
jest.setTimeout(20_000);

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  patch: jest.fn(),
  put: jest.fn(),
  delete: jest.fn(),
};
const mockLocation = {
  requestForegroundPermissionsAsync: jest.fn(),
  getForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
};
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: async () => ({ canceled: true }),
}));
jest.mock("@/features/business-directory/components/banner-crop-modal", () => ({
  BannerCropModal: () => null,
}));
jest.mock("expo-location", () => ({
  requestForegroundPermissionsAsync: () => mockLocation.requestForegroundPermissionsAsync(),
  getForegroundPermissionsAsync: () => mockLocation.getForegroundPermissionsAsync(),
  getCurrentPositionAsync: (options?: unknown) => mockLocation.getCurrentPositionAsync(options),
  Accuracy: { Balanced: 3 },
}));
jest.mock("expo-router", () => {
  const actualReact = jest.requireActual<typeof import("react")>("react");
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams,
    usePreventRemove: jest.fn(),
    useFocusEffect: (effect: () => void) =>
      actualReact.useEffect(effect, [effect]),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: {
      me: { id: "user-1" },
      profile: { currentCountryId: "country-1" },
      activeCommunityId: "community-1",
      memberships: [
        {
          communityId: "community-1",
          userId: "user-1",
          role: "MEMBER",
          status: "ACTIVE",
          joinedAt: "2026-01-01T00:00:00Z",
        },
      ],
    },
  }),
}));

const category = {
  id: "category-1",
  countryId: null,
  name: "Restaurants",
  slug: "restaurants",
  iconKey: null,
  active: true,
};

function business(overrides: Partial<Business> = {}): Business {
  return {
    id: "business-1",
    countryId: "country-1",
    category,
    name: "Habesha Cafe",
    slug: "habesha-cafe",
    description: "Coffee and traditional food.",
    phone: "+49 30 1234567",
    email: "hello@example.com",
    websiteUrl: "https://example.com",
    verificationStatus: "UNVERIFIED",
    status: "PUBLISHED",
    visibilityScope: "COUNTRY",
    communityId: null,
    averageRating: 4.5,
    reviewCount: 2,
    sponsored: false,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    saved: false,
    canManage: false,
    businessAccountId: null,
    businessAccountName: null,
    listingCount: 0,
    locationCount: 0,
    logoMediaId: null,
    coverMediaId: null,
    distanceMeters: null,
    primaryCity: "Berlin",
    openNow: null,
    openStatusTime: null,
    openStatusDay: null,
    openStatusWeekday: null,
    ...overrides,
  };
}

const branch: BusinessBranch = {
  id: "branch-1",
  businessId: "business-1",
  addressId: "address-1",
  locationName: "Main branch",
  phone: null,
  primary: true,
  active: true,
  timezone: "Europe/Berlin",
  address: {
    addressLine1: "1 Main Street",
    addressLine2: null,
    city: "Berlin",
    region: null,
    postalCode: "10115",
    formattedAddress: "1 Main Street, Berlin",
    latitude: 52.5,
    longitude: 13.4,
  },
  hours: [
    { dayOfWeek: 1, openTime: "09:00:00", closeTime: "17:00:00", closed: false },
    { dayOfWeek: 7, openTime: null, closeTime: null, closed: true },
  ],
};

function detail(overrides: Partial<Business> = {}): BusinessDetail {
  return {
    business: business(overrides),
    locations: [branch],
    media: [],
  };
}

function apiError(httpStatus: number, backendCode: string) {
  return new ApiError({ code: "UNKNOWN", httpStatus, backendCode, message: backendCode });
}

async function renderScreen(component: React.ReactElement) {
  return await render(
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

function discoverCalls(): string[] {
  return mockClient.get.mock.calls
    .map(([path]) => path as string)
    .filter((path) => path.startsWith("/api/v1/businesses?"));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true });
  // Not yet asked: opening the directory must not show the system prompt.
  mockLocation.getForegroundPermissionsAsync.mockResolvedValue({ status: "undetermined", granted: false });
  mockLocation.getCurrentPositionAsync.mockResolvedValue({
    coords: { latitude: 52.520008, longitude: 13.404954 },
  });
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/businesses/categories")) {
      return Promise.resolve({ items: [category] });
    }
    if (path === "/api/v1/me/communities/available") {
      return Promise.resolve({
        items: [
          {
            id: "community-1",
            name: "Berlin Community",
            slug: "berlin",
            originCountryId: "origin-1",
            destinationCountryId: "country-1",
            description: null,
            active: true,
          },
        ],
      });
    }
    if (path === "/api/v1/business-accounts") {
      return Promise.resolve({
        items: [
          {
            id: "account-1",
            accountName: "Habesha Group",
            status: "ACTIVE",
            role: "OWNER",
            profileCount: 1,
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      });
    }
    if (path.startsWith("/api/v1/businesses/business-1/reviews")) {
      return Promise.resolve({ items: [], nextCursor: null });
    }
    if (path === "/api/v1/businesses/business-1") {
      return Promise.resolve(detail());
    }
    if (path.startsWith("/api/v1/me/businesses/saved")) {
      return Promise.resolve({ items: [], nextCursor: null });
    }
    if (path.startsWith("/api/v1/me/businesses")) {
      return Promise.resolve({ items: [business({ canManage: true })], nextCursor: null });
    }
    if (path.startsWith("/api/v1/businesses?")) {
      return Promise.resolve({ items: [business()], nextCursor: null, totalCount: 1 });
    }
    return Promise.resolve({ items: [] });
  });
  mockClient.post.mockImplementation((path: string) => {
    if (path.endsWith("/contact")) return Promise.resolve({ conversationId: "conversation-1" });
    if (path.endsWith("/verification/request")) return Promise.resolve({ status: "PENDING" });
    if (path.endsWith("/publish")) return Promise.resolve(business({ status: "DRAFT", canManage: true }));
    if (path.includes("/download-url")) return Promise.resolve({ downloadUrl: "https://signed.example/image" });
    if (path === "/api/v1/businesses") return Promise.resolve(business({ status: "DRAFT", canManage: true }));
    if (path.endsWith("/locations")) return Promise.resolve({ ...branch, id: "branch-new" });
    return Promise.resolve({});
  });
  mockClient.patch.mockResolvedValue(business({ canManage: true }));
  mockClient.put.mockResolvedValue({ items: [] });
  mockClient.delete.mockResolvedValue(undefined);
});

describe("Business Directory discovery", () => {
  it("discovers real API results, shows the city, and opens a business detail", async () => {
    await renderScreen(<BusinessesScreen />);

    expect(await screen.findByText("Habesha Cafe")).toBeTruthy();
    expect(screen.getByText("Restaurants · Berlin")).toBeTruthy();
    expect(screen.getByText("1 business")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/businesses?countryId=country-1"),
      { authenticated: true },
    );

    await fireEvent.press(screen.getByLabelText("Open Habesha Cafe"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/businesses/business-1");
  });

  it("shows a sponsored business as a featured card that can be saved", async () => {
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path.startsWith("/api/v1/businesses?")
        ? Promise.resolve({
            items: [business({ sponsored: true }), business({ id: "b2", name: "Second Shop" })],
            nextCursor: null,
            totalCount: 2,
          })
        : fallback?.(path),
    );
    await renderScreen(<BusinessesScreen />);

    expect(await screen.findByText("Sponsored")).toBeTruthy();
    expect(screen.getByText("Second Shop")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Save Habesha Cafe"));
    expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/businesses/business-1/save",
      {},
      { authenticated: true },
    );
    expect(await screen.findByLabelText("Unsave Habesha Cafe")).toBeTruthy();
  });

  it("applies a filter changed mid-load and ignores the older, slower response", async () => {
    const pending: { path: string; resolve: (value: unknown) => void }[] = [];
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) => {
      if (path.startsWith("/api/v1/businesses?")) {
        return new Promise((resolve) => pending.push({ path, resolve }));
      }
      return fallback?.(path);
    });
    await renderScreen(<BusinessesScreen />);
    await waitFor(() => expect(pending).toHaveLength(1));

    await fireEvent.press(await screen.findByLabelText("Restaurants"));
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[1].path).toContain("categoryId=category-1");

    await act(async () => {
      pending[1].resolve({ items: [business({ id: "b2", name: "Verified Shop" })], nextCursor: null });
    });
    await act(async () => {
      pending[0].resolve({ items: [business({ id: "b1", name: "Stale Result" })], nextCursor: null });
    });

    expect(screen.getByText("Verified Shop")).toBeTruthy();
    expect(screen.queryByText("Stale Result")).toBeNull();
  });

  it("does not ask for location just for opening the directory", async () => {
    await renderScreen(<BusinessesScreen />);
    await screen.findByText("Habesha Cafe");
    expect(mockLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it("asks for the device location when sorting by nearest without coordinates", async () => {
    await renderScreen(<BusinessesScreen />);
    await screen.findByText("Habesha Cafe");

    await fireEvent.press(screen.getByLabelText(/Sort: Most relevant/));
    await fireEvent.press(await screen.findByLabelText("Sort by Nearest"));

    await waitFor(() =>
      expect(discoverCalls().some((path) => path.includes("latitude=52.52&longitude=13.405") && path.includes("sort=distance"))).toBe(true),
    );
    expect(mockLocation.requestForegroundPermissionsAsync).toHaveBeenCalled();
    expect(screen.queryByText(/Enter valid latitude/)).toBeNull();
  });

  it("falls back to typed coordinates (southern / comma decimals) when location is denied", async () => {
    mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false });
    await renderScreen(<BusinessesScreen />);
    await screen.findByText("Habesha Cafe");

    await fireEvent.press(screen.getByLabelText(/Sort: Most relevant/));
    await fireEvent.press(await screen.findByLabelText("Sort by Nearest"));
    expect(await screen.findByText(/Location access is off/)).toBeTruthy();
    // A refused permission points at Settings first; coordinates stay opt-in.
    expect(screen.getByLabelText("Open Settings")).toBeTruthy();
    expect(screen.queryByLabelText("Latitude")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Enter coordinates instead"));

    await fireEvent.changeText(screen.getByLabelText("Latitude"), "-33,8688");
    await fireEvent.changeText(screen.getByLabelText("Longitude"), "151.2093");
    await fireEvent.press(screen.getByLabelText("Done"));

    await waitFor(() =>
      expect(
        discoverCalls().some(
          (path) =>
            path.includes("latitude=-33.8688&longitude=151.2093") &&
            path.includes("sort=distance"),
        ),
      ).toBe(true),
    );
  });

  it("blocks out-of-range typed coordinates with an inline error", async () => {
    mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false });
    await renderScreen(<BusinessesScreen />);
    await screen.findByText("Habesha Cafe");
    await fireEvent.press(screen.getByLabelText(/Sort: Most relevant/));
    await fireEvent.press(await screen.findByLabelText("Sort by Nearest"));
    await screen.findByText(/Location access is off/);
    await fireEvent.press(screen.getByLabelText("Enter coordinates instead"));

    await fireEvent.changeText(screen.getByLabelText("Latitude"), "95");
    await fireEvent.changeText(screen.getByLabelText("Longitude"), "13.4");
    const callsBefore = discoverCalls().length;
    await fireEvent.press(screen.getByLabelText("Done"));

    expect(screen.getByText("Latitude must be a number from -90 to 90.")).toBeTruthy();
    expect(discoverCalls()).toHaveLength(callsBefore);
  });

  it("has no navigation hamburger in the header and keeps back, saved and owner entries", async () => {
    await renderScreen(<BusinessesScreen />);
    await screen.findByText("Habesha Cafe");

    expect(screen.queryByLabelText("Open navigation menu")).toBeNull();
    expect(screen.getByLabelText("Go back")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Saved businesses"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/businesses/saved");

    await fireEvent.press(screen.getByLabelText("Your business"));
    await fireEvent.press(await screen.findByLabelText("My business profiles"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/businesses/manage");

    await fireEvent.press(screen.getByLabelText("Your business"));
    await fireEvent.press(await screen.findByLabelText("Create a business profile"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/businesses/create");
  });

  it("applies filters from the sheet, including the checkboxes under Only show", async () => {
    await renderScreen(<BusinessesScreen />);
    await screen.findByText("Habesha Cafe");

    await fireEvent.press(screen.getByLabelText("Filters"));
    await fireEvent.press(await screen.findByLabelText("Verified businesses"));
    expect(screen.queryByText("All businesses")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Open now"));
    await fireEvent.press(screen.getByLabelText(/^Show .*business/));

    await waitFor(() =>
      expect(
        discoverCalls().some(
          (path) => path.includes("verifiedOnly=true") && path.includes("openNow=true"),
        ),
      ).toBe(true),
    );
    expect(screen.getByLabelText("Filters (2 active)")).toBeTruthy();
  });

  it("shows a friendly error with retry when discovery fails", async () => {
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path.startsWith("/api/v1/businesses?") ? Promise.reject(apiError(500, "INTERNAL")) : fallback?.(path),
    );
    await renderScreen(<BusinessesScreen />);

    expect(await screen.findByText("Businesses didn't load")).toBeTruthy();
    expect(screen.queryByText("INTERNAL")).toBeNull();
  });
});

describe("Business Directory collections", () => {
  it("shows the saved empty state", async () => {
    await renderScreen(<BusinessCollectionScreen mode="saved" />);

    expect(await screen.findByText("No saved businesses")).toBeTruthy();
  });

  it("lets people unsave from the saved list and restores the bookmark if that fails", async () => {
    mockClient.get.mockImplementation((path: string) =>
      path.startsWith("/api/v1/me/businesses/saved")
        ? Promise.resolve({ items: [business({ saved: true })], nextCursor: null })
        : Promise.resolve({ items: [], nextCursor: null }),
    );
    mockClient.delete.mockRejectedValueOnce(apiError(500, "INTERNAL"));
    await renderScreen(<BusinessCollectionScreen mode="saved" />);

    await fireEvent.press(await screen.findByLabelText("Unsave Habesha Cafe"));
    expect(mockClient.delete).toHaveBeenCalled();
    // The failed request flips the bookmark back.
    expect(await screen.findByLabelText("Unsave Habesha Cafe")).toBeTruthy();
  });

  it("shows account-scoped managed results and opens management", async () => {
    mockParams = { accountId: "account-1" };
    await renderScreen(<BusinessCollectionScreen mode="managed" />);

    expect(await screen.findByText("Habesha Cafe")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/me/businesses?businessAccountId=account-1&size=20",
      { authenticated: true },
    );
    await fireEvent.press(screen.getByLabelText("Open Habesha Cafe"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/businesses/business-1/manage");
  });
});

describe("Business Directory detail", () => {
  it("shows identity, tabs, hours and photos, and delegates contact to messages", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) => {
      if (path === "/api/v1/businesses/business-1") {
        return Promise.resolve({
          ...detail(),
          media: [{ mediaId: "media-1", role: "GALLERY", sortOrder: 0 }],
        });
      }
      if (path === "/api/v1/businesses/business-1/rating") {
        return Promise.resolve({ averageRating: 4.5, reviewCount: 2, distribution: { "4": 1, "5": 1 } });
      }
      return fallback?.(path);
    });
    await renderScreen(<BusinessDetailScreen />);

    // Identity on the default Overview tab.
    expect(await screen.findByText("Habesha Cafe")).toBeTruthy();
    expect(screen.getByText("Restaurants")).toBeTruthy();

    // Expanding the Overview "Opening hours" row shows the weekly schedule.
    await fireEvent.press(screen.getByLabelText(/^Opening hours/));
    expect(screen.getByText("9:00 AM – 5:00 PM")).toBeTruthy();

    // Every contact row now lives on Overview — there is no separate About tab.
    expect(screen.getByLabelText("Email hello@example.com")).toBeTruthy();
    expect(screen.queryByLabelText("About tab")).toBeNull();
    expect(screen.queryByLabelText(/^Follow /)).toBeNull();

    // Branch selection lives behind the Locations tab.
    await fireEvent.press(screen.getByLabelText("Locations tab"));
    expect(screen.getByText("Main branch")).toBeTruthy();

    // Photos are behind the Photos tab.
    await fireEvent.press(screen.getByLabelText("Photos tab"));
    expect(await screen.findByLabelText("Habesha Cafe photo 1 of 1")).toBeTruthy();

    // Reviews load behind the Reviews tab (dynamic count in the label).
    await fireEvent.press(screen.getByLabelText("Reviews (2) tab"));
    expect(await screen.findByText("No reviews yet")).toBeTruthy();

    // The Message action starts the business conversation.
    await fireEvent.press(screen.getByLabelText("Message"));
    await waitFor(() =>
      expect(mockRouter.push).toHaveBeenCalledWith("/(app)/messages/conversation-1"),
    );
  });

  it("saves from the cover, opens the website tile and offers a review from the bottom bar", async () => {
    mockParams = { businessId: "business-1" };
    const openURL = jest.spyOn(Linking, "openURL").mockImplementation(async () => {});
    await renderScreen(<BusinessDetailScreen />);
    await screen.findByText("Habesha Cafe");

    await fireEvent.press(screen.getByLabelText("Save Habesha Cafe"));
    expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/businesses/business-1/save",
      {},
      { authenticated: true },
    );
    expect(await screen.findByLabelText("Unsave Habesha Cafe")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Website, example.com"));
    expect(openURL).toHaveBeenCalledWith("https://example.com");

    await fireEvent.press(screen.getByLabelText("Write a review"));
    expect(screen.getByLabelText(/^Reviews( \(\d+\))? tab$/).props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
  });

  it("explains backend refusals in plain language instead of raw codes", async () => {
    mockParams = { businessId: "business-1" };
    mockClient.post.mockImplementation((path: string) =>
      path.endsWith("/contact")
        ? Promise.reject(apiError(409, "CANNOT_CONTACT_OWN_BUSINESS"))
        : Promise.resolve({ downloadUrl: "https://signed.example/image" }),
    );
    await renderScreen(<BusinessDetailScreen />);
    await screen.findByText("Habesha Cafe");

    await fireEvent.press(screen.getByLabelText("Message"));

    expect(await screen.findByText("This is your own business, so there's no one to message.")).toBeTruthy();
    expect(screen.queryByText(/CANNOT_CONTACT_OWN_BUSINESS/)).toBeNull();
  });

  it("shows an error state with retry when the profile can't be loaded", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/businesses/business-1"
        ? Promise.reject(apiError(404, "BUSINESS_NOT_FOUND"))
        : fallback?.(path),
    );
    await renderScreen(<BusinessDetailScreen />);

    expect(await screen.findByText("This business is no longer available.")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
  });

});

describe("Business Directory forms", () => {
  it("creates an account-owned draft with validated public fields", async () => {
    mockParams = { accountId: "account-1" };
    await renderScreen(<BusinessFormScreen />);

    await fireEvent.changeText(await screen.findByLabelText("Business name"), " Habesha Cafe ");
    await fireEvent.changeText(screen.getByLabelText("Description"), " Coffee and traditional food. ");
    await fireEvent.press(screen.getByLabelText("Category (required)"));
    await fireEvent.press(await screen.findByLabelText("Restaurants"));
    await fireEvent.press(screen.getByLabelText("Create draft profile"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/businesses",
        expect.objectContaining({
          countryId: "country-1",
          businessAccountId: "account-1",
          categoryId: "category-1",
          name: "Habesha Cafe",
          description: "Coffee and traditional food.",
          visibilityScope: "COUNTRY",
        }),
        { authenticated: true },
      ),
    );
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/businesses/business-1/manage");
  });

  it("guards leaving the create form only once something was typed", async () => {
    const { usePreventRemove } = jest.requireMock("expo-router") as {
      usePreventRemove: jest.Mock;
    };
    await renderScreen(<BusinessFormScreen />);
    const latest = () => usePreventRemove.mock.calls.at(-1)?.[0];
    expect(latest()).toBe(false);

    await fireEvent.changeText(screen.getByLabelText("Business name"), "Selam Hair");
    expect(latest()).toBe(true);
  });

  it("validates fields inline and never submits an invalid profile", async () => {
    await renderScreen(<BusinessFormScreen />);

    await fireEvent.changeText(await screen.findByLabelText("Website"), "example.com");
    await fireEvent.changeText(screen.getByLabelText("Phone"), "12");
    await fireEvent.press(screen.getByLabelText("One community"));
    await fireEvent.press(screen.getByLabelText("Create draft profile"));

    expect(screen.getByText("Enter the business name people will see.")).toBeTruthy();
    expect(screen.getByText("Describe what this business offers.")).toBeTruthy();
    expect(screen.getByText("Choose a category. It's needed to publish.")).toBeTruthy();
    expect(screen.getByText("Enter the full address, starting with https://")).toBeTruthy();
    expect(screen.getByText(/Use digits, spaces/)).toBeTruthy();
    expect(screen.getByText("Choose the community that can see this profile.")).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalledWith("/api/v1/businesses", expect.anything(), expect.anything());
  });

  it("maps a server field error next to the field", async () => {
    mockClient.post.mockImplementation((path: string) =>
      path === "/api/v1/businesses" ? Promise.reject(apiError(400, "PHONE_INVALID")) : Promise.resolve({}),
    );
    await renderScreen(<BusinessFormScreen />);

    await fireEvent.changeText(await screen.findByLabelText("Business name"), "Habesha Cafe");
    await fireEvent.changeText(screen.getByLabelText("Description"), "Coffee.");
    await fireEvent.press(screen.getByLabelText("Category (required)"));
    await fireEvent.press(await screen.findByLabelText("Restaurants"));
    await fireEvent.press(screen.getByLabelText("Create draft profile"));

    expect(await screen.findByText("Enter a valid phone number, for example +49 30 1234567.")).toBeTruthy();
    expect(screen.queryByText("PHONE_INVALID")).toBeNull();
  });
});

describe("Business Directory selected communities", () => {
  function mockSelectedProfile(selectedCommunityIds: string[] | null) {
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/businesses/business-1"
        ? Promise.resolve(
            detail({ canManage: true, visibilityScope: "SELECTED_COMMUNITIES", selectedCommunityIds }),
          )
        : fallback?.(path),
    );
  }

  it("prefills the current selection on edit and sends it on save", async () => {
    mockParams = { businessId: "business-1" };
    mockSelectedProfile(["community-1"]);
    await renderScreen(<BusinessFormScreen />);

    const chip = await screen.findByLabelText("Berlin Community");
    expect(chip.props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));
    expect(screen.queryByText(/kept unless you choose/)).toBeNull();

    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1",
        expect.objectContaining({
          visibilityScope: "SELECTED_COMMUNITIES",
          selectedCommunityIds: ["community-1"],
        }),
        { authenticated: true },
      ),
    );
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it("requires at least one community when the prefilled selection is cleared", async () => {
    mockParams = { businessId: "business-1" };
    mockSelectedProfile(["community-1"]);
    await renderScreen(<BusinessFormScreen />);

    await fireEvent.press(await screen.findByLabelText("Berlin Community"));
    await fireEvent.press(screen.getByLabelText("Save changes"));

    expect(screen.getByText("Choose at least one community.")).toBeTruthy();
    expect(mockClient.patch).not.toHaveBeenCalled();
  });

  it("offers to drop selected communities the manager can no longer see", async () => {
    mockParams = { businessId: "business-1" };
    mockSelectedProfile(["community-1", "community-gone"]);
    await renderScreen(<BusinessFormScreen />);

    expect(await screen.findByText(/1 selected community isn't in your active memberships/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Remove it"));
    await fireEvent.press(screen.getByLabelText("Save changes"));

    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1",
        expect.objectContaining({ selectedCommunityIds: ["community-1"] }),
        { authenticated: true },
      ),
    );
  });
});

describe("Business Directory own review", () => {
  function review(overrides: Partial<BusinessReview> = {}): BusinessReview {
    return {
      id: "review-other",
      businessId: "business-1",
      rating: 4,
      body: "Great coffee",
      ownerResponse: null,
      ownerRespondedAt: null,
      createdAt: "2026-02-01T00:00:00Z",
      updatedAt: "2026-02-01T00:00:00Z",
      reviewer: {
        id: "user-2",
        username: "amina",
        displayName: "Amina",
        accountStatus: "ACTIVE",
        profileCompleted: true,
        originCountryId: null,
        currentCountryId: null,
      },
      mine: false,
      ...overrides,
    };
  }
  const own = review({ id: "review-mine", body: "My visit", mine: true, reviewer: null });
  let myReview: () => Promise<unknown>;
  let page: BusinessReview[];

  beforeEach(() => {
    myReview = () => Promise.resolve({ review: own });
    page = [review()];
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) => {
      if (path === "/api/v1/businesses/business-1/reviews/me") return myReview();
      if (path.startsWith("/api/v1/businesses/business-1/reviews")) {
        return Promise.resolve({ items: page, nextCursor: "next" });
      }
      return fallback?.(path);
    });
  });

  afterEach(() => jest.restoreAllMocks());

  const myReviewCalls = () =>
    mockClient.get.mock.calls.filter(([path]) => path === "/api/v1/businesses/business-1/reviews/me").length;

  it("pins the viewer's review even when it isn't on the first page", async () => {
    await renderScreen(<BusinessReviews businessId="business-1" canManage={false} />);

    expect(await screen.findByText("Your review")).toBeTruthy();
    expect(screen.getByText("My visit")).toBeTruthy();
    expect(screen.queryByLabelText("Write a review")).toBeNull();
    expect(screen.getByLabelText("Edit your review")).toBeTruthy();
  });

  it("shows the viewer's review once when it is also on the loaded page", async () => {
    page = [own, review()];
    await renderScreen(<BusinessReviews businessId="business-1" canManage={false} />);

    await screen.findByText("Your review");
    expect(screen.getAllByText("My visit")).toHaveLength(1);
    expect(screen.getAllByText("Your review")).toHaveLength(1);
  });

  it("offers to write a review when the viewer has none", async () => {
    myReview = () => Promise.resolve({ review: null });
    await renderScreen(<BusinessReviews businessId="business-1" canManage={false} />);

    expect(await screen.findByLabelText("Write a review")).toBeTruthy();
    expect(screen.queryByText("Your review")).toBeNull();
  });

  it("falls back to the loaded page silently when the lookup fails", async () => {
    myReview = () => Promise.reject(apiError(500, "INTERNAL"));
    page = [own];
    await renderScreen(<BusinessReviews businessId="business-1" canManage={false} />);

    expect(await screen.findByText("Your review")).toBeTruthy();
    expect(screen.queryByText("Reviews didn't load.")).toBeNull();
    expect(screen.queryByText(/INTERNAL|went wrong/)).toBeNull();
  });

  it("refreshes the lookup after deleting the review", async () => {
    jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
      buttons?.find((button) => button.style === "destructive")?.onPress?.();
    });
    await renderScreen(<BusinessReviews businessId="business-1" canManage={false} />);
    await screen.findByText("Your review");
    expect(myReviewCalls()).toBe(1);

    myReview = () => Promise.resolve({ review: null });
    await fireEvent.press(screen.getByLabelText("Delete your review"));

    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1/reviews/review-mine",
        { authenticated: true },
      ),
    );
    expect(await screen.findByLabelText("Write a review")).toBeTruthy();
    expect(myReviewCalls()).toBe(2);
  });

  it("refreshes the lookup after publishing a review", async () => {
    myReview = () => Promise.resolve({ review: null });
    mockClient.post.mockResolvedValue(own);
    await renderScreen(<BusinessReviews businessId="business-1" canManage={false} />);

    await fireEvent.press(await screen.findByLabelText("Write a review"));
    myReview = () => Promise.resolve({ review: own });
    await fireEvent.press(screen.getByLabelText("Publish review"));

    expect(await screen.findByText("Your review")).toBeTruthy();
    expect(myReviewCalls()).toBe(2);
  });

  it("refreshes the lookup after editing a review", async () => {
    mockClient.patch.mockResolvedValue({ ...own, body: "Even better" });
    await renderScreen(<BusinessReviews businessId="business-1" canManage={false} />);

    await fireEvent.press(await screen.findByLabelText("Edit your review"));
    myReview = () => Promise.resolve({ review: { ...own, body: "Even better" } });
    await fireEvent.changeText(screen.getByLabelText("Your review (optional)"), "Even better");
    await fireEvent.press(screen.getByLabelText("Save review"));

    expect(await screen.findByText("Even better")).toBeTruthy();
    expect(myReviewCalls()).toBe(2);
  });

  it("never asks managers for their own review", async () => {
    await renderScreen(<BusinessReviews businessId="business-1" canManage />);

    expect(await screen.findByText("Great coffee")).toBeTruthy();
    expect(myReviewCalls()).toBe(0);
  });
});

describe("Business Directory management", () => {
  it("supports publishing, media-role changes, and verification requests", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) => {
      if (path === "/api/v1/businesses/business-1") {
        return Promise.resolve({
          ...detail({ status: "DRAFT", canManage: true }),
          media: [{ mediaId: "media-1", role: "GALLERY", sortOrder: 0 }],
        });
      }
      return fallback?.(path);
    });
    await renderScreen(<ManageBusinessScreen />);

    await fireEvent.press(await screen.findByLabelText("Settings tab"));
    expect(await screen.findByText("Publishing")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Publish profile"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1/publish",
        undefined,
        { authenticated: true },
      ),
    );
    await screen.findByText("Published! Your profile is now in the directory.");

    await fireEvent.press(screen.getByLabelText("Media tab"));
    await fireEvent.press(await screen.findByLabelText("Use as banner"));
    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1/media/media-1",
        { role: "COVER", sortOrder: undefined },
        { authenticated: true },
      ),
    );
    await screen.findByText("Set as your banner.");

    await fireEvent.press(screen.getByLabelText("Settings tab"));
    await fireEvent.press(screen.getByLabelText("Request verification"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1/verification/request",
        undefined,
        { authenticated: true },
      ),
    );
  });

  it("blocks publishing until a category is chosen", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/businesses/business-1"
        ? Promise.resolve(detail({ status: "DRAFT", canManage: true, category: null }))
        : fallback?.(path),
    );
    await renderScreen(<ManageBusinessScreen />);

    await fireEvent.press(await screen.findByLabelText("Settings tab"));
    expect(await screen.findByText("Choose a category before publishing.")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Publish profile"));
    expect(mockClient.post).not.toHaveBeenCalledWith(
      "/api/v1/businesses/business-1/publish",
      undefined,
      expect.anything(),
    );
  });

  it("renders the dashboard header, real metrics and routes every section", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) => {
      if (path.startsWith("/api/v1/businesses/business-1/metrics")) {
        return Promise.resolve({
          days: 30,
          views: null,
          inquiries: 12,
          newReviews: 3,
          saves: 7,
          previousInquiries: 10,
          previousNewReviews: 2,
          previousSaves: 9,
        });
      }
      if (path === "/api/v1/businesses/business-1") {
        return Promise.resolve(
          detail({
            canManage: true,
            businessAccountId: "account-1",
            verificationStatus: "VERIFIED",
          }),
        );
      }
      return fallback?.(path);
    });
    await renderScreen(<ManageBusinessScreen />);

    // Header: real business name subtitle + View Listing → public profile.
    expect(await screen.findByText("Manage Business")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("View Listing"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/businesses/business-1");

    // Metrics: real aggregates + trends; views stay "—" (untracked).
    expect(await screen.findByText("Inquiries")).toBeTruthy();
    expect(await screen.findByText("12")).toBeTruthy();
    expect(screen.getByText("New reviews")).toBeTruthy();
    expect(screen.getByText("Saves")).toBeTruthy();
    expect(screen.getByText("+20%")).toBeTruthy(); // 12 vs 10 previous
    expect(screen.getByText("-22%")).toBeTruthy(); // 7 vs 9 previous
    expect(screen.getByText("—")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/businesses/business-1/metrics?days=30",
      { authenticated: true },
    );

    // New-review badge uses the metrics aggregate, not the total.
    expect(screen.getByText("(3 new)")).toBeTruthy();


  });

  it("defaults to Overview and switches between management tabs", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/businesses/business-1"
        ? Promise.resolve(detail({ canManage: true }))
        : fallback?.(path),
    );
    await renderScreen(<ManageBusinessScreen />);

    expect(await screen.findByText("Business Performance")).toBeTruthy();
    expect(screen.getByText("Quick Actions")).toBeTruthy();
    expect(screen.getByText("Manage Your Business")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Media tab"));
    expect(await screen.findByText("Business logo")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Listings tab"));
    expect(await screen.findByText("View listing")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Reviews tab"));
    expect(screen.queryByText("Business Performance")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Settings tab"));
    expect(await screen.findByText("Publishing")).toBeTruthy();
  });

  it("denies the dashboard without manage permission", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/businesses/business-1"
        ? Promise.resolve(detail({ canManage: false }))
        : fallback?.(path),
    );
    await renderScreen(<ManageBusinessScreen />);
    expect(await screen.findByText("You can't manage this business")).toBeTruthy();
  });
});

describe("Business Directory branch form", () => {
  it("submits a new location and all seven weekday rows", async () => {
    mockParams = { businessId: "business-1" };
    await renderScreen(<BranchFormScreen />);

    await fireEvent.changeText(screen.getByLabelText("City"), "Berlin");
    await fireEvent.changeText(screen.getByLabelText("Latitude"), "-33.8688");
    await fireEvent.changeText(screen.getByLabelText("Longitude"), "-70.6693");
    await fireEvent.press(screen.getByLabelText("Save Location and Hours"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1/locations",
        expect.objectContaining({
          active: true,
          address: expect.objectContaining({ city: "Berlin", latitude: -33.8688, longitude: -70.6693 }),
        }),
        { authenticated: true },
      ),
    );
    const [, body] = mockClient.post.mock.calls.find(
      ([path]) => path === "/api/v1/businesses/business-1/locations",
    ) as [string, { hours: unknown[] }];
    // Hours are saved in the same request/transaction as the branch.
    expect(body.hours).toHaveLength(7);
    expect(body.hours).toEqual(
      expect.arrayContaining([
        { dayOfWeek: 1, openTime: "09:00", closeTime: "17:00", closed: false },
        { dayOfWeek: 7, openTime: null, closeTime: null, closed: true },
      ]),
    );
    expect(mockClient.put).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it("sends hours: [] when the location publishes no opening hours", async () => {
    mockParams = { businessId: "business-1" };
    await renderScreen(<BranchFormScreen />);

    await fireEvent.changeText(screen.getByLabelText("City"), "Berlin");
    await fireEvent(screen.getByLabelText("Show opening hours"), "valueChange", false);
    await fireEvent.press(screen.getByLabelText("Save Location and Hours"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1/locations",
        expect.objectContaining({ hours: [] }),
        { authenticated: true },
      ),
    );
    expect(mockClient.put).not.toHaveBeenCalled();
  });

  it("keeps the form open when an invalid-hours save is rolled back, and retries with one request", async () => {
    mockParams = { businessId: "business-1" };
    const fallback = mockClient.post.getMockImplementation();
    mockClient.post
      .mockImplementationOnce(() => Promise.reject(apiError(400, "OPEN_CLOSE_TIME_REQUIRED")))
      .mockImplementation((path: string) => fallback?.(path));
    await renderScreen(<BranchFormScreen />);

    await fireEvent.changeText(screen.getByLabelText("City"), "Berlin");
    await fireEvent.press(screen.getByLabelText("Save Location and Hours"));
    expect(await screen.findByText("Add opening and closing times for every open day.")).toBeTruthy();
    expect(screen.queryByText(/OPEN_CLOSE_TIME_REQUIRED/)).toBeNull();
    expect(mockRouter.back).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Save Location and Hours"));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    const creates = mockClient.post.mock.calls.filter(([path]) => path === "/api/v1/businesses/business-1/locations");
    expect(creates).toHaveLength(2);
    expect(mockClient.put).not.toHaveBeenCalled();
  });

  it("requires an address before saving", async () => {
    mockParams = { businessId: "business-1" };
    await renderScreen(<BranchFormScreen />);

    await fireEvent.press(screen.getByLabelText("Save Location and Hours"));

    expect(screen.getByText("Add a street address, a city or a full address.")).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalledWith(
      "/api/v1/businesses/business-1/locations",
      expect.anything(),
      expect.anything(),
    );
  });

  it("prefills an existing location and removes its map pin when both fields are cleared", async () => {
    mockParams = { businessId: "business-1", locationId: "branch-1" };
    const fallback = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path === "/api/v1/businesses/business-1"
        ? Promise.resolve(detail({ canManage: true }))
        : fallback?.(path),
    );
    await renderScreen(<BranchFormScreen />);

    const latitude = await screen.findByLabelText("Latitude");
    expect(latitude.props.value).toBe("52.5");
    await fireEvent.changeText(latitude, "");
    await fireEvent.changeText(screen.getByLabelText("Longitude"), "");
    await fireEvent.press(screen.getByLabelText("Save Location and Hours"));

    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/businesses/business-1/locations/branch-1",
        expect.objectContaining({
          address: expect.objectContaining({ clearCoordinates: true }),
          hours: expect.arrayContaining([
            { dayOfWeek: 1, openTime: "09:00", closeTime: "17:00", closed: false },
            { dayOfWeek: 7, openTime: null, closeTime: null, closed: true },
          ]),
        }),
        { authenticated: true },
      ),
    );
  });

  it("validates branch coordinates and opening times before submission", () => {
    const base = {
      addressLine1: "1 Main Street",
      city: "Berlin",
      formattedAddress: "",
      latitude: "52.5",
      longitude: "",
      clearCoordinates: false,
      timezone: "Europe/Berlin",
      hours: [{ dayOfWeek: 1, openTime: "25:00", closeTime: "17:00", closed: false }],
    };
    expect(validateBranchForm(base, true)).toContain("both latitude and longitude");
    expect(validateBranchForm({ ...base, longitude: "13.4" }, true)).toContain("opening time must be HH:MM");
    const valid = {
      ...base,
      longitude: "13.4",
      hours: [{ dayOfWeek: 1, openTime: "09:00", closeTime: "17:00", closed: false }],
    };
    expect(validateBranchForm(valid, true)).toBeNull();
    expect(validateBranchForm({ ...valid, latitude: "-33.86", longitude: "-70.66" }, true)).toBeNull();
    expect(validateBranchForm({ ...valid, addressLine1: "", city: "" }, false)).toContain("street address");
    expect(validateBranchForm({ ...valid, timezone: "Mars/Olympus" }, true)).toContain("time zone");
    expect(
      validateBranchForm(
        { ...valid, hours: [{ dayOfWeek: 2, openTime: "", closeTime: "", closed: true }] },
        true,
      ),
    ).toBeNull();
  });
});

describe("Business Directory listings", () => {});
