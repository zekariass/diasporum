/**
 * Reusable community-selection module tests.
 *
 * CommunityPicker — single/multiple modes, local + remote search, removal,
 * selection limit, pagination, loading/empty/error/retry states and selected
 * state preservation.
 *
 * CommunityAudienceSelector — each targeting mode, disabled/entitlement-gated
 * options and the targeting model emitted.
 *
 * Plus the pure targeting utils (dedupe, feed adapter, validation).
 */

import React, { useState } from "react";
import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CommunityPicker } from "@/features/communities/components/community-picker";
import { CommunityAudienceSelector } from "@/features/communities/components/community-audience-selector";
import { useCommunitySearch } from "@/features/communities/hooks/use-community-search";
import {
  dedupeIds,
  fromFeedTargetFields,
  joinedCommunityRefs,
  toFeedTargetFields,
  validateTargeting,
} from "@/features/communities/utils/community-targeting.utils";
import type {
  CommunityRef,
  CommunityTargeting,
  CommunityTargetingModeAvailability,
} from "@/features/communities/types/community-targeting.types";

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  patch: jest.fn(),
  delete: jest.fn(),
};

function baseSession() {
  return {
    activeCommunityId: "community-1" as string | null,
    access: {
      defaultCommunityId: "community-1",
      activeCommunityId: "community-1",
      communities: [
        {
          communityId: "community-1",
          communityName: "Ethiopians in Berlin",
          accessType: "DEFAULT" as const,
          originCountryId: "country-et",
          destinationCountryId: "country-de",
          modules: {},
        },
        {
          communityId: "community-2",
          communityName: "Nigerians in Berlin",
          accessType: "ORIGIN_EXTENDED" as const,
          originCountryId: "country-ng",
          destinationCountryId: "country-de",
          modules: {},
        },
        {
          communityId: "community-3",
          communityName: "Ethiopians in Paris",
          accessType: "ORIGIN_EXTENDED" as const,
          originCountryId: "country-et",
          destinationCountryId: "country-fr",
          modules: {},
        },
      ],
    },
    memberships: [
      {
        communityId: "community-1",
        userId: "user-1",
        role: "MEMBER",
        status: "ACTIVE" as const,
        joinedAt: "2026-10-01T00:00:00Z",
      },
      {
        communityId: "community-2",
        userId: "user-1",
        role: "MEMBER",
        status: "ACTIVE" as const,
        joinedAt: "2026-10-01T00:00:00Z",
      },
      {
        communityId: "community-3",
        userId: "user-1",
        role: "MEMBER",
        status: "ACTIVE" as const,
        joinedAt: "2026-10-01T00:00:00Z",
      },
    ],
    profile: {
      displayName: "Sara T.",
      username: "sara",
      profileCompleted: true,
      originCountryId: "country-et" as string | null,
      currentCountryId: "country-de" as string | null,
    },
  };
}

let mockSession = baseSession();

jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: mockSession,
    isLoading: false,
  }),
}));
jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

const C1 = {
  id: "community-1",
  name: "Ethiopians in Berlin",
  slug: "et-diaspora-in-de",
  originCountryId: "country-et",
  destinationCountryId: "country-de",
  description: null,
  active: true,
};
const C2 = {
  id: "community-2",
  name: "Nigerians in Berlin",
  slug: "ng-diaspora-in-de",
  originCountryId: "country-ng",
  destinationCountryId: "country-de",
  description: null,
  active: true,
};
const C3 = {
  id: "community-3",
  name: "Ethiopians in Paris",
  slug: "et-diaspora-in-fr",
  originCountryId: "country-et",
  destinationCountryId: "country-fr",
  description: null,
  active: true,
};

const REF2: CommunityRef = {
  id: "community-2",
  name: "Nigerians in Berlin",
};
const REF3: CommunityRef = {
  id: "community-3",
  name: "Ethiopians in Paris",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSession = baseSession();
  mockClient.get.mockResolvedValue({ items: [], total: 0, page: 0, size: 25 });
});

function renderUi(node: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {node}
    </SafeAreaProvider>,
  );
}

/** Controlled harness for single mode. */
function SinglePicker({
  onChange,
  initial = null,
}: {
  onChange: (c: CommunityRef | null) => void;
  initial?: CommunityRef | null;
}) {
  const [value, setValue] = useState<CommunityRef | null>(initial);
  return (
    <CommunityPicker
      mode="single"
      label="Community"
      value={value}
      onChange={(c) => {
        setValue(c);
        onChange(c);
      }}
    />
  );
}

