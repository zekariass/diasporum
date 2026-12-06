/**
 * Two-tab switch under the Messages title — Social / Marketplace — with an
 * unread pill per tab. A raised segment on a filled track, like the shared
 * SegmentedControl, plus the counts that control cannot show.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { CountBadge } from '@/shared/components/screen-states';
import type { ConversationSection } from '../types/messaging-types';

const TABS: { value: ConversationSection; label: string }[] = [
  { value: 'SOCIAL', label: 'Social' },
  { value: 'MARKETPLACE', label: 'Marketplace' },
];

export function InboxTabs({ value, onChange, counts }: {
  value: ConversationSection;
  onChange: (value: ConversationSection) => void;
  counts: Record<ConversationSection, number>;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const selected = tab.value === value;
        const unread = counts[tab.value];
        return (
          <Pressable
            key={tab.value}
            onPress={() => onChange(tab.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={unread > 0 ? `${tab.label}, ${unread} unread` : tab.label}
            style={[styles.segment, selected && { backgroundColor: theme.surfaceRaised, elevation: 1 }]}
          >
            <ThemedText style={TextStyles.labelSmall} themeColor={selected ? 'text' : 'textSecondary'}>
              {tab.label}
            </ThemedText>
            <CountBadge count={unread} testID={`tab-count-${tab.value}`} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', gap: 2, padding: 2, borderRadius: BorderRadius.md },
  segment: {
    flex: 1, minHeight: 44, flexDirection: 'row', gap: 8,
    alignItems: 'center', justifyContent: 'center', borderRadius: BorderRadius.sm,
  },
});
