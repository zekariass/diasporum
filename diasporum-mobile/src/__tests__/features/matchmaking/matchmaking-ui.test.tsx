import React from "react";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import * as Location from "expo-location";
import {
  profileRequestFrom,
  useSharedProfileForm,
} from "@/features/matchmaking/components/profile-form";
import {
  ACTIVITY_LEVELS,
  EDUCATION,
  HABITS,
  INTENTIONS,
  MARITAL_STATUSES,
  MARRIAGE_TIMELINES,
  RELIGION_IMPORTANCE,
  WANTS_CHILDREN,
} from "@/features/matchmaking/types/matchmaking-options";

import MatchmakingEntryScreen from "@/features/matchmaking/screens/matchmaking-entry-screen";
import MatchDetailScreen from "@/features/matchmaking/screens/match-detail-screen";
import SetupScreen from "@/features/matchmaking/screens/setup-screen";
import PreferencesScreen from "@/features/matchmaking/screens/preferences-screen";
import CandidateProfileScreen from "@/features/matchmaking/screens/candidate-profile-screen";
import OwnProfileScreen from "@/features/matchmaking/screens/own-profile-screen";
import EditProfileScreen from "@/features/matchmaking/screens/edit-profile-screen";
import MatchmakingSettingsScreen from "@/features/matchmaking/screens/matchmaking-settings-screen";
import BlockedUsersScreen from "@/features/matchmaking/screens/blocked-users-screen";
import { MatchmakingPhotoManager } from "@/features/matchmaking/components/photo-manager";
import { usePagedMatchmaking } from "@/features/matchmaking/hooks/use-paged-matchmaking";
import {
  pickAndUploadMatchmakingPhotos,
  pickAndUploadMatchmakingVideo,
} from "@/features/matchmaking/services/matchmaking-media-api";
import { loadWizardDraft } from "@/features/matchmaking/utils/wizard-progress";
import { ApiError } from "@/core/api/api-error";
import type {
  MatchmakingEligibility,
  MatchmakingPhotoList,
  MatchmakingProfile,
  MatchmakingProfilePhoto,
  MatchView,
  PublicMatchmakingProfile,
} from "@/features/matchmaking/types/matchmaking-types";

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  patch: jest.fn(),
  delete: jest.fn(),
};
const mockUpdateProfile = jest.fn();
let mockDateOfBirth = "1990-01-01";
/** Run them all to play "the screen is shown again". */
const mockFocusCallbacks = new Set<() => void>();
let mockRouteParams: Record<string, string> = {
  matchId: "match-1",
  userId: "u2",
};

// Discovery's deck swipe needs the native gesture runtime, which tests lack.
jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: jest.requireActual("react-native").View,
  GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  usePanGesture: () => ({}),
}));
jest.mock("@/global.css", () => ({}));
jest.mock("@/core/config/env", () => ({
  appConfig: { apiBaseUrl: "http://localhost:8080" },
}));
jest.mock("expo-video", () => ({
  createVideoPlayer: () => ({
    generateThumbnailsAsync: async () => [],
    release: () => {},
  }),
  useVideoPlayer: () => ({}),
  VideoView: () => null,
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
  useLocalSearchParams: () => mockRouteParams,
  useFocusEffect: (callback: () => void) =>
    jest.requireActual("react").useEffect(() => {
      mockFocusCallbacks.add(callback);
      const cleanup = callback();
      return () => {
        mockFocusCallbacks.delete(callback);
        (cleanup as unknown as (() => void) | undefined)?.();
      };
    }, [callback]),
  usePreventRemove: jest.fn(),
}));
// The real SessionProvider hands out a referentially stable session. Screens
// (e.g. PreferencesScreen) list `session` in effect/callback dependencies, so a
// fresh object per render would re-trigger their loads forever.
let mockCommunities: { id: string; name: string }[] = [];
const mockSessionValue = {
  me: { id: "u1", email: "u1@test.com" },
  activeCommunityId: "c-home",
  get memberships() {
    return mockCommunities.map((c) => ({ communityId: c.id, status: "ACTIVE", role: "MEMBER" }));
  },
  get access() {
    if (mockCommunities.length === 0) return undefined;
    return {
      activeCommunityId: "c-home",
      defaultCommunityId: "c-home",
      communities: mockCommunities.map((c) => ({ communityId: c.id, communityName: c.name })),
    };
  },
  profile: {
    get dateOfBirth() {
      return mockDateOfBirth;
    },
    bio: "Existing story",
    city: "Lisbon",
    currentCountryId: "c1",
  },
};
jest.mock("@/core/session/session-provider", () => {
  let value: unknown;
  return {
    useSession: () =>
      (value ??= {
        apiClient: mockClient,
        updateProfile: mockUpdateProfile,
        session: mockSessionValue,
      }),
  };
});
jest.mock("@/features/matchmaking/hooks/use-matchmaking-realtime", () => ({
  useMatchmakingRealtime: () => {},
}));
jest.mock("@/features/matchmaking/services/matchmaking-media-api", () => ({
  pickAndUploadMatchmakingPhotos: jest.fn(async () => []),
  pickAndUploadMatchmakingVideo: jest.fn(async () => null),
}));
jest.mock("@/features/matchmaking/utils/wizard-progress", () => ({
  loadWizardDraft: jest.fn(async () => null),
  saveWizardDraft: jest.fn(async () => {}),
  clearWizardDraft: jest.fn(async () => {}),
}));

const candidate: PublicMatchmakingProfile = {
  userId: "u2",
  displayName: "Ada",
  avatarKey: "f01",
  photoUrl: null,
  photos: [],
  hasHiddenPhotos: true,
  nameRevealed: false,
  genderKey: "FEMALE",
  age: 36,
  nationalityCountryId: null,
  religionId: null,
  educationLevel: null,
  occupation: "Engineer",
  relationshipIntention: "MARRIAGE",
  maritalStatus: null,
  hasChildren: false,
  wantsChildren: "UNSURE",
  smoking: "NO",
  drinking: "NO",
  activityLevel: "MODERATE",
  heightCm: 170,
  marriageTimeline: null,
  longDistanceRelationship: false,
  religionImportance: null,
  willingToRelocate: false,
  verificationStatus: "VERIFIED",
};

const ownProfile: MatchmakingProfile = {
  userId: "u1",
  genderKey: "FEMALE",
  addressId: null,
  nationalityCountryId: "c1",
  religionId: null,
  educationLevel: null,
  occupation: "Engineer",
  relationshipIntention: "MARRIAGE",
  maritalStatus: "NEVER_MARRIED",
  hasChildren: false,
  wantsChildren: "UNSURE",
  smoking: "NO",
  drinking: "NO",
  activityLevel: "MODERATE",
  heightCm: 170,
  marriageTimeline: null,
  longDistanceRelationship: false,
  religionImportance: null,
  willingToRelocate: false,
  photosPublic: false,
  showRealName: false,
  showCity: true,
  anonymousAlias: "Moon",
  avatarKey: "f01",
  bio: "Dating story",
  verificationStatus: "NOT_VERIFIED",
  status: "DRAFT",
  activatedAt: null,
  lastActiveAt: null,
  createdAt: "2026-11-01T10:00:00Z",
  updatedAt: "2026-11-01T10:00:00Z",
  photos: [],
  maxProfilePhotos: 6,
};

const match: MatchView = {
  id: "match-1",
  status: "MATCHED",
  other: candidate,
  matchedAt: "2026-11-01T10:00:00Z",
  closedAt: null,
  conversationId: "conv-1",
  reveal: {
    state: "NONE",
    requestedAt: null,
    revealedAt: null,
    lockedUntil: null,
    canHide: false,
    canRequest: true,
    blockedBy: null,
    nextRequestAt: null,
    lockSeconds: 86_400,
    ownPhotosPublic: false,
  },
};