/** Controlled harness for multiple mode. */
function MultiPicker({
  onChange,
  initial = [],
  maxSelections,
  source = "joined",
  catalogueParams,
}: {
  onChange: (c: CommunityRef[]) => void;
  initial?: CommunityRef[];
  maxSelections?: number;
  source?: "joined" | "catalogue";
  catalogueParams?: { pageSize?: number };
}) {
  const [value, setValue] = useState<CommunityRef[]>(initial);
  return (
    <CommunityPicker
      mode="multiple"
      label="Communities"
      value={value}
      maxSelections={maxSelections}
      source={source}
      catalogueParams={catalogueParams}
      onChange={(c) => {
        setValue(c);
        onChange(c);
      }}
    />
  );
}

describe("CommunityPicker — joined source", () => {
  it("single mode: opens the sheet, selects one community and closes", async () => {
    const onChange = jest.fn();
    await renderUi(<SinglePicker onChange={onChange} />);

    await fireEvent.press(screen.getByLabelText("Community"));
    expect(await screen.findByText("Select community")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Nigerians in Berlin"));

    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ id: "community-2" }),
      ),
    );
    // Sheet closed; trigger shows the picked community.
    expect(screen.queryByText("Select community")).toBeNull();
    expect(await screen.findByText("Nigerians in Berlin")).toBeTruthy();
  });

  it("multiple mode: toggles rows and confirms with Done", async () => {
    const onChange = jest.fn();
    await renderUi(<MultiPicker onChange={onChange} />);

    await fireEvent.press(screen.getByLabelText("Communities"));
    expect(await screen.findByText("Select communities")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Ethiopians in Paris"));
    await fireEvent.press(screen.getByLabelText("Nigerians in Berlin"));

    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith([
        expect.objectContaining({ id: "community-3" }),
        expect.objectContaining({ id: "community-2" }),
      ]),
    );
    expect(screen.getByText("2 selected")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Done"));
    expect(screen.queryByText("Select communities")).toBeNull();
  });

  it("toggles a selected row off in multiple mode", async () => {
    const onChange = jest.fn();
    await renderUi(<MultiPicker onChange={onChange} initial={[REF3]} />);

    await fireEvent.press(screen.getByLabelText(/Communities/));
    await fireEvent.press(await screen.findByLabelText("Ethiopians in Paris"));

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith([]));
  });

  it("filters the joined list locally while searching", async () => {
    await renderUi(<MultiPicker onChange={jest.fn()} />);

    await fireEvent.press(screen.getByLabelText("Communities"));
    await fireEvent.changeText(
      await screen.findByPlaceholderText("Search communities…"),
      "paris",
    );

    expect(await screen.findByLabelText("Ethiopians in Paris")).toBeTruthy();
    expect(screen.queryByLabelText("Nigerians in Berlin")).toBeNull();
    expect(screen.queryByLabelText("Ethiopians in Berlin")).toBeNull();
  });

  it("removes a community through its chip", async () => {
    const onChange = jest.fn();
    await renderUi(<MultiPicker onChange={onChange} initial={[REF2, REF3]} />);

    await fireEvent.press(
      screen.getByLabelText("Remove Ethiopians in Paris"),
    );

    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({ id: "community-2" }),
    ]);
  });

  it("enforces the selection limit and explains it", async () => {
    const onChange = jest.fn();
    await renderUi(
      <MultiPicker onChange={onChange} maxSelections={1} />,
    );

    await fireEvent.press(screen.getByLabelText("Communities"));
    await fireEvent.press(await screen.findByLabelText("Ethiopians in Berlin"));

    expect(
      await screen.findByText(/You can select up to 1 communities/),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Nigerians in Berlin"));
    // Still only the first pick — the capped row cannot be added.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: "community-1" }),
    ]);
  });

  it("keeps selections visible while the list is filtered away", async () => {
    await renderUi(<MultiPicker onChange={jest.fn()} initial={[REF3]} />);

    await fireEvent.press(screen.getByLabelText(/Communities/));
    await fireEvent.changeText(
      await screen.findByPlaceholderText("Search communities…"),
      "berlin",
    );

    // The row is filtered out but the chip preserves the selection.
    expect(screen.queryByLabelText("Ethiopians in Paris")).toBeNull();
    expect(
      screen.getAllByLabelText("Remove Ethiopians in Paris").length,
    ).toBeGreaterThan(0);
  });
});

