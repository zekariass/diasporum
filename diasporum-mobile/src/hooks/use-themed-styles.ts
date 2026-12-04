import { useMemo } from 'react';

import type { ThemeTokens } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Builds a StyleSheet from the current theme tokens, memoised per scheme.
 * `factory` must be a module-level function: `const createStyles = (t: ThemeTokens) => StyleSheet.create({...})`.
 */
export function useThemedStyles<T>(factory: (theme: ThemeTokens) => T): T {
  const theme = useTheme();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => factory(theme), [theme]);
}
