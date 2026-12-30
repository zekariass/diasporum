import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useGlobeStage } from '../globe-stage';
import type { GlobeScene } from '../scenes';

/**
 * Points the globe at `scene` for as long as the screen is focused. Memoise the
 * scene: every new object moves the camera. null keeps whatever is showing.
 */
export function useGlobeScene(scene: GlobeScene | null): void {
  const { show, keep, release } = useGlobeStage();
  const owner = useRef({});
  const [focused, setFocused] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const self = owner.current;
      setFocused(true);
      return () => {
        setFocused(false);
        release(self);
      };
    }, [release]),
  );

  useEffect(() => {
    if (!focused) return;
    if (scene) show(owner.current, scene);
    else keep(owner.current);
  }, [focused, scene, show, keep]);
}
