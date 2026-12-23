/** The shared report flow: readable reasons, details, confirmation or an inline error. */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import { ReportSheet } from "@/shared/components/report-sheet";

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

const mockToast = jest.fn();
jest.mock("@/shared/components/social/toast", () => ({
  useToast: () => ({ show: mockToast, hide: jest.fn() }),
}));

function mount(onSubmit: jest.Mock, onClose = jest.fn()) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ReportSheet visible title="Report post" onClose={onClose} onSubmit={onSubmit} />
    </SafeAreaProvider>,
  );
}

describe("ReportSheet", () => {
  beforeEach(() => mockToast.mockReset());

  it("lists every reason and sends the chosen one with details", async () => {
    const onSubmit = jest.fn().mockResolvedValue({});
    const onClose = jest.fn();
    await mount(onSubmit, onClose);

    expect(screen.getByLabelText("Send report")).toBeDisabled();
    for (const label of ["Spam", "Hate speech", "Private information", "Something else"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    await fireEvent.press(screen.getByLabelText("Scam or fraud"));
    await fireEvent.changeText(screen.getByLabelText("Details"), "  Fake listing  ");
    await fireEvent.press(screen.getByLabelText("Send report"));

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ reason: "SCAM", details: "Fake listing" }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith("Report sent. Our moderators will review it.");
  });

  it("keeps the sheet open with the error when sending fails", async () => {
    const onSubmit = jest.fn().mockRejectedValue(new Error("offline"));
    const onClose = jest.fn();
    await mount(onSubmit, onClose);

    await fireEvent.press(screen.getByLabelText("Spam"));
    await fireEvent.press(screen.getByLabelText("Send report"));

    expect(await screen.findByText("Your report couldn't be sent. Try again.")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes with a note when the item was already reported", async () => {
    const duplicate = new ApiError({
      code: "CONFLICT",
      httpStatus: 409,
      backendCode: "REPORT_DUPLICATE",
    });
    const onSubmit = jest.fn().mockRejectedValue(duplicate);
    const onClose = jest.fn();
    await mount(onSubmit, onClose);

    await fireEvent.press(screen.getByLabelText("Spam"));
    await fireEvent.press(screen.getByLabelText("Send report"));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockToast).toHaveBeenCalledWith("You've already reported this.");
  });
});