/** One owned gallery item, and the list the gallery endpoints answer with. */
const ownPhoto = (
  id: string,
  sortOrder = 0,
  extra: Partial<MatchmakingProfilePhoto> = {},
): MatchmakingProfilePhoto => ({
  id,
  mediaId: `m-${id}`,
  kind: "PHOTO",
  sortOrder,
  isPrimary: sortOrder === 0,
  url: `https://cdn.test/${id}.jpg`,
  durationMs: null,
  ...extra,
});
const galleryOf = (
  photos: MatchmakingProfilePhoto[],
): MatchmakingPhotoList => ({
  photos,
  maxPhotos: 6,
  maxVideos: 2,
  maxVideoDurationMs: 60_000,
  photosPublic: false,
});

const references = {
  genders: [],
  religions: [],
  countries: [],
  languages: [],
  addresses: [],
  maxProfilePhotos: 6,
};
const compatibility = {
  interestIds: [],
  languageIds: [],
  interests: [{ id: "i1", label: "Travel" }],
  languages: [{ id: "l1", label: "English" }],
  hasDiscoveryLocation: false,
};

const wizardReferences = {
  genders: [
    { id: "FEMALE", label: "Woman" },
    { id: "MALE", label: "Man" },
  ],
  religions: [{ id: "r1", label: "Orthodox" }],
  countries: [
    { id: "c1", label: "Ethiopia" },
    { id: "c2", label: "Eritrea" },
  ],
  languages: [],
  addresses: [],
  maxProfilePhotos: 6,
  avatars: [
    { key: "m01", label: "Curly hair", genderKey: "MALE" },
    { key: "f01", label: "Headscarf", genderKey: "FEMALE" },
  ],
  profileOptions: Object.fromEntries(
    (
      Object.entries({
        education: EDUCATION,
        intentions: INTENTIONS,
        marital: MARITAL_STATUSES,
        wantsChildren: WANTS_CHILDREN,
        habits: HABITS,
        activity: ACTIVITY_LEVELS,
        timeline: MARRIAGE_TIMELINES,
        religionImportance: RELIGION_IMPORTANCE,
      }) as [string, { value: string; label: string }[]][]
    ).map(([key, options]) => [
      key,
      options.map((option) => ({ id: option.value, label: option.label })),
    ]),
  ),
};

const eligibility = (
  overrides: Partial<MatchmakingEligibility>,
): MatchmakingEligibility => ({
  eligible: false,
  reason: "NO_PROFILE",
  profileStatus: null,
  verificationStatus: null,
  adult: true,
  hasDateOfBirth: true,
  discoveryOptIn: false,
  hasPreferences: false,
  ...overrides,
});
const ELIGIBLE = eligibility({
  eligible: true,
  reason: "ELIGIBLE",
  profileStatus: "ACTIVE",
  verificationStatus: "NOT_VERIFIED",
  discoveryOptIn: true,
  hasPreferences: true,
});

/** Routes GETs: eligibility for entry tests, discovery feeds, reference data. */
function mockGets(
  override: MatchmakingEligibility,
  discoverItems = [candidate],
) {
  mockClient.get.mockImplementation((path: string) => {
    if (path.endsWith("/api/v1/matchmaking/eligibility"))
      return Promise.resolve(override);
    if (path.startsWith("/api/v1/matchmaking/discover")) {
      return Promise.resolve({ items: discoverItems, nextCursor: null });
    }
    if (path.endsWith("/reference-data")) return Promise.resolve(references);
    return Promise.resolve({ items: [], nextCursor: null });
  });
}

async function mount(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {ui}
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCommunities = [];
  mockDateOfBirth = "1990-01-01";
  mockRouteParams = { matchId: "match-1", userId: "u2" };
  mockUpdateProfile.mockResolvedValue(undefined);
  jest.mocked(loadWizardDraft).mockResolvedValue(null);
});

afterEach(() => jest.restoreAllMocks());

// Each screen's first render pays a one-time module-load cost (the entry and people
// list 10–15 s on a cold or busy run, others a few seconds). Take the largest here
// and give the rest headroom over Jest's 5 s default.
jest.setTimeout(15_000);

beforeAll(async () => {
  const warmUps: [MatchmakingEligibility, string][] = [
    [eligibility({ reason: "NO_PROFILE" }), "Find meaningful connections"],
    [
      eligibility({ reason: "DOB_REQUIRED", adult: false, hasDateOfBirth: false }),
      "When is your birthday?",
    ],
    [ELIGIBLE, "Ada, 36"],
  ];
  for (const [state, text] of warmUps) {
    mockGets(state);
    const view = await mount(<MatchmakingEntryScreen />);
    await screen.findByText(text, undefined, { timeout: 60_000 });
    await view.unmount();
  }
}, 120_000);

