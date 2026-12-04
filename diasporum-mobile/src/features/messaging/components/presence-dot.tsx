/** M4 — small green/grey dot indicating online/offline status. */
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { StaticColors } from '@/constants/theme';

interface Props { online: boolean; size?: number; }

export function PresenceDot({ online, size = 10 }: Props) {
  const theme = useTheme();
  return (
    <View style={[styles.dot, {
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: online ? theme.success : theme.textMuted,
    }]} />
  );
}

const styles = StyleSheet.create({ dot: { borderWidth: 1.5, borderColor: StaticColors.white } });
