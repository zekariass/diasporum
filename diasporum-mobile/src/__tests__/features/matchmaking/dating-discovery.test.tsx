/**
 * Discovery as a deck of people (one card at a time; swipe right = like, left
 * = pass, up = Not for now), narrowed by country and community; received and sent likes as a grid.
 */
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import DiscoveryScreen from "@/features/matchmaking/screens/discovery-screen";
import type {
  DiscoveryOptions,
  PublicMatchmakingProfile,
  PublicPhoto,
} from "@/features/matchmaking/types/matchmaking-types";
import {
  recordDecision,
  takeDecisions,
} from "@/features/matchmaking/utils/profile-decisions";
import { ToastProvider } from "@/shared/components/social/toast";

const AUTH = { authenticated: true };

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  patch: jest.fn(),
  delete: jest.fn(),
};
let mockFocus: (() => void) | null = null;

jest.mock("@/global.css", () => ({}));
// Gestures need the native runtime, so the mock keeps the config of the card
// that takes swipes and the tests drive its callbacks.
type Drag = {
  translationX: number;
  translationY: number;
  velocityX: number;
  velocityY: number;
  canceled: boolean;
};
let mockPan: {
  enabled?: boolean;
  onUpdate: (event: Drag) => void;
  onDeactivate: (event: Drag) => void;
} | null = null;
jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: jest.requireActual("react-native").View,
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  usePanGesture: (config: NonNullable<typeof mockPan>) => {
    if (config.enabled) mockPan = config;
    return {};
  },
}));
jest.mock("@/core/config/env", () => ({
  appConfig: { apiBaseUrl: "http://localhost:8080" },
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-video", () => ({
  useVideoPlayer: () => ({ play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
  createVideoPlayer: () => ({
    generateThumbnailsAsync: async () => [],
    release: () => {},
  }),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (callback: () => void) => {
    mockFocus = callback;
    jest.requireActual("react").useEffect(callback, [callback]);
  },
}));
jest.mock("@/core/session/session-provider", () => {
  let value: unknown;
  return {
    useSession: () =>
      (value ??= {
        apiClient: mockClient,
        session: {
          me: { id: "u1" },
          activeCommunityId: "c-uk",
          memberships: ["c-uk", "c-london"].map((communityId) => ({
            communityId,
            status: "ACTIVE",
            role: "MEMBER",
          })),
          access: {
            activeCommunityId: "c-uk",
            defaultCommunityId: "c-uk",
            communities: [
              {
                communityId: "c-uk",
                communityName: "Ethiopians in the UK",
                accessType: "DEFAULT",
              },
              { communityId: "c-london", communityName: "Habesha in London" },
            ],
          },
        },
      }),
  };
});

const person = (
  userId: string,
  displayName: string,
  extra: Partial<PublicMatchmakingProfile> = {},
): PublicMatchmakingProfile => ({
  userId,
  displayName,
  avatarKey: "f01",
  photoUrl: null,
  photos: [],
  hasHiddenPhotos: true,
  nameRevealed: false,
  genderKey: "FEMALE",
  age: 29,
  city: "Lisbon",
  country: "Portugal",
  bio: "Sunday markets and long walks.",
  nationalityCountryId: null,
  religionId: null,
  educationLevel: null,
  occupation: "Nurse",
  relationshipIntention: null,
  maritalStatus: null,
  hasChildren: null,
  wantsChildren: null,
  smoking: null,
  drinking: null,
  activityLevel: null,
  heightCm: 165,
  marriageTimeline: null,
  longDistanceRelationship: null,
  religionImportance: null,
  willingToRelocate: null,
  verificationStatus: "NOT_VERIFIED",
  ...extra,
});
const photo = (
  name: string,
  sortOrder: number,
  kind: PublicPhoto["kind"] = "PHOTO",
): PublicPhoto => ({
  url: `https://img.test/${name}`,
  kind,
  isPrimary: sortOrder === 0,
  sortOrder,
  durationMs: kind === "VIDEO" ? 8_000 : null,
});

const OPTIONS: DiscoveryOptions = {
  countries: [
    { id: "uk", name: "United Kingdom", flagEmoji: "🇬🇧", home: true },
    { id: "pt", name: "Portugal", flagEmoji: "🇵🇹", home: false },
  ],
  communities: [
    { id: "c-uk", name: "Ethiopians in the UK", countryId: "uk", state: "DATING" },
    { id: "c-london", name: "Habesha in London", countryId: "uk", state: "JOINED" },
    { id: "c-lisbon", name: "Ethiopians in Lisbon", countryId: "pt", state: "NOT_JOINED" },
  ],
};
const LIKED = {
  action: "LIKE",
  status: "ACTIVE",
  matched: false,
  matchId: null,
  conversationId: null,
};

let people: PublicMatchmakingProfile[];
/** Handles put aside with "Not for now", oldest first — the server lists them last. */
let deferred: string[];
let options: DiscoveryOptions;

/** Discovery in the server's order: everyone not deferred, then the deferred. */
const discoverPage = () => ({
  items: [
    ...people.filter((p) => !deferred.includes(p.userId)),
    ...deferred
      .map((id) => people.find((p) => p.userId === id))
      .filter((p): p is PublicMatchmakingProfile => Boolean(p)),
  ],
  nextCursor: null,
});

const discoverCalls = () =>
  mockClient.get.mock.calls
    .map((call) => String(call[0]))
    .filter((path) => path.startsWith("/api/v1/matchmaking/discover?"));

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ToastProvider>
        <DiscoveryScreen />
      </ToastProvider>
    </SafeAreaProvider>,
  );
}