describe("Dating entry — server-driven eligibility", () => {
  it("shows the intro screen when the user has no Dating profile", async () => {
    mockGets(eligibility({ reason: "NO_PROFILE" }));
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByText("Find meaningful connections")).toBeTruthy();
    expect(screen.queryByLabelText("View Ada's profile")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Create Dating Profile"));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith(
      "/(app)/matchmaking/setup",
    );
  });

  it('offers "Complete your profile" when an onboarding draft exists', async () => {
    mockGets(eligibility({ reason: "NO_PROFILE" }));
    jest
      .mocked(loadWizardDraft)
      .mockResolvedValue({ step: 12, request: {} as never });
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByLabelText("Complete your profile")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Complete your profile"));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith(
      "/(app)/matchmaking/setup",
    );
  });

  it("redirects an incomplete profile to setup", async () => {
    mockGets(
      eligibility({ reason: "PROFILE_INCOMPLETE", profileStatus: "DRAFT" }),
    );
    await mount(<MatchmakingEntryScreen />);
    await waitFor(() =>
      expect(jest.mocked(router.replace)).toHaveBeenCalledWith(
        "/(app)/matchmaking/setup",
      ),
    );
  });

  it("keeps the people list while it re-checks on return", async () => {
    mockGets(ELIGIBLE);
    mockClient.post.mockResolvedValue({
      action: "LIKE",
      status: "ACTIVE",
      matched: false,
      matchId: null,
      conversationId: null,
    });
    await mount(<MatchmakingEntryScreen />);
    // Putting Ada aside is state of the people list: it survives the re-check.
    await fireEvent.press(
      await screen.findByLabelText("Not for now, show Ada later"),
    );
    expect(await screen.findByText("You’re all caught up")).toBeTruthy();
    await act(async () => mockFocusCallbacks.forEach((focus) => focus()));
    expect(await screen.findByText("You’re all caught up")).toBeTruthy();
    expect(screen.queryByLabelText("View Ada's profile")).toBeNull();
  });

  it("goes straight to the people list when the profile is eligible", async () => {
    mockGets(ELIGIBLE);
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByLabelText("View Ada's profile")).toBeTruthy();
    expect(jest.mocked(router.replace)).not.toHaveBeenCalled();
  });

  it("shows a paused state with a resume action", async () => {
    mockGets(
      eligibility({ reason: "PROFILE_PAUSED", profileStatus: "PAUSED" }),
    );
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByText("Dating is paused")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Resume Dating"));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith(
      "/(app)/matchmaking/profile",
    );
  });

  it("explains a suspended restriction without showing profiles", async () => {
    mockGets(
      eligibility({ reason: "PROFILE_SUSPENDED", profileStatus: "SUSPENDED" }),
    );
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByText("Dating is unavailable")).toBeTruthy();
    expect(screen.queryByLabelText("View Ada's profile")).toBeNull();
    expect(
      mockClient.get.mock.calls.some((call) =>
        String(call[0]).startsWith("/api/v1/matchmaking/discover"),
      ),
    ).toBe(false);
  });

  it("blocks underage users at the entry gate", async () => {
    mockGets(eligibility({ reason: "NOT_ADULT", adult: false }));
    await mount(<MatchmakingEntryScreen />);
    expect(
      await screen.findByText("Matchmaking is for adults (18+)"),
    ).toBeTruthy();
  });

  it("shows the date-of-birth form instead of a restriction when DOB is missing", async () => {
    mockGets(
      eligibility({
        reason: "DOB_REQUIRED",
        adult: false,
        hasDateOfBirth: false,
      }),
    );
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByText("When is your birthday?")).toBeTruthy();
    expect(screen.queryByText("Matchmaking is for adults (18+)")).toBeNull();
    expect(screen.queryByText("Find meaningful connections")).toBeNull();
    expect(screen.getByLabelText("Day")).toBeTruthy();
    expect(screen.getByLabelText("Month")).toBeTruthy();
    expect(screen.getByLabelText("Year")).toBeTruthy();

    // The year list tops out at current year − 18 — underage years aren't offered.
    const maxYear = new Date().getFullYear() - 18;
    await fireEvent.press(screen.getByLabelText("Year"));
    expect(await screen.findByLabelText(`Year: ${maxYear}`)).toBeTruthy();
    expect(screen.queryByLabelText(`Year: ${maxYear + 1}`)).toBeNull();
    await fireEvent.press(screen.getByLabelText(`Year: ${maxYear}`));
  });

  /** Selects 1 January 1990 through the three DOB dropdowns. */
  async function pickBirthDate() {
    await fireEvent.press(screen.getByLabelText("Month"));
    await fireEvent.press(await screen.findByLabelText("Month: January"));
    await fireEvent.press(screen.getByLabelText("Day"));
    await fireEvent.press(await screen.findByLabelText("Day: 1"));
    await fireEvent.press(screen.getByLabelText("Year"));
    await fireEvent.press(await screen.findByLabelText("Year: 1990"));
  }

  it("saves the submitted DOB once and re-resolves eligibility", async () => {
    let dobSaved = false;
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/api/v1/matchmaking/eligibility")) {
        return Promise.resolve(
          dobSaved
            ? eligibility({ reason: "NO_PROFILE" })
            : eligibility({
                reason: "DOB_REQUIRED",
                adult: false,
                hasDateOfBirth: false,
              }),
        );
      }
      return Promise.resolve({ items: [], nextCursor: null });
    });
    mockUpdateProfile.mockImplementation(() => {
      dobSaved = true;
      return Promise.resolve();
    });

    await mount(<MatchmakingEntryScreen />);
    await pickBirthDate();
    await fireEvent.press(screen.getByLabelText("Continue"));

    expect(mockUpdateProfile).toHaveBeenCalledWith({
      dateOfBirth: "1990-01-01",
    });
    expect(mockUpdateProfile).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Find meaningful connections")).toBeTruthy();
  });

  it("re-resolves eligibility instead of erroring when DOB was already stored", async () => {
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/api/v1/matchmaking/eligibility")) {
        return Promise.resolve(
          eligibility({
            reason: "DOB_REQUIRED",
            adult: false,
            hasDateOfBirth: false,
          }),
        );
      }
      return Promise.resolve({ items: [], nextCursor: null });
    });
    mockUpdateProfile.mockRejectedValue(
      new ApiError({
        code: "UNKNOWN",
        httpStatus: 409,
        message: "DATE_OF_BIRTH_ALREADY_SET",
      }),
    );

    await mount(<MatchmakingEntryScreen />);
    await pickBirthDate();
    await fireEvent.press(screen.getByLabelText("Continue"));

    // Conflict → treated as "already stored" → eligibility re-read, no error shown.
    await waitFor(() =>
      expect(
        mockClient.get.mock.calls.filter((call) =>
          String(call[0]).endsWith("/api/v1/matchmaking/eligibility"),
        ).length,
      ).toBeGreaterThan(1),
    );
    expect(
      screen.queryByText("Your date of birth could not be saved."),
    ).toBeNull();
    expect(await screen.findByText("When is your birthday?")).toBeTruthy();
  });

  it("re-enables discovery opt-in without leaving the flow", async () => {
    let optIn = false;
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/api/v1/matchmaking/eligibility")) {
        return Promise.resolve(
          optIn
            ? ELIGIBLE
            : eligibility({
                reason: "DISCOVERY_OPT_IN_REQUIRED",
                profileStatus: "ACTIVE",
                discoveryOptIn: false,
              }),
        );
      }
      if (path.startsWith("/api/v1/matchmaking/discover")) {
        return Promise.resolve({ items: [candidate], nextCursor: null });
      }
      return Promise.resolve({ items: [], nextCursor: null });
    });
    mockClient.patch.mockImplementation(() => {
      optIn = true;
      return Promise.resolve({});
    });
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByText("Discovery is turned off")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Turn on discovery"));
    expect(mockClient.patch).toHaveBeenCalledWith(
      "/api/v1/me/privacy-settings",
      { allowMatchmakingDiscovery: true },
      { authenticated: true },
    );
    expect(await screen.findByLabelText("View Ada's profile")).toBeTruthy();
  });

  it("shows a retry state when the eligibility read fails", async () => {
    mockClient.get.mockRejectedValue(ApiError.networkError(new Error("down")));
    await mount(<MatchmakingEntryScreen />);
    expect(await screen.findByText("Something went wrong")).toBeTruthy();
    mockGets(ELIGIBLE);
    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByLabelText("View Ada's profile")).toBeTruthy();
  });
});

describe("Candidate profile deep-link gate", () => {
  function mockCandidateProfile() {
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/api/v1/matchmaking/profiles/u2")) {
        return Promise.resolve({
          ...candidate,
          bio: "Building a meaningful life with someone kind.",
          interests: ["Travel"],
          city: "Lisbon",
          country: "Portugal",
        });
      }
      if (path.endsWith("/reference-data")) return Promise.resolve(references);
      return Promise.resolve({ items: [], nextCursor: null });
    });
  }

  it("shows rich profile details and supports like cancellation", async () => {
    mockCandidateProfile();
    mockClient.post.mockResolvedValue({
      action: "LIKE",
      status: "ACTIVE",
      matched: false,
      matchId: null,
      conversationId: null,
    });
    mockClient.delete.mockResolvedValue({});

    await mount(<CandidateProfileScreen />);

    expect(await screen.findByText("About Ada")).toBeTruthy();
    expect(screen.getByText("Travel")).toBeTruthy();
    // Private photos: the avatar stands in and the page says why.
    expect(screen.getByLabelText("Ada avatar")).toBeTruthy();
    expect(screen.getByText("Lisbon, Portugal")).toBeTruthy();
    expect(screen.getByText(/Photos are private\. Once you match/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Like"));
    expect(await screen.findByText("Like sent")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Cancel like"));
    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith(
        "/api/v1/matchmaking/likes/u2",
        { authenticated: true },
      ),
    );
  });

  it("offers to take a like back when the member was already liked", async () => {
    mockCandidateProfile();
    mockRouteParams = { userId: "u2", liked: "1" };
    await mount(<CandidateProfileScreen />);
    expect(await screen.findByText("Like sent")).toBeTruthy();
    expect(screen.queryByLabelText("Like")).toBeNull();
  });

  it("opens report and block actions from the floating safety menu", async () => {
    mockCandidateProfile();
    await mount(<CandidateProfileScreen />);

    await fireEvent.press(
      await screen.findByLabelText("Profile safety options"),
    );

    expect(await screen.findByLabelText("Report member")).toBeTruthy();
    expect(screen.getByLabelText("Block member")).toBeTruthy();
  });

  it("routes an ineligible viewer through the Dating entry screen", async () => {
    mockClient.get.mockRejectedValue(
      new ApiError({ code: "FORBIDDEN", httpStatus: 403 }),
    );
    await mount(<CandidateProfileScreen />);
    await waitFor(() =>
      expect(jest.mocked(router.replace)).toHaveBeenCalledWith(
        "/(app)/matchmaking",
      ),
    );
  });
});

