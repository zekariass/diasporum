import type { ColorScheme } from '@/constants/theme';
import { useThemePreference } from '@/shared/theme/theme-provider';

/** Effective colour scheme (user preference resolved against the system scheme). */
export function useColorScheme(): ColorScheme {
  return useThemePreference().scheme;
}