describe("CommunityPicker — catalogue source", () => {
  const catalogue = (items: unknown[], total = items.length) =>
    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/taxonomy/communities?")
        ? Promise.resolve({ items, total, page: 0, size: 2 })
        : Promise.resolve({ items: [] }),
    );

  it("loads the catalogue remotely when the sheet opens", async () => {
    catalogue([C1, C2], 3);
    await renderUi(<MultiPicker onChange={jest.fn()} source="catalogue" />);

    expect(mockClient.get).not.toHaveBeenCalledWith(
      expect.stringContaining("/taxonomy/communities"),
      expect.anything(),
    );

    await fireEvent.press(screen.getByLabelText("Communities"));

    expect(await screen.findByLabelText("Nigerians in Berlin")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/taxonomy/communities?"),
      { authenticated: true },
    );
  });

  it("debounces remote search and issues a filtered request", async () => {
    catalogue([C2]);
    await renderUi(<MultiPicker onChange={jest.fn()} source="catalogue" />);

    await fireEvent.press(screen.getByLabelText("Communities"));
    await screen.findByLabelText("Nigerians in Berlin");

    await fireEvent.changeText(
      screen.getByPlaceholderText("Search communities…"),
      "nigerian",
    );

    await waitFor(() => {
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("search=nigerian"),
        expect.anything(),
      );
    });
  });

  it("accumulates paged results and stops at the catalogue end", async () => {
    mockClient.get.mockImplementation((url: string) => {
      if (!url.startsWith("/api/v1/taxonomy/communities?")) {
        return Promise.resolve({ items: [] });
      }
      return url.includes("page=1")
        ? Promise.resolve({
            // Page 2 repeats community-1 — duplicates must be dropped.
            items: [C1, C3],
            total: 3,
            page: 1,
            size: 2,
          })
        : Promise.resolve({ items: [C1, C2], total: 3, page: 0, size: 2 });
    });

    const { result } = await renderHook(() =>
      useCommunitySearch("", { pageSize: 2 }),
    );

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.hasMore).toBe(true);

    await result.current.loadMore();

    await waitFor(() => {
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("page=1"),
        expect.anything(),
      );
    });
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    expect(result.current.hasMore).toBe(false);
    // loadMore is a no-op once the catalogue is exhausted.
    await result.current.loadMore();
    expect(
      mockClient.get.mock.calls.filter(([u]) =>
        String(u).includes("page=2"),
      ),
    ).toHaveLength(0);
  });

  it("ignores stale responses when the query changes mid-flight", async () => {
    const releases: (() => void)[] = [];
    mockClient.get.mockImplementation((url: string) => {
      const resolve =
        url.includes("search=second")
          ? () => ({ items: [C2], total: 1, page: 0, size: 25 })
          : () => ({ items: [C1], total: 1, page: 0, size: 25 });
      return new Promise((r) => {
        releases.push(() => r(resolve()));
      });
    });

    const { result, rerender } = await renderHook(
      ({ q }: { q: string }) => useCommunitySearch(q, { debounceMs: 0 }),
      { initialProps: { q: "first" } },
    );
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("search=first"),
        expect.anything(),
      ),
    );
    await rerender({ q: "second" });
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("search=second"),
        expect.anything(),
      ),
    );
    // Resolve newest first: the stale earlier responses must be dropped by
    // the hook's request guard, leaving the latest query's results.
    for (const release of [...releases].reverse()) release();
    await waitFor(() =>
      expect(result.current.items.map((c) => c.id)).toEqual(["community-2"]),
    );
  });

  it("shows the loading state while the first page resolves", async () => {
    mockClient.get.mockImplementation(() => new Promise(() => {}));
    await renderUi(<MultiPicker onChange={jest.fn()} source="catalogue" />);

    await fireEvent.press(screen.getByLabelText("Communities"));

    expect(await screen.findByText("Loading communities…")).toBeTruthy();
  });

  it("shows the empty state for an empty catalogue", async () => {
    catalogue([]);
    await renderUi(<MultiPicker onChange={jest.fn()} source="catalogue" />);

    await fireEvent.press(screen.getByLabelText("Communities"));

    expect(await screen.findByText("No communities found.")).toBeTruthy();
  });

  it("shows the error state and retries", async () => {
    mockClient.get.mockRejectedValueOnce(new Error("network down"));
    catalogue([C1]);
    await renderUi(<MultiPicker onChange={jest.fn()} source="catalogue" />);

    await fireEvent.press(screen.getByLabelText("Communities"));

    expect(
      await screen.findByText("Could not load communities."),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Try again"));

    expect(await screen.findByLabelText("Ethiopians in Berlin")).toBeTruthy();
  });
});

