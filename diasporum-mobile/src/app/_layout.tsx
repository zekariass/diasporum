import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';

import { AlertHost } from '@/shared/components/alert-host';
import { applyLayoutDirection } from '@/core/i18n';
import { AuthProvider } from '@/core/auth/auth-provider';
import { SessionProvider } from '@/core/session/session-provider';
import { buildNavigationTheme } from '@/core/navigation/navigation-theme';
import { GlobeStage } from '@/features/globe/globe-stage';
import { ThemeProvider, useThemePreference } from '@/shared/theme/theme-provider';

SplashScreen.preventAutoHideAsync();
// English-only for now: keeps an RTL-language phone from mirroring English UI.
applyLayoutDirection();

/** Screens over the globe let it show through; (app) sets its own background. */
const OVER_GLOBE = { contentStyle: { backgroundColor: 'transparent' } } as const;

function ThemedNavigation() {
  const { scheme, tokens } = useThemePreference();
  return (
    <NavigationThemeProvider value={buildNavigationTheme(scheme, tokens, 'transparent')}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <AuthProvider>
        <SessionProvider>
          <GlobeStage>
            <Stack
              screenOptions={{
                headerShown: false,
                animation: 'fade',
                contentStyle: { backgroundColor: tokens.canvas },
                headerStyle: { backgroundColor: tokens.surfaceRaised },
                headerTintColor: tokens.textPrimary,
              }}>
              <Stack.Screen name="index" options={OVER_GLOBE} />
              <Stack.Screen name="(auth)" options={OVER_GLOBE} />
              <Stack.Screen name="(onboarding)" options={{ ...OVER_GLOBE, animation: 'none' }} />
            </Stack>
          </GlobeStage>
          {/* Themed replacement for the native alert dialog (appAlert). */}
          <AlertHost />
        </SessionProvider>
      </AuthProvider>
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  // Keep the splash up until Inter is ready — Expo Router hides it once
  // this component renders a non-null tree.
  if (!fontsLoaded) return null;

  return (
    <ThemeProvider>
      <SafeAreaProvider>
        <ThemedNavigation />
      </SafeAreaProvider>
    </ThemeProvider>
  );
}
