/**
 * appAlert — the themed stand-in for Alert.alert: every button is shown
 * (Android's native dialog stops at three), Cancel goes last, a lone choice
 * is the filled one, and without a host it falls back to the native dialog.
 */
import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import {
  actionsFor,
  AlertHost,
  appAlert,
  toneFor,
} from "@/shared/components/alert-host";

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

describe("actionsFor", () => {
  it("defaults to a single filled OK", () => {
    expect(actionsFor([])).toEqual([
      { label: "OK", onPress: undefined, style: "primary" },
    ]);
  });

  it("keeps every choice, quiet when there are several, with Cancel last", () => {
    const actions = actionsFor([
      { text: "Cancel", style: "cancel" },
      { text: "7 days" },
      { text: "30 days" },
      { text: "90 days" },
    ]);
    expect(actions.map((a) => a.label)).toEqual(["7 days", "30 days", "90 days", "Cancel"]);
    expect(actions.map((a) => a.style)).toEqual(["default", "default", "default", "cancel"]);
  });

  it("fills a lone confirming button and keeps destructive ones red", () => {
    expect(
      actionsFor([
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive" },
      ]).map((a) => a.style),
    ).toEqual(["destructive", "cancel"]);
    expect(
      actionsFor([{ text: "Cancel", style: "cancel" }, { text: "Save" }]).map((a) => a.style),
    ).toEqual(["primary", "cancel"]);
  });
});

describe("toneFor", () => {
  it("reads the tone from the title and buttons", () => {
    expect(toneFor("Couldn't delete post", [])).toBe("error");
    expect(toneFor("Could not save", [])).toBe("error");
    expect(toneFor("Delete post?", [{ text: "Delete", style: "destructive" }])).toBe("warning");
    expect(toneFor("Report submitted", [])).toBe("success");
    expect(toneFor("Reporting period", [])).toBe("info");
  });
});

describe("appAlert", () => {
  afterEach(() => jest.restoreAllMocks());

  it("falls back to the native dialog with the same arguments when no host is mounted", () => {
    const native = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    appAlert("Title", "Body");
    expect(native).toHaveBeenCalledWith("Title", "Body");
  });

  it("shows every button through the host and runs the chosen one", async () => {
    const native = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const picks: string[] = [];
    await render(<AlertHost />);
    await act(async () => {
      appAlert("Reporting period", "Metrics cover the selected number of days.", [
        { text: "7 days", onPress: () => picks.push("7") },
        { text: "30 days", onPress: () => picks.push("30") },
        { text: "90 days", onPress: () => picks.push("90") },
        { text: "Cancel", style: "cancel" },
      ]);
    });

    expect(native).not.toHaveBeenCalled();
    expect(screen.getByText("Reporting period")).toBeTruthy();
    expect(screen.getByLabelText("90 days")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("90 days"));
    expect(picks).toEqual(["90"]);
    expect(screen.queryByText("Reporting period")).toBeNull();
  });

  it("queues an alert raised while another is showing", async () => {
    await render(<AlertHost />);
    await act(async () => {
      appAlert("First");
      appAlert("Second");
    });
    expect(screen.getByText("First")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("OK"));
    expect(screen.getByText("Second")).toBeTruthy();
  });

  it("only lets the backdrop dismiss an alert that has a way out", async () => {
    const onCancel = jest.fn();
    await render(<AlertHost />);
    await act(async () => {
      appAlert("Delete post?", undefined, [
        { text: "Cancel", style: "cancel", onPress: onCancel },
        { text: "Delete", style: "destructive" },
      ]);
    });
    await fireEvent.press(screen.getByLabelText("Dismiss alert", { includeHiddenElements: true }));
    expect(onCancel).toHaveBeenCalled();
    expect(screen.queryByText("Delete post?")).toBeNull();

    await act(async () => {
      appAlert("Pick one", undefined, [{ text: "A" }, { text: "B" }]);
    });
    await fireEvent.press(screen.getByLabelText("Dismiss alert", { includeHiddenElements: true }));
    expect(screen.getByText("Pick one")).toBeTruthy();
  });
});