const names = () =>
  screen
    .queryAllByLabelText(/^View .+'s profile$/)
    .map((row) => row.props.accessibilityLabel.slice(5, -10));

jest.setTimeout(30_000);

beforeEach(() => {
  jest.clearAllMocks();
  takeDecisions();
  mockFocus = null;
  mockPan = null;
  options = OPTIONS;
  people = [person("h1", "Moon"), person("h2", "Sunny")];
  deferred = [];
  jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null);
  mockClient.get.mockImplementation((path: string) => {
    if (path.endsWith("/discovery-options")) return Promise.resolve(options);
    if (path.endsWith("/preferences"))
      return Promise.resolve({
        userId: "u1",
        minAge: 24,
        maxAge: 40,
        maxDistanceKm: null,
        showVerifiedOnly: false,
        hasChildrenPreference: "ANY",
        wantsChildrenPreference: "ANY",
        religionIds: [],
        languageIds: [],
        communityIds: [],
      });
    return Promise.resolve(
      path.includes("/discover?") ? discoverPage() : { items: [], nextCursor: null },
    );
  });
  mockClient.post.mockImplementation(
    (path: string, body: { targetUserId?: string; action?: string }) => {
      const target = body?.targetUserId;
      if (path.endsWith("/deferrals") && target) {
        deferred = [...deferred.filter((id) => id !== target), target];
        return Promise.resolve(undefined);
      }
      if (path.endsWith("/swipes") && target) {
        people = people.filter((p) => p.userId !== target);
        deferred = deferred.filter((id) => id !== target);
        return Promise.resolve({ ...LIKED, action: body.action });
      }
      return Promise.resolve(LIKED);
    },
  );
  mockClient.put.mockResolvedValue({});
  mockClient.delete.mockResolvedValue({});
});

/** Drags the top card by x, y and lets go. */
const drag = (x: number, y: number, extra: Partial<Drag> = {}) =>
  act(async () => {
    const event = {
      translationX: x,
      translationY: y,
      velocityX: 0,
      velocityY: 0,
      canceled: false,
      ...extra,
    };
    mockPan?.onUpdate(event);
    mockPan?.onDeactivate(event);
  });

/** The person on top of the deck (the card behind is hidden from screen readers). */
const topName = () => names()[0];

