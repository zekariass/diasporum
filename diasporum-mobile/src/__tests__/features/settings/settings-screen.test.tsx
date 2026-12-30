import React from "react";
import { Alert } from "react-native";
import * as SecureStore from "expo-secure-store";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import { currentLanguage, setLanguage } from "@/core/i18n";
import { LanguageProvider } from "@/core/i18n/language-provider";
import SettingsScreen from "@/features/settings/screens/settings-screen";
import { ContactPrivacySection } from "@/features/settings/components/contact-privacy-section";

const mockPush = jest.fn();
const mockClient = { get: jest.fn(), patch: jest.fn() };
const mockLanguage = jest.fn();
const mockAuth = { logout: jest.fn() };
const mockAuthApi = { logoutAll: jest.fn(), requestAccountDeletion: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
  router: { push: mockPush, back: jest.fn(), canGoBack: () => false, replace: jest.fn() },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(() => cb(), [cb]);
  },
}));
const mockSession = {
  activeCommunityId: "c1",
  access: { defaultCommunityId: "c1", communities: [{ communityId: "c1", communityName: "Ethiopians in the UK" }] },
};
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ session: mockSession, apiClient: mockClient, updatePreferredLanguage: mockLanguage }),
}));
jest.mock("@/core/auth/auth-provider", () => ({ useAuth: () => mockAuth }));
jest.mock("@/core/api/api-client", () => ({ createApiClient: () => mockClient }));
jest.mock("@/features/authentication/services/auth-api", () => ({ createAuthApi: () => mockAuthApi }));
// An English phone; the App language setting is kept on the device.
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageCode: "en", languageTag: "en-GB" }] }));
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
}));

const privacy = {
  allowMatchmakingDiscovery: false,
  allowFollowers: true,
  allowMessageRequests: true,
  dmPermission: "INTERACTED_USERS",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  setLanguage("en");
  mockClient.get.mockImplementation((path: string) => {
    if (path.endsWith("/privacy-settings")) return Promise.resolve(privacy);
    if (path.endsWith("/me/settings")) return Promise.resolve({ preferredLanguageCode: "am" });
    if (path.startsWith("/api/v1/taxonomy/languages"))
      return Promise.resolve({ items: [{ id: "1", languageCode: "am", displayName: "Amharic" }] });
    if (path.endsWith("/billing/subscription")) return Promise.resolve({ subscription: null, price: null });
    return Promise.resolve({});
  });
  mockClient.patch.mockResolvedValue({});
  mockAuthApi.requestAccountDeletion.mockResolvedValue({});
});

const mount = (node: React.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}
    >
      {node}
    </SafeAreaProvider>,
  );

describe("Premium badge setting", () => {
  it("shows only to members whose plan has the badge, and hides it for others", async () => {
    const view = await mount(<ContactPrivacySection />);
    await screen.findByText("People I've dealt with");
    expect(screen.queryByText("Show Premium badge")).toBeNull();
    await view.unmount();

    const answer = mockClient.get.getMockImplementation()!;
    mockClient.get.mockImplementation((path: string) =>
      path.endsWith("/billing/benefits")
        ? Promise.resolve({ premium: true, benefits: [{ featureKey: "PREMIUM_BADGE", settings: {} }], offer: null })
        : path.endsWith("/privacy-settings")
          ? Promise.resolve({ ...privacy, showPremiumBadge: true })
          : answer(path),
    );
    await mount(<ContactPrivacySection />);
    await screen.findByText("Show Premium badge");
    await screen.findByText("People I've dealt with");
    await fireEvent.press(screen.getByLabelText("Show Premium badge"));
    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/me/privacy-settings",
        { showPremiumBadge: false },
        { authenticated: true },
      ),
    );
  });
});

