import React from "react";
import { render } from "@testing-library/react-native";
import { ProfileCommunities } from "@/features/profile/components/profile-communities";

jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));

const communities = [
  { communityId: "a", communityName: "Ethiopians in the UK", accessType: "DEFAULT", originCountryId: "x", destinationCountryId: "y", modules: {} },
  { communityId: "b", communityName: "Habesha in London", accessType: "ORIGIN_EXTENDED", originCountryId: "x", destinationCountryId: "y", modules: {} },
] as const;

describe("ProfileCommunities", () => {
  it("labels default and joined communities", async () => {
    const screen = await render(<ProfileCommunities communities={communities} onOpen={jest.fn()} onDiscover={jest.fn()} />);
    expect(screen.getByText("Ethiopians in the UK")).toBeTruthy();
    expect(screen.getByText("Default")).toBeTruthy();
    expect(screen.getByText("Joined")).toBeTruthy();
    expect(screen.getByText("EU")).toBeTruthy();
  });

  it("renders nothing without communities", async () => {
    const screen = await render(<ProfileCommunities communities={[]} onOpen={jest.fn()} onDiscover={jest.fn()} />);
    expect(screen.queryByTestId("profile-communities")).toBeNull();
  });
});
