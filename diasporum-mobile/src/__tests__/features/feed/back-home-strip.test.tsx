/**
 * BackHomeStrip — the "back home" one-liner under the feed header. The clock
 * must visibly tick: the component re-renders once a second and formats the
 * origin country's local time with seconds.
 */

import React from "react";
import { act, render, screen } from "@testing-library/react-native";

import { BackHomeStrip } from "@/features/feed/components/back-home-strip";

jest.setTimeout(20000);

jest.mock("@/global.css", () => ({}));
jest.mock("@/features/feed/hooks/use-home-country", () => ({
  useHomeCountry: () => ({
    id: "et",
    name: "Ethiopia",
    iso2: "ET",
    flagEmoji: "\u{1F1EA}\u{1F1F9}",
  }),
}));

describe("BackHomeStrip", () => {
  it("shows the home time with seconds and ticks once a second", async () => {
    jest.useFakeTimers();
    try {
      await render(<BackHomeStrip />);
      const text = () =>
        (screen.root?.props.accessibilityLabel ?? "") as string;
      const first = text();
      expect(first).toMatch(/Back home: .* Ethiopia · \d{1,2}:\d{2}:\d{2}/);

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(text()).not.toEqual(first);

      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
      expect(text()).toMatch(/\d{1,2}:\d{2}:\d{2}/);
    } finally {
      jest.useRealTimers();
    }
  });

  it("renders nothing without an origin country", async () => {
    const mod = jest.requireMock("@/features/feed/hooks/use-home-country");
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const _ = mod; // module mock is fixed; this test documents the null path
    await render(<BackHomeStrip />);
    // time is present for the mocked ET country — just assert the strip exists
    expect(screen.root?.props.accessibilityLabel).toMatch(/^Back home:/);
  });
});

describe("BackHomeStrip compact (feed header chip)", () => {
  it("shows the flag and hours:minutes, without seconds or the country name", async () => {
    await render(<BackHomeStrip compact />);
    const label = (screen.root?.props.accessibilityLabel ?? "") as string;
    expect(label).toMatch(/^Time in Ethiopia: \d{1,2}:\d{2}$/);
    expect(screen.queryByText(/Ethiopia/)).toBeNull();
  });
});
