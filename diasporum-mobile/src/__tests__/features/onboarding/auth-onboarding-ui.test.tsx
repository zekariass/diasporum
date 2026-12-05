/**
 * Redesigned auth + onboarding screens against mocked auth flow, session
 * and API client: register → auto sign-in, login, the step-by-step
 * onboarding (name → username → origin → home → community) and completion.
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import RegisterScreen from "@/app/(auth)/register";
import LoginScreen from "@/app/(auth)/login";
import WelcomeScreen from "@/app/(auth)/welcome";
import DetailsScreen from "@/app/(onboarding)/details";
import CommunityPreviewScreen from "@/app/(onboarding)/community-preview";
import CompleteScreen from "@/app/(onboarding)/complete";
import { StepIndicator } from "@/features/onboarding/components/onboarding-top-bar";
import {
  clearRegistrationName,
  pendingRegistrationName,
  rememberRegistrationName,
} from "@/features/onboarding/utils/pending-registration";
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
  router: mockRouter,
  useLocalSearchParams: () => mockParams,
}));
jest.mock("@/features/authentication/hooks/use-auth-flow", () => ({
  useAuthFlow: () => mockFlow,
}));
jest.mock("@/features/authentication/services/provider-signin", () => ({
  isAppleSignInAvailable: async () => false,
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, refresh: mockRefresh }),
}));
jest.mock("@/features/onboarding/hooks/use-onboarding", () => ({
  useOnboarding: () => ({
    session: { profile: mockProfile },
    updateProfile: mockUpdateProfile,
  }),
}));

const COUNTRIES = [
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
  clearRegistrationName();
});

describe("Welcome", () => {
  it("routes to register and login", async () => {
    await wrap(<WelcomeScreen />);
    expect(screen.getByText(/Your world\./)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/register");
    await fireEvent.press(screen.getByLabelText("Log in"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/login");
    await fireEvent.press(screen.getByLabelText("Continue with Google"));
    expect(mockFlow.loginWithGoogle).toHaveBeenCalled();
  });
});

describe("Register", () => {
  async function fill(name: string, email: string, password: string) {
    await fireEvent.changeText(screen.getByLabelText("Full name"), name);
    await fireEvent.changeText(screen.getByLabelText("Email address"), email);
    await fireEvent.changeText(screen.getByLabelText("Password"), password);
  }

  it("blocks weak passwords and shows the checklist state", async () => {
    await wrap(<RegisterScreen />);
    await fill("Abel Tesfaye", "abel@example.com", "password");
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockFlow.register).not.toHaveBeenCalled();
    expect(screen.getByLabelText("A number: not met")).toBeTruthy();
    expect(screen.getByLabelText("A letter: met")).toBeTruthy();
  });

  it("registers, remembers the name and asks the user to verify their email", async () => {
    mockFlow.register.mockResolvedValue(true);
    await wrap(<RegisterScreen />);
    await fill("Abel Tesfaye", " abel@example.com ", "secret123");
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockFlow.register).toHaveBeenCalledWith(" abel@example.com ", "secret123");
    expect(pendingRegistrationName()).toBe("Abel Tesfaye");
    // Email verification is mandatory: no automatic sign-in.
    expect(mockFlow.loginWithPassword).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: "/(auth)/verify-email",
      params: { email: "abel@example.com" },
    });
  });

  it("stays on the form when registration fails", async () => {
    mockFlow.register.mockResolvedValue(false);
    await wrap(<RegisterScreen />);
    await fill("Abel", "abel@example.com", "secret123");
    await fireEvent.press(screen.getByLabelText("Create account"));
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});

describe("Login", () => {
  it("prefills the email param and submits", async () => {
    mockParams = { email: "abel@example.com" };
    await wrap(<LoginScreen />);
    expect(screen.getByLabelText("Email address").props.value).toBe("abel@example.com");
    await fireEvent.changeText(screen.getByLabelText("Password"), "secret123");
    await fireEvent.press(screen.getByLabelText("Log in"));
    expect(mockFlow.loginWithPassword).toHaveBeenCalledWith("abel@example.com", "secret123");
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

describe("Onboarding details wizard (steps 1-4)", () => {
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

  const step = (n: number, label: string) => screen.getByLabelText(`Step ${n} of 5: ${label}`);
  const pressContinue = () => fireEvent.press(screen.getByLabelText("Continue"));
  const waitAvailable = (username: string) =>
    waitFor(() => expect(screen.getByText(`@${username} is available`)).toBeTruthy(), { timeout: 2000 });

  it("asks one question per screen and saves everything in one PATCH at the end", async () => {
    rememberRegistrationName("Abel Tesfaye");
    mockUpdateProfile.mockResolvedValue(undefined);
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());

    // 1 — name (prefilled from registration); nothing else on screen.
    expect(step(1, "Your name")).toBeTruthy();
    expect(screen.getByLabelText("Your name").props.value).toBe("Abel Tesfaye");
    expect(screen.queryByLabelText("username")).toBeNull();
    expect(screen.queryByLabelText("Go back")).toBeNull();
    await pressContinue();

    // 2 — username, suggested from the name, with alternative chips.
    expect(step(2, "Your username")).toBeTruthy();
    expect(screen.getByLabelText("username").props.value).toBe("abel_tesfaye");
    expect(screen.queryByLabelText("Your name")).toBeNull();
    await waitAvailable("abel_tesfaye");
    await fireEvent.press(screen.getByLabelText("Use @abeltesfaye"));
    expect(screen.getByLabelText("username").props.value).toBe("abeltesfaye");
    await waitAvailable("abeltesfaye");
    await pressContinue();

    // 3 — country of origin via the bottom sheet.
    expect(step(3, "Your roots")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Country of origin: not selected"));
    await fireEvent.press(await screen.findByText("Ethiopia"));
    await pressContinue();

    // 4 — where you live now, with the chosen roots shown as context.
    expect(step(4, "Where you live")).toBeTruthy();
    expect(screen.getByText(/Your roots: .*Ethiopia/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Where you live now: not selected"));
    await fireEvent.press(await screen.findByText("United Kingdom"));
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    await pressContinue();

    expect(mockUpdateProfile).toHaveBeenCalledTimes(1);
    expect(mockUpdateProfile).toHaveBeenCalledWith({
      displayName: "Abel Tesfaye",
      username: "abeltesfaye",
      originCountryId: "et",
      currentCountryId: "gb",
    });
    expect(mockRouter.push).toHaveBeenCalledWith("/(onboarding)/community-preview");
    expect(pendingRegistrationName()).toBeNull();
  });

  it("blocks each step until it is answered and goes back without losing answers", async () => {
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());

    await pressContinue();
    expect(screen.getByText("Tell us what to call you.")).toBeTruthy();
    expect(step(1, "Your name")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Your name"), "Abel Tesfaye");
    await pressContinue();
    await waitAvailable("abel_tesfaye");
    await pressContinue();

    await pressContinue();
    expect(screen.getByText("Select your country of origin.")).toBeTruthy();
    expect(step(3, "Your roots")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Go back"));
    expect(step(2, "Your username")).toBeTruthy();
    expect(screen.getByLabelText("username").props.value).toBe("abel_tesfaye");
    await fireEvent.press(screen.getByLabelText("Go back"));
    expect(screen.getByLabelText("Your name").props.value).toBe("Abel Tesfaye");
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it("searches the country sheet by name or nationality and pins the current choice", async () => {
    mockProfile = { displayName: "Abel", username: "abel", originCountryId: null, currentCountryId: null };
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    await pressContinue();
    await pressContinue();

    await fireEvent.press(screen.getByLabelText("Country of origin: not selected"));
    await fireEvent.changeText(screen.getByLabelText("Search country"), "british");
    expect(screen.getByText("United Kingdom")).toBeTruthy();
    expect(screen.queryByText("Ethiopia")).toBeNull();

    await fireEvent.changeText(screen.getByLabelText("Search country"), "zzz");
    expect(screen.getByText(/No countries match/)).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Search country"), "eth");
    await fireEvent.press(screen.getByText("Ethiopia"));
    expect(screen.getByLabelText("Country of origin: Ethiopia")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Country of origin: Ethiopia"));
    expect(screen.getByText("Your selection")).toBeTruthy();
    expect(screen.getByLabelText("Search country").props.value).toBe("");
  });

  it("does not resend unchanged details for an already complete profile", async () => {
    mockProfile = {
      displayName: "Abel", username: "abel", originCountryId: "et", currentCountryId: "gb",
    };
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    for (let i = 0; i < 4; i++) await pressContinue();
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith("/(onboarding)/community-preview");
  });

  it("returns to the username step when the save reports it was taken", async () => {
    mockProfile = { displayName: "Abel", username: null, originCountryId: "et", currentCountryId: "gb" };
    mockUpdateProfile.mockRejectedValue(
      ApiError.fromHttpResponse(409, { code: "USERNAME_TAKEN", message: "taken" }),
    );
    await wrap(<DetailsScreen />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    await pressContinue();
    await fireEvent.changeText(screen.getByLabelText("username"), "abel_t");
    await waitAvailable("abel_t");
    await pressContinue();
    await pressContinue();
    await pressContinue();

    expect(await screen.findByText("This username is taken.")).toBeTruthy();
    expect(step(2, "Your username")).toBeTruthy();
  });
});

describe("Onboarding community (step 5)", () => {
  it("shows the home community and continues to completion", async () => {
    mockClient.get.mockResolvedValue({
      community: {
        id: "c1", name: "Ethiopians in the United Kingdom", slug: "et-gb",
        originCountryId: "et", destinationCountryId: "gb", description: null, active: true,
      },
      originCountry: COUNTRIES[0],
      destinationCountry: COUNTRIES[1],
    });
    await wrap(<CommunityPreviewScreen />);
    expect(await screen.findByText("Ethiopians in the United Kingdom")).toBeTruthy();
    expect(screen.getByText("Ethiopia")).toBeTruthy();
    expect(screen.getByText("United Kingdom")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Join community"));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: "/(onboarding)/complete",
      params: { dest: "GB" },
    });
  });

  it("lets a pair without a community start by reading others", async () => {
    mockClient.get.mockImplementation(async (path: string) => {
      if (path === "/api/v1/me/community-preview")
        throw ApiError.fromHttpResponse(404, { code: "COMMUNITY_NOT_FOUND" });
      return { items: [{ id: "c9", name: "Ethiopians in Germany", description: null, active: true }] };
    });
    mockClient.post.mockResolvedValue(undefined);
    mockRefresh.mockResolvedValue(undefined);
    await wrap(<CommunityPreviewScreen />);
    expect(await screen.findByText("No community for you here yet")).toBeTruthy();
    expect(screen.getByLabelText("Start reading").props.accessibilityState.disabled).toBe(true);

    await fireEvent.press(await screen.findByLabelText("Ethiopians in Germany"));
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
    expect(await screen.findByText("No community for you here yet")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Edit my details"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(onboarding)/details");
  });
});

describe("Onboarding completion", () => {
  it("joins on mount and lands in the app or Edit profile", async () => {
    mockClient.post.mockResolvedValue({
      membership: {},
      community: { id: "c1", name: "Ethiopians in the United Kingdom" },
    });
    mockRefresh.mockResolvedValue(undefined);
    await wrap(<CompleteScreen />);
    expect(await screen.findByText(/right place/)).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText("Personalise my profile"));
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/profile/edit");
  });
});

describe("StepIndicator", () => {
  it("announces the current step", async () => {
    await render(<StepIndicator current={4} />);
    expect(screen.getByLabelText("Step 5 of 5: Your community")).toBeTruthy();
  });
});
