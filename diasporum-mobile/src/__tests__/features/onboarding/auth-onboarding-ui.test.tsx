/**
 * Auth + onboarding screens against mocked auth flow, session and API client:
 * welcome, register → verify email, login, the three onboarding steps
 * (about you → your two countries → your community) and completion.
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import RegisterScreen from "@/app/(auth)/register";
import LoginScreen from "@/app/(auth)/login";
import WelcomeScreen from "@/app/(auth)/welcome";
import DetailsScreen from "@/app/(onboarding)/details";
import CommunityPreviewScreen from "@/app/(onboarding)/community-preview";
import CompleteScreen from "@/app/(onboarding)/complete";
import VerifyEmailScreen from "@/app/(auth)/verify-email";
import ForgotPasswordScreen from "@/app/(auth)/forgot-password";
import ResetPasswordScreen from "@/app/(auth)/reset-password";
import { StepIndicator } from "@/features/onboarding/components/onboarding-top-bar";
import { ApiError } from "@/core/api/api-error";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};
let mockParams: Record<string, string> = {};
const mockFlow = {
  state: { isLoading: false, error: null as string | null } as {
    isLoading: boolean;
    error: string | null;
    errorCode?: string | null;
  },
  register: jest.fn(),
  loginWithPassword: jest.fn(),
  loginWithGoogle: jest.fn(),
  loginWithApple: jest.fn(),
  clearError: jest.fn(),
};
const mockClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn(), put: jest.fn(), delete: jest.fn() };
const mockUpdateProfile = jest.fn();
const mockRefresh = jest.fn();
let mockProfile: Record<string, unknown> | null = null;

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));
// The globe itself needs Skia; the screens only tell it what to show.
jest.mock("@/features/globe/components/globe-canvas", () => ({ GlobeCanvas: () => null }));
// Screens leave the globe with a short animation; without motion they leave at once.
jest.mock("react-native-reanimated", () => ({
  ...jest.requireActual("react-native-reanimated/mock"),
  useReducedMotion: () => true,
}));
jest.mock("@/features/authentication/hooks/use-auth-flow", () => ({
  useAuthFlow: () => mockFlow,
}));
const mockAuth = {};
jest.mock("@/core/auth/auth-provider", () => ({ useAuth: () => mockAuth }));
jest.mock("@/core/api/api-client", () => ({ createApiClient: () => ({}) }));
const mockAuthApi = {
  verifyEmail: jest.fn(),
  resendVerification: jest.fn(),
  forgotPassword: jest.fn(),
  resetPassword: jest.fn(),
};
jest.mock("@/features/authentication/services/auth-api", () => ({ createAuthApi: () => mockAuthApi }));
jest.mock("@/features/authentication/services/provider-signin", () => ({
  isAppleSignInAvailable: async () => false,
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, refresh: mockRefresh, session: { profile: mockProfile } }),
}));
jest.mock("@/features/onboarding/hooks/use-onboarding", () => ({
  useOnboarding: () => ({
    session: { profile: mockProfile },
    updateProfile: mockUpdateProfile,
  }),
}));

const COUNTRIES = [
  { id: "er", name: "Eritrea", iso2: "ER", iso3: "ERI", demonym: "Eritrean", flagEmoji: "🇪🇷", active: true },
  { id: "et", name: "Ethiopia", iso2: "ET", iso3: "ETH", demonym: "Ethiopian", flagEmoji: "🇪🇹", active: true },
  { id: "gb", name: "United Kingdom", iso2: "GB", iso3: "GBR", demonym: "British", flagEmoji: "🇬🇧", active: true },
];

function wrap(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}>
      {ui}
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockProfile = null;
  mockFlow.state = { isLoading: false, error: null };
});

describe("Welcome", () => {
  it("offers email, Google and log in", async () => {
    await wrap(<WelcomeScreen />);
    expect(screen.getByText(/Find your people/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Sign up with email"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/register");
    // A tap leaves the page, so each link gets a fresh one.
    await screen.unmount();
    await wrap(<WelcomeScreen />);
    await fireEvent.press(screen.getByLabelText("Already have an account? Log in"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/login");
    await fireEvent.press(screen.getByLabelText("Continue with Google"));
    expect(mockFlow.loginWithGoogle).toHaveBeenCalled();
  });

  it("keeps the example communities away from screen readers", async () => {
    await wrap(<WelcomeScreen />);
    expect(screen.queryByText("Ethiopians in UK")).toBeNull();
    expect(screen.getByText("Ethiopians in UK", { includeHiddenElements: true })).toBeTruthy();
  });
});

describe("Register", () => {
  async function fill(email: string, password: string) {
    await fireEvent.changeText(screen.getByLabelText("Email"), email);
    await fireEvent.changeText(screen.getByLabelText("Password"), password);
  }

  it("asks only for an email and a password, or a provider", async () => {
    await wrap(<RegisterScreen />);
    // The name is asked once, in onboarding.
    expect(screen.queryByLabelText("Full name")).toBeNull();
    expect(screen.getByText(/By continuing you agree/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Continue with Google"));
    expect(mockFlow.loginWithGoogle).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Already have an account? Log in"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/login");
  });

  it("goes back to welcome when there is no history", async () => {
    await wrap(<RegisterScreen />);
    await fireEvent.press(screen.getByLabelText("Go back"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/welcome");
  });

  it("blocks weak passwords and shows the checklist state", async () => {
    await wrap(<RegisterScreen />);
    await fill("abel@example.com", "password");
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockFlow.register).not.toHaveBeenCalled();
    expect(screen.getByLabelText("A number: not met")).toBeTruthy();
    expect(screen.getByLabelText("A letter: met")).toBeTruthy();
  });

  it("registers and asks the user to verify their email", async () => {
    mockFlow.register.mockResolvedValue(true);
    await wrap(<RegisterScreen />);
    await fill(" abel@example.com ", "secret123");
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockFlow.register).toHaveBeenCalledWith(" abel@example.com ", "secret123");
    // Email verification is mandatory: no automatic sign-in.
    expect(mockFlow.loginWithPassword).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: "/(auth)/verify-email",
      params: { email: "abel@example.com" },
    });
  });

  it("skips the verify-email screen when the server signs the account in", async () => {
    mockFlow.register.mockResolvedValue("signed-in");
    await wrap(<RegisterScreen />);
    await fill("abel@example.com", "secret123");
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockFlow.register).toHaveBeenCalled();
    // The auth gate routes a signed-in account on to onboarding.
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("stays on the form when registration fails", async () => {
    mockFlow.register.mockResolvedValue(false);
    await wrap(<RegisterScreen />);
    await fill("abel@example.com", "secret123");
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});

describe("Verify email", () => {
  it("leads to log in once the link has been opened", async () => {
    mockParams = { email: "abel@example.com" };
    await wrap(<VerifyEmailScreen />);
    expect(screen.getByText(/abel@example.com/)).toBeTruthy();
    expect(screen.getByLabelText("Resend email")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("I\u2019ve verified \u2014 log in"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/login");
  });
});

describe("Email links", () => {
  it("confirms the address from the emailed link", async () => {
    mockParams = { token: "t1" };
    mockAuthApi.verifyEmail.mockResolvedValue(undefined);
    await wrap(<VerifyEmailScreen />);
    expect(await screen.findByText("Email verified")).toBeTruthy();
    expect(mockAuthApi.verifyEmail).toHaveBeenCalledWith("t1");
    await fireEvent.press(screen.getByLabelText("Continue to log in"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/login");
  });

  it("says so when the link is no longer valid", async () => {
    mockParams = { token: "old" };
    mockAuthApi.verifyEmail.mockRejectedValue(ApiError.fromHttpResponse(400, { code: "INVALID_TOKEN" }));
    await wrap(<VerifyEmailScreen />);
    expect(await screen.findByText("Link not valid")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("sends a reset link without saying whether the account exists", async () => {
    mockAuthApi.forgotPassword.mockResolvedValue(undefined);
    await wrap(<ForgotPasswordScreen />);
    expect(screen.getByLabelText("Send reset link").props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Email address"), " abel@example.com ");
    await fireEvent.press(screen.getByLabelText("Send reset link"));
    expect(mockAuthApi.forgotPassword).toHaveBeenCalledWith("abel@example.com");
    expect(await screen.findByText("Check your inbox")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Back to log in"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/login");
  });

  it("resets the password only when both entries match", async () => {
    mockParams = { token: "t2" };
    mockAuthApi.resetPassword.mockResolvedValue(undefined);
    await wrap(<ResetPasswordScreen />);
    await fireEvent.changeText(screen.getByLabelText("New password"), "secret123");
    await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "secret12");
    await fireEvent.press(screen.getByLabelText("Reset password"));
    expect(screen.getByText("Passwords do not match.")).toBeTruthy();
    expect(mockAuthApi.resetPassword).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "secret123");
    await fireEvent.press(screen.getByLabelText("Reset password"));
    expect(mockAuthApi.resetPassword).toHaveBeenCalledWith("t2", "secret123");
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/login");
  });

  it("asks for a new link when the token is missing", async () => {
    await wrap(<ResetPasswordScreen />);
    await fireEvent.press(screen.getByLabelText("Request a new link"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/forgot-password");
  });
});

describe("Login", () => {
  it("prefills the email param and submits", async () => {
    mockParams = { email: "abel@example.com" };
    await wrap(<LoginScreen />);
    expect(screen.getByLabelText("Email").props.value).toBe("abel@example.com");
    await fireEvent.changeText(screen.getByLabelText("Password"), "secret123");
    await fireEvent.press(screen.getByLabelText("Log in"));
    expect(mockFlow.loginWithPassword).toHaveBeenCalledWith("abel@example.com", "secret123");
  });

  it("keeps log in disabled until both fields are filled", async () => {
    await wrap(<LoginScreen />);
    expect(screen.getByLabelText("Log in").props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Email"), "abel@example.com");
    await fireEvent.changeText(screen.getByLabelText("Password"), "secret123");
    expect(screen.getByLabelText("Log in").props.accessibilityState.disabled).toBe(false);
  });

  it("links to forgot password, sign up and the providers", async () => {
    await wrap(<LoginScreen />);
    await fireEvent.press(screen.getByText("Forgot password?"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/forgot-password");
    await screen.unmount();
    await wrap(<LoginScreen />);
    await fireEvent.press(screen.getByLabelText("New here? Create an account"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/register");
    await fireEvent.press(screen.getByLabelText("Continue with Google"));
    expect(mockFlow.loginWithGoogle).toHaveBeenCalled();
  });

  it("sends an unverified account to the verification screen", async () => {
    mockParams = { email: "abel@example.com" };
    mockFlow.state = { isLoading: false, error: "Confirm your email address first.", errorCode: "EMAIL_NOT_VERIFIED" };
    await wrap(<LoginScreen />);
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: "/(auth)/verify-email",
      params: { email: "abel@example.com" },
    });
  });

  it("shows the flow error in a dismissible banner", async () => {
    mockFlow.state = { isLoading: false, error: "Wrong email or password." };
    await wrap(<LoginScreen />);
    await fireEvent.press(screen.getByRole("alert"));
    expect(mockFlow.clearError).toHaveBeenCalled();
  });
});

describe("Onboarding details (steps 1-2)", () => {
  beforeEach(() => {
    mockClient.get.mockImplementation(async (path: string) => {
      if (path.includes("/countries")) return { items: COUNTRIES };
      if (path.includes("/usernames/availability")) {
        const username = decodeURIComponent(path.split("username=")[1] ?? "");
        return { username, available: true, reason: "AVAILABLE" };
      }
      throw new Error(`unexpected GET ${path}`);
    });
  });

  const step = (n: number, label: string) => screen.getByLabelText(`Step ${n} of 3: ${label}`);
  const pressContinue = () => fireEvent.press(screen.getByLabelText("Continue"));
  const pressFind = () => fireEvent.press(screen.getByLabelText("Find my community"));
  const waitAvailable = (username: string) =>
    waitFor(() => expect(screen.getByText(`@${username} is available`)).toBeTruthy(), { timeout: 2000 });
  const tap = async (field: string, country: string) =>
    fireEvent.press(await screen.findByLabelText(`${field} ${country}`));

  it("asks name and username, then both countries, and saves them in one PATCH", async () => {
    mockUpdateProfile.mockResolvedValue(undefined);
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());

    // 1 — the username follows the name, with alternative chips.
    expect(step(1, "About you")).toBeTruthy();
    expect(screen.queryByLabelText("Go back")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Your name"), "Abel Tesfaye");
    expect(screen.getByLabelText("Username").props.value).toBe("abeltesfaye");
    await waitAvailable("abeltesfaye");
    await fireEvent.press(screen.getByLabelText("Use @abel_tesfaye"));
    await waitAvailable("abel_tesfaye");
    // A username the user picked no longer follows the name.
    await fireEvent.changeText(screen.getByLabelText("Your name"), "Abel T Tesfaye");
    expect(screen.getByLabelText("Username").props.value).toBe("abel_tesfaye");
    await pressContinue();

    // 2 — both countries on one screen.
    expect(step(2, "Your countries")).toBeTruthy();
    expect(screen.getByText(/once every 30 days/)).toBeTruthy();
    // The first answer brings up the tiles for the second question.
    await tap("I\u2019m from", "Ethiopia");
    await tap("I live in", "United Kingdom");
    expect(screen.getByLabelText("I\u2019m from: Ethiopia")).toBeTruthy();
    expect(screen.getByLabelText("I live in: United Kingdom")).toBeTruthy();
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    await pressFind();

    expect(mockUpdateProfile).toHaveBeenCalledTimes(1);
    expect(mockUpdateProfile).toHaveBeenCalledWith({
      displayName: "Abel T Tesfaye",
      username: "abel_tesfaye",
      originCountryId: "et",
      currentCountryId: "gb",
    });
    expect(mockRouter.push).toHaveBeenCalledWith("/(onboarding)/community-preview");
  });

  it("offers and checks a username for a name that is already known", async () => {
    mockProfile = { displayName: "Abel Tesfaye", username: null, originCountryId: null, currentCountryId: null };
    await wrap(<DetailsScreen />);
    expect(screen.getByLabelText("Username").props.value).toBe("abeltesfaye");
    await waitAvailable("abeltesfaye");
  });

  it("blocks each step until it is answered and goes back without losing answers", async () => {
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());

    await pressContinue();
    expect(screen.getByText("Tell us what to call you.")).toBeTruthy();
    expect(screen.getByText("Choose a username.")).toBeTruthy();
    expect(step(1, "About you")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Your name"), "Abel Tesfaye");
    await waitAvailable("abeltesfaye");
    await pressContinue();

    const find = () => screen.getByLabelText("Find my community").props.accessibilityState.disabled;
    expect(find()).toBe(true);
    await tap("I\u2019m from", "Ethiopia");
    expect(find()).toBe(true);
    expect(step(2, "Your countries")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Go back"));
    expect(screen.getByLabelText("Your name").props.value).toBe("Abel Tesfaye");
    expect(screen.getByLabelText("Username").props.value).toBe("abeltesfaye");
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it("moves on by itself once a username still being checked turns out free", async () => {
    let answer: (value: unknown) => void = () => {};
    mockClient.get.mockImplementation(async (path: string) =>
      path.includes("/countries") ? { items: COUNTRIES } : new Promise((resolve) => { answer = resolve; }),
    );
    await wrap(<DetailsScreen />);
    await fireEvent.changeText(screen.getByLabelText("Your name"), "Abel Tesfaye");
    await screen.findByText("Checking availability\u2026");
    await pressContinue();
    expect(step(1, "About you")).toBeTruthy();
    await act(async () => answer({ username: "abeltesfaye", available: true, reason: "AVAILABLE" }));
    expect(await screen.findByLabelText("Step 2 of 3: Your countries")).toBeTruthy();
  });

  it("offers to try again when the countries cannot load", async () => {
    mockProfile = { displayName: "Abel", username: "abel", originCountryId: null, currentCountryId: null };
    mockClient.get.mockRejectedValue(new Error("offline"));
    await wrap(<DetailsScreen />);
    await pressContinue();
    const retry = await screen.findByLabelText("Failed to load countries. Try again");
    mockClient.get.mockResolvedValue({ items: COUNTRIES });
    await fireEvent.press(retry);
    expect(await screen.findByLabelText("I\u2019m from Ethiopia")).toBeTruthy();
  });

  it("searches the country sheet by name or nationality and pins the current choice", async () => {
    mockProfile = { displayName: "Abel", username: "abel", originCountryId: null, currentCountryId: null };
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    await pressContinue();

    await fireEvent.press(screen.getByLabelText("I\u2019m from: not selected"));
    await fireEvent.changeText(screen.getByLabelText("Search country"), "british");
    expect(screen.getByLabelText("United Kingdom")).toBeTruthy();
    expect(screen.queryByLabelText("Ethiopia")).toBeNull();

    await fireEvent.changeText(screen.getByLabelText("Search country"), "zzz");
    expect(screen.getByText(/No countries match/)).toBeTruthy();

    // Not one of the tiles, so it joins them once picked.
    await fireEvent.changeText(screen.getByLabelText("Search country"), "eri");
    await fireEvent.press(screen.getByLabelText("Eritrea"));
    expect(screen.getByLabelText("I\u2019m from: Eritrea")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("I\u2019m from: Eritrea"));
    expect(screen.getByText("Your selection")).toBeTruthy();
    expect(screen.getByLabelText("Search country").props.value).toBe("");
  });

  it("does not resend unchanged details for an already complete profile", async () => {
    mockProfile = {
      displayName: "Abel", username: "abel", originCountryId: "et", currentCountryId: "gb",
    };
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    await pressContinue();
    await pressFind();
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith("/(onboarding)/community-preview");
  });

  it("opens the countries step when sent back from the community step", async () => {
    mockParams = { step: "countries" };
    mockProfile = { displayName: "Abel", username: "abel", originCountryId: "et", currentCountryId: "gb" };
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    expect(step(2, "Your countries")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Go back"));
    expect(step(1, "About you")).toBeTruthy();
  });

  it("still starts with the name when it is missing", async () => {
    mockParams = { step: "countries" };
    mockProfile = { displayName: null, username: null };
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    expect(step(1, "About you")).toBeTruthy();
  });

  it("returns to the first step when the save reports the username was taken", async () => {
    mockProfile = { displayName: "Abel", username: null, originCountryId: "et", currentCountryId: "gb" };
    mockUpdateProfile.mockRejectedValue(
      ApiError.fromHttpResponse(409, { code: "USERNAME_TAKEN", message: "taken" }),
    );
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    await fireEvent.changeText(screen.getByLabelText("Username"), "abel_t");
    await waitAvailable("abel_t");
    await pressContinue();
    await pressFind();

    expect(await screen.findByText("This username is taken.")).toBeTruthy();
    expect(step(1, "About you")).toBeTruthy();
  });
});

describe("Onboarding community (step 3)", () => {
  it("shows the home community and continues to completion", async () => {
    mockClient.get.mockResolvedValue({
      community: {
        id: "c1", name: "Ethiopians in the United Kingdom", slug: "et-gb",
        originCountryId: "et", destinationCountryId: "gb", description: null, active: true,
      },
      originCountry: COUNTRIES[1],
      destinationCountry: COUNTRIES[2],
    });
    await wrap(<CommunityPreviewScreen />);
    // Read out as one name, drawn on two lines.
    expect(await screen.findByLabelText("Ethiopians in the United Kingdom")).toBeTruthy();
    expect(screen.getByText("Ethiopians")).toBeTruthy();
    expect(screen.getByText("in the United Kingdom")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Join community"));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: "/(onboarding)/complete",
      params: { from: "ET", to: "GB" },
    });
  });

  it("lets a pair without a community start by reading others", async () => {
    mockClient.get.mockImplementation(async (path: string) => {
      if (path === "/api/v1/me/community-preview")
        throw ApiError.fromHttpResponse(404, { code: "COMMUNITY_NOT_FOUND" });
      if (path.includes("/countries")) return { items: COUNTRIES };
      return {
        items: [
          { id: "c9", name: "Ethiopians in Germany", originCountryId: "et", destinationCountryId: "de", description: null, active: true },
        ],
      };
    });
    mockProfile = { originCountryId: "et", currentCountryId: "gb" };
    mockClient.post.mockResolvedValue(undefined);
    mockRefresh.mockResolvedValue(undefined);
    await wrap(<CommunityPreviewScreen />);
    expect(await screen.findByText("Yours isn\u2019t open yet")).toBeTruthy();
    expect(screen.getByLabelText("Start reading").props.accessibilityState.disabled).toBe(true);

    expect(await screen.findByText("Your roots: Ethiopia")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Ethiopians in Germany"));
    await fireEvent.press(screen.getByLabelText("Start reading"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/me/onboarding/read-only",
        { communityIds: ["c9"], notifyMe: true },
        { authenticated: true },
      ),
    );
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/(tabs)");
  });

  it("offers a way back when no community exists for the pair", async () => {
    mockClient.get.mockImplementation(async (path: string) => {
      if (path === "/api/v1/me/community-preview") throw ApiError.fromHttpResponse(404, { code: "COMMUNITY_NOT_FOUND" });
      return { items: [] };
    });
    await wrap(<CommunityPreviewScreen />);
    expect(await screen.findByText("Yours isn\u2019t open yet")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Change my countries"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(onboarding)/details?step=countries");
  });
});

describe("Onboarding completion", () => {
  beforeEach(() => {
    mockClient.post.mockResolvedValue({
      membership: {},
      community: { id: "c1", name: "Ethiopians in the United Kingdom" },
    });
    mockRefresh.mockResolvedValue(undefined);
  });

  it("joins on mount, then celebrates", async () => {
    mockParams = { from: "ET", to: "GB" };
    await wrap(<CompleteScreen />);
    expect(await screen.findByText("You\u2019re in!")).toBeTruthy();
    expect(screen.getByText("Welcome to Ethiopians in the United Kingdom.")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText("Explore my community"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/(tabs)");
  });

  it("does not celebrate before the server has confirmed", async () => {
    mockClient.post.mockRejectedValueOnce(new Error("offline"));
    await wrap(<CompleteScreen />);
    expect(await screen.findByText("We couldn\u2019t join you just yet")).toBeTruthy();
    expect(screen.queryByText("You\u2019re in!")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(await screen.findByText("You\u2019re in!")).toBeTruthy();
  });

  it("can go straight to Edit profile", async () => {
    await wrap(<CompleteScreen />);
    await fireEvent.press(await screen.findByLabelText("Add a photo and bio"));
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/profile/edit");
  });
});

describe("StepIndicator", () => {
  it("announces the current step", async () => {
    await render(<StepIndicator current={2} />);
    expect(screen.getByLabelText("Step 3 of 3: Your community")).toBeTruthy();
  });
});
