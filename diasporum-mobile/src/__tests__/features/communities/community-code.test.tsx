/** Community icons show the two country codes. */
import React from "react";
import { render, screen } from "@testing-library/react-native";

import { CommunityAvatar } from "@/features/communities/components/community-avatar";
import { communityCode, communityCodeFromSlug } from "@/features/communities/utils/community-code";

const mockClient = {
  get: jest.fn(async (path: string) => {
    if (path.includes("/countries")) {
      return { items: [{ id: "et", iso2: "ET" }, { id: "gb", iso2: "GB" }] };
    }
    return { originCountryId: "et", destinationCountryId: "gb" };
  }),
};
let mockSession: unknown = null;

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/features/feed/components/media-image", () => ({ MediaImage: () => null }));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: mockSession }),
}));

describe("community icon letters", () => {
  it("joins the country codes, writing the United Kingdom as UK", () => {
    expect(communityCode("ET", "GB")).toBe("ETUK");
    expect(communityCode("so", "no")).toBe("SONO");
    expect(communityCode("ET", null)).toBeNull();
    expect(communityCodeFromSlug("ph-diaspora-in-ae")).toBe("PHAE");
    expect(communityCodeFromSlug("our-own-slug")).toBeNull();
  });

  it("resolves them for a community that is not joined", async () => {
    await render(<CommunityAvatar communityId="c-new" name="Ethiopians in UK" />);
    expect(await screen.findByText("ETUK")).toBeTruthy();
  });

  it("uses a joined community's countries without fetching it", async () => {
    mockSession = {
      access: { communities: [{ communityId: "c-joined", originCountryId: "et", destinationCountryId: "gb" }] },
    };
    mockClient.get.mockClear();
    await render(<CommunityAvatar communityId="c-joined" name="Ethiopians in UK" />);
    expect(await screen.findByText("ETUK")).toBeTruthy();
    expect(mockClient.get.mock.calls.every(([path]) => !path.includes("/communities/"))).toBe(true);
  });
});
