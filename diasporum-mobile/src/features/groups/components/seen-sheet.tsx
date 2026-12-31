/**
 * Who has seen the viewer's latest message, and who hasn't yet. Names only:
 * the group API keeps no read times.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { Sheet } from '@/shared/components/sheet';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { PersonAvatar } from './group-avatar';
import { firstName, joinNames } from '../utils/group-text';
import type { SeenView } from '../types/group-types';

export function SeenSheet({ visible, seen, onClose }: {
  visible: boolean;
  seen: SeenView | null;
  onClose: () => void;
}) {
  const theme = useTheme();
  const seenBy = seen?.seenBy ?? [];
  const notSeen = seen?.notSeen ?? [];
  return (
    <Sheet visible={visible} title={t('groups.seenBy', { count: seenBy.length })} onClose={onClose}>
      <View>
        {seenBy.map((p) => (
          <View key={p.userId} style={styles.row}>
            <PersonAvatar person={p} size={36} />
            <ThemedText style={[TextStyles.body, styles.name]} numberOfLines={1}>{p.displayName}</ThemedText>
          </View>
        ))}
        {notSeen.length > 0 ? (
          <ThemedText
            style={[TextStyles.caption, styles.notSeen, seenBy.length > 0 && { borderTopColor: theme.borderDefault, borderTopWidth: StyleSheet.hairlineWidth }]}
            themeColor="textSecondary"
          >
            {t('groups.notSeenBy', { names: joinNames(notSeen.map((p) => firstName(p.displayName))) })}
          </ThemedText>
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4, minHeight: 52 },
  name: { flex: 1 },
  notSeen: { paddingTop: Spacing.two, marginTop: Spacing.one },
});
