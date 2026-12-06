import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import { ProfileCommunities } from "@/features/profile/components/profile-communities";

jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));
const mockClient = {
  get: async () => ({ items: [{ id: "x", iso2: "ET" }, { id: "y", iso2: "GB" }] }),
};
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { access: { communities: [{ communityId: "a", originCountryId: "x", destinationCountryId: "y" }] } },
  }),
}));

const communities = [
  { communityId: "a", communityName: "Ethiopians in UK", accessType: "DEFAULT", originCountryId: "x", destinationCountryId: "y", modules: {} },
  { communityId: "b", communityName: "Habesha in London", accessType: "ORIGIN_EXTENDED", originCountryId: "x", destinationCountryId: "y", modules: {} },
] as const;

describe("ProfileCommunities", () => {
  it("labels home and joined communities", async () => {
    const screen = await render(<ProfileCommunities communities={communities} onOpen={jest.fn()} onDiscover={jest.fn()} />);
    expect(screen.getByText("Ethiopians in UK")).toBeTruthy();
    expect(screen.getByText("Home")).toBeTruthy();
    expect(screen.getByText("Joined")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("ETUK")).toBeTruthy());
  });

  it("renders nothing without communities", async () => {
    const screen = await render(<ProfileCommunities communities={[]} onOpen={jest.fn()} onDiscover={jest.fn()} />);
    expect(screen.queryByTestId("profile-communities")).toBeNull();
  });
});
