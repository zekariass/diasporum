/**
 * Create Post "Post to": the picker decides the post's home community and
 * targets, and a member without Premium is told before posting elsewhere.
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import CreatePostScreen from "@/features/feed/screens/create-post-screen";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
let mockSubscription: { status: string } | null = null;

const mockFeedApi = {
  communityDetail: jest.fn(async (id: string) => ({ id, name: id, destinationCountryId: "gb" })),
  feedCategories: jest.fn(async () => ({
    items: [{ id: "cat-1", countryId: "gb", name: "General", slug: "general", description: null, colorToken: null, iconKey: null, sortOrder: 1, active: true, categoryCode: "GENERAL" }],
  })),
  suggestTags: jest.fn(async () => []),
  createPost: jest.fn(async () => ({})),
  createPoll: jest.fn(async () => ({})),
};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "key-1" }));
jest.mock("expo-document-picker", () => ({}));
jest.mock("expo-image-picker", () => ({}));
jest.mock("expo-file-system", () => ({ File: class {} }));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("@/features/feed/components/voice-recorder", () => ({ VoiceRecorder: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  get router() {
    return mockRouter;
  },
}));
jest.mock("@/features/feed/services/feed-api", () => ({ createFeedApi: () => mockFeedApi }));
jest.mock("@/core/session/community-actions", () => ({ confirmCommunityAction: async () => true }));
jest.mock("@/features/billing/hooks/use-billing-api", () => {
  const api = {
    subscription: async () => mockSubscription,
    options: async () => ({
      options: [
        { planKey: "SILVER", amount: 3.99, currencyCode: "GBP", billingInterval: "MONTH", intervalCount: 1 },
        { planKey: "GOLD", amount: 7.99, currencyCode: "GBP", billingInterval: "MONTH", intervalCount: 1 },
      ],
    }),
  };
  return { useBillingApi: () => api };
});
jest.mock("@/core/session/session-provider", () => {
  const apiClient = { get: async () => ({ items: [] }) };
  const community = (communityId: string, communityName: string) => ({
    communityId, communityName, accessType: "DEFAULT", originCountryId: "et", destinationCountryId: "gb", modules: {},
  });
  const session = {
    me: { id: "me" },
    profile: { displayName: "Zack", avatarMediaId: null },
    activeCommunityId: "home",
    memberships: [
      { communityId: "home", role: "MEMBER", status: "ACTIVE" },
      { communityId: "second", role: "MEMBER", status: "ACTIVE" },
    ],
    access: {
      defaultCommunityId: "home",
      activeCommunityId: "home",
      communities: [community("second", "Habesha in London"), community("home", "Ethiopians in the UK")],
    },
  };
  return { useSession: () => ({ apiClient, session }) };
});

function mount() {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <CreatePostScreen />
    </SafeAreaProvider>,
  );
}

async function write() {
  await screen.findByLabelText("Category: General");
  await fireEvent.changeText(screen.getByLabelText("Post text"), "Hello");
}

/** Opens the community picker, ticks or unticks the named ones, and closes it. */
async function choose(...names: string[]) {
  await fireEvent.press(screen.getByLabelText(/^Post to: /));
  for (const name of names) await fireEvent.press(screen.getByLabelText(name));
  await fireEvent.press(screen.getByText("Done"));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSubscription = { status: "ACTIVE" };
});

describe("Create Post targeting", () => {
  it("posts to the browsed community alone by default", async () => {
    await mount();
    await write();
    await fireEvent.press(screen.getByLabelText("Publish post"));
    await waitFor(() =>
      expect(mockFeedApi.createPost).toHaveBeenCalledWith(
        expect.objectContaining({ communityId: "home", targetMode: "SINGLE_COMMUNITY", targetCommunityIds: undefined }),
      ),
    );
  });

  it("keeps the default community as home when more are ticked", async () => {
    await mount();
    await write();
    await choose("Habesha in London");
    expect(screen.getByText("2 communities")).toBeTruthy();
    expect(screen.getByText("Posting to 2 communities · included with your Premium plan")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Publish post"));
    await waitFor(() =>
      expect(mockFeedApi.createPost).toHaveBeenCalledWith(
        expect.objectContaining({ communityId: "home", targetMode: "SELECTED_COMMUNITIES", targetCommunityIds: ["second"] }),
      ),
    );
  });

  it("posts only in the other community when the default one is unticked", async () => {
    await mount();
    await write();
    await choose("Habesha in London", "Ethiopians in the UK");
    await waitFor(() => expect(mockFeedApi.communityDetail).toHaveBeenCalledWith("second"));
    await screen.findByLabelText("Category: General");
    await fireEvent.press(screen.getByLabelText("Publish post"));
    await waitFor(() =>
      expect(mockFeedApi.createPost).toHaveBeenCalledWith(
        expect.objectContaining({ communityId: "second", targetMode: "SINGLE_COMMUNITY" }),
      ),
    );
  });

  it("offers Premium with the monthly price and falls back to the default community", async () => {
    mockSubscription = null;
    await mount();
    await write();
    await choose("Habesha in London");
    expect(await screen.findByLabelText("Start Premium")).toBeTruthy();
    expect(await screen.findByText(/3\.99/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Post only to Ethiopians in the UK"));
    expect(screen.queryByText("2 communities")).toBeNull();
  });

  it("keeps the text field plain until the other choosers are asked for", async () => {
    await mount();
    await write();
    expect(screen.queryByLabelText("Tag input")).toBeNull();
    expect(screen.queryByLabelText("Habesha in London")).toBeNull();
  });

  it("sends the category, tags and button link chosen in their sheets", async () => {
    await mount();
    await write();
    await fireEvent.press(screen.getByLabelText("Hashtags"));
    await fireEvent.changeText(screen.getByLabelText("Tag input"), "Meetup");
    await fireEvent.press(screen.getByLabelText("Add tag"));
    await fireEvent.press(screen.getByText("Done"));
    await fireEvent.press(screen.getByLabelText("More options"));
    await fireEvent.press(screen.getByLabelText("Add button link"));
    await fireEvent.changeText(await screen.findByLabelText("Call-to-action button label"), "Learn more");
    await fireEvent.changeText(screen.getByLabelText("Call-to-action button link"), "https://example.com");
    await fireEvent.press(screen.getByLabelText("Save button"));
    await fireEvent.press(screen.getByLabelText("Publish post"));
    await waitFor(() =>
      expect(mockFeedApi.createPost).toHaveBeenCalledWith(
        expect.objectContaining({
          body: "Hello", categoryId: "cat-1", tags: ["Meetup"],
          ctaLabel: "Learn more", ctaUrl: "https://example.com",
        }),
      ),
    );
  });
});
