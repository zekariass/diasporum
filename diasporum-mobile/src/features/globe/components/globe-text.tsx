import React from 'react';
import { Text, type TextProps } from 'react-native';

import { Fonts } from '@/constants/theme';
import { GlobePalette } from '@/constants/colors';
import { interFace } from '@/shared/theme/fonts';

/** White Inter on the night ground. Grows with the system text size, up to a limit. */
export function GlobeText({ style, ...rest }: TextProps) {
  return (
    <Text
      maxFontSizeMultiplier={1.2}
      style={interFace([{ color: GlobePalette.white, fontFamily: Fonts.regular }, style])}
      {...rest}
    />
  );
}