describe("Setup adult gate", () => {
  it("blocks setup for an underage profile", async () => {
    mockDateOfBirth = "2015-01-01";
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/eligibility"))
        return Promise.resolve(
          eligibility({ reason: "NOT_ADULT", adult: false }),
        );
      if (path.endsWith("/reference-data")) return Promise.resolve(references);
      if (path.endsWith("/privacy-settings")) {
        return Promise.resolve({ allowMatchmakingDiscovery: false });
      }
      return Promise.reject(
        new ApiError({ code: "NOT_FOUND", httpStatus: 404 }),
      );
    });
    await mount(<SetupScreen />);
    expect(
      await screen.findByText("Matchmaking is for adults (18+)"),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Save and set preferences")).toBeNull();
  });
});

describe("Setup wizard — step-by-step profile creation", () => {
  function mockSetupGets() {
    let profileExists = false;
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/eligibility"))
        return Promise.resolve(eligibility({}));
      if (path.endsWith("/reference-data"))
        return Promise.resolve(wizardReferences);
      if (path.endsWith("/matchmaking/profile")) {
        return profileExists
          ? Promise.resolve(ownProfile)
          : Promise.reject(
              new ApiError({ code: "NOT_FOUND", httpStatus: 404 }),
            );
      }
      if (path.endsWith("/compatibility"))
        return Promise.resolve(compatibility);
      if (path.endsWith("/profile/photos")) {
        return Promise.resolve(galleryOf([]));
      }
      if (path.endsWith("/privacy-settings")) {
        return Promise.resolve({ allowMatchmakingDiscovery: false });
      }
      return Promise.reject(
        new ApiError({ code: "NOT_FOUND", httpStatus: 404 }),
      );
    });
    mockClient.put.mockImplementation((path: string) => {
      if (path.endsWith("/matchmaking/profile")) profileExists = true;
      return Promise.resolve({});
    });
    mockClient.post.mockImplementation((path: string, body: unknown) => {
      if (path.endsWith("/profile/photos")) {
        const { mediaId } = body as { mediaId: string };
        return Promise.resolve(galleryOf([ownPhoto("photo-1", 0, { mediaId })]));
      }
      return Promise.resolve({});
    });
  }

  const continueWizard = async () => {
    await fireEvent.press(screen.getByLabelText("Continue"));
  };

  it("walks the guided steps, validates required answers, then saves the draft", async () => {
    mockSetupGets();
    await mount(<SetupScreen />);

    // Step 1 — gender cards. Continue stays disabled until a card is picked.
    expect(
      await screen.findByLabelText("Profile question 1 of 15"),
    ).toBeTruthy();
    expect(screen.getByText("Which gender do you identify with?")).toBeTruthy();
    expect(
      screen.getByLabelText("Continue").props.accessibilityState.disabled,
    ).toBe(true);
    await fireEvent.press(screen.getByLabelText("Woman"));
    expect(
      screen.getByLabelText("Continue").props.accessibilityState.disabled,
    ).toBe(false);
    await continueWizard();

    // Step 2 — alias is required.
    expect(
      await screen.findByLabelText("Profile question 2 of 15"),
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Continue").props.accessibilityState.disabled,
    ).toBe(true);
    await fireEvent.changeText(
      screen.getByLabelText("Nickname (required)"),
      "Moon",
    );
    expect(
      screen.getByLabelText("Continue").props.accessibilityState.disabled,
    ).toBe(false);
    await continueWizard();

    // Step 3 — avatars, those drawn for the chosen gender first.
    expect(
      await screen.findByLabelText("Profile question 3 of 15"),
    ).toBeTruthy();
    expect(
      screen
        .getAllByLabelText(/^Avatar: /)
        .map((option) => option.props.accessibilityLabel),
    ).toEqual(["Avatar: Headscarf", "Avatar: Curly hair"]);
    await fireEvent.press(screen.getByLabelText("Avatar: Headscarf"));
    await continueWizard();

    // Step 4 — intention cards.
    expect(
      await screen.findByLabelText("Profile question 4 of 15"),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Marriage"));
    await continueWizard();

    // Step 5 — marital status (7 options → opens the option sheet).
    expect(
      await screen.findByLabelText("Profile question 5 of 15"),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Marital status: choose"));
    await fireEvent.press(await screen.findByLabelText("Never married"));
    await continueWizard();

    // Step 6 — children.
    expect(
      await screen.findByLabelText("Profile question 6 of 15"),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Have children: No"));
    await fireEvent.press(
      screen.getByLabelText("Would you like children?: Unsure"),
    );
    await continueWizard();

    // Steps 7–9 — timeline, distance toggles, origin pickers.
    await continueWizard();
    await continueWizard();

    // Step 9 — nationality is a searchable dropdown.
    expect(
      await screen.findByLabelText("Profile question 9 of 15"),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Nationality" }));
    await fireEvent.press(await screen.findByRole("radio", { name: "Ethiopia" }));
    await continueWizard();

    // Back navigation preserves earlier answers.
    expect(
      await screen.findByLabelText("Profile question 10 of 15"),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(
      await screen.findByLabelText("Profile question 9 of 15"),
    ).toBeTruthy();
    // The closed picker still shows the selected nationality.
    expect(
      screen.getByRole("button", { name: "Nationality" }).props
        .accessibilityValue.text,
    ).toBe("Ethiopia");
    await continueWizard();

    // Faith, work, body and habits lead into the shared-profile questions.
    for (let i = 0; i < 4; i++) await continueWizard();
    expect(
      await screen.findByLabelText("Profile question 14 of 15"),
    ).toBeTruthy();
    // The dating bio starts empty; the main bio is copied only when asked.
    expect(screen.getByLabelText("Dating bio").props.value).toBe("");
    await fireEvent.press(screen.getByLabelText("Start from my Diasporum bio"));
    expect(screen.getByLabelText("Dating bio").props.value).toBe(
      "Existing story",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Dating bio"),
      "A new story",
    );
    await continueWizard();
    await fireEvent.press(screen.getByLabelText("Your interests: Travel"));
    await fireEvent.press(screen.getByLabelText("Your languages: English"));
    await continueWizard();
    await fireEvent.changeText(screen.getByLabelText("City"), "Porto");
    await continueWizard();
    expect(await screen.findByLabelText("Step 3 of 5")).toBeTruthy();
    await continueWizard();
    await continueWizard();
    expect(await screen.findByLabelText("Step 4 of 5")).toBeTruthy();
    expect(screen.getByText("Ready for your next chapter?")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Save and set preferences"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profile",
        expect.objectContaining({
          status: "DRAFT",
          anonymousAlias: "Moon",
          avatarKey: "f01",
          bio: "A new story",
          // No photo was added, so the avatar is what people see.
          photosPublic: false,
          showRealName: false,
          genderKey: "FEMALE",
          nationalityCountryId: "c1",
          hasChildren: false,
          wantsChildren: "UNSURE",
          maritalStatus: "NEVER_MARRIED",
          relationshipIntention: "MARRIAGE",
        }),
        { authenticated: true },
      ),
    );
    // The main Diasporum bio is left alone.
    expect(mockUpdateProfile).toHaveBeenCalledWith({
      city: "Porto",
      currentCountryId: "c1",
    });
    expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/me/profile/compatibility",
      { interestIds: ["i1"], languageIds: ["l1"] },
      { authenticated: true },
    );
    expect(await screen.findByLabelText("Step 5 of 5")).toBeTruthy();
    expect(screen.getByText("Who would you like to meet?")).toBeTruthy();
  }, 20000);

  it("attaches uploaded photos through the gallery endpoints — never via the profile body", async () => {
    mockSetupGets();
    jest
      .mocked(pickAndUploadMatchmakingPhotos)
      .mockResolvedValue([{ assetId: "media-1", localUri: "file://p.jpg" }]);
    await mount(<SetupScreen />);

    await screen.findByLabelText("Profile question 1 of 15");
    await fireEvent.press(screen.getByLabelText("Woman"));
    await continueWizard();
    await fireEvent.changeText(
      screen.getByLabelText("Nickname (required)"),
      "Moon",
    );
    for (let i = 0; i < 15; i++) await continueWizard();

    // The photos step persists the draft first so gallery endpoints have a row.
    expect(await screen.findByLabelText("Step 3 of 5")).toBeTruthy();
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profile",
        expect.objectContaining({ status: "DRAFT" }),
        { authenticated: true },
      ),
    );
    await fireEvent.press(await screen.findByLabelText("Add photo"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profile/photos",
        { mediaId: "media-1" },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText(/^1 of 6 photos/)).toBeTruthy();
    const profileBody = mockClient.put.mock.calls.find(
      (call) => call[0] === "/api/v1/matchmaking/profile",
    )?.[1];
    expect(profileBody).not.toHaveProperty("photoMediaId");
    expect(profileBody).not.toHaveProperty("blurredPhotoMediaId");
  });

  it("validates the optional height input in place", async () => {
    mockSetupGets();
    await mount(<SetupScreen />);
    await screen.findByLabelText("Profile question 1 of 15");
    await fireEvent.press(screen.getByLabelText("Man"));
    await continueWizard();
    await fireEvent.changeText(
      screen.getByLabelText("Nickname (required)"),
      "Sun",
    );
    for (let i = 0; i < 10; i++) await continueWizard();

    // Step 12 — invalid height blocks Continue with an inline message.
    expect(
      await screen.findByLabelText("Profile question 12 of 15"),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Height"), "999");
    expect(
      await screen.findByText(
        "Height must be a whole number between 80 and 250 cm.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText("Continue").props.accessibilityState.disabled,
    ).toBe(true);

    await fireEvent.changeText(screen.getByLabelText("Height"), "172");
    await continueWizard();
    expect(
      await screen.findByLabelText("Profile question 13 of 15"),
    ).toBeTruthy();
  });

  it("resumes at preferences after the profile stage and can navigate back", async () => {
    mockSetupGets();
    const setupGet = mockClient.get.getMockImplementation();
    mockClient.get.mockImplementation((path: string) =>
      path.endsWith("/matchmaking/profile")
        ? Promise.resolve(ownProfile)
        : setupGet?.(path),
    );
    jest.mocked(loadWizardDraft).mockResolvedValue({
      step: 18,
      stepKey: "participation",
      request: profileRequestFrom(ownProfile, wizardReferences),
      profileSaved: true,
    });

    await mount(<SetupScreen />);
    expect(await screen.findByLabelText("Step 5 of 5")).toBeTruthy();
    expect(screen.queryByText("Which gender do you identify with?")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Back"));
    expect(
      await screen.findByText("Ready for your next chapter?"),
    ).toBeTruthy();
    expect(screen.getByLabelText("Step 4 of 5")).toBeTruthy();
  });
});

describe("Profile preview and activation", () => {
  it("shows the server preview before explicitly opting in and activating", async () => {
    mockRouteParams = { activate: "true" };
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/matchmaking/profile"))
        return Promise.resolve(ownProfile);
      if (path.endsWith("/matchmaking/preferences")) {
        return Promise.resolve({
          userId: "u1",
          minAge: 18,
          maxAge: 110,
          maxDistanceKm: null,
          showVerifiedOnly: false,
          hasChildrenPreference: "ANY",
          wantsChildrenPreference: "ANY",
          religionIds: [],
          languageIds: [],
          communityIds: [],
        });
      }
      if (path.endsWith("/reference-data"))
        return Promise.resolve(wizardReferences);
      if (path.endsWith("/matchmaking/profile/preview"))
        return Promise.resolve(candidate);
      return Promise.reject(new Error("unexpected " + path));
    });
    mockClient.put.mockResolvedValue({});
    mockClient.patch.mockResolvedValue({ allowMatchmakingDiscovery: true });
    await mount(<PreferencesScreen />);
    fireEvent(await screen.findByLabelText("Minimum age"), "valueChange", 26);
    await fireEvent.press(
      await screen.findByLabelText("Save and preview profile"),
    );
    expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/matchmaking/preferences",
      expect.objectContaining({ minAge: 26 }),
      { authenticated: true },
    );
    expect(await screen.findByLabelText("Activate my profile")).toBeTruthy();
    expect(mockClient.patch).not.toHaveBeenCalled();
    expect(mockClient.put).not.toHaveBeenCalledWith(
      "/api/v1/matchmaking/profile",
      expect.anything(),
      expect.anything(),
    );
    await fireEvent.press(screen.getByLabelText("Activate my profile"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profile",
        expect.objectContaining({ status: "ACTIVE" }),
        { authenticated: true },
      ),
    );
    expect(mockClient.patch).toHaveBeenCalledWith(
      "/api/v1/me/privacy-settings",
      { allowMatchmakingDiscovery: true },
      { authenticated: true },
    );
    expect(jest.mocked(router.replace)).toHaveBeenCalledWith(
      "/(app)/matchmaking",
    );
  });
});

