/** Draws the globe every frame from the scene last sent to it. */
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, createPicture, Picture, type SkPicture } from '@shopify/react-native-skia';
import { useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  applyCommand,
  createInk,
  drawGlobe,
  shouldDraw,
  type GlobeCommand,
  type GlobeState,
} from '../engine';
import type { GlobeFrame } from '../layout';
import { CORRIDORS } from '../scenes';

export interface GlobeCanvasProps {
  readonly command: SharedValue<GlobeCommand | null>;
  readonly frame: GlobeFrame;
  readonly running: boolean;
  /** Called once, when the first picture is ready. */
  readonly onFirstFrame: () => void;
}

export function GlobeCanvas({ command, frame, running, onFirstFrame }: GlobeCanvasProps) {
  const { width, height } = frame;
  const [ink] = useState(createInk);
  const [empty] = useState<SkPicture>(() => createPicture(() => {}));
  const picture = useSharedValue<SkPicture>(empty);
  const state = useSharedValue<GlobeState | null>(null);

  const loop = useFrameCallback(({ timestamp }) => {
    'worklet';
    const next = command.value;
    if (!next) return;
    const first = state.value === null;
    if (first || state.value?.commandId !== next.id) {
      state.value = applyCommand(state.value, next, timestamp);
    }
    const current = state.value;
    if (!current || !shouldDraw(current, timestamp)) return;
    const started = performance.now();
    picture.value = createPicture(
      (canvas) => {
        'worklet';
        drawGlobe(canvas, ink, current, CORRIDORS, timestamp, width, height);
      },
      { width, height },
    );
    current.drawTime += (performance.now() - started - current.drawTime) * 0.1;
    if (first) scheduleOnRN(onFirstFrame);
  }, false);

  useEffect(() => {
    loop.setActive(running);
  }, [loop, running]);

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Picture picture={picture} />
    </Canvas>
  );
}
