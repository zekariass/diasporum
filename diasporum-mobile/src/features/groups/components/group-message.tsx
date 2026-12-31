/**
 * Group conversation rows, in the DM thread's bubble style: others'
 * messages carry the sender's name (first of a run) and avatar (last of a
 * run), a reply quote, highlighted @mentions, "Message deleted" for soft
 * deletes, and centred system lines.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { accentFor } from '@/shared/utils/identity-accent';
import { formatClockTime } from '@/features/messaging/utils/conversation-section';
import { PersonAvatar } from './group-avatar';
import type { GroupReplyTo, Person } from '../types/group-types';

const AVATAR = 28;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Splits a body around the @mentions of the given people ("@Hana Girma" or
 * "@Hana"), so they can be highlighted.
 */
export function mentionParts(body: string, mentions: Person[]): { text: string; mention: boolean }[] {
  const names = mentions
    .flatMap((p) => [p.displayName, p.displayName.split(/\s+/)[0]])
    .filter((n) => n.length > 0)
    .sort((a, b) => b.length - a.length);
  if (names.length === 0) return [{ text: body, mention: false }];
  const pattern = new RegExp(`@(?:${[...new Set(names)].map(escape).join('|')})`, 'g');
  const parts: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const match of body.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: body.slice(last, at), mention: false });
    parts.push({ text: match[0], mention: true });
    last = at + match[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last), mention: false });
  return parts;
}

export function SystemLine({ text }: { text: string }) {
  return (
    <View style={styles.system}>
      <ThemedText style={[TextStyles.caption, styles.systemText]} themeColor="textMuted">{text}</ThemedText>
    </View>
  );
}

function ReplyQuote({ reply, mine }: { reply: GroupReplyTo; mine: boolean }) {
  const theme = useTheme();
  const text = reply.deleted ? t('groups.messageDeleted') : reply.preview ?? '';
  return (
    <View style={[styles.quote, { backgroundColor: mine ? theme.brandPressed : theme.selected }]}>
      {reply.senderName ? (
        <ThemedText style={[styles.quoteName, { color: mine ? theme.textOnBrand : theme.textBrand }]} numberOfLines={1}>
          {reply.senderName}
        </ThemedText>
      ) : null}
      <ThemedText style={[TextStyles.caption, { color: mine ? theme.textOnBrand : theme.textSecondary }]}
        numberOfLines={1}>
        {text}
      </ThemedText>
    </View>
  );
}

export interface GroupBubbleProps {
  mine: boolean;
  sender: Person | null;
  body: string | null;
  deleted: boolean;
  mentions: Person[];
  replyTo: GroupReplyTo | null;
  createdAt: string;
  /** First message of a run from this sender: show their name. */
  showName: boolean;
  /** Last message of a run: show their avatar (others' messages only). */
  showAvatar: boolean;
  /** "Sending…" / "Failed — tap to retry" for optimistic sends. */
  status?: 'sending' | 'failed';
  onLongPress?: () => void;
  onPress?: () => void;
}

export function GroupBubble({ mine, sender, body, deleted, mentions, replyTo, createdAt, showName, showAvatar,
    status, onLongPress, onPress }: GroupBubbleProps) {
  const theme = useTheme();
  const accent = accentFor(theme, sender?.userId ?? sender?.displayName);
  const failed = status === 'failed';
  const fg = mine ? (failed ? theme.error : theme.textOnBrand) : theme.textPrimary;
  const bubbleBg = mine ? (failed ? theme.errorSurface : theme.brand) : theme.surface;
  const name = sender?.displayName ?? t('groups.someone');
  const meta = status === 'sending' ? t('groups.sending')
    : failed ? t('groups.failedRetry') : formatClockTime(createdAt);
  const label = [mine ? null : t('groups.messageFrom', { name }),
    deleted ? t('groups.messageDeleted') : body, meta].filter(Boolean).join(', ');
  return (
    <View style={[styles.row, mine ? styles.rowMine : styles.rowTheirs]}>
      {!mine ? (
        showAvatar && sender ? <PersonAvatar person={sender} size={AVATAR} /> : <View style={styles.avatarSpace} />
      ) : null}
      <Pressable
        onLongPress={onLongPress}
        onPress={onPress}
        disabled={!onLongPress && !onPress}
        delayLongPress={300}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={failed ? `${label}. ${t('groups.failedRetryLabel')}` : label}
        accessibilityHint={onLongPress ? t('common.moreOptions') : undefined}
        style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs,
          { backgroundColor: bubbleBg, opacity: status === 'sending' ? 0.65 : 1 }]}
      >
        {!mine && showName ? (
          <ThemedText style={[styles.sender, { color: accent.fg }]} numberOfLines={1}>{name}</ThemedText>
        ) : null}
        {replyTo && !deleted ? <ReplyQuote reply={replyTo} mine={mine} /> : null}
        {deleted ? (
          <ThemedText style={[styles.body, styles.deleted, { color: mine ? theme.textOnBrand : theme.textSecondary }]}>
            {t('groups.messageDeleted')}
          </ThemedText>
        ) : body ? (
          <ThemedText style={[styles.body, { color: fg }]}>
            {mentionParts(body, mentions).map((part, i) => (part.mention ? (
              <ThemedText key={i} style={mine
                ? [styles.mentionMine, { color: theme.textOnBrand }]
                : [styles.mention, { backgroundColor: theme.brandSubtle, color: theme.textOnBrandSubtle }]}>
                {part.text}
              </ThemedText>
            ) : part.text))}
          </ThemedText>
        ) : null}
        <ThemedText style={[styles.meta, { color: mine ? fg : theme.textSecondary }]}>{meta}</ThemedText>
      </Pressable>
    </View>
  );
}

/** "Today" / "Yesterday" / date pill between days. */
export function DayPill({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.dayRow} accessibilityRole="header">
      <View style={[styles.dayPill, { backgroundColor: theme.surface }]}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">{label}</ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  system: { alignItems: 'center', paddingHorizontal: Spacing.four, marginVertical: Spacing.one + 2 },
  systemText: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two, marginVertical: 3 },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  avatarSpace: { width: AVATAR },
  bubble: { maxWidth: '78%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: Spacing.two, gap: 3 },
  bubbleMine: { borderBottomRightRadius: 6 },
  bubbleTheirs: { borderBottomLeftRadius: 6 },
  sender: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  body: { ...TextStyles.body },
  deleted: { fontStyle: 'italic' },
  mention: { fontWeight: '600', borderRadius: BorderRadius.sm },
  mentionMine: { fontWeight: '700', textDecorationLine: 'underline' },
  meta: { fontSize: 11, alignSelf: 'flex-end', opacity: 0.8 },
  quote: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, gap: 1 },
  quoteName: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  dayRow: { alignItems: 'center', marginVertical: Spacing.two },
  dayPill: { paddingHorizontal: Spacing.three, paddingVertical: 3, borderRadius: BorderRadius.full },
});
