/**
 * Payout accounts: API paths, command building from per-country requirements
 * (top-level columns vs bankDetails, normalisation, pattern checks, OTHER),
 * and the screen (empty → add a UK bank account, list, delete in use).
 */
import React from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import PayoutAccountsScreen from "@/features/events/screens/payout-accounts-screen";
import { createPayoutAccountsApi } from "@/features/events/services/payout-accounts-api";
import type { PayoutFieldRequirement } from "@/features/events/types/ticket-types";
import {
  accountCommand,
  accountSummary,
  availableMethods,
  emptyAccountDraft,
  isSensitiveField,
  normaliseField,
  verificationDetail,
} from "@/features/events/utils/payout-accounts";

jest.setTimeout(20000);

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-router", () => {
  const router = { push: jest.fn(), back: jest.fn(), canGoBack: () => true };
  return { router, useRouter: () => router, useLocalSearchParams: () => ({ currency: "GBP" }) };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: "me" }, profile: { currentCountryId: "gb" } },
  }),
}));

const UK: PayoutFieldRequirement = {
  payoutMethod: "BANK_ACCOUNT",
  requiredFields: ["sort_code", "account_number"],
  optionalFields: ["iban", "swift_code", "branch_name"],
  fieldLabels: { sort_code: "Sort Code", account_number: "Account Number", iban: "IBAN" },
  fieldPatterns: { sort_code: "^[0-9]{6}$", account_number: "^[0-9]{8}$" },
};
const ET_MOBILE: PayoutFieldRequirement = {
  payoutMethod: "MOBILE_MONEY",
  requiredFields: ["mobile_money_provider", "mobile_money_phone"],
  optionalFields: [],
  fieldLabels: {},
  fieldPatterns: { mobile_money_phone: "^(\\+251|0)?[79][0-9]{8}$" },
};

describe("payoutAccountsApi", () => {
  beforeEach(() => jest.clearAllMocks());
  it("uses the organiser payout endpoints", async () => {
    mockClient.get.mockResolvedValue({ items: [] });
    mockClient.post.mockResolvedValue({});
    mockClient.delete.mockResolvedValue(undefined);
    const api = createPayoutAccountsApi(mockClient as never);
    const AUTH = { authenticated: true };
    await api.requirements("gb");
    expect(mockClient.get).toHaveBeenCalledWith("/api/v1/payout-account-requirements?countryId=gb", AUTH);
    await api.list();
    expect(mockClient.get).toHaveBeenLastCalledWith("/api/v1/me/payout-accounts", AUTH);
    await api.list("biz-1");
    expect(mockClient.get).toHaveBeenLastCalledWith("/api/v1/me/payout-accounts?businessAccountId=biz-1", AUTH);
    await api.remove("a1");
    expect(mockClient.delete).toHaveBeenCalledWith("/api/v1/me/payout-accounts/a1", AUTH);
  });
});

describe("sensitive payout fields", () => {
  it("masks the numbers that identify the money account, not names or providers", () => {
    for (const key of ["iban", "account_number", "sort_code", "routing_number", "card_number"]) {
      expect(isSensitiveField(key)).toBe(true);
    }
    for (const key of ["bank_name", "swift_code", "mobile_money_provider", "branch_name"]) {
      expect(isSensitiveField(key)).toBe(false);
    }
  });

  it("explains each verification state in plain words", () => {
    expect(verificationDetail("PENDING")).toMatch(/checking/i);
    expect(verificationDetail("VERIFIED")).toMatch(/ready to receive payouts/i);
    expect(verificationDetail("REJECTED", "Name does not match.")).toMatch(/Name does not match\./);
    expect(verificationDetail("REJECTED")).toMatch(/Add a corrected account/);
  });

  it("points the error at the field that needs fixing", () => {
    const d = { ...emptyAccountDraft("gb", "GBP", false), holder: "" };
    expect(accountCommand(d, UK)).toMatchObject({ ok: false, field: "holder" });
    expect(accountCommand({ ...d, holder: "Selam", currency: "G" }, UK)).toMatchObject({ ok: false, field: "currency" });
  });
});

describe("accountCommand", () => {
  it("puts known columns top-level and the rest in bankDetails, normalised", () => {
    const d = {
      ...emptyAccountDraft("gb", "gbp", true),
      holder: " Selam  T ",
      fields: { sort_code: "12-34-56", account_number: "1234 5678", swift_code: "nwbk gb2l" },
    };
    expect(accountCommand(d, UK)).toEqual({
      ok: true,
      body: {
        payoutMethod: "BANK_ACCOUNT",
        countryId: "gb",
        currencyCode: "GBP",
        accountHolderName: "Selam  T",
        isDefault: true,
        accountNumber: "12345678",
        bankDetails: { sort_code: "123456", swift_code: "NWBKGB2L" },
      },
    });
  });

  it("checks required fields and patterns", () => {
    const d = { ...emptyAccountDraft("gb", "GBP", false), holder: "Selam" };
    expect(accountCommand({ ...d, fields: { account_number: "12345678" } }, UK)).toEqual({
      ok: false,
      error: "Enter the sort code.",
      field: "sort_code",
    });
    expect(accountCommand({ ...d, fields: { sort_code: "12345", account_number: "12345678" } }, UK)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/sort code/),
    });
    const mm = { ...d, method: "MOBILE_MONEY" as const };
    expect(
      accountCommand({ ...mm, fields: { mobile_money_provider: "Telebirr", mobile_money_phone: "+251 911 234 567" } }, ET_MOBILE),
    ).toMatchObject({ ok: true, body: { mobileMoneyProvider: "Telebirr", mobileMoneyPhone: "+251911234567" } });
  });

  it("sends free text for OTHER and lists OTHER last", () => {
    const d = { ...emptyAccountDraft("xx", "USD", false), holder: "Abebe", method: "OTHER" as const, otherDetails: "PayPal a@b.c" };
    expect(accountCommand(d, null)).toMatchObject({ ok: true, body: { payoutMethod: "OTHER", otherDetails: { details: "PayPal a@b.c" } } });
    expect(availableMethods([UK])).toEqual(["BANK_ACCOUNT", "OTHER"]);
    expect(availableMethods([])).toEqual(["OTHER"]);
    expect(normaliseField("branch_name", "  Leeds   City ")).toBe("Leeds City");
  });

  it("summarises masked accounts", () => {
    expect(
      accountSummary({ payoutMethod: "BANK_ACCOUNT", bankName: null, accountNumber: "****5678" } as never),
    ).toBe("Bank account · ****5678");
  });
});