describe("Dating privacy and preferences", () => {
  function mockPreferenceGets(own: MatchmakingProfile = ownProfile) {
    mockCommunities = [
      { id: "c-home", name: "Ethiopians in the UK" },
      { id: "c-two", name: "Habesha in London" },
    ];
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/matchmaking/profile"))
        return Promise.resolve(own);
      if (path.endsWith("/matchmaking/preferences"))
        return Promise.resolve({
          userId: "u1",
          minAge: 24,
          maxAge: 40,
          maxDistanceKm: 75,
          showVerifiedOnly: true,
          hasChildrenPreference: "ANY",
          wantsChildrenPreference: "YES",
          religionIds: [],
          languageIds: [],
          communityIds: [],
        });
      if (path.endsWith("/reference-data"))
        return Promise.resolve(wizardReferences);
      if (path.endsWith("/privacy-settings"))
        return Promise.resolve({ allowMatchmakingDiscovery: true });
      if (path.endsWith("/compatibility"))
        return Promise.resolve(compatibility);
      return Promise.reject(
        new ApiError({ code: "NOT_FOUND", httpStatus: 404 }),
      );
    });
    mockClient.put.mockResolvedValue({});
    mockClient.patch.mockResolvedValue({});
  }

  const savedPreferences = () =>
    mockClient.put.mock.calls.filter((call) => call[0] === "/api/v1/matchmaking/preferences");

  it("shows visibility, joined communities, privacy and filters from the server", async () => {
    mockPreferenceGets();
    await mount(<PreferencesScreen />);

    expect(await screen.findByText("Visible in dating")).toBeTruthy();
    expect(screen.getByLabelText("Ethiopians in the UK").props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true }),
    );
    expect(screen.getByLabelText("Habesha in London").props.accessibilityState).toEqual(
      expect.objectContaining({ checked: false }),
    );
    expect(screen.getByText(/only seen by — members of communities you both chose\. You discover men/)).toBeTruthy();
    expect(screen.getByText("You appear as “Moon”.")).toBeTruthy();
    // Nothing to show to everyone without a photo.
    expect(
      screen.getByLabelText("Show my photos to everyone").props
        .accessibilityState.disabled,
    ).toBe(true);
    expect(screen.getByText(/^Add a photo first/)).toBeTruthy();
    expect(screen.getByText("24–40")).toBeTruthy();
    expect(screen.getByText("75 km")).toBeTruthy();
    expect(screen.queryByText(/verified/i)).toBeNull();
  });

  it("saves a community straight away and never keeps the last one unticked", async () => {
    mockPreferenceGets();
    await mount(<PreferencesScreen />);

    await fireEvent.press(await screen.findByLabelText("Ethiopians in the UK"));
    expect(await screen.findByText(/Keep at least one community/)).toBeTruthy();
    expect(savedPreferences()).toHaveLength(0);

    await fireEvent.press(screen.getByLabelText("Habesha in London"));
    await waitFor(() => expect(savedPreferences()).toHaveLength(1));
    expect(savedPreferences()[0][1]).toEqual(
      expect.objectContaining({ communityIds: ["c-home", "c-two"], showVerifiedOnly: false }),
    );
  });

  it("changes photo, name and city privacy on the profile and visibility on privacy settings", async () => {
    const own = { ...ownProfile, photos: [ownPhoto("p1")] };
    mockPreferenceGets(own);
    mockClient.put.mockImplementation((path: string, body: object) =>
      Promise.resolve(
        path.endsWith("/matchmaking/profile") ? { ...own, ...body } : {},
      ),
    );
    await mount(<PreferencesScreen />);
    await screen.findByText("Visible in dating");
    const savedProfile = (changes: object) =>
      waitFor(() =>
        expect(mockClient.put).toHaveBeenLastCalledWith(
          "/api/v1/matchmaking/profile",
          expect.objectContaining({ bio: "Dating story", ...changes }),
          { authenticated: true },
        ),
      );

    await fireEvent.press(screen.getByLabelText("Show my photos to everyone"));
    await savedProfile({ photosPublic: true, showRealName: false });
    await fireEvent.press(screen.getByLabelText("Show my real name"));
    await savedProfile({ photosPublic: true, showRealName: true });
    await fireEvent.press(screen.getByLabelText("Show my city"));
    await savedProfile({ showCity: false });
    await fireEvent.press(screen.getByLabelText("Visible in dating"));
    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/me/privacy-settings",
        { allowMatchmakingDiscovery: false },
        { authenticated: true },
      ),
    );
  });

  it("confirms, then resets and saves the defaults", async () => {
    mockPreferenceGets();
    await mount(<PreferencesScreen />);
    await screen.findByText("Visible in dating");

    await fireEvent.press(screen.getByLabelText("More options"));
    await fireEvent.press(await screen.findByLabelText("Reset to defaults"));
    expect(savedPreferences()).toHaveLength(0);
    await fireEvent.press(await screen.findByLabelText("Confirm reset"));

    await waitFor(() =>
      expect(savedPreferences()[0]?.[1]).toEqual(
        expect.objectContaining({ minAge: 18, maxAge: 110, maxDistanceKm: null, communityIds: [] }),
      ),
    );
  });
});