describe("SettingsScreen", () => {
  it("shows the account values the server holds and routes each row", async () => {
    await mount(<SettingsScreen />);

    expect(await screen.findByText("Amharic")).toBeTruthy();
    expect(await screen.findByText("Free")).toBeTruthy();
    expect(screen.getByText("Ethiopians in the UK")).toBeTruthy();
    expect(screen.queryByText("Push notifications")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Privacy & safety"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/settings/security");
    await fireEvent.press(screen.getByLabelText("Business workspace"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/business");
    await fireEvent.press(screen.getByLabelText("Advertising"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/ads");
  });

  it("saves dating visibility and puts it back when the server refuses", async () => {
    await mount(<SettingsScreen />);
    await screen.findByText("Amharic");

    await fireEvent.press(screen.getByLabelText("Visible in dating"));
    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/me/privacy-settings",
        { allowMatchmakingDiscovery: true },
        { authenticated: true },
      ),
    );

    mockClient.patch.mockRejectedValueOnce(new Error("offline"));
    await fireEvent.press(screen.getByLabelText("Visible in dating"));
    expect(await screen.findByText("Could not change your dating visibility.")).toBeTruthy();
    expect(screen.getByLabelText("Visible in dating").props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true }),
    );
  });

  it("asks before logging out or deleting the account", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await mount(<SettingsScreen />);
    await screen.findByText("Amharic");

    await fireEvent.press(screen.getByLabelText("Log out"));
    expect(mockAuth.logout).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText("Delete account"));
    expect(mockAuthApi.requestAccountDeletion).not.toHaveBeenCalled();

    const confirm = alert.mock.calls[1][2]!.find((b) => b.style === "destructive")!;
    confirm.onPress!();
    await waitFor(() => expect(mockAuth.logout).toHaveBeenCalled());
    expect(mockAuthApi.requestAccountDeletion).toHaveBeenCalled();
    alert.mockRestore();
  });

  it("explains in plain words why a seller can't delete their account yet", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockAuthApi.requestAccountDeletion.mockRejectedValueOnce(
      new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode: "ACCOUNT_DELETION_SELLER_PAYOUT_PENDING" }),
    );
    await mount(<SettingsScreen />);
    await screen.findByText("Amharic");

    await fireEvent.press(screen.getByLabelText("Delete account"));
    const confirm = alert.mock.calls[0][2]!.find((b) => b.style === "destructive")!;
    confirm.onPress!();

    expect(
      await screen.findByText("A payout to you is still on its way. Once it arrives, you can delete your account."),
    ).toBeTruthy();
    expect(mockAuth.logout).not.toHaveBeenCalled();
    expect(screen.queryByText(/ACCOUNT_DELETION/)).toBeNull();
    alert.mockRestore();
  });
});

describe("SettingsScreen languages", () => {
  const mountWithLanguage = () => mount(<LanguageProvider><SettingsScreen /></LanguageProvider>);

  it("keeps the App language apart from the language posts are translated into", async () => {
    await mountWithLanguage();

    expect(await screen.findByLabelText("App language, System default (English)")).toBeTruthy();
    expect(screen.getByText("Menus, buttons and messages in the app")).toBeTruthy();
    expect(await screen.findByLabelText("Translate posts into, Amharic")).toBeTruthy();
    expect(screen.getByText("Preselected when you translate a post")).toBeTruthy();
  });

  it("switches the interface language, remembers it on the device and leaves translation alone", async () => {
    const view = await mountWithLanguage();
    await fireEvent.press(await screen.findByLabelText("App language, System default (English)"));
    await fireEvent.press(await screen.findByText("አማርኛ"));

    // The screen is now in Amharic, translation setting untouched.
    expect(await screen.findByText("ቅንብሮች")).toBeTruthy();
    expect(screen.getByLabelText("የመተግበሪያ ቋንቋ, አማርኛ")).toBeTruthy();
    expect(screen.getByLabelText("ልጥፎችን ተርጉም ወደ, Amharic")).toBeTruthy();
    expect(currentLanguage()).toBe("am");
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith("dsp_app_language", "am");
    expect(mockLanguage).not.toHaveBeenCalled();
    expect(mockClient.patch).not.toHaveBeenCalled();

    // Next launch: the saved choice wins over the English phone.
    await view.unmount();
    setLanguage("en");
    await mountWithLanguage();
    expect(await screen.findByText("ቅንብሮች")).toBeTruthy();
    expect(currentLanguage()).toBe("am");

    // Back to System default follows the phone again.
    await fireEvent.press(screen.getByLabelText("የመተግበሪያ ቋንቋ, አማርኛ"));
    await fireEvent.press(await screen.findByText("የስልኩ ነባሪ"));
    expect(await screen.findByText("Settings")).toBeTruthy();
    expect(currentLanguage()).toBe("en");
    expect(mockStore.get("dsp_app_language")).toBe("system");
  });
});

describe("ContactPrivacySection", () => {
  it("changes who can follow and message through the privacy endpoint", async () => {
    await mount(<ContactPrivacySection />);
    expect(await screen.findByText("People I've dealt with")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Allow followers"));
    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/me/privacy-settings",
        { allowFollowers: false },
        { authenticated: true },
      ),
    );
  });
});
