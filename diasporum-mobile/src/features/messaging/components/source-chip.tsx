/**
 * Source label for marketplace conversations — "Shop", "Events", "Business",
 * "Services" (and the retired kinds) with the matching category icon and tint,
 * so a row says which marketplace the message is from at a glance.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { MARKETPLACE_KIND_META } from '../utils/conversation-section';
import type { MarketplaceKind } from '../types/messaging-types';

export function SourceChip({ kind }: { kind: MarketplaceKind }) {
  const theme = useTheme();
  const meta = MARKETPLACE_KIND_META[kind];
  const fg = theme[meta.accent];
  return (
    <View
      testID="source-chip"
      accessibilityLabel={`From ${meta.label}`}
      style={[styles.chip, { backgroundColor: theme[meta.accentSubtle] }]}
    >
      <Ionicons name={meta.icon} size={12} color={fg} />
      <ThemedText style={[TextStyles.badge, { color: fg }]} numberOfLines={1}>
        {meta.label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
  },
});
