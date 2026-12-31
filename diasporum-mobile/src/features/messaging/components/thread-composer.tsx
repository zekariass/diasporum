/**
 * Thread composer (concept style): a round "+" that opens the attachment
 * tray (photo / document), a pill text field and a round send button.
 * Without attachment handlers (group chats, stage 1) there is no "+".
 */

import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputSelectionChangeEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { RoundIconButton } from '@/shared/components/concept-kit';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function TrayButton({ icon, label, accessibilityLabel, onPress }: {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.trayButton,
        { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={18} color={theme.textBrand} />
      <ThemedText style={TextStyles.labelSmall}>{label}</ThemedText>
    </Pressable>
  );
}

export function ThreadComposer({ value, onChangeText, placeholder, onSend, canSubmit, busy,
    onAddImage, onAddDocument, onSelectionChange }: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  onSend: () => void;
  canSubmit: boolean;
  /** Sending or uploading — the send button shows a spinner. */
  busy: boolean;
  /** Attachment handlers; omit both for a text-only composer. */
  onAddImage?: () => void;
  onAddDocument?: () => void;
  /** The caret / selection, e.g. for @mention suggestions. */
  onSelectionChange?: (selection: { start: number; end: number }) => void;
}) {
  const theme = useTheme();
  const [trayOpen, setTrayOpen] = useState(false);
  const attachments = !!onAddImage || !!onAddDocument;
  const pick = (add: () => void) => {
    setTrayOpen(false);
    add();
  };
  return (
    <View style={[styles.root, { borderTopColor: theme.borderSubtle }]}>
      {trayOpen && attachments ? (
        <View style={styles.tray}>
          {onAddImage ? (
            <TrayButton icon="image-outline" label="Photo" accessibilityLabel="Add image"
              onPress={() => pick(onAddImage)} />
          ) : null}
          {onAddDocument ? (
            <TrayButton icon="document-outline" label="Document" accessibilityLabel="Add document"
              onPress={() => pick(onAddDocument)} />
          ) : null}
        </View>
      ) : null}
      <View style={styles.row}>
        {attachments ? (
          <RoundIconButton
            icon={trayOpen ? 'close' : 'add'}
            label={trayOpen ? 'Close attachments' : 'Add attachment'}
            onPress={() => setTrayOpen((open) => !open)}
          />
        ) : null}
        <TextInput
          style={[styles.input, { backgroundColor: theme.surface, color: theme.textPrimary }]}
          placeholder={placeholder}
          placeholderTextColor={theme.textMuted}
          value={value}
          onChangeText={onChangeText}
          multiline
          maxLength={10000}
          accessibilityLabel="Message input"
          onSelectionChange={onSelectionChange
            ? (e: TextInputSelectionChangeEvent) => onSelectionChange(e.nativeEvent.selection)
            : undefined}
        />
        <Pressable
          style={[styles.send, { backgroundColor: theme.brand, opacity: canSubmit ? 1 : 0.4 }]}
          onPress={onSend}
          disabled={!canSubmit}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !canSubmit }}
        >
          {busy
            ? <ActivityIndicator size="small" color={theme.textOnBrand} />
            : <Ionicons name="send" size={18} color={theme.textOnBrand} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tray: { flexDirection: 'row', gap: Spacing.two },
  trayButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40,
    paddingHorizontal: 14, borderRadius: BorderRadius.full, borderWidth: StyleSheet.hairlineWidth,
  },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22,
    paddingHorizontal: Spacing.three, paddingTop: 12, paddingBottom: 12,
    fontFamily: Fonts.regular, fontSize: 15,
  },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
});
