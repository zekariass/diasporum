/**
 * Conversation thread — M1-M4.
 * M4 adds: image/document attachments, typing indicator, presence dot,
 * read-receipt ticks, attachment picker bar.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, KeyboardAvoidingView,
  Platform, Pressable, StyleSheet, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { safeBack } from '@/core/navigation/safe-back';
import { Avatar } from '@/features/feed/components/avatar';
import { ChatRevealStrip } from '@/features/matchmaking/components/chat-reveal-strip';
import { DatingAvatar } from '@/features/matchmaking/components/dating-avatar';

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
import { TypingIndicator } from '../components/typing-indicator';
import { PresenceDot } from '../components/presence-dot';
import { ImageBubble } from '../components/image-bubble';
import { DocumentBubble } from '../components/document-bubble';
import { AttachmentPreviewBar } from '../components/attachment-preview-bar';
import { SourceChip } from '../components/source-chip';
import { formatMessageTime, marketplaceKindOf } from '../utils/conversation-section';
import type {
  AttachmentView,
  ConversationContextView,
  ConversationView,
  MarketplaceKind,
  MessageView,
} from '../types/messaging-types';

/** A message belongs to "my" side when it was sent under the identity the
 * viewer currently occupies: their user id for personal sides, their
 * Business Account for business sides — any staff member's reply counts. */
export function isOwnSideMessage(m: MessageView, self: ConversationView['self'] | undefined): boolean {
  if (!self) return false;
  if (m.senderBusinessAccountId) {
    return m.senderBusinessAccountId === self.businessAccountId;
  }
  return m.senderId === self.userId;
}

/** "Customer Support" from a role key. */
function roleLabel(role: string): string {
  return role.toLowerCase().split('_')
    .map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
}