describe("Matchmaking pagination", () => {
  type ItemPage = { items: { id: string }[]; nextCursor: string | null };
  type ItemFetcher = (cursor?: string) => Promise<ItemPage>;

  it("uses the opaque cursor and deduplicates overlapping items", async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({
        items: [{ id: "one" }],
        nextCursor: "next-cursor",
      })
      .mockResolvedValueOnce({
        items: [{ id: "one" }, { id: "two" }],
        nextCursor: null,
      });
    const hook = await renderHook(() =>
      usePagedMatchmaking(
        fetcher,
        (item: { id: string }) => item.id,
        "Could not load.",
      ),
    );
    await waitFor(() => expect(hook.result.current.items).toHaveLength(1));

    await act(async () => {
      hook.result.current.loadMore();
    });
    await waitFor(() =>
      expect(hook.result.current.items.map((item) => item.id)).toEqual([
        "one",
        "two",
      ]),
    );
    expect(fetcher).toHaveBeenNthCalledWith(2, "next-cursor");
  });

  it("ignores a stale response after the fetcher changes", async () => {
    let resolveOld!: (page: {
      items: { id: string }[];
      nextCursor: null;
    }) => void;
    const oldFetch: ItemFetcher = jest.fn(
      () =>
        new Promise<ItemPage>((resolve) => {
          resolveOld = resolve;
        }),
    );
    const newFetch: ItemFetcher = jest.fn(async () => ({
      items: [{ id: "new" }],
      nextCursor: null,
    }));
    const hook = await renderHook(
      ({ fetcher }: { fetcher: ItemFetcher }) =>
        usePagedMatchmaking(
          fetcher,
          (item: { id: string }) => item.id,
          "Could not load.",
        ),
      { initialProps: { fetcher: oldFetch } },
    );
    await act(async () => {
      hook.rerender({ fetcher: newFetch });
    });
    await act(async () => {
      resolveOld({ items: [{ id: "old" }], nextCursor: null });
    });
    await waitFor(() =>
      expect(hook.result.current.items.map((item) => item.id)).toEqual(["new"]),
    );
    expect(newFetch).toHaveBeenCalled();
  });

  it("reconciles instead of restoring a candidate removed during pagination", async () => {
    let resolvePage!: (page: {
      items: { id: string }[];
      nextCursor: null;
    }) => void;
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({ items: [{ id: "one" }], nextCursor: "next" })
      .mockImplementationOnce(
        () =>
          new Promise<{ items: { id: string }[]; nextCursor: null }>(
            (resolve) => {
              resolvePage = resolve;
            },
          ),
      )
      .mockResolvedValueOnce({ items: [{ id: "two" }], nextCursor: null });
    const hook = await renderHook(() =>
      usePagedMatchmaking(
        fetcher,
        (item: { id: string }) => item.id,
        "Could not load.",
      ),
    );
    await waitFor(() => expect(hook.result.current.items).toHaveLength(1));
    await act(async () => {
      hook.result.current.loadMore();
    });
    await waitFor(() => expect(hook.result.current.loadingMore).toBe(true));
    await act(async () => {
      hook.result.current.remove("one");
    });
    await act(async () => {
      resolvePage({ items: [{ id: "one" }, { id: "two" }], nextCursor: null });
    });
    await waitFor(() =>
      expect(hook.result.current.items.map((item) => item.id)).toEqual(["two"]),
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("retains loaded items and retries a failed next page", async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({ items: [{ id: "one" }], nextCursor: "next" })
      .mockRejectedValueOnce(ApiError.networkError(new Error("offline")))
      .mockResolvedValueOnce({ items: [{ id: "two" }], nextCursor: null });
    const hook = await renderHook(() =>
      usePagedMatchmaking(
        fetcher,
        (item: { id: string }) => item.id,
        "Could not load.",
      ),
    );
    await waitFor(() => expect(hook.result.current.items).toHaveLength(1));
    await act(async () => {
      hook.result.current.loadMore();
    });
    await waitFor(() => expect(hook.result.current.error).toBeTruthy());
    expect(hook.result.current.items.map((item) => item.id)).toEqual(["one"]);
    await act(async () => {
      hook.result.current.retry();
    });
    await waitFor(() =>
      expect(hook.result.current.items.map((item) => item.id)).toEqual([
        "one",
        "two",
      ]),
    );
    expect(fetcher).toHaveBeenNthCalledWith(3, "next");
  });
});

describe("Shared profile and recovery", () => {
  it("confirms saved adulthood explicitly and rechecks entry", async () => {
    let confirmed = false;
    mockClient.get.mockImplementation(() =>
      Promise.resolve(
        eligibility({
          reason: confirmed ? "NO_PROFILE" : "AGE_CONFIRMATION_REQUIRED",
          adult: confirmed,
        }),
      ),
    );
    mockClient.post.mockImplementation(() => {
      confirmed = true;
      return Promise.resolve({ confirmed: true });
    });
    await mount(<MatchmakingEntryScreen />);
    await fireEvent.press(
      await screen.findByLabelText("I confirm I am 18 or older"),
    );
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/me/profile/age-confirmation",
      { confirmed: true },
      { authenticated: true },
    );
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(await screen.findByText("Find meaningful connections")).toBeTruthy();
  });

  it("retains changes after partial shared-profile save failure and retries", async () => {
    mockClient.get.mockResolvedValue(compatibility);
    mockClient.put
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(compatibility);
    const hook = await renderHook(useSharedProfileForm);
    await waitFor(() =>
      expect(hook.result.current.catalog).toEqual(compatibility),
    );
    await act(async () => hook.result.current.change({ city: "Porto" }));
    await act(async () => {
      expect(await hook.result.current.save()).toBe(false);
    });
    expect(hook.result.current.dirty).toBe(true);
    expect(hook.result.current.form.city).toBe("Porto");
    await act(async () => {
      expect(await hook.result.current.save()).toBe(true);
    });
    expect(hook.result.current.dirty).toBe(false);
  });

  it("does not submit coordinates without foreground permission", async () => {
    mockClient.get.mockResolvedValue(compatibility);
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValue({ granted: false } as never);
    const hook = await renderHook(useSharedProfileForm);
    await waitFor(() =>
      expect(hook.result.current.catalog).toEqual(compatibility),
    );
    await act(async () => {
      await hook.result.current.locate();
    });
    expect(mockClient.put).not.toHaveBeenCalled();
    expect(hook.result.current.error).toContain("permission was declined");
  });

  it("migrates valid legacy drafts and strips protected fields", async () => {
    const storage = jest.requireActual(
      "@/features/matchmaking/utils/wizard-progress",
    ) as typeof import("@/features/matchmaking/utils/wizard-progress");
    jest.spyOn(SecureStore, "getItemAsync").mockResolvedValue(
      JSON.stringify({
        step: 13,
        request: {
          status: "DRAFT",
          genderKey: "FEMALE",
          anonymousAlias: "Moon",
          blurPhotosUntilMatch: true,
          hideNameUntilMatch: true,
          avatarKey: "f01",
          verificationStatus: "VERIFIED",
          userId: "someone-else",
        },
      }),
    );
    const draft = await storage.loadWizardDraft("legacy-user");
    expect(draft?.stepKey).toBe("privacy");
    expect(draft?.request).not.toHaveProperty("verificationStatus");
    expect(draft?.request).not.toHaveProperty("userId");
    expect(draft?.request).not.toHaveProperty("blurPhotosUntilMatch");
    expect(draft?.request.avatarKey).toBe("f01");
  });

  it("serializes a pending save before clearing the same user draft", async () => {
    const storage = jest.requireActual(
      "@/features/matchmaking/utils/wizard-progress",
    ) as typeof import("@/features/matchmaking/utils/wizard-progress");
    let release!: () => void;
    const writing = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = jest
      .spyOn(SecureStore, "setItemAsync")
      .mockReturnValue(writing);
    const clear = jest
      .spyOn(SecureStore, "deleteItemAsync")
      .mockResolvedValue();
    const save = storage.saveWizardDraft("queue-user", {
      step: 0,
      request: {} as never,
    });
    const clearing = storage.clearWizardDraft("queue-user");
    await Promise.resolve();
    expect(write).toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    release();
    await Promise.all([save, clearing]);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe("Match detail continuity", () => {
  it("confirms unmatch, closes chat entry, and removes the active badge", async () => {
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/reference-data")) return Promise.resolve(references);
      if (path.endsWith("/matches/match-1")) return Promise.resolve(match);
      return Promise.reject(new Error("unexpected " + path));
    });
    mockClient.post.mockResolvedValue({
      ...match,
      status: "UNMATCHED",
      conversationId: null,
      closedAt: "2026-11-02T10:00:00Z",
    });

    await mount(<MatchDetailScreen />);
    expect(await screen.findByTestId("matched-badge")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Unmatch"));
    expect(mockClient.post).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Confirm unmatch"));

    await waitFor(() =>
      expect(screen.queryByTestId("matched-badge")).toBeNull(),
    );
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/matches/match-1/unmatch",
      {},
      { authenticated: true },
    );
    expect(screen.queryByLabelText("Open chat")).toBeNull();
  });
});

describe("Own profile, editing and settings", () => {
  beforeEach(() => {
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/api/v1/matchmaking/profile"))
        return Promise.resolve(ownProfile);
      if (path.endsWith("/reference-data"))
        return Promise.resolve(wizardReferences);
      if (path.endsWith("/privacy-settings"))
        return Promise.resolve({ allowMatchmakingDiscovery: true });
      if (path.endsWith("/profile/compatibility"))
        return Promise.resolve(compatibility);
      if (path.endsWith("/unread-count")) return Promise.resolve({ total: 0 });
      return Promise.resolve({ items: [], nextCursor: null });
    });
    mockClient.patch.mockResolvedValue({ allowMatchmakingDiscovery: false });
  });

  it("opens the owner profile on Details with account actions and dating navigation", async () => {
    await mount(<OwnProfileScreen />);

    expect(await screen.findByText("u1@test.com")).toBeTruthy();
    // The header is what others see: nickname and avatar, not the account.
    expect(screen.getByText(/^Moon, \d+$/)).toBeTruthy();
    expect(screen.getByLabelText("Your avatar")).toBeTruthy();
    expect(screen.getByText("People see your avatar")).toBeTruthy();
    expect(screen.getByText("Lisbon, Ethiopia")).toBeTruthy();
    expect(screen.getByLabelText("Dating navigation")).toBeTruthy();
    expect(screen.getByLabelText("Edit")).toBeTruthy();
    expect(screen.getByLabelText("Settings")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Bio tab"));
    expect(await screen.findByText("Dating story")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Settings"));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith(
      "/(app)/matchmaking/settings",
    );
  });

  it("edits avatar, nickname and bio first and keeps changes in the form", async () => {
    await mount(<EditProfileScreen />);

    expect(await screen.findByText("Your avatar")).toBeTruthy();
    expect(screen.getByText("Nickname and bio")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Avatar: Curly hair"));
    expect(
      screen.getByLabelText("Avatar: Curly hair").props.accessibilityState
        .checked,
    ).toBe(true);
    expect(screen.getByLabelText("Profile completion")).toBeTruthy();
    expect(screen.getByLabelText("Save Changes")).toBeTruthy();
    const bio = screen.getByLabelText("Dating bio");
    await fireEvent.changeText(bio, "Updated bio");
    expect(screen.getByLabelText("Dating bio").props.value).toBe("Updated bio");
    expect(await screen.findByText("11/500")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("Details tab"));
    expect(await screen.findByText("You")).toBeTruthy();
    expect(screen.getByText("Background")).toBeTruthy();
    expect(screen.getByText("Relationship")).toBeTruthy();
  });

  it("changes a detail in its sheet and saves it with the profile", async () => {
    mockClient.put.mockResolvedValue(ownProfile);
    await mount(<EditProfileScreen />);
    await fireEvent.press(await screen.findByLabelText("Details tab"));

    await fireEvent.press(await screen.findByLabelText("Religion, Not set"));
    await fireEvent.press(await screen.findByText("Orthodox"));
    expect(await screen.findByLabelText("Religion, Orthodox")).toBeTruthy();

    // An impossible height can't be confirmed; a real one can.
    await fireEvent.press(screen.getByLabelText("Height (cm), 170"));
    const field = await screen.findByDisplayValue("170");
    await fireEvent.changeText(field, "20");
    expect(
      screen.getByLabelText("Done").props.accessibilityState.disabled,
    ).toBe(true);
    await fireEvent.changeText(screen.getByDisplayValue("20"), "172");
    await fireEvent.press(screen.getByLabelText("Done"));
    expect(screen.getByLabelText("Height (cm), 172")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Save Changes"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profile",
        expect.objectContaining({ religionId: "r1", heightCm: 172 }),
        { authenticated: true },
      ),
    );
  });

  it("asks before deleting the dating profile", async () => {
    mockClient.delete.mockResolvedValue(undefined);
    await mount(<MatchmakingSettingsScreen />);

    const row = await screen.findByLabelText("Delete dating profile");
    await fireEvent.press(row);
    await fireEvent.press(screen.getByLabelText("Cancel"));
    expect(screen.queryByLabelText("Delete profile")).toBeNull();
    expect(mockClient.delete).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Delete dating profile"));
    await fireEvent.press(screen.getByLabelText("Delete profile"));
    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profile",
        { authenticated: true },
      ),
    );
    await waitFor(() =>
      expect(jest.mocked(router.replace)).toHaveBeenCalledWith(
        "/(app)/matchmaking",
      ),
    );
  });

  it("groups settings by status and discovery and saves the discovery toggle", async () => {
    await mount(<MatchmakingSettingsScreen />);

    expect(await screen.findByText("Profile status")).toBeTruthy();
    expect(screen.getByText("Your dating profile")).toBeTruthy();
    expect(screen.getByText("Discovery & privacy")).toBeTruthy();
    await act(async () => {
      fireEvent(screen.getByLabelText("Allow discovery"), "valueChange", false);
    });

    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/me/privacy-settings",
        { allowMatchmakingDiscovery: false },
        { authenticated: true },
      ),
    );
    fireEvent.press(screen.getByLabelText("Dating preferences"));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith(
      "/(app)/matchmaking/preferences",
    );
  });
});

