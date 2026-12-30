/**
 * PulseCard — the "Community Pulse" member-discovery card: header with a
 * refresh button, up to ten suggested members with follow actions, and a
 * "Discover more people" footer.
 */

import React from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { PulseCard } from "@/features/feed/components/pulse-card";
import type { CommunityPulse } from "@/features/communities/types/community-types";

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/shared/components/social/avatar", () => ({ Avatar: () => null }));
// Chips resolve member countries through the shared country cache.
const mockCountry = jest.fn();
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: {}, session: null }),
}));
jest.mock("@/features/onboarding/services/taxonomy-api", () => ({
  createTaxonomyApi: () => ({ country: mockCountry }),
}));

function pulse(over: Partial<CommunityPulse> = {}): CommunityPulse {
  return {
    memberCount: 1240,
    newMemberCount: 3,
    newMembers: [],
    nextEvent: null,
    openHelpRequestCount: 2,
    suggestedMembers: [
      {
        profile: {
          id: "p1",
          username: "selam",
          displayName: "Selam Tesfaye",
          avatarMediaId: null,
          bio: "Software Engineer",
        },
        followsYou: false,
      },
      {
        profile: {
          id: "p2",
          username: "mekdes",
          displayName: "Mekdes Araya",
          avatarMediaId: null,
          bio: null,
        },
        followsYou: true,
      },
    ],
    ...over,
  };
}

describe("PulseCard", () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockCountry.mockReset();
  });

  it("renders the header and a chip per suggested member", async () => {
    await render(<PulseCard pulse={pulse()} />);
    expect(screen.getByText("Community Pulse")).toBeTruthy();
    expect(screen.getByText("Meet new people in your community")).toBeTruthy();
    expect(screen.getByTestId("pulse-suggestion-p1")).toBeTruthy();
    expect(screen.getByTestId("pulse-suggestion-p2")).toBeTruthy();
    expect(screen.getByText("Selam Tesfaye")).toBeTruthy();
    expect(screen.getByText("Mekdes Araya")).toBeTruthy();
    // chips show name + @username only
    expect(screen.getByText("@selam")).toBeTruthy();
    expect(screen.getByText("@mekdes")).toBeTruthy();
    expect(screen.queryByText("Software Engineer")).toBeNull();
  });

  it("shows the member's linked origin → current country flags", async () => {
    mockCountry.mockImplementation((id: string) =>
      Promise.resolve({
        id,
        name: id === "et" ? "Ethiopia" : "United Kingdom",
        iso2: id.toUpperCase(),
        iso3: "",
        demonym: null,
        flagEmoji: id === "et" ? "🇪🇹" : "🇬🇧",
        active: true,
      }),
    );
    await render(
      <PulseCard
        pulse={pulse({
          suggestedMembers: [
            {
              profile: {
                id: "p9",
                username: "hana",
                displayName: "Hana",
                avatarMediaId: null,
                originCountryId: "et",
                currentCountryId: "gb",
              },
              followsYou: false,
            },
          ],
        })}
      />,
    );
    expect(await screen.findByText("🇪🇹")).toBeTruthy();
    expect(await screen.findByText("🇬🇧")).toBeTruthy();
    expect(mockCountry).toHaveBeenCalledWith("et");
    expect(mockCountry).toHaveBeenCalledWith("gb");
  });

  it("fires onFollow and shows Follow back for members who follow you", async () => {
    const onFollow = jest.fn();
    await render(<PulseCard pulse={pulse()} onFollow={onFollow} />);
    expect(screen.getByText("Follow")).toBeTruthy();
    expect(screen.getByText("Follow back")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("pulse-follow-p1"));
    expect(onFollow).toHaveBeenCalledWith("p1");
  });

  it("shows the Following state for followed members", async () => {
    await render(
      <PulseCard
        pulse={pulse()}
        followedIds={new Set(["p1"])}
        onFollow={jest.fn()}
      />,
    );
    expect(screen.getByText("Following")).toBeTruthy();
    expect(screen.getByText("Follow back")).toBeTruthy();
  });

  it("shows all ten suggested members in a row that scrolls sideways", async () => {
    const suggestedMembers = Array.from({ length: 10 }, (_, i) => ({
      profile: {
        id: `m${i}`,
        username: `member${i}`,
        displayName: `Member ${i}`,
        avatarMediaId: null,
      },
      followsYou: false,
    }));
    await render(<PulseCard pulse={pulse({ suggestedMembers })} />);
    expect(screen.getAllByTestId(/^pulse-suggestion-/)).toHaveLength(10);
    expect(screen.getByTestId("pulse-members").props.horizontal).toBe(true);
  });

  it("refresh button triggers a new draw", async () => {
    const onRefresh = jest.fn();
    await render(<PulseCard pulse={pulse()} onRefresh={onRefresh} />);
    await fireEvent.press(screen.getByTestId("pulse-refresh"));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("opens the member profile and the discovery screen", async () => {
    await render(<PulseCard pulse={pulse()} onFollow={jest.fn()} />);
    await fireEvent.press(screen.getByTestId("pulse-suggestion-p1"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/people/p1");

    mockPush.mockClear();
    await fireEvent.press(screen.getByTestId("pulse-discover"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/people");
  });

  it("renders nothing when there is nobody to suggest", async () => {
    await render(<PulseCard pulse={pulse({ suggestedMembers: [] })} />);
    expect(screen.queryByTestId("pulse-card")).toBeNull();
  });
});
