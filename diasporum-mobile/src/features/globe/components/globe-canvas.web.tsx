/** Skia needs a separate download on the web, so the globe stays a plain backdrop there. */
import { useEffect } from 'react';

import type { GlobeCanvasProps } from './globe-canvas';

export function GlobeCanvas({ onFirstFrame }: GlobeCanvasProps) {
  useEffect(onFirstFrame, [onFirstFrame]);
  return null;
}