describe("CommunityAudienceSelector", () => {
  const ALL_MODES = [
    "PRIMARY_COMMUNITY",
    "SELECTED_COMMUNITIES",
    "ALL_SAME_ORIGIN",
    "ALL_SAME_CURRENT_COUNTRY",
  ] as const;

  function Selector({
    onChange,
    availability,
    initial = null,
  }: {
    onChange: (t: CommunityTargeting) => void;
    availability?: Partial<
      Record<string, CommunityTargetingModeAvailability>
    >;
    initial?: CommunityTargeting | null;
  }) {
    const [value, setValue] = useState<CommunityTargeting | null>(initial);
    return (
      <CommunityAudienceSelector
        value={value}
        modes={ALL_MODES}
        availability={availability}
        onChange={(t) => {
          setValue(t);
          onChange(t);
        }}
      />
    );
  }

  it("emits PRIMARY_COMMUNITY with the active community id", async () => {
    const onChange = jest.fn();
    await renderUi(<Selector onChange={onChange} />);

    await fireEvent.press(screen.getByLabelText("Current community"));

    expect(onChange).toHaveBeenCalledWith({
      mode: "PRIMARY_COMMUNITY",
      communityId: "community-1",
    });
  });

  it("emits SELECTED_COMMUNITIES with the picked ids", async () => {
    const onChange = jest.fn();
    await renderUi(<Selector onChange={onChange} />);

    await fireEvent.press(screen.getByLabelText("Selected communities"));
    expect(onChange).toHaveBeenLastCalledWith({
      mode: "SELECTED_COMMUNITIES",
      communityIds: [],
    });

    await fireEvent.press(await screen.findByLabelText("Choose communities"));
    expect(await screen.findByText("Select communities")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Ethiopians in Paris"));
    await fireEvent.press(screen.getByLabelText("Done"));

    expect(onChange).toHaveBeenLastCalledWith({
      mode: "SELECTED_COMMUNITIES",
      communityIds: ["community-3"],
    });
    // Chip is removable after the sheet closes.
    await fireEvent.press(screen.getByLabelText("Remove Ethiopians in Paris"));
    expect(onChange).toHaveBeenLastCalledWith({
      mode: "SELECTED_COMMUNITIES",
      communityIds: [],
    });
  });

  it("emits ALL_SAME_ORIGIN with the profile origin country", async () => {
    const onChange = jest.fn();
    await renderUi(<Selector onChange={onChange} />);

    await fireEvent.press(screen.getByLabelText("All communities sharing my origin"));

    expect(onChange).toHaveBeenCalledWith({
      mode: "ALL_SAME_ORIGIN",
      originCountryId: "country-et",
    });
  });

  it("emits ALL_SAME_CURRENT_COUNTRY with the profile current country", async () => {
    const onChange = jest.fn();
    await renderUi(<Selector onChange={onChange} />);

    await fireEvent.press(
      screen.getByLabelText("All communities in my current country"),
    );

    expect(onChange).toHaveBeenCalledWith({
      mode: "ALL_SAME_CURRENT_COUNTRY",
      destinationCountryId: "country-de",
    });
  });

  it("renders a gated option disabled with its reason and ignores presses", async () => {
    const onChange = jest.fn();
    await renderUi(
      <Selector
        onChange={onChange}
        availability={{
          ALL_SAME_ORIGIN: {
            enabled: false,
            reason: "Upgrade to reach more communities.",
          },
        }}
      />,
    );

    expect(
      screen.getByText("Upgrade to reach more communities."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("All communities sharing my origin"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("disables origin targeting when the profile has no origin country", async () => {
    mockSession = {
      ...baseSession(),
      profile: { ...baseSession().profile, originCountryId: null },
    };
    const onChange = jest.fn();
    await renderUi(<Selector onChange={onChange} />);

    expect(
      screen.getByText("Set your origin country in your profile first."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("All communities sharing my origin"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not render modes the feature did not permit", async () => {
    const onChange = jest.fn();
    await renderUi(
      <CommunityAudienceSelector
        value={null}
        onChange={onChange}
        modes={["PRIMARY_COMMUNITY"]}
      />,
    );

    expect(screen.getByLabelText("Current community")).toBeTruthy();
    expect(screen.queryByLabelText("Selected communities")).toBeNull();
    expect(
      screen.queryByLabelText("All communities sharing my origin"),
    ).toBeNull();
  });
});

describe("community targeting utils", () => {
  it("dedupes ids preserving order", async () => {
    expect(dedupeIds(["a", "b", "a", "c", "b"])).toEqual(["a", "b", "c"]);
  });

  it("maps active memberships onto refs via access contexts", async () => {
    const refs = joinedCommunityRefs({
      memberships: [
        {
          communityId: "community-1",
          userId: "u",
          role: "MEMBER",
          status: "ACTIVE",
          joinedAt: "t",
        },
        {
          communityId: "community-left",
          userId: "u",
          role: "MEMBER",
          status: "LEFT",
          joinedAt: "t",
        },
        // ACTIVE but missing from access contexts — gated server-side, skip.
        {
          communityId: "community-gated",
          userId: "u",
          role: "MEMBER",
          status: "ACTIVE",
          joinedAt: "t",
        },
      ],
      access: {
        defaultCommunityId: "community-1",
        activeCommunityId: "community-1",
        communities: [
          {
            communityId: "community-1",
            communityName: "Ethiopians in Berlin",
            accessType: "DEFAULT",
            originCountryId: "country-et",
            destinationCountryId: "country-de",
            modules: {},
          },
        ],
      },
    } as never);

    expect(refs).toEqual([
      {
        id: "community-1",
        name: "Ethiopians in Berlin",
        originCountryId: "country-et",
        destinationCountryId: "country-de",
        accessType: "DEFAULT",
      },
    ]);
  });

  it("maps the reusable model onto feed target fields", async () => {
    expect(
      toFeedTargetFields({
        mode: "PRIMARY_COMMUNITY",
        communityId: "c1",
      }),
    ).toEqual({ targetMode: "SINGLE_COMMUNITY" });
    expect(
      toFeedTargetFields({
        mode: "SELECTED_COMMUNITIES",
        communityIds: ["c1", "c1", "c2"],
      }),
    ).toEqual({
      targetMode: "SELECTED_COMMUNITIES",
      targetCommunityIds: ["c1", "c2"],
    });
    expect(
      toFeedTargetFields({ mode: "ALL_SAME_ORIGIN", originCountryId: "et" }),
    ).toEqual({ targetMode: "ALL_SAME_ORIGIN" });
    expect(
      toFeedTargetFields({
        mode: "ALL_SAME_CURRENT_COUNTRY",
        destinationCountryId: "de",
      }),
    ).toEqual({ targetMode: "ALL_SAME_CURRENT_COUNTRY" });
  });

  it("restores the model from persisted feed fields", async () => {
    expect(
      fromFeedTargetFields({
        targetMode: "SINGLE_COMMUNITY",
        communityId: "c1",
      }),
    ).toEqual({ mode: "PRIMARY_COMMUNITY", communityId: "c1" });
    expect(
      fromFeedTargetFields({
        targetMode: "SELECTED_COMMUNITIES",
        communityId: "c1",
        targetCommunityIds: ["c1", "c2"],
      }),
    ).toEqual({
      mode: "SELECTED_COMMUNITIES",
      communityIds: ["c1", "c2"],
    });
    expect(
      fromFeedTargetFields({
        targetMode: "ALL_SAME_ORIGIN",
        communityId: "c1",
        originCountryId: "et",
      }),
    ).toEqual({ mode: "ALL_SAME_ORIGIN", originCountryId: "et" });
    expect(
      fromFeedTargetFields({
        targetMode: "SELECTED_COMMUNITIES",
        communityId: "c1",
        targetCommunityIds: [],
      }),
    ).toBeNull();
  });

  it("validates each targeting mode", async () => {
    expect(validateTargeting(null)).toBe(
      "Choose where this should be shared.",
    );
    expect(
      validateTargeting({ mode: "PRIMARY_COMMUNITY", communityId: "" }),
    ).toBe("Choose a community.");
    expect(
      validateTargeting({ mode: "PRIMARY_COMMUNITY", communityId: "c1" }),
    ).toBeNull();
    expect(
      validateTargeting({ mode: "SELECTED_COMMUNITIES", communityIds: [] }),
    ).toBe("Choose at least one community.");
    expect(
      validateTargeting({
        mode: "SELECTED_COMMUNITIES",
        communityIds: ["c1", "c1"],
      }),
    ).toBe("The same community is selected more than once.");
    expect(
      validateTargeting(
        { mode: "SELECTED_COMMUNITIES", communityIds: ["c1", "c2"] },
        { maxSelections: 1 },
      ),
    ).toBe("You can select up to 1 communities.");
    expect(
      validateTargeting({ mode: "ALL_SAME_ORIGIN", originCountryId: "et" }),
    ).toBeNull();
    expect(
      validateTargeting({
        mode: "ALL_SAME_CURRENT_COUNTRY",
        destinationCountryId: "",
      }),
    ).toBe("Your current country is not set.");
  });
});
