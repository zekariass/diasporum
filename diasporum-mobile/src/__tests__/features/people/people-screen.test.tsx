/**
 * PeopleScreen: batched relationship lookup (no per-row N+1), suggestions,
 * row → profile navigation, Follow back, Message → 1:1 thread, blocked rows
 * without actions, and FOLLOW_NOT_ALLOWED rollback.
 */

import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";

import PeopleScreen from "@/features/people/screens/people-screen";
import { ApiError } from "@/core/api/api-error";

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  delete: jest.fn(),
};

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: "me", email: "me@test.com" }, memberships: [], activeCommunityId: "k1" },
  }),
}));

const person = (id: string, name: string, origin: string | null = null, city: string | null = null) => ({
  id,
  username: name.toLowerCase(),
  displayName: name,
  accountStatus: "ACTIVE",
  profileCompleted: true,
  originCountryId: origin,
  currentCountryId: null,
  avatarMediaId: null,
  bio: null,
  city,
});

const rel = (over: Record<string, boolean> = {}) => ({
  following: false,
  followedBy: false,
  mutual: false,
  friends: false,
  blockedByMe: false,
  ...over,
});

const members = [
  person("a", "Abebe", "et", "Leeds"),
  person("b", "Bethel"),
  person("c", "Chala"),
  person("me", "Me"),
];

function routeGets({ suggestions = [] as unknown[] } = {}) {
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/communities/k1/members")) {
      return Promise.resolve({ items: members, total: 4, page: 0, size: 30 });
    }
    if (path.startsWith("/api/v1/taxonomy/countries")) {
      return Promise.resolve({ items: [{ id: "et", name: "Ethiopia", flagEmoji: null }] });
    }
    if (path.startsWith("/api/v1/me/communities/k1")) {
      return Promise.resolve({ id: "k1", name: "Ethiopians in Leeds" });
    }
    if (path.startsWith("/api/v1/social/suggestions")) {
      return Promise.resolve({ items: suggestions });
    }
    if (path.startsWith("/api/v1/social/relationships?ids=")) {
      return Promise.resolve({
        items: {
          a: rel({ followedBy: true }),
          b: rel({ following: true, followedBy: true, mutual: true }),
          c: rel({ blockedByMe: true }),
          s1: rel(),
        },
      });
    }
    return Promise.reject(new Error("unexpected " + path));
  });
}

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <PeopleScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => jest.clearAllMocks());

