/**
 * The real router: changing the App language remounts the navigator (as the
 * root layout does, keyed on the language) so open screens render in the new
 * language, and the member stays on the screen they were on, history intact.
 */
import React from "react";
import { Pressable, Text } from "react-native";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { Stack } from "expo-router";
import { renderRouter } from "expo-router/testing-library";

import { setLanguage, t } from "@/core/i18n";
import { LanguageProvider, useAppLanguage } from "@/core/i18n/language-provider";

jest.mock("expo-localization", () => ({ getLocales: () => [{ languageCode: "en", languageTag: "en-US" }] }));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
}));

function Root() {
  const { language } = useAppLanguage();
  return <Stack key={language} screenOptions={{ headerShown: false }} />;
}

function Layout() {
  return (
    <LanguageProvider>
      <Root />
    </LanguageProvider>
  );
}

function Home() {
  return <Text>{t("tabs.home")}</Text>;
}

function Settings() {
  const { setPreference } = useAppLanguage();
  return (
    <>
      <Text>{t("settings.title")}</Text>
      <Pressable accessibilityRole="button" onPress={() => setPreference("so")}>
        <Text>Somali</Text>
      </Pressable>
    </>
  );
}

afterEach(() => setLanguage("en"));

it("re-renders open screens in the new language without leaving Settings", async () => {
  await renderRouter({ _layout: Layout, index: Home, settings: Settings }, { initialUrl: "/" });
  expect(await screen.findByText("Home")).toBeTruthy();

  const { router } = jest.requireActual<typeof import("expo-router")>("expo-router");
  await act(async () => router.push("/settings"));
  expect(await screen.findByText("Settings")).toBeTruthy();

  await fireEvent.press(screen.getByRole("button", { name: "Somali" }));

  expect(await screen.findByText("Dejinta")).toBeTruthy();
  expect(screen).toHavePathname("/settings");

  // History survives the remount, and the screen behind is translated too.
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname("/"));
  expect(await screen.findByText("Hoyga")).toBeTruthy();
});
