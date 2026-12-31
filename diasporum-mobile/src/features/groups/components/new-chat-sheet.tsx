/**
 * The inbox's "+" sheet: New message (one person, today's People route) or
 * New group (up to 50 people you can message).
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { Sheet } from '@/shared/components/sheet';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { GROUP_MAX_MEMBERS } from '../types/group-types';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function Choice({ icon, title, detail, brand = false, onPress }: {
  icon: IconName;
  title: string;
  detail: string;
  brand?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={detail}
      style={({ pressed }) => [styles.choice, pressed && { opacity: 0.7 }]}
    >
      <View style={[styles.icon, { backgroundColor: brand ? theme.brandSubtle : theme.selected }]}>
        <Ionicons name={icon} size={21} color={brand ? theme.textOnBrandSubtle : theme.textPrimary} />
      </View>
      <View style={styles.copy}>
        <ThemedText style={styles.title}>{title}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">{detail}</ThemedText>
      </View>
    </Pressable>
  );
}

export function NewChatSheet({ visible, onClose, onNewMessage, onNewGroup }: {
  visible: boolean;
  onClose: () => void;
  onNewMessage: () => void;
  onNewGroup: () => void;
}) {
  const pick = (go: () => void) => () => {
    onClose();
    go();
  };
  return (
    <Sheet visible={visible} title={t('groups.newChat')} onClose={onClose}>
      <View style={styles.list}>
        <Choice icon="chatbubble-outline" title={t('groups.newMessage')}
          detail={t('groups.newMessageDetail')} onPress={pick(onNewMessage)} />
        <Choice icon="people-outline" title={t('groups.newGroup')} brand
          detail={t('groups.newGroupDetail', { max: GROUP_MAX_MEMBERS })} onPress={pick(onNewGroup)} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.one },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: Spacing.two },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 2 },
  title: { ...TextStyles.name, fontSize: 16 },
});
