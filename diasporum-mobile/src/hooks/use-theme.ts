/**
 * Returns the semantic colour tokens of the effective scheme (user preference
 * resolved against the system scheme). See `@/shared/theme/theme-provider`.
 */

import { useThemePreference } from '@/shared/theme/theme-provider';

export function useTheme() {
  return useThemePreference().tokens;
}