const AUTH = { authenticated: true };

describe("Safety actions, blocked members and photo gallery", () => {
  function mockCandidate() {
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/api/v1/matchmaking/profiles/u2"))
        return Promise.resolve(candidate);
      if (path.endsWith("/reference-data")) return Promise.resolve(references);
      return Promise.resolve({ items: [], nextCursor: null });
    });
  }

  it("sends a profile report only after a reason is chosen", async () => {
    mockCandidate();
    mockClient.post.mockResolvedValue({ id: "report-1" });
    await mount(<CandidateProfileScreen />);
    await fireEvent.press(
      await screen.findByLabelText("Profile safety options"),
    );
    await fireEvent.press(await screen.findByLabelText("Report member"));

    expect(
      screen.getByLabelText("Send report").props.accessibilityState?.disabled,
    ).toBe(true);
    await fireEvent.press(screen.getByLabelText("Report reason: choose"));
    await fireEvent.press(
      await screen.findByLabelText("Report reason: Harassment"),
    );
    await fireEvent.changeText(
      screen.getByLabelText("What happened? (optional)"),
      "Rude messages",
    );
    await fireEvent.press(screen.getByLabelText("Send report"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profiles/u2/report",
        { reason: "HARASSMENT", details: "Rude messages" },
        AUTH,
      ),
    );
    expect(
      await screen.findByText("Report sent. Your identity is kept private."),
    ).toBeTruthy();
  });

  it("blocks a candidate only after confirmation", async () => {
    mockCandidate();
    mockClient.post.mockResolvedValue({ blocked: true });
    await mount(<CandidateProfileScreen />);
    await fireEvent.press(
      await screen.findByLabelText("Profile safety options"),
    );
    await fireEvent.press(await screen.findByLabelText("Block member"));
    expect(mockClient.post).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText("Confirm block"));

    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/matchmaking/blocks/u2",
        {},
        AUTH,
      ),
    );
  });

  it("reports and blocks from a match without sending empty details", async () => {
    mockClient.get.mockImplementation((path: string) => {
      if (path.endsWith("/reference-data")) return Promise.resolve(references);
      if (path.endsWith("/matches/match-1")) return Promise.resolve(match);
      return Promise.reject(new Error("unexpected " + path));
    });
    mockClient.post.mockResolvedValue({ id: "report-1" });
    await mount(<MatchDetailScreen />);

    await fireEvent.press(await screen.findByLabelText("Report member"));
    await fireEvent.press(screen.getByLabelText("Report reason: choose"));
    await fireEvent.press(await screen.findByLabelText("Report reason: Spam"));
    await fireEvent.press(screen.getByLabelText("Send report"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/matchmaking/matches/match-1/report",
        { reason: "SPAM" },
        AUTH,
      ),
    );

    await fireEvent.press(screen.getByLabelText("Block member"));
    await fireEvent.press(screen.getByLabelText("Confirm block"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/matchmaking/blocks/u2",
        {},
        AUTH,
      ),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("Block member")).toBeNull(),
    );
  });

  it("lists blocked members and unblocks one", async () => {
    mockClient.get.mockResolvedValue({
      items: [
        { id: "u3", username: "sam", displayName: "Sam" },
        { id: "u4", username: null, displayName: "Lia" },
      ],
    });
    mockClient.delete.mockResolvedValue(undefined);
    await mount(<BlockedUsersScreen />);

    expect(await screen.findByText("@sam")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/matchmaking/blocked",
      AUTH,
    );
    await fireEvent.press(screen.getByLabelText("Unblock Sam"));

    await waitFor(() => expect(screen.queryByText("Sam")).toBeNull());
    expect(mockClient.delete).toHaveBeenCalledWith(
      "/api/v1/matchmaking/blocks/u3",
      AUTH,
    );
    expect(screen.getByText("Lia")).toBeTruthy();
  });

  it("keeps a member listed when unblocking fails, then shows the empty state", async () => {
    mockClient.get.mockResolvedValue({
      items: [{ id: "u3", username: "sam", displayName: "Sam" }],
    });
    mockClient.delete
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(undefined);
    await mount(<BlockedUsersScreen />);

    await fireEvent.press(await screen.findByLabelText("Unblock Sam"));
    expect(
      await screen.findByText("The member could not be unblocked."),
    ).toBeTruthy();
    expect(screen.getByText("Sam")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Unblock Sam"));
    expect(await screen.findByText("No blocked members")).toBeTruthy();
  });

  it("sets the main photo and reorders through the gallery endpoints", async () => {
    const gallery = galleryOf([
      ownPhoto("p1", 0),
      ownPhoto("p2", 1),
      ownPhoto("p3", 2),
    ]);
    mockClient.get.mockResolvedValue(gallery);
    mockClient.put.mockResolvedValue(gallery);
    const onChange = jest.fn();
    await mount(
      <MatchmakingPhotoManager gallery={gallery} onChange={onChange} />,
    );
    // The profile response lacks the video limits, so it reads the gallery.
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));

    expect(
      screen.getAllByLabelText("Move photo earlier")[0].props.accessibilityState
        ?.disabled,
    ).toBe(true);
    await fireEvent.press(screen.getAllByLabelText("Make main photo")[0]);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(mockClient.put).toHaveBeenCalledWith(
      "/api/v1/matchmaking/profile/photos/p2/primary",
      {},
      AUTH,
    );

    await fireEvent.press(screen.getAllByLabelText("Move photo later")[0]);
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/matchmaking/profile/photos/order",
        { photoIds: ["p2", "p1", "p3"] },
        AUTH,
      ),
    );
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it("adds a short video within the server's limit, which cannot be the main photo", async () => {
    const before = galleryOf([ownPhoto("p1")]);
    const after = galleryOf([
      ownPhoto("p1"),
      ownPhoto("v1", 1, { kind: "VIDEO", durationMs: 9_000 }),
    ]);
    mockClient.get.mockResolvedValue(before);
    mockClient.post.mockResolvedValue(after);
    jest
      .mocked(pickAndUploadMatchmakingVideo)
      .mockResolvedValue({ assetId: "video-1", localUri: "file://v.mp4" });
    function Manager() {
      const [gallery, setGallery] = React.useState(before);
      return (
        <MatchmakingPhotoManager gallery={gallery} onChange={setGallery} />
      );
    }
    await mount(<Manager />);
    expect(
      screen.getByText(
        "1 of 6 photos · 0 of 2 videos, up to 60 seconds each",
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Add video"));

    expect(await screen.findByLabelText("Profile video 2")).toBeTruthy();
    expect(pickAndUploadMatchmakingVideo).toHaveBeenCalledWith(
      mockClient,
      60_000,
    );
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/matchmaking/profile/photos",
      { mediaId: "video-1" },
      AUTH,
    );
    expect(screen.queryByLabelText("Make main photo")).toBeNull();
  });
});
