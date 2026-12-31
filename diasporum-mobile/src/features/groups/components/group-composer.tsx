/**
 * The group composer: the DM thread's pill composer (text only in stage 1),
 * a "Replying to" bar, and @mention suggestions from the group's active
 * members. Picking a suggestion writes "@Name " and remembers the person, so
 * the send carries `mentionedUserIds` for every mention still in the text.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { ThreadComposer } from '@/features/messaging/components/thread-composer';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { PersonAvatar } from './group-avatar';
import type { GroupMessage, Person } from '../types/group-types';

const MAX_SUGGESTIONS = 5;

/** The "@que" being typed right before the caret, if any. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!match) return null;
  return { start: before.length - match[2].length - 1, query: match[2] };
}

/** Members whose name (or any word of it) starts with the query. */
export function mentionSuggestions(members: Person[], query: string): Person[] {
  const q = query.toLocaleLowerCase();
  return members
    .filter((p) => !q || p.displayName.toLocaleLowerCase().split(/\s+/).some((w) => w.startsWith(q))
      || p.displayName.toLocaleLowerCase().startsWith(q))
    .slice(0, MAX_SUGGESTIONS);
}

export function GroupComposer({ members, replyTo, onCancelReply, onSend, onTyping, busy = false }: {
  /** Active members other than the viewer: who can be @mentioned. */
  members: Person[];
  replyTo: GroupMessage | null;
  onCancelReply: () => void;
  onSend: (body: string, mentions: Person[]) => void;
  onTyping: (text: string) => void;
  busy?: boolean;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState('');
  const [caret, setCaret] = useState<number | null>(null);
  const [picked, setPicked] = useState<Person[]>([]);

  const at = caret ?? draft.length;
  const token = mentionQuery(draft, at);
  const query = token ? token.query : null;
  const suggestions = query === null ? [] : mentionSuggestions(members, query);

  const change = (text: string) => {
    setDraft(text);
    // Typing moves the caret to the end unless the platform reports otherwise.
    setCaret(null);
    onTyping(text);
  };

  const pick = (person: Person) => {
    if (!token) return;
    const insert = `@${person.displayName} `;
    const next = draft.slice(0, token.start) + insert + draft.slice(at);
    setDraft(next);
    setCaret(token.start + insert.length);
    setPicked((prev) => (prev.some((p) => p.userId === person.userId) ? prev : [...prev, person]));
    onTyping(next);
  };

  const send = () => {
    const body = draft.trim();
    if (!body) return;
    const mentions = picked.filter((p) => draft.includes(`@${p.displayName}`));
    setDraft('');
    setCaret(null);
    setPicked([]);
    onSend(body, mentions);
  };

  return (
    <View>
      {suggestions.length > 0 ? (
        <View style={[styles.suggestions, { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle }]}
          accessibilityRole="menu">
          {suggestions.map((p) => (
            <Pressable
              key={p.userId}
              onPress={() => pick(p)}
              accessibilityRole="menuitem"
              accessibilityLabel={t('groups.mentionNamed', { name: p.displayName })}
              style={({ pressed }) => [styles.suggestion, pressed && { backgroundColor: theme.pressed }]}
            >
              <PersonAvatar person={p} size={28} />
              <ThemedText style={TextStyles.name} numberOfLines={1}>{p.displayName}</ThemedText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {replyTo ? (
        <View style={[styles.reply, { borderTopColor: theme.borderSubtle }]}>
          <View style={[styles.replyBar, { backgroundColor: theme.brand }]} />
          <View style={styles.replyBody}>
            <ThemedText style={TextStyles.labelSmall} themeColor="textBrand" numberOfLines={1}>
              {t('groups.replyingTo', { name: replyTo.sender?.displayName ?? t('groups.someone') })}
            </ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {replyTo.body ?? ''}
            </ThemedText>
          </View>
          <Pressable onPress={onCancelReply} hitSlop={8} accessibilityRole="button"
            accessibilityLabel={t('groups.cancelReply')}>
            <Ionicons name="close" size={20} color={theme.textSecondary} />
          </Pressable>
        </View>
      ) : null}
      <ThreadComposer
        value={draft}
        onChangeText={change}
        placeholder={t('groups.composerPlaceholder')}
        onSend={send}
        canSubmit={draft.trim().length > 0 && !busy}
        busy={busy}
        onSelectionChange={(sel) => setCaret(sel.end)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  suggestions: {
    marginHorizontal: Spacing.three, marginBottom: Spacing.one, borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.one, overflow: 'hidden',
  },
  suggestion: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two + 2, minHeight: 44,
    paddingHorizontal: Spacing.three,
  },
  reply: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two,
    paddingHorizontal: Spacing.three, paddingTop: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyBar: { width: 3, alignSelf: 'stretch', borderRadius: 2 },
  replyBody: { flex: 1, minWidth: 0 },
});