describe("PeopleScreen", () => {
  it("loads relationships for the whole page in one batched request", async () => {
    routeGets();
    await mount();
    expect(await screen.findByText("Abebe")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Follow back")).toBeTruthy());

    const paths = mockClient.get.mock.calls.map((c) => c[0] as string);
    expect(paths.filter((p) => p.startsWith("/api/v1/social/relationship/"))).toHaveLength(0);
    const batch = paths.filter((p) => p.startsWith("/api/v1/social/relationships?ids="));
    expect(batch).toHaveLength(1);
    expect(batch[0]).toBe("/api/v1/social/relationships?ids=a,b,c");
    expect(screen.queryByText("Me")).toBeNull(); // the viewer is never listed
    expect(screen.getByHintText("Friends")).toBeTruthy(); // b follows back → Friends
    expect(screen.getByText("Members of Ethiopians in Leeds")).toBeTruthy();
  });

  it("names the community and its size, and says where each person is from", async () => {
    routeGets();
    await mount();
    expect(await screen.findByText("Ethiopians in Leeds · 4 members")).toBeTruthy();
    expect(await screen.findByText("From Ethiopia · Leeds · Follows you")).toBeTruthy();
    // Without an origin the row falls back to the handle.
    expect(screen.getByText("@bethel")).toBeTruthy();
  });

  it("leaves the viewer out of the Members count as well as the list", async () => {
    routeGets();
    await mount();
    expect(await screen.findByText("Abebe")).toBeTruthy();
    // The server's total of 4 includes the viewer, who is never listed.
    expect(screen.getByRole("tab", { name: "Members · 3" })).toBeTruthy();
  });

  it("never offers actions on a person the viewer blocked", async () => {
    routeGets();
    await mount();
    expect(await screen.findByText("Blocked")).toBeTruthy();
    expect(screen.queryByLabelText("Message Chala")).toBeNull();
    expect(screen.getByLabelText("Message Abebe")).toBeTruthy();
  });

  it("opens the person's profile when the row is tapped", async () => {
    routeGets();
    await mount();
    await fireEvent.press(await screen.findByLabelText("Open Abebe's profile"));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith("/(app)/people/a");
  });

  it("follows back optimistically", async () => {
    routeGets();
    mockClient.post.mockResolvedValue({ following: true });
    await mount();
    await waitFor(() => expect(screen.getByText("Follow back")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Follow back Abebe"));
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/social/follows/a", {}, { authenticated: true });
    await waitFor(() => expect(screen.getAllByHintText("Friends")).toHaveLength(2));
  });

  it("rolls back and explains FOLLOW_NOT_ALLOWED", async () => {
    routeGets();
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "FORBIDDEN", httpStatus: 403, backendCode: "FOLLOW_NOT_ALLOWED" }),
    );
    await mount();
    await waitFor(() => expect(screen.getByText("Follow back")).toBeTruthy());
    await fireEvent.press(screen.getByLabelText("Follow back Abebe"));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith("Can't follow", "Abebe isn't accepting new followers."),
    );
    expect(screen.getByText("Follow back")).toBeTruthy();
  });

  it("opens or creates the 1:1 conversation from Message", async () => {
    routeGets();
    mockClient.post.mockResolvedValue({ id: "conv-7", status: "ACCEPTED" });
    await mount();
    await fireEvent.press(await screen.findByLabelText("Message Abebe"));
    await waitFor(() =>
      expect(jest.mocked(router.push)).toHaveBeenCalledWith("/(app)/messages/conv-7"),
    );
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/conversations",
      { contextType: "GENERAL", recipientUserId: "a" },
      { authenticated: true },
    );
  });

  it("explains when someone isn't accepting messages", async () => {
    routeGets();
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockClient.post.mockRejectedValue(
      new ApiError({ code: "FORBIDDEN", httpStatus: 403, backendCode: "MESSAGE_REQUESTS_NOT_ALLOWED" }),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("Message Abebe"));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith(
        "Can't start a conversation",
        "This person isn't accepting messages right now.",
      ),
    );
    expect(jest.mocked(router.push)).not.toHaveBeenCalled();
  });

  it("shows follow-graph suggestions above the member directory", async () => {
    routeGets({
      suggestions: [{ profile: person("s1", "Selam"), mutualCount: 2, followsYou: false }],
    });
    await mount();
    expect(await screen.findByText("Suggested for you")).toBeTruthy();
    expect(screen.getByText(/2 mutual connections/)).toBeTruthy();
  });

  it("searches every member on the server, not just the loaded ones", async () => {
    routeGets();
    const loaded = mockClient.get.getMockImplementation()!;
    mockClient.get.mockImplementation((path: string) =>
      path.includes("&q=zenebech")
        ? Promise.resolve({ items: [person("z", "Zenebech")], total: 1, page: 0, size: 20 })
        : loaded(path),
    );
    await mount();
    await screen.findByText("Abebe");
    await fireEvent.changeText(screen.getByLabelText("Search people"), "zenebech");
    expect(await screen.findByText("Zenebech")).toBeTruthy();
    expect(screen.queryByText("Abebe")).toBeNull();
    expect(screen.getByText("Search results")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Clear search"));
    expect(await screen.findByText("Abebe")).toBeTruthy();
  });

  it("filters the loaded people under Following", async () => {
    routeGets();
    const loaded = mockClient.get.getMockImplementation()!;
    mockClient.get.mockImplementation((path: string) =>
      path.startsWith("/api/v1/social/following")
        ? Promise.resolve({ items: [members[0], members[1]], total: 2, page: 0, size: 30 })
        : loaded(path),
    );
    await mount();
    await fireEvent.press(await screen.findByRole("tab", { name: "Following" }));
    await screen.findByText("Bethel");
    await fireEvent.changeText(screen.getByLabelText("Search people"), "beth");
    expect(screen.getByText("Bethel")).toBeTruthy();
    expect(screen.queryByText("Abebe")).toBeNull();
    expect(mockClient.get.mock.calls.some(([path]) => String(path).includes("&q="))).toBe(false);
  });
});
