/**
 * AppStatusBar — clock and battery colours that follow the app's own theme.
 * `<StatusBar style="auto">` follows React Native's colour scheme, which can
 * differ from the user's Light / Dark choice and leaves dark text on a dark
 * header.
 */
import { StatusBar } from "expo-status-bar";

import { useThemePreference } from "@/shared/theme/theme-provider";

export function AppStatusBar() {
  const { scheme } = useThemePreference();
  return <StatusBar style={scheme === "dark" ? "light" : "dark"} />;
}
