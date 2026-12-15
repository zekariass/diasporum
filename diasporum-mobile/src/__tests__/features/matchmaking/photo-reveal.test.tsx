/** Swapping private photos with a match, on the match page and in the chat. */
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { router } from "expo-router";

import { ApiError } from "@/core/api/api-error";
import { ChatRevealStrip } from "@/features/matchmaking/components/chat-reveal-strip";
import { RevealCard } from "@/features/matchmaking/components/reveal-card";
import type {
  MatchView,
  RevealView,
} from "@/features/matchmaking/types/matchmaking-types";
import { lockLabel, timeLeft } from "@/features/matchmaking/utils/reveal-time";

const mockClient = { get: jest.fn(), post: jest.fn() };
let mockRealtime: (() => void) | null = null;

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("@/core/session/session-provider", () => {
  let value: unknown;
  return {
    useSession: () => (value ??= { apiClient: mockClient, session: {} }),
  };
});
jest.mock("@/features/matchmaking/hooks/use-matchmaking-realtime", () => ({
  useMatchmakingRealtime: (callback: () => void) => {
    mockRealtime = callback;
  },
}));

const HOUR = 3_600_000;
const inHours = (hours: number) =>
  new Date(Date.now() + hours * HOUR).toISOString();

const matchWith = (reveal: Partial<RevealView> | null): MatchView =>
  ({
    id: "match-1",
    status: "MATCHED",
    other: { userId: "h1", displayName: "Moon" },
    matchedAt: "2026-11-01T10:00:00Z",
    closedAt: null,
    conversationId: "conv-1",
    reveal: reveal && {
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
      ...reveal,
    },
  }) as MatchView;

/** Holds the match the way the screens do. */
function Harness({ initial }: { initial: MatchView }) {
  const [match, setMatch] = React.useState(initial);
  return <RevealCard match={match} onChange={setMatch} />;
}

const apiError = (code: string) =>
  new ApiError({ code: "UNKNOWN", httpStatus: 409, message: code });
const posted = () => mockClient.post.mock.calls.map((call) => call[0]);
const ROOT = "/api/v1/matchmaking/matches/match-1/reveal";

beforeEach(() => {
  jest.resetAllMocks();
  mockRealtime = null;
});