// ── screen ──────────────────────────────────────────────────────────────────

const account = {
  id: "a1",
  businessAccountId: null,
  payoutMethod: "BANK_ACCOUNT",
  countryId: "gb",
  currencyCode: "GBP",
  accountHolderName: "Selam T",
  bankName: null,
  iban: null,
  accountNumber: "****5678",
  mobileMoneyProvider: null,
  mobileMoneyPhone: null,
  verificationStatus: "PENDING",
  isDefault: true,
};

function routeGets(accounts: unknown[]) {
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith("/api/v1/me/payout-accounts")) return Promise.resolve({ items: accounts });
    if (path.startsWith("/api/v1/taxonomy/countries"))
      return Promise.resolve({ items: [{ id: "gb", name: "United Kingdom", iso2: "GB", flagEmoji: null }] });
    if (path.startsWith("/api/v1/payout-account-requirements")) return Promise.resolve({ items: [UK] });
    return Promise.reject(new Error("unexpected " + path));
  });
}

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <PayoutAccountsScreen />
    </SafeAreaProvider>,
  );
}

describe("PayoutAccountsScreen", () => {
  beforeEach(() => jest.clearAllMocks());

  it("adds a UK bank account from the country's requirements", async () => {
    routeGets([]);
    mockClient.post.mockResolvedValue(account);
    await mount();
    await fireEvent.press(await screen.findByText("Add payout account"));
    expect(await screen.findByLabelText("Sort Code", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByLabelText("IBAN (optional)")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Account holder name"), "Selam T");
    await fireEvent.changeText(screen.getByLabelText("Sort Code"), "12-34-56");
    await fireEvent.changeText(screen.getByLabelText("Account Number"), "12345678");
    await fireEvent.press(screen.getByLabelText("Save payout account"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/me/payout-accounts",
        {
          payoutMethod: "BANK_ACCOUNT",
          countryId: "gb",
          currencyCode: "GBP",
          accountHolderName: "Selam T",
          isDefault: true,
          accountNumber: "12345678",
          bankDetails: { sort_code: "123456" },
        },
        { authenticated: true },
      ),
    );
    expect(await screen.findByText("Bank account · ****5678")).toBeTruthy();
    expect(screen.getByText("Awaiting verification")).toBeTruthy();
    expect(screen.getByText("Default")).toBeTruthy();
  });

  it("explains when an account can't be deleted because it was paid out to", async () => {
    routeGets([account]);
    mockClient.delete.mockRejectedValue(
      new ApiError({ code: "VALIDATION_ERROR", httpStatus: 409, backendCode: "PAYOUT_ACCOUNT_IN_USE" }),
    );
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    });
    await mount();
    await fireEvent.press(await screen.findByLabelText("Delete Bank account · ****5678"));
    await waitFor(() =>
      expect(alert).toHaveBeenLastCalledWith(
        "Couldn't delete",
        "Payouts were already sent to this account, so it can't be deleted.",
      ),
    );
    expect(screen.getByText("Bank account · ****5678")).toBeTruthy();
    alert.mockRestore();
  });

  it("types account numbers masked, with a Show/Hide toggle, and keeps them out of autofill", async () => {
    routeGets([]);
    await mount();
    await fireEvent.press(await screen.findByText("Add payout account"));
    const input = await screen.findByLabelText("Account Number", {}, { timeout: 5000 });
    expect(input.props.secureTextEntry).toBe(true);
    expect(input.props.autoCorrect).toBe(false);
    expect(input.props.autoComplete).toBe("off");
    // A bank name is not secret, so it is never masked.
    expect(screen.getByLabelText("Account holder name").props.secureTextEntry).toBeFalsy();
    await fireEvent.press(screen.getByLabelText("Show Account Number"));
    expect(screen.getByLabelText("Account Number").props.secureTextEntry).toBe(false);
    expect(screen.getByLabelText("Hide Account Number")).toBeTruthy();
  });

  it("marks the field that is wrong instead of a generic message", async () => {
    routeGets([]);
    await mount();
    await fireEvent.press(await screen.findByText("Add payout account"));
    await screen.findByLabelText("Account Number", {}, { timeout: 5000 });
    await fireEvent.changeText(screen.getByLabelText("Account holder name"), "Selam T");
    await fireEvent.changeText(screen.getByLabelText("Sort Code"), "12");
    await fireEvent.changeText(screen.getByLabelText("Account Number"), "12345678");
    await fireEvent.press(screen.getByLabelText("Save payout account"));
    expect(await screen.findByText(/Check the sort code/)).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalled();
  });

  it("tells a rejected account's owner what to do next and what deleting means", async () => {
    routeGets([{ ...account, verificationStatus: "REJECTED", verificationNotes: "Name does not match." }]);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    await mount();
    expect(await screen.findByText(/Name does not match\./)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Delete Bank account · ****5678"));
    expect(alert.mock.calls[0][1]).toMatch(/already paid out isn't affected/);
    alert.mockRestore();
  });
});