describe("Discovery deck", () => {
  it("shows one person at a time: avatar, nickname, age, place, facts and bio while photos are private", async () => {
    await mount();

    expect(await screen.findByText("Moon, 29")).toBeTruthy();
    expect(names()).toEqual(["Moon"]);
    expect(screen.getByLabelText("Moon avatar").props.source).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: "http://localhost:8080/api/v1/matchmaking/avatars/f01.png",
        }),
      ]),
    );
    expect(screen.getByText("Lives in Lisbon, Portugal")).toBeTruthy();
    expect(screen.getByText("165 cm · Nurse")).toBeTruthy();
    expect(screen.getByLabelText("165 centimetres, Nurse")).toBeTruthy();
    expect(screen.getByText("Sunday markets and long walks.")).toBeTruthy();
    expect(screen.getByText("Private photos")).toBeTruthy();
    expect(screen.queryByLabelText(/^Open Moon's photos/)).toBeNull();
    // The next person waits behind, out of reach of taps and screen readers.
    expect(screen.queryByLabelText("Like Sunny")).toBeNull();
    expect(screen.getByLabelText("Not interested in Moon")).toBeTruthy();
    expect(screen.getByLabelText("Like Moon")).toBeTruthy();
    expect(screen.getByLabelText("Not for now, show Moon later")).toBeTruthy();
  });

  it("puts pass on the left and like on the right, the way the card swipes", async () => {
    await mount();
    await screen.findByLabelText("Like Moon");

    const buttons = screen
      .getAllByLabelText(/^(Not interested in|Not for now, show|Like) Moon/)
      .map((button) => button.props.accessibilityLabel);
    expect(buttons).toEqual([
      "Not interested in Moon",
      "Not for now, show Moon later",
      "Like Moon",
    ]);
  });

  it("opens the photos and videos of someone whose photos are public", async () => {
    people = [
      person("h1", "Moon", {
        photoUrl: "https://img.test/b.jpg",
        hasHiddenPhotos: false,
        verificationStatus: "VERIFIED",
        photos: [
          photo("a.mp4", 0, "VIDEO"),
          photo("b.jpg", 1),
          photo("c.jpg", 2),
        ],
      }),
    ];
    await mount();

    expect(await screen.findByLabelText("Moon profile photo")).toBeTruthy();
    expect(screen.queryByText("Private photos")).toBeNull();
    expect(screen.getByText("Verified")).toBeTruthy();

    // The photo count opens the media itself, not the profile.
    await fireEvent.press(screen.getByLabelText("Open Moon's photos, 3"));
    expect(await screen.findByText("1 / 3")).toBeTruthy();
    // Media links expire, so a video is played from a fresh one.
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/matchmaking/profiles/h1",
      AUTH,
    );
    expect(router.push).not.toHaveBeenCalled();
  });

  it("leaves out what someone has not filled in and shows their languages and interests", async () => {
    people = [
      person("h1", "Moon", {
        city: null,
        bio: null,
        heightCm: null,
        occupation: null,
        languages: ["Amharic"],
        interests: ["Travel", "Food"],
        hasHiddenPhotos: false,
      }),
    ];
    await mount();
    expect(await screen.findByText("Lives in Portugal")).toBeTruthy();
    for (const chip of ["Amharic", "Travel", "Food"])
      expect(screen.getByText(chip)).toBeTruthy();
    expect(screen.queryByText(/ cm/)).toBeNull();
    expect(screen.queryByText("Verified")).toBeNull();
  });

  it("passes on the person on top and brings them back on undo", async () => {
    await mount();
    await fireEvent.press(await screen.findByLabelText("Not interested in Moon"));
    expect(await screen.findByText("You won’t see Moon again")).toBeTruthy();
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/swipes",
      { targetUserId: "h1", action: "PASS" },
      AUTH,
    );

    await fireEvent.press(screen.getByLabelText("Undo"));
    await waitFor(() => expect(topName()).toBe("Moon"));
    expect(mockClient.post).toHaveBeenLastCalledWith(
      "/api/v1/matchmaking/rewind",
      {},
      AUTH,
    );
  });

  it("likes the person on top, moves on, and takes the like back on undo", async () => {
    await mount();
    await fireEvent.press(await screen.findByLabelText("Like Moon"));
    expect(await screen.findByText("You liked Moon")).toBeTruthy();
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/swipes",
      { targetUserId: "h1", action: "LIKE" },
      AUTH,
    );

    await fireEvent.press(screen.getByLabelText("Undo"));
    await waitFor(() => expect(topName()).toBe("Moon"));
    expect(mockClient.delete).toHaveBeenCalledWith(
      "/api/v1/matchmaking/likes/h1",
      AUTH,
    );
  });

  it("sends one like however often it is tapped and opens the chat of a match", async () => {
    let answer!: (value: unknown) => void;
    mockClient.post.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await mount();
    const like = await screen.findByLabelText("Like Moon");
    await fireEvent.press(like);
    await fireEvent.press(like);
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledTimes(1));

    await act(async () =>
      answer({
        ...LIKED,
        matched: true,
        matchId: "match-1",
        conversationId: "conv-1",
      }),
    );
    expect(await screen.findByText("You have a new mutual match")).toBeTruthy();
    expect(screen.queryByLabelText("Like Moon")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Open chat"));
    expect(router.push).toHaveBeenCalledWith("/(app)/messages/conv-1");
    expect(topName()).toBe("Sunny");
  });

  it("explains a failed like, keeps the person and lets it be tried again", async () => {
    mockClient.post.mockRejectedValueOnce(
      ApiError.networkError(new Error("offline")),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("Like Moon"));
    expect(
      await screen.findByText(
        "You appear to be offline. Reconnect and try again.",
      ),
    ).toBeTruthy();
    expect(topName()).toBe("Moon");
    await fireEvent.press(screen.getByLabelText("Like Moon"));
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(screen.queryByText(/You appear to be offline/)).toBeNull();
  });

  it("drops someone who is gone when deciding on them", async () => {
    mockClient.post.mockRejectedValueOnce(
      ApiError.fromHttpResponse(404, { code: "MATCHMAKING_PROFILE_NOT_FOUND" }),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("Not interested in Moon"));
    expect(await screen.findByText("This is no longer available.")).toBeTruthy();
    expect(topName()).toBe("Sunny");
  });

  it("puts someone aside for now with the button", async () => {
    await mount();
    await fireEvent.press(
      await screen.findByLabelText("Not for now, show Moon later"),
    );
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/deferrals",
      { targetUserId: "h1" },
      AUTH,
    );
    // Not for now is not a pass: nothing to undo, nothing swiped.
    expect(screen.queryByText(/You won’t see Moon again/)).toBeNull();
    expect(mockClient.post).not.toHaveBeenCalledWith(
      "/api/v1/matchmaking/swipes",
      expect.anything(),
      AUTH,
    );
  });

  it.each([
    ["right likes", 200, 20, "/api/v1/matchmaking/swipes", { targetUserId: "h1", action: "LIKE" }],
    ["left passes", -200, -30, "/api/v1/matchmaking/swipes", { targetUserId: "h1", action: "PASS" }],
    ["up puts aside", 30, -200, "/api/v1/matchmaking/deferrals", { targetUserId: "h1" }],
  ])("swiping %s", async (_name, x, y, path, body) => {
    await mount();
    await screen.findByLabelText("View Moon's profile");
    await drag(x, y);
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(mockClient.post).toHaveBeenCalledWith(path, body, AUTH);
  });

  it("decides nothing when a drag is short, downward or cancelled", async () => {
    await mount();
    await screen.findByLabelText("View Moon's profile");
    await drag(30, -10);
    await drag(0, 300);
    await drag(250, 0, { canceled: true });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(topName()).toBe("Moon");
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("takes one decision when a button is tapped while the card flies off", async () => {
    await mount();
    await screen.findByLabelText("View Moon's profile");
    await drag(-200, 0);
    await fireEvent.press(screen.getByLabelText("Like Moon"));
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/swipes",
      { targetUserId: "h1", action: "PASS" },
      AUTH,
    );
  });

  it("offers every decision as an accessibility action on the card", async () => {
    people = [person("h1", "Moon"), person("h2", "Sunny"), person("h3", "River")];
    await mount();
    const card = await screen.findByLabelText("View Moon's profile");
    expect(card.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual([
      "activate",
      "like",
      "pass",
      "later",
    ]);

    await act(async () =>
      fireEvent(card, "accessibilityAction", { nativeEvent: { actionName: "later" } }),
    );
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/deferrals",
      { targetUserId: "h1" },
      AUTH,
    );

    await act(async () =>
      fireEvent(screen.getByLabelText("View Sunny's profile"), "accessibilityAction", {
        nativeEvent: { actionName: "pass" },
      }),
    );
    await waitFor(() => expect(topName()).toBe("River"));
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/swipes",
      { targetUserId: "h2", action: "PASS" },
      AUTH,
    );

    await act(async () =>
      fireEvent(screen.getByLabelText("View River's profile"), "accessibilityAction", {
        nativeEvent: { actionName: "activate" },
      }),
    );
    expect(router.push).toHaveBeenCalledWith("/(app)/matchmaking/profile/h3");
  });

  it("says when everyone is seen and shows the people put aside on request", async () => {
    await mount();
    await fireEvent.press(
      await screen.findByLabelText("Not for now, show Moon later"),
    );
    await fireEvent.press(
      await screen.findByLabelText("Not for now, show Sunny later"),
    );
    expect(await screen.findByText("You’re all caught up")).toBeTruthy();
    expect(screen.getByText(/2 people you put aside for now can come back/)).toBeTruthy();
    const before = discoverCalls().length;

    await fireEvent.press(screen.getByLabelText("Show skipped profiles"));
    // Back in the order they were put aside.
    await waitFor(() => expect(topName()).toBe("Moon"));
    expect(discoverCalls().length).toBeGreaterThan(before);
  });

  it("does not cycle through people put aside in this visit", async () => {
    people = [person("h1", "Moon"), person("h2", "Sunny"), person("h3", "River")];
    await mount();
    await fireEvent.press(
      await screen.findByLabelText("Not for now, show Moon later"),
    );
    await waitFor(() => expect(topName()).toBe("Sunny"));
    // Back from elsewhere, the list reloads: Moon now comes after everyone else.
    await act(async () => mockFocus?.());
    await waitFor(() =>
      expect(discoverCalls().length).toBeGreaterThan(1),
    );
    await fireEvent.press(await screen.findByLabelText("Like Sunny"));
    await waitFor(() => expect(topName()).toBe("River"));
    await fireEvent.press(screen.getByLabelText("Not interested in River"));

    // Only Moon is left, and they were put aside just now.
    expect(await screen.findByText("You’re all caught up")).toBeTruthy();
    expect(screen.getByText(/One person you put aside for now can come back/)).toBeTruthy();
    expect(names()).toEqual([]);
    await fireEvent.press(screen.getByLabelText("Show skipped profiles"));
    await waitFor(() => expect(topName()).toBe("Moon"));
  });

  it("fetches the next people before the deck runs out", async () => {
    const base = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) => {
      if (path.includes("/discover?") && path.includes("cursor=next"))
        return Promise.resolve({ items: [person("h3", "River")], nextCursor: null });
      if (path.includes("/discover?"))
        return Promise.resolve({ ...discoverPage(), nextCursor: "next" });
      return base?.(path);
    });
    await mount();
    await screen.findByText("Moon, 29");
    await waitFor(() =>
      expect(discoverCalls().some((call) => call.includes("cursor=next"))).toBe(true),
    );
    await fireEvent.press(screen.getByLabelText("Not interested in Moon"));
    await waitFor(() => expect(topName()).toBe("Sunny"));
    await fireEvent.press(screen.getByLabelText("Not interested in Sunny"));
    await waitFor(() => expect(topName()).toBe("River"));
  });

  it("reports, blocks and puts aside from the card menu", async () => {
    await mount();
    await fireEvent.press(
      await screen.findByLabelText("More options for Moon"),
    );
    await fireEvent.press(await screen.findByLabelText("Report"));
    await fireEvent.press(await screen.findByLabelText("Harassment"));
    expect(
      await screen.findByText("Report sent. Your identity is kept private."),
    ).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/profiles/h1/report",
      expect.objectContaining({ reason: "HARASSMENT" }),
      AUTH,
    );

    await fireEvent.press(
      await screen.findByLabelText("More options for Moon"),
    );
    await fireEvent.press(await screen.findByLabelText("Block"));
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    await fireEvent.press(await screen.findByLabelText("Confirm block"));
    await waitFor(() => expect(topName()).toBe("Sunny"));
    expect(mockClient.post).toHaveBeenLastCalledWith(
      "/api/v1/matchmaking/blocks/h1",
      {},
      AUTH,
    );

    await fireEvent.press(
      await screen.findByLabelText("More options for Sunny"),
    );
    await fireEvent.press(await screen.findByLabelText("Not for now"));
    expect(await screen.findByText("You’re all caught up")).toBeTruthy();
    expect(mockClient.post).toHaveBeenLastCalledWith(
      "/api/v1/matchmaking/deferrals",
      { targetUserId: "h2" },
      AUTH,
    );
  });

  it("keeps its place and applies what was decided on the opened profile", async () => {
    people = [
      person("h1", "Moon"),
      person("h2", "Sunny"),
      person("h3", "River"),
    ];
    await mount();
    await fireEvent.press(await screen.findByLabelText("View Moon's profile"));
    expect(router.push).toHaveBeenCalledWith("/(app)/matchmaking/profile/h1");
    const before = discoverCalls().length;

    // Liked there: a like takes someone out of the deck, as here.
    recordDecision("h1", "LIKED");
    recordDecision("h2", "GONE");
    await act(async () => mockFocus?.());

    expect(topName()).toBe("River");
    expect(discoverCalls()).toHaveLength(before);

    // Back from anywhere else, e.g. changed preferences, it reloads.
    await act(async () => mockFocus?.());
    await waitFor(() => expect(discoverCalls().length).toBeGreaterThan(before));
  });

  it("lists received and sent likes in the same rows", async () => {
    const base = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) => {
      if (path.includes("/likes/received"))
        return Promise.resolve({
          items: [person("h7", "Star")],
          nextCursor: null,
        });
      if (path.includes("/likes/sent"))
        return Promise.resolve({
          items: [person("h8", "Cloud")],
          nextCursor: null,
        });
      return base?.(path);
    });
    await mount();
    await screen.findByText("Moon, 29");

    await fireEvent.press(screen.getByLabelText("Dating likes"));
    expect(await screen.findByLabelText("Like back Star")).toBeTruthy();
    expect(screen.queryByLabelText(/Change who you see$/)).toBeNull();
    expect(screen.getByText("People who like you")).toBeTruthy();

    await fireEvent.press(screen.getByText("Sent"));
    await fireEvent.press(await screen.findByLabelText("Cancel like to Cloud"));
    expect(await screen.findByText("No outgoing likes")).toBeTruthy();
    expect(mockClient.delete).toHaveBeenCalledWith(
      "/api/v1/matchmaking/likes/h8",
      AUTH,
    );
  });

  it("opens a liked member as liked and drops a like cancelled on the profile", async () => {
    const base = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path.includes("/likes/sent")
        ? Promise.resolve({ items: [person("h8", "Cloud")], nextCursor: null })
        : base?.(path),
    );
    await mount();
    await screen.findByText("Moon, 29");
    await fireEvent.press(screen.getByLabelText("Dating likes"));
    await fireEvent.press(screen.getByText("Sent"));
    await fireEvent.press(await screen.findByLabelText("View Cloud's profile"));
    expect(router.push).toHaveBeenCalledWith(
      "/(app)/matchmaking/profile/h8?liked=1",
    );
    recordDecision("h8", "LIKE_CANCELLED");
    await act(async () => mockFocus?.());
    expect(await screen.findByText("No outgoing likes")).toBeTruthy();
  });

  it("links to safety, preferences, matches, messages and the own profile", async () => {
    await mount();
    await screen.findByText("Moon, 29");
    await fireEvent.press(screen.getByLabelText("Safety and settings"));
    await fireEvent.press(screen.getByLabelText("Discovery preferences"));
    expect(jest.mocked(router.push).mock.calls.flat()).toEqual([
      "/(app)/matchmaking/settings",
      "/(app)/matchmaking/preferences",
    ]);
    await fireEvent.press(screen.getByLabelText("Dating matches"));
    await fireEvent.press(screen.getByLabelText("Dating messages"));
    await fireEvent.press(screen.getByLabelText("Dating profile"));
    expect(jest.mocked(router.replace).mock.calls.flat()).toEqual([
      "/(app)/matchmaking/matches",
      "/(app)/matchmaking/messages",
      "/(app)/matchmaking/profile",
    ]);
  });
});