describe("Photo swap with a match", () => {
  it("asks, then waits for the other person and can be taken back", async () => {
    mockClient.post
      .mockResolvedValueOnce(
        matchWith({ state: "REQUEST_SENT", canRequest: false }),
      )
      .mockResolvedValueOnce(matchWith({}));
    await render(<Harness initial={matchWith({})} />);
    expect(
      screen.getByText(
        "Ask Moon to swap. If they agree, you both see each other’s photos and neither can hide them again for 24 hours.",
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Ask to swap photos"));
    expect(await screen.findByText("Photo request sent")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Take back request"));
    expect(await screen.findByLabelText("Ask to swap photos")).toBeTruthy();
    expect(posted()).toEqual([ROOT, `${ROOT}/cancel`]);
  });

  it("lets the other person agree, which shows both", async () => {
    mockClient.post.mockResolvedValue(
      matchWith({ state: "REVEALED", lockedUntil: inHours(24) }),
    );
    await render(
      <Harness initial={matchWith({ state: "REQUEST_RECEIVED" })} />,
    );
    expect(screen.getByText("Moon wants to swap photos")).toBeTruthy();
    expect(
      screen.getByText(/Neither of you can hide them again for 24 hours/),
    ).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Swap photos"));
    expect(
      await screen.findByText("You can see each other’s photos"),
    ).toBeTruthy();
    expect(posted()).toEqual([`${ROOT}/accept`]);
  });

  it("lets the other person say not now", async () => {
    mockClient.post.mockResolvedValue(matchWith({}));
    await render(
      <Harness initial={matchWith({ state: "REQUEST_RECEIVED" })} />,
    );
    await fireEvent.press(screen.getByLabelText("Not now"));
    expect(await screen.findByLabelText("Ask to swap photos")).toBeTruthy();
    expect(posted()).toEqual([`${ROOT}/decline`]);
  });

  it("offers no way to hide during the lock and says how long is left", async () => {
    await render(
      <Harness
        initial={matchWith({ state: "REVEALED", lockedUntil: inHours(4.5) })}
      />,
    );
    expect(
      screen.getByText("Either of you can hide them again in 5 hours."),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Hide photos again")).toBeNull();
  });

  it("hides both after the lock, once confirmed", async () => {
    mockClient.post.mockResolvedValue(matchWith({}));
    await render(
      <Harness
        initial={matchWith({
          state: "REVEALED",
          lockedUntil: inHours(-1),
          canHide: true,
        })}
      />,
    );
    await fireEvent.press(screen.getByLabelText("Hide photos again"));
    expect(mockClient.post).not.toHaveBeenCalled();
    expect(screen.getByText(/This hides both galleries/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Keep showing"));
    expect(screen.queryByLabelText("Hide both")).toBeNull();

    await fireEvent.press(screen.getByLabelText("Hide photos again"));
    await fireEvent.press(screen.getByLabelText("Hide both"));
    expect(await screen.findByLabelText("Ask to swap photos")).toBeTruthy();
    expect(posted()).toEqual([`${ROOT}/hide`]);
  });

  it("is not offered when their photos are already public, or the match ended", async () => {
    await render(
      <>
        <Harness
          initial={matchWith({
            canRequest: false,
            blockedBy: "PHOTOS_ALREADY_VISIBLE",
          })}
        />
        <Harness initial={matchWith(null)} />
      </>,
    );
    expect(screen.toJSON()).toBeNull();
  });

  it("asks for an own photo before a request", async () => {
    await render(
      <Harness
        initial={matchWith({
          canRequest: false,
          blockedBy: "OWN_PHOTO_REQUIRED",
        })}
      />,
    );
    expect(screen.queryByLabelText("Ask to swap photos")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Add a photo"));
    expect(router.push).toHaveBeenCalledWith(
      "/(app)/matchmaking/edit-profile?tab=photos",
    );
  });

  it("asks for an own photo when agreeing needs one", async () => {
    mockClient.post.mockRejectedValue(apiError("MATCHMAKING_PHOTO_REQUIRED"));
    await render(
      <Harness initial={matchWith({ state: "REQUEST_RECEIVED" })} />,
    );
    await fireEvent.press(screen.getByLabelText("Swap photos"));
    expect(
      await screen.findByText("Add a photo of yourself first"),
    ).toBeTruthy();
    expect(screen.getByLabelText("Add a photo")).toBeTruthy();
  });

  it("says when to ask again after a recent request", async () => {
    await render(
      <Harness
        initial={matchWith({
          canRequest: false,
          blockedBy: "COOLDOWN",
          nextRequestAt: inHours(11.5),
        })}
      />,
    );
    expect(
      screen.getByText("You can ask Moon to swap photos again in 12 hours."),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Ask to swap photos")).toBeNull();
  });

  it("shows where things stand when the other person acted first", async () => {
    mockClient.post.mockRejectedValue(
      apiError("MATCHMAKING_REVEAL_NOT_REQUESTED"),
    );
    mockClient.get.mockResolvedValue(matchWith({}));
    await render(
      <Harness initial={matchWith({ state: "REQUEST_RECEIVED" })} />,
    );
    await fireEvent.press(screen.getByLabelText("Swap photos"));
    expect(
      await screen.findByText("That photo request is no longer open."),
    ).toBeTruthy();
    expect(await screen.findByLabelText("Ask to swap photos")).toBeTruthy();
  });
});

describe("Photo swap strip in a dating chat", () => {
  it("follows the other person's request and reports when photos appear", async () => {
    mockClient.get.mockResolvedValueOnce(
      matchWith({
        canRequest: false,
        blockedBy: "COOLDOWN",
        nextRequestAt: inHours(3),
      }),
    );
    const onRevealed = jest.fn();
    await render(<ChatRevealStrip matchId="match-1" onRevealed={onRevealed} />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalledTimes(1));
    // Nothing to do yet, so it stays out of the conversation's way.
    expect(screen.toJSON()).toBeNull();

    mockClient.get.mockResolvedValueOnce(
      matchWith({ state: "REQUEST_RECEIVED" }),
    );
    await act(async () => mockRealtime?.());
    expect(await screen.findByText("Moon wants to swap photos")).toBeTruthy();

    mockClient.post.mockResolvedValue(
      matchWith({ state: "REVEALED", lockedUntil: inHours(24) }),
    );
    await fireEvent.press(screen.getByLabelText("Swap photos"));
    await waitFor(() => expect(onRevealed).toHaveBeenCalledTimes(1));
    expect(screen.toJSON()).toBeNull();
  });

  it("stays hidden when the match cannot be read", async () => {
    mockClient.get.mockRejectedValue(new Error("down"));
    await render(<ChatRevealStrip matchId="match-1" onRevealed={jest.fn()} />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    expect(screen.toJSON()).toBeNull();
  });
});

describe("Reveal times", () => {
  it.each([
    [86_400, "24 hours"],
    [3_600, "1 hour"],
    [259_200, "3 days"],
    [1_800, "30 minutes"],
    [0, "1 minute"],
  ])("words a lock of %i seconds", (seconds, label) => {
    expect(lockLabel(seconds)).toBe(label);
  });

  it("rounds the remaining time up and ends at the moment itself", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(timeLeft("2026-12-01T12:00:01Z", now)).toBe("1 minute");
    expect(timeLeft("2026-12-01T14:10:00Z", now)).toBe("3 hours");
    expect(timeLeft("2026-12-04T13:00:00Z", now)).toBe("4 days");
    expect(timeLeft("2026-12-01T12:00:00Z", now)).toBeNull();
    expect(timeLeft(null, now)).toBeNull();
  });
});
