/**
 * Conversation thread — M1-M4.
 * M4 adds: image/document attachments, typing indicator, presence dot,
 * read-receipt ticks, attachment picker bar.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView,
  Platform, Pressable, StyleSheet, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { safeBack } from '@/core/navigation/safe-back';
import { Avatar } from '@/features/feed/components/avatar';
import { BrandColors } from '@/shared/theme/colors';
import { StateView } from '@/shared/components/screen-states';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { MatchedBadge } from '@/shared/components/matched-badge';
import { useSession } from '@/core/session/session-provider';
import { createMessagingApi } from '../services/messaging-api';
import { createMediaApi } from '../services/media-api';
import { useThread, type ThreadItem } from '../hooks/use-thread';
import { useAttachments } from '../hooks/use-attachments';
import { timeAgo } from '@/features/feed/utils/time-ago';
import { TypingIndicator } from '../components/typing-indicator';
import { PresenceDot } from '../components/presence-dot';
import { ImageBubble } from '../components/image-bubble';
import { DocumentBubble } from '../components/document-bubble';
import { AttachmentPreviewBar } from '../components/attachment-preview-bar';
import type { AttachmentView, MessageView } from '../types/messaging-types';
import { SpareBagContextHeader } from '@/features/spare-bag/components/spare-bag-context-header';

interface BubbleProps {
  item: ThreadItem;
  mine: boolean;
  fetchAttachmentUrl: (messageId: string, assetId: string) => Promise<string>;
  partnerReadSeq: number;
}

function Bubble({ item, mine, fetchAttachmentUrl, partnerReadSeq }: BubbleProps) {
  const theme = useTheme();

  if (item.kind === 'pending') {
    const p = item.pending;
    const failed = p.status === 'failed';
    return (
      <View style={[styles.bubbleRow, styles.rowMine]}>
        <View style={[styles.bubble, { backgroundColor: failed ? theme.errorSurface : theme.primary, opacity: failed ? 1 : 0.65 }]}>
          {p.body ? <ThemedText style={[styles.bubbleText, { color: failed ? theme.error : BrandColors.white }]}>{p.body}</ThemedText> : null}
          {p.attachmentIds.length > 0 && (
            <ThemedText style={[styles.bubbleMeta, { color: failed ? theme.error : BrandColors.white }]}>
              {p.attachmentIds.length} attachment{p.attachmentIds.length > 1 ? 's' : ''}
            </ThemedText>
          )}
          <ThemedText style={[styles.bubbleMeta, { color: failed ? theme.error : BrandColors.white }]}>
            {failed ? 'Failed — tap to retry' : 'Sending…'}
          </ThemedText>
        </View>
      </View>
    );
  }

  const m: MessageView = item.message;
  const isRead = mine && m.sequenceNo <= partnerReadSeq;

  return (
    <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs]}>
      <View style={[styles.bubble, mine ? { backgroundColor: theme.primary } : { backgroundColor: theme.backgroundElement }]}>
        {m.body ? (
          <ThemedText style={[styles.bubbleText, { color: mine ? BrandColors.white : theme.text }]}>
            {m.body}
          </ThemedText>
        ) : null}
        {m.attachments?.map((att: AttachmentView) =>
          att.purpose === 'MESSAGE_IMAGE' ? (
            <ImageBubble
              key={att.assetId}
              attachment={att}
              fetchUrl={() => fetchAttachmentUrl(m.id, att.assetId)}
            />
          ) : (
            <DocumentBubble
              key={att.assetId}
              attachment={att}
              fetchUrl={() => fetchAttachmentUrl(m.id, att.assetId)}
            />
          )
        )}
        <View style={styles.metaRow}>
          <ThemedText style={[styles.bubbleMeta, { color: mine ? BrandColors.white : theme.textSecondary }]}>
            {timeAgo(m.createdAt)}
          </ThemedText>
          {mine && (
            <ThemedText style={[styles.readTick, { color: BrandColors.white, opacity: isRead ? 1 : 0.5 }]}
              accessibilityLabel={isRead ? 'Read' : 'Sent'}>
              {isRead ? '✓✓' : '✓'}
            </ThemedText>
          )}
        </View>
      </View>
    </View>
  );
}

export default function ConversationScreen() {
  const theme = useTheme();
  const { session, apiClient } = useSession();
  const params = useLocalSearchParams<{ id: string }>();
  const conversationId = String(params.id);
  const viewerId = session?.me.id ?? '';

  const api = useMemo(() => createMessagingApi(apiClient), [apiClient]);
  const mediaApiObj = useMemo(() => createMediaApi(apiClient), [apiClient]);

  const {
    conversation, items, loading, loadingOlder, sending, error,
    loadOlder, send, retry, anyoneTyping, partnerOnline, partnerReadSeqs,
    notifyTyping, reload, dismissError,
  } = useThread(conversationId, viewerId);

  const atts = useAttachments(mediaApiObj);
  const [draft, setDraft] = useState('');
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const partnerReadSeq = useMemo(() => {
    const entries = Object.values(partnerReadSeqs);
    return entries.length > 0 ? Math.max(...entries) : 0;
  }, [partnerReadSeqs]);

  const fetchAttachmentUrl = useCallback(
    (messageId: string, assetId: string) =>
      api.attachmentDownloadUrl(conversationId, messageId, assetId).then(r => r.downloadUrl),
    [api, conversationId]
  );

  const title = conversation?.other.displayName ?? 'Conversation';
  // A pending outgoing request carries exactly one opening message (schema
  // rule) — the requester may write it when the thread was opened without one
  // (e.g. "Message" from People), then waits for acceptance.
  const sentAnything = items.some(i => i.kind === 'pending'
    || i.message.senderId === viewerId);
  const canSend = conversation?.status === 'ACCEPTED'
    || (conversation?.status === 'REQUESTED'
      && conversation.pendingRequestDirection === 'OUTGOING' && !sentAnything);
  const otherIsPerson = !!conversation && !conversation.other.business;
  const openOther = () => {
    if (otherIsPerson && conversation) {
      router.push(`/(app)/people/${conversation.other.userId}` as never);
    }
  };

  const requestBanner = useMemo(() => {
    if (conversation?.status !== 'REQUESTED') return null;
    return conversation.pendingRequestDirection === 'OUTGOING'
      ? `Waiting for ${conversation.other.displayName} to accept your message request.`
      : `${conversation.other.displayName} wants to message you.`;
  }, [conversation]);

  const onDraftChange = (text: string) => {
    setDraft(text);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (text.length > 0) {
      notifyTyping(true);
      typingTimer.current = setTimeout(() => notifyTyping(false), 5000);
    } else {
      notifyTyping(false);
    }
  };

  const onSend = () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    notifyTyping(false);
    const text = draft;
    const attachmentIds = atts.readyAssetIds;
    setDraft('');
    atts.clearAll();
    void send(text, attachmentIds);
  };

  const canSubmit = (draft.trim().length > 0 || atts.readyAssetIds.length > 0)
    && !sending && !atts.isUploading;

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Pressable onPress={safeBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="chevron-back" size={24} color={theme.text} />
          </Pressable>
          {conversation ? (
            <Pressable onPress={openOther} disabled={!otherIsPerson}
              accessibilityRole={otherIsPerson ? 'link' : undefined}
              accessibilityLabel={otherIsPerson ? `Open ${title}'s profile` : undefined}>
              <Avatar name={title} userId={otherIsPerson ? conversation.other.userId : null} size={36} />
            </Pressable>
          ) : null}
          <View style={styles.headerBody}>
            <View style={styles.headerNameRow}>
              <ThemedText style={styles.headerTitle} numberOfLines={1}>{title}</ThemedText>
              {conversation?.matched ? <MatchedBadge compact /> : null}
              <PresenceDot online={partnerOnline} size={9} />
            </View>
            {conversation?.other.business && (
              <ThemedText style={styles.headerSub} themeColor="textSecondary">Business account</ThemedText>
            )}
          </View>
        </View>

        {conversation?.contextType === 'SPARE_BAG_CONTACT' && conversation.contextId ? (
          <SpareBagContextHeader client={apiClient} contactId={conversation.contextId} />
        ) : null}

        <KeyboardAvoidingView style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={0}>
        {loading && !conversation ? (
          <View style={styles.center}><ActivityIndicator color={theme.primary} /></View>
        ) : error && items.length === 0 && !conversation ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Couldn't open this conversation"
            body={error}
            actionLabel="Try again"
            actionIcon="refresh"
            onAction={() => void reload()}
            style={styles.flex}
          />
        ) : (
          <FlatList
            data={items}
            inverted
            style={styles.flex}
            keyExtractor={(item) => item.kind === 'server' ? item.message.id : item.pending.localId}
            renderItem={({ item }) => (
              <Pressable
                disabled={item.kind !== 'pending' || item.pending.status !== 'failed'}
                onPress={() => item.kind === 'pending' && retry(item.pending.localId)}
              >
                <Bubble
                  item={item}
                  mine={item.kind === 'pending'
                    ? item.pending.senderId === viewerId
                    : item.message.senderId === viewerId}
                  fetchAttachmentUrl={fetchAttachmentUrl}
                  partnerReadSeq={partnerReadSeq}
                />
              </Pressable>
            )}
            onEndReached={loadOlder}
            onEndReachedThreshold={0.4}
            contentContainerStyle={styles.listContent}
            ListFooterComponent={loadingOlder ? <ActivityIndicator color={theme.primary} style={styles.older} /> : undefined}
            ListHeaderComponent={
              <>
                <TypingIndicator visible={anyoneTyping} />
                {requestBanner ? (
                  <View style={[styles.banner, { backgroundColor: theme.primarySurface }]}>
                    <ThemedText style={[styles.bannerText, { color: theme.primary }]}>{requestBanner}</ThemedText>
                  </View>
                ) : null}
              </>
            }
          />
        )}

        {error && conversation ? (
          <Pressable
            onPress={dismissError}
            style={[styles.errorBanner, { backgroundColor: theme.errorSurface }]}
            accessibilityRole="alert"
            accessibilityHint="Tap to dismiss"
          >
            <Ionicons name="alert-circle" size={16} color={theme.error} />
            <ThemedText style={[styles.errorBannerText, { color: theme.error }]}>{error}</ThemedText>
            <Ionicons name="close" size={16} color={theme.error} />
          </Pressable>
        ) : null}

        <AttachmentPreviewBar
          attachments={atts.pending}
          onRemove={atts.removeAttachment}
          onRetry={atts.retryAttachment}
        />
          {canSend ? (
            <View style={[styles.composer, { borderTopColor: theme.border }]}>
              <Pressable onPress={atts.addImageFromGallery} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel="Add image">
                <Ionicons name="image-outline" size={22} color={theme.textSecondary} />
              </Pressable>
              <Pressable onPress={atts.addDocument} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel="Add document">
                <Ionicons name="document-outline" size={22} color={theme.textSecondary} />
              </Pressable>
              <TextInput
                style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
                placeholder={conversation?.status === 'REQUESTED' ? 'Write your opening message…' : 'Message…'}
                placeholderTextColor={theme.textSecondary}
                value={draft}
                onChangeText={onDraftChange}
                multiline
                maxLength={10000}
                accessibilityLabel="Message input"
              />
              <Pressable
                style={[styles.sendBtn, { backgroundColor: theme.primary, opacity: canSubmit ? 1 : 0.4 }]}
                onPress={onSend}
                disabled={!canSubmit}
                accessibilityRole="button"
                accessibilityLabel="Send message"
              >
                {sending || atts.isUploading
                  ? <ActivityIndicator size="small" color={BrandColors.white} />
                  : <Ionicons name="send" size={18} color={BrandColors.white} />}
              </Pressable>
            </View>
          ) : conversation ? (
            <View style={[styles.composer, { borderTopColor: theme.border }]}>
              <ThemedText style={styles.closedNote} themeColor="textSecondary">
                {conversation.status === 'REQUESTED'
                  ? 'You can send another message once the request is accepted.'
                  : 'This conversation is closed.'}
              </ThemedText>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.two, paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  backBtn: { padding: Spacing.two },
  headerBody: { flex: 1 },
  headerNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  headerSub: { fontSize: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three, paddingHorizontal: Spacing.five },
  errorBanner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginHorizontal: Spacing.three, marginBottom: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderRadius: BorderRadius.md },
  errorBannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  listContent: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  bubbleRow: { flexDirection: 'row', marginVertical: 2 },
  rowMine: { justifyContent: 'flex-end' },
  rowTheirs: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '78%', borderRadius: BorderRadius.lg, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, gap: 4 },
  bubbleText: { fontSize: 15, lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' },
  bubbleMeta: { fontSize: 10, opacity: 0.75 },
  readTick: { fontSize: 11, fontWeight: '700' },
  older: { marginVertical: Spacing.three },
  banner: { margin: Spacing.two, borderRadius: 12, padding: Spacing.three },
  bannerText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  iconBtn: { padding: 6 },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: Spacing.four, paddingVertical: 10, maxHeight: 120, fontSize: 15 },
  sendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  closedNote: { flex: 1, textAlign: 'center', fontSize: 13, paddingVertical: Spacing.two },
});
