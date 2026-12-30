import { useMemo } from 'react';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import type { GlobeFrame } from '../layout';

/** Window size and safe area, the same object until one of them changes. */
export function useGlobeFrame(): GlobeFrame {
  const { width, height } = useSafeAreaFrame();
  const { top, bottom } = useSafeAreaInsets();
  return useMemo(() => ({ width, height, top, bottom }), [width, height, top, bottom]);
}