describe("Country and community scope in the header", () => {
  const openScope = async () =>
    fireEvent.press(await screen.findByLabelText(/Change who you see$/));
  const openCountry = async () => {
    await openScope();
    await fireEvent.press(await screen.findByLabelText(/Change country$/));
  };
  const openCommunity = async () => {
    await openScope();
    await fireEvent.press(await screen.findByLabelText(/Change community$/));
  };

  it("starts with everyone and narrows to a country, which it remembers", async () => {
    await mount();
    expect(
      await screen.findByLabelText(
        "Showing All countries, All communities. Change who you see",
      ),
    ).toBeTruthy();
    expect(screen.getByText("All countries · All communities")).toBeTruthy();
    await openScope();
    expect(
      await screen.findByLabelText("Country: All countries. Change country"),
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Community: All communities. Change community"),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Close Who you see"));
    await waitFor(() =>
      expect(discoverCalls()).toEqual([
        "/api/v1/matchmaking/discover?limit=20",
      ]),
    );

    await openCountry();
    expect(await screen.findByText("Where you live")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("🇵🇹 Portugal"));

    await waitFor(() =>
      expect(discoverCalls().at(-1)).toBe(
        "/api/v1/matchmaking/discover?limit=20&countryId=pt",
      ),
    );
    expect(
      screen.getByLabelText(
        "Showing 🇵🇹 Portugal, All communities. Change who you see",
      ),
    ).toBeTruthy();
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      "dsp_dating_filter.u1",
      JSON.stringify({ countryId: "pt", communityId: null }),
    );
  });

  it("starts from the remembered choice with a single load", async () => {
    jest
      .mocked(SecureStore.getItemAsync)
      .mockResolvedValue(
        JSON.stringify({ countryId: "uk", communityId: "c-uk" }),
      );
    await mount();
    await screen.findByText("Moon, 29");
    expect(discoverCalls()).toEqual([
      "/api/v1/matchmaking/discover?limit=20&countryId=uk&communityId=c-uk",
    ]);
  });

  it("ignores a remembered community the member no longer dates in", async () => {
    jest
      .mocked(SecureStore.getItemAsync)
      .mockResolvedValue(
        JSON.stringify({ countryId: null, communityId: "c-london" }),
      );
    await mount();
    await screen.findByText("Moon, 29");
    expect(discoverCalls()).toEqual(["/api/v1/matchmaking/discover?limit=20"]);
  });

  it("lists the communities of the chosen country and clears one from elsewhere", async () => {
    await mount();
    await openCommunity();
    await fireEvent.press(await screen.findByLabelText("Ethiopians in the UK"));
    await waitFor(() =>
      expect(discoverCalls().at(-1)).toContain("communityId=c-uk"),
    );

    await openCountry();
    await fireEvent.press(await screen.findByLabelText("🇵🇹 Portugal"));
    await waitFor(() =>
      expect(discoverCalls().at(-1)).toBe(
        "/api/v1/matchmaking/discover?limit=20&countryId=pt",
      ),
    );
    await openCommunity();
    expect(await screen.findByLabelText("Ethiopians in Lisbon")).toBeTruthy();
    expect(screen.queryByLabelText("Habesha in London")).toBeNull();
  });

  it("turns dating on in a joined community after saying what that means", async () => {
    mockClient.put.mockImplementation(() => {
      options = {
        ...OPTIONS,
        communities: OPTIONS.communities.map((c) =>
          c.id === "c-london" ? { ...c, state: "DATING" } : c,
        ),
      };
      return Promise.resolve({});
    });
    await mount();
    await openCommunity();
    await fireEvent.press(await screen.findByLabelText("Habesha in London"));
    expect(
      await screen.findByText(
        /You’ll see people from Habesha in London, and they’ll see your dating profile too/,
      ),
    ).toBeTruthy();
    expect(mockClient.put).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Turn on dating here"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/matchmaking/preferences",
        expect.objectContaining({
          communityIds: ["c-uk", "c-london"],
          minAge: 24,
        }),
        AUTH,
      ),
    );
    await waitFor(() =>
      expect(discoverCalls().at(-1)).toBe(
        "/api/v1/matchmaking/discover?limit=20&communityId=c-london",
      ),
    );
  });

  it("opens the page of a community that has to be joined first", async () => {
    await mount();
    await openCommunity();
    expect(await screen.findByText(/^Join to date here/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Ethiopians in Lisbon"));
    expect(router.push).toHaveBeenCalledWith("/(app)/community/c-lisbon");
    expect(discoverCalls()).toHaveLength(1);
  });

  it("offers everyone again when a choice has nobody", async () => {
    await mount();
    await screen.findByText("Moon, 29");
    people = [];
    await openCountry();
    await fireEvent.press(await screen.findByLabelText("🇵🇹 Portugal"));
    expect(await screen.findByText("Nobody here yet")).toBeTruthy();
    people = [person("h1", "Moon")];
    await fireEvent.press(screen.getByLabelText("Show everyone"));
    expect(await screen.findByText("Moon, 29")).toBeTruthy();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
      "dsp_dating_filter.u1",
    );
  });

  it("still shows people when the choices cannot be loaded", async () => {
    const base = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path.endsWith("/discovery-options")
        ? Promise.reject(new Error("down"))
        : base?.(path),
    );
    await mount();
    expect(await screen.findByText("Moon, 29")).toBeTruthy();
    expect(screen.queryByLabelText(/Change who you see$/)).toBeNull();
  });
});
