/**
 * EditProfileScreen: prefilled fields and countries, validation before
 * saving, header Save sends only changed countries, taken usernames.
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import EditProfileScreen from "@/features/profile/screens/edit-profile-screen";
import { ApiError } from "@/core/api/api-error";

const mockClient = { get: jest.fn(), post: jest.fn() };
const mockUpdateProfile = jest.fn();
const mockConfirmMove = jest.fn();

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
}));
jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));
jest.mock("@/features/communities/utils/confirm-country-move", () => ({
  confirmCountryMove: (...args: unknown[]) => mockConfirmMove(...args),
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    updateProfile: mockUpdateProfile,
    session: {
      me: { id: "me" },
      profile: {
        id: "me",
        username: "selam",
        displayName: "Selam Bekele",
        bio: "Nurse at UCLH.",
        city: "London",
        dateOfBirth: "1990-04-02",
        originCountryId: "et",
        currentCountryId: "gb",
        avatarMediaId: null,
      },
    },
  }),
}));

const COUNTRIES = [
  { id: "et", name: "Ethiopia", flagEmoji: null },
  { id: "gb", name: "United Kingdom", flagEmoji: null },
  { id: "de", name: "Germany", flagEmoji: null },
];

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <EditProfileScreen />
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockClient.get.mockResolvedValue({ items: COUNTRIES });
  mockUpdateProfile.mockResolvedValue(undefined);
  mockConfirmMove.mockResolvedValue(true);
});

describe("EditProfileScreen", () => {
  it("prefills the profile, including where the member is from and lives", async () => {
    await mount();
    expect(screen.getByDisplayValue("Selam Bekele")).toBeTruthy();
    expect(screen.getByDisplayValue("selam")).toBeTruthy();
    expect(screen.getByDisplayValue("Nurse at UCLH.")).toBeTruthy();
    expect(screen.getByDisplayValue("London")).toBeTruthy();
    expect(await screen.findByLabelText("From: Ethiopia")).toBeTruthy();
    expect(screen.getByLabelText("Living in: United Kingdom")).toBeTruthy();
    expect(screen.getByText("Date of birth can't be changed.")).toBeTruthy();
  });

  it("validates before saving", async () => {
    await mount();
    await fireEvent.changeText(screen.getByDisplayValue("selam"), "x");
    await fireEvent.press(screen.getByLabelText("Save changes"));
    expect(
      await screen.findByText("3–20 chars; lowercase letters, numbers and underscores only."),
    ).toBeTruthy();
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it("saves the edited fields and leaves unchanged countries out", async () => {
    await mount();
    await screen.findByLabelText("From: Ethiopia");
    await fireEvent.changeText(screen.getByDisplayValue("Nurse at UCLH."), "Weekend injera baker.");
    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() =>
      expect(mockUpdateProfile).toHaveBeenCalledWith({
        displayName: "Selam Bekele",
        username: "selam",
        bio: "Weekend injera baker.",
        city: "London",
      }),
    );
    expect(await screen.findByText("Profile updated ✓")).toBeTruthy();
  });

  it("sends a changed country", async () => {
    await mount();
    await fireEvent.press(await screen.findByLabelText("Living in: United Kingdom"));
    await fireEvent.press(await screen.findByLabelText("Germany"));
    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() =>
      expect(mockUpdateProfile).toHaveBeenCalledWith(
        expect.objectContaining({ currentCountryId: "de" }),
      ),
    );
    expect(mockUpdateProfile.mock.calls[0][0]).not.toHaveProperty("originCountryId");
  });

  it("confirms a home move before saving a new country, and only for countries", async () => {
    await mount();
    await fireEvent.press(await screen.findByLabelText("Living in: United Kingdom"));
    await fireEvent.press(await screen.findByLabelText("Germany"));
    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled());
    expect(mockConfirmMove).toHaveBeenCalledWith(mockClient, { currentCountryId: "de" });
  });

  it("saves nothing when the member keeps their home", async () => {
    mockConfirmMove.mockResolvedValue(false);
    await mount();
    await fireEvent.press(await screen.findByLabelText("Living in: United Kingdom"));
    await fireEvent.press(await screen.findByLabelText("Germany"));
    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() => expect(mockConfirmMove).toHaveBeenCalled());
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it("does not ask about a home move when no country changed", async () => {
    await mount();
    await screen.findByLabelText("From: Ethiopia");
    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled());
    expect(mockConfirmMove).not.toHaveBeenCalled();
  });

  it("explains the country-change cooldown instead of blaming the username", async () => {
    mockUpdateProfile.mockRejectedValue(
      new ApiError({ code: "CONFLICT", httpStatus: 409, backendCode: "COUNTRY_CHANGE_COOLDOWN" }),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("Living in: United Kingdom"));
    await fireEvent.press(await screen.findByLabelText("Germany"));
    await fireEvent.press(screen.getByLabelText("Save changes"));
    expect(await screen.findByText(/countries can't change again yet/)).toBeTruthy();
    expect(screen.queryByText("This username is taken.")).toBeNull();
  });

  it("explains a taken username", async () => {
    mockUpdateProfile.mockRejectedValue(new ApiError({ code: "CONFLICT", httpStatus: 409 }));
    await mount();
    await fireEvent.press(screen.getByLabelText("Save changes"));
    expect(await screen.findByText("This username is taken.")).toBeTruthy();
  });
});