/** Compact card describing the resource this conversation is about. */
function ContextCard({ context, kind }: {
  context: ConversationContextView;
  /** Marketplace source label — which marketplace this thread is about. */
  kind: MarketplaceKind | null;
}) {
  const theme = useTheme();
  if (!context.title && !context.available) return null;
  return (
    <View style={[styles.contextCard, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      {context.imageUrl ? (
        <Image source={{ uri: context.imageUrl }} style={styles.contextImage} />
      ) : (
        <View style={[styles.contextImage, styles.contextImageFallback, { backgroundColor: theme.primarySurface }]}>
          <Ionicons name="pricetag-outline" size={18} color={theme.primary} />
        </View>
      )}
      <View style={styles.contextBody}>
        {kind ? <SourceChip kind={kind} /> : null}
        <ThemedText style={styles.contextTitle} numberOfLines={1}>
          {context.title ?? 'Listing unavailable'}
        </ThemedText>
        {context.subtitle ? (
          <ThemedText style={styles.contextSubtitle} themeColor="textSecondary" numberOfLines={1}>
            {context.subtitle}
          </ThemedText>
        ) : null}
        {!context.available ? (
          <ThemedText style={styles.contextSubtitle} themeColor="textSecondary">
            No longer available
          </ThemedText>
        ) : null}
      </View>
    </View>
  );
}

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
          {p.body ? <ThemedText style={[styles.bubbleText, { color: failed ? theme.error : theme.textOnBrand }]}>{p.body}</ThemedText> : null}
          {p.attachmentIds.length > 0 && (
            <ThemedText style={[styles.bubbleMeta, { color: failed ? theme.error : theme.textOnBrand }]}>
              {p.attachmentIds.length} attachment{p.attachmentIds.length > 1 ? 's' : ''}
            </ThemedText>
          )}
          <ThemedText style={[styles.bubbleMeta, { color: failed ? theme.error : theme.textOnBrand }]}>
            {failed ? 'Failed — tap to retry' : 'Sending…'}
          </ThemedText>
        </View>
      </View>
    );
  }

  const m: MessageView = item.message;
  const isRead = mine && m.sequenceNo <= partnerReadSeq;
  // Business-originated messages keep the business as the visible sender;
  // staff attribution only exists when the business enabled it (or the
  // viewer staffs that business) — the server decides, the client renders.
  const senderLabel = !mine && m.senderBusinessAccountId && m.senderDisplayName
    ? m.senderDisplayName
    : null;
  const attribution = m.actorDisplayName
    ? `Reply by ${m.actorDisplayName}${m.actorRole ? ` · ${roleLabel(m.actorRole)}` : ''}`
    : null;

  return (
    <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs]}>
      <View style={[styles.bubble, mine ? { backgroundColor: theme.primary } : { backgroundColor: theme.backgroundElement }]}>
        {senderLabel ? (
          <ThemedText style={[styles.senderLabel, { color: theme.textSecondary }]}>
            {senderLabel}
          </ThemedText>
        ) : null}
        {m.body ? (
          <ThemedText style={[styles.bubbleText, { color: mine ? theme.textOnBrand : theme.text }]}>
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
          {attribution ? (
            <ThemedText style={[styles.attribution, { color: mine ? theme.textOnBrand : theme.textSecondary }]}>
              {attribution}
            </ThemedText>
          ) : null}
          <ThemedText style={[styles.bubbleMeta, { color: mine ? theme.textOnBrand : theme.textSecondary }]}>
            {formatMessageTime(m.createdAt)}
          </ThemedText>
          {mine && (
            <ThemedText style={[styles.readTick, { color: theme.textOnBrand, opacity: isRead ? 1 : 0.5 }]}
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
    conversation, context, items, loading, loadingOlder, sending, error,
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
  // "Mine" is side-aware: a business side counts every staff member's reply
  // as outgoing, and a business's own messages never read as the rep user's.
  const mineOf = (m: MessageView) => isOwnSideMessage(m, conversation?.self);
  // A pending outgoing request carries exactly one opening message (schema
  // rule) — the requester may write it when the thread was opened without one
  // (e.g. "Message" from People), then waits for acceptance.
  const sentAnything = items.some(i => i.kind === 'pending'
    || mineOf(i.message));
  const canSend = conversation?.status === 'ACCEPTED'
    || (conversation?.status === 'REQUESTED'
      && conversation.pendingRequestDirection === 'OUTGOING' && !sentAnything);
  const otherIsPerson = !!conversation && !conversation.other.business;
  const otherBusiness = !!conversation && conversation.other.business;
  const matchId = conversation?.other.publicProfileType === 'MATCHMAKING_MATCH'
    ? conversation.other.publicProfileId : null;
  const selfBusiness = !!conversation && conversation.self.business;
  const openOther = () => {
    if (!conversation) return;
    const { publicProfileType, publicProfileId, userId } = conversation.other;
    if (publicProfileType === 'BUSINESS_LISTING' && publicProfileId) {
      router.push(`/(app)/businesses/${publicProfileId}` as never);
    } else if (publicProfileType === 'MATCHMAKING_MATCH') {
      // userId is a dating handle here: never a route to the social profile.
      if (publicProfileId) router.push(`/(app)/matchmaking/matches/${publicProfileId}` as never);
    } else if (otherIsPerson) {
      router.push(`/(app)/people/${userId}` as never);
    }
  };
  const headerSub = conversation
    ? otherBusiness
      ? (conversation.other.verified ? 'Verified business' : 'Business')
      : selfBusiness
        ? `via ${conversation.self.displayName}`
        : null
    : null;
  const composerPlaceholder = conversation?.status === 'REQUESTED'
    ? 'Write your opening message…'
    : otherBusiness
      ? `Message ${title}…`
      : selfBusiness
        ? `Reply to ${title}…`
        : 'Message…';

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
          <Pressable onPress={safeBack} style={styles.backBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="chevron-back" size={24} color={theme.text} />
          </Pressable>
          {conversation ? (
            <Pressable onPress={openOther}
              disabled={!otherIsPerson && conversation.other.publicProfileType !== 'BUSINESS_LISTING'}
              accessibilityRole={otherIsPerson || conversation.other.publicProfileType === 'BUSINESS_LISTING' ? 'link' : undefined}
              accessibilityLabel={`Open ${title}`}>
              {otherBusiness && conversation.other.avatarUrl ? (
                <Image source={{ uri: conversation.other.avatarUrl }} style={styles.headerAvatar} />
              ) : otherBusiness ? (
                <View style={[styles.headerAvatar, styles.headerAvatarFallback, { backgroundColor: theme.primarySurface }]}>
                  <Ionicons name="storefront-outline" size={18} color={theme.primary} />
                </View>
              ) : conversation.other.avatarKey ? (
                <DatingAvatar photoUrl={conversation.other.avatarUrl} avatarKey={conversation.other.avatarKey}
                  name={title} size={36} />
              ) : (
                <Avatar name={title} userId={otherIsPerson ? conversation.other.userId : null} size={36} />
              )}
            </Pressable>
          ) : null}
          <View style={styles.headerBody}>
            <View style={styles.headerNameRow}>
              <ThemedText style={styles.headerTitle} numberOfLines={1}>{title}</ThemedText>
              {otherBusiness && conversation?.other.verified ? (
                <Ionicons name="checkmark-circle" size={15} color={theme.primary}
                  accessibilityLabel="Verified business" />
              ) : null}
              {conversation?.matched ? <MatchedBadge compact /> : null}
              <PresenceDot online={partnerOnline} size={9} />
            </View>
            {headerSub ? (
              <ThemedText style={styles.headerSub} themeColor="textSecondary">{headerSub}</ThemedText>
            ) : null}
          </View>
        </View>

        {matchId && conversation?.status === 'ACCEPTED' ? (
          <ChatRevealStrip matchId={matchId} onRevealed={() => void reload()} />
        ) : null}
        {context ? <ContextCard context={context} kind={conversation ? marketplaceKindOf(conversation) : null} /> : null}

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
                accessibilityRole={item.kind === 'pending' && item.pending.status === 'failed' ? 'button' : undefined}
                accessibilityLabel={item.kind === 'pending' && item.pending.status === 'failed'
                  ? 'Message failed to send. Tap to retry' : undefined}
              >
                <Bubble
                  item={item}
                  mine={item.kind === 'pending'
                    ? item.pending.senderId === viewerId
                    : mineOf(item.message)}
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
              <Pressable onPress={atts.addImageFromGallery} style={styles.iconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="Add image">
                <Ionicons name="image-outline" size={22} color={theme.textSecondary} />
              </Pressable>
              <Pressable onPress={atts.addDocument} style={styles.iconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="Add document">
                <Ionicons name="document-outline" size={22} color={theme.textSecondary} />
              </Pressable>
              <TextInput
                style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
                placeholder={composerPlaceholder}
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
                  ? <ActivityIndicator size="small" color={theme.textOnBrand} />
                  : <Ionicons name="send" size={18} color={theme.textOnBrand} />}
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
  backBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  headerBody: { flex: 1 },
  headerNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  headerSub: { fontSize: 12 },
  headerAvatar: { width: 36, height: 36, borderRadius: 18 },
  headerAvatarFallback: { alignItems: 'center', justifyContent: 'center' },
  senderLabel: { fontSize: 11, fontWeight: '700', marginBottom: 2 },
  attribution: { fontSize: 10, opacity: 0.75, fontStyle: 'italic' },
  contextCard: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two,
    marginHorizontal: Spacing.three, marginTop: Spacing.two,
    borderWidth: 1, borderRadius: BorderRadius.md, padding: Spacing.two,
  },
  contextImage: { width: 44, height: 44, borderRadius: BorderRadius.sm },
  contextImageFallback: { alignItems: 'center', justifyContent: 'center' },
  contextBody: { flex: 1, gap: 1 },
  contextTitle: { fontSize: 14, fontWeight: '700' },
  contextSubtitle: { fontSize: 12 },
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
  iconBtn: { minWidth: 36, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: Spacing.four, paddingVertical: 10, maxHeight: 120, fontSize: 15 },
  sendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  closedNote: { flex: 1, textAlign: 'center', fontSize: 13, paddingVertical: Spacing.two },
});
