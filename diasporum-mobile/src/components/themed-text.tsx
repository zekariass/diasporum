import { StyleSheet, Text, type TextProps } from 'react-native';

import { Fonts, ThemeColor, type ThemeTokens } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { interFace } from '@/shared/theme/fonts';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'title' | 'small' | 'smallBold' | 'subtitle' | 'link' | 'linkPrimary' | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();

  // interFace: a `fontWeight` picks the matching Inter file (see fonts.ts).
  return (
    <Text
      style={interFace([{ color: theme[themeColor ?? 'text'] }, styles[type], style])}
      {...rest}
    />
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  small: {
    fontFamily: Fonts.medium,
    fontSize: 14,
    lineHeight: 20,
  },
  smallBold: {
    fontFamily: Fonts.bold,
    fontSize: 14,
    lineHeight: 20,
  },
  default: {
    fontFamily: Fonts.medium,
    fontSize: 16,
    lineHeight: 24,
  },
  title: {
    fontFamily: Fonts.semiBold,
    fontSize: 48,
    lineHeight: 52,
  },
  subtitle: {
    fontFamily: Fonts.semiBold,
    fontSize: 32,
    lineHeight: 44,
  },
  link: {
    fontFamily: Fonts.regular,
    lineHeight: 30,
    fontSize: 14,
  },
  linkPrimary: {
    fontFamily: Fonts.regular,
    lineHeight: 30,
    fontSize: 14,
    color: theme.info,
  },
  code: {
    fontFamily: Fonts.mono,
    fontSize: 12,
  },
});
