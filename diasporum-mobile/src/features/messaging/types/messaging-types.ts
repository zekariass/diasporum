/**
 * Messaging API types — mirror MessagingService records exactly.
 * M4: added AttachmentView, extended MessageView with attachments,
 * added typing/presence event types.
 */

export type PublicProfileType = 'USER' | 'BUSINESS_LISTING' | 'SHOP'
  | 'SERVICE_PROVIDER' | 'ACCOUNT'
  /** The other side of a dating chat; publicProfileId is the match. */
  | 'MATCHMAKING_MATCH';

/**
 * One conversation side as the viewer should render it. For a business side
 * `userId` is the canonical representative (never a staff member),
 * `displayName`/`avatarUrl`/`verified` resolve to the public business
 * surface (listing, shop, provider or the account itself) and
 * `publicProfileType`/`publicProfileId` point at the navigable surface.
 * In a dating chat the other side is masked: `userId` is a per-viewer handle,
 * `displayName` the nickname, and `avatarKey` the dating avatar.
 */
export interface ParticipantView {
  side: 'A' | 'B';
  userId: string;
  businessAccountId: string | null;
  displayName: string;
  business: boolean;
  avatarMediaId: string | null;
  /** Presigned public avatar/cover URL — may be null when media is disabled. */
  avatarUrl: string | null;
  /** Platform avatar of the other side of a dating chat. */
  avatarKey?: string | null;
  verified: boolean;
  publicProfileType: PublicProfileType | null;
  publicProfileId: string | null;
}

export type ConversationStatus = 'REQUESTED' | 'ACCEPTED' | 'DECLINED' | 'CLOSED';

export type ConversationContextType =
  | 'GENERAL' | 'PROPERTY_LISTING' | 'VEHICLE_LISTING' | 'BUSINESS_PROFILE'
  | 'EVENT' | 'JOB_LISTING' | 'SPARE_BAG_CONTACT' | 'SERVICE_REQUEST'
  | 'COMMUNITY_HELP_POST' | 'SHOP' | 'SHOP_PRODUCT' | 'SHOP_ORDER'
  | 'MATCHMAKING_MATCH';

/**
 * Derived inbox bucket — every conversation belongs to exactly one.
 * DATING is the thread of a dating match, kept apart from a direct chat the
 * same two people may have; DIRECT is GENERAL; the rest map to context types.
 * Used by the mailbox/excludeMailbox inbox filters.
 */
export type ConversationMailbox =
  | 'DIRECT' | 'DATING' | 'SHOP'
  | 'SERVICE' | 'EVENT' | 'BUSINESS' | 'COMMUNITY' | 'SPARE_BAG';

/**
 * Inbox tab a conversation belongs to. SOCIAL = people talking to people
 * (direct chats, message requests, dating, community help); MARKETPLACE =
 * anything about buying, selling, events or businesses.
 */
export type ConversationSection = 'SOCIAL' | 'MARKETPLACE';

/**
 * Where a MARKETPLACE conversation comes from (the mailbox name). SHOP covers
 * shop, product and order threads; PROPERTY/VEHICLE/JOB/SPARE_BAG are retired
 * marketplaces whose old threads stay readable.
 */
export type MarketplaceKind =
  | 'SHOP' | 'EVENT' | 'BUSINESS' | 'SERVICE'
  | 'PROPERTY' | 'VEHICLE' | 'JOB' | 'SPARE_BAG';

/** Inbox filter passed to conversations / message-requests / unread-count. */
export interface MailboxFilter {
  /** Only these mailboxes; omitted = all. */
  mailbox?: ConversationMailbox[];
  /** These mailboxes are removed from the result. */
  excludeMailbox?: ConversationMailbox[];
  /** Narrow to one inbox tab; combines with the mailbox params. */
  section?: ConversationSection;
}

export interface ConversationView {
  id: string;
  contextType: ConversationContextType;
  contextId: string | null;
  status: ConversationStatus;
  matched: boolean;
  self: ParticipantView;
  other: ParticipantView;
  lastMessageSeq: number;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  archivedAt: string | null;
  mutedUntil: string | null;
  pendingRequestId: string | null;
  pendingRequestDirection: 'INCOMING' | 'OUTGOING' | null;
  createdAt: string;
  /** Backend classification — absent on older servers (derive from contextType). */
  section?: ConversationSection;
  /** Source of a MARKETPLACE conversation; null/absent for SOCIAL. */
  marketplaceKind?: MarketplaceKind | null;
  /** Product / event / business / order name when the list resolved it. */
  contextTitle?: string | null;
  contextSubtitle?: string | null;
}

export interface ConversationPage {
  items: ConversationView[];
  nextCursor: string | null;
}

/** M4: metadata for a single attachment. No download URL embedded here —
 * use the dedicated download-url endpoint. */
export interface AttachmentView {
  assetId: string;
  purpose: 'MESSAGE_IMAGE' | 'MESSAGE_DOCUMENT';
  mimeType: string;
  sizeBytes: number | null;
}

export interface MessageView {
  id: string;
  conversationId: string;
  sequenceNo: number;
  /**
   * Canonical identity the message was sent under — the acting user for
   * personal sends, the business side's representative for business sends
   * (so it never reveals which staff member wrote it).
   */
  senderId: string;
  senderBusinessAccountId: string | null;
  /** Public sender name — business display name or personal name. */
  senderDisplayName: string | null;
  /**
   * Actual staff actor — only present when the viewer may see it (a
   * messaging member of the sending business). Null for counterparties.
   */
  actorUserId: string | null;
  /**
   * Staff attribution label, present when the viewer is a member of the
   * sending business OR that business enabled customer-facing attribution.
   */
  actorDisplayName: string | null;
  actorRole: string | null;
  body: string | null;
  messageType: 'TEXT' | 'SYSTEM' | 'MEDIA';
  replyToMessageId: string | null;
  createdAt: string;
  editedAt: string | null;
  /** M4: non-empty when messageType === 'MEDIA'. */
  attachments: AttachmentView[];
}

/** Compact card describing the resource a contextual conversation is about. */
export interface ConversationContextView {
  title: string | null;
  subtitle: string | null;
  imageMediaId: string | null;
  imageUrl: string | null;
  status: string | null;
  /** false when the referenced resource was deleted/inaccessible. */
  available: boolean;
}

export interface MessagePage {
  items: MessageView[];
  nextCursor: string | null;
}

export interface UnreadCountView {
  messages: number;
  pendingRequests: number;
  total: number;
}

export interface MessageRequestView {
  id: string;
  conversationId: string;
  status: ConversationStatus;
  sender: ParticipantView;
  recipient: ParticipantView;
  initialMessage: string | null;
  createdAt: string;
  respondedAt: string | null;
}

export interface ConversationDetail {
  conversation: ConversationView;
  participants: ParticipantView[];
  context?: ConversationContextView;
}

export interface CreateConversationRequest {
  contextType?: ConversationContextType;
  contextId?: string;
  recipientUserId?: string;
  recipientBusinessAccountId?: string;
  actingBusinessAccountId?: string;
  initialMessage?: string;
  clientMessageId?: string;
}

// ---- M4: upload ----

export interface UploadInitResult {
  assetId: string;
  uploadUrl: string;
}

export type UploadStatus = 'idle' | 'uploading' | 'done' | 'failed';

export interface PendingAttachment {
  localId: string;
  uri: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  purpose: 'MESSAGE_IMAGE' | 'MESSAGE_DOCUMENT';
  status: UploadStatus;
  progress: number;       // 0-1
  assetId: string | null; // set when upload completes
  error: string | null;
}

// ---- M4: typing ----

export type MessagingEventType =
  | 'MESSAGE_CREATED' | 'MESSAGE_READ' | 'CONVERSATION_UPDATED'
  | 'TYPING_STARTED' | 'TYPING_STOPPED'
  | 'PRESENCE_ONLINE' | 'PRESENCE_OFFLINE'
  | 'MATCHMAKING_MATCHED' | 'MATCHMAKING_UNMATCHED'
  | 'MATCHMAKING_REVEAL_UPDATED';

export interface TypingEvent {
  type: 'TYPING_STARTED' | 'TYPING_STOPPED';
  conversationId: string;
  /** Side's canonical user id (business rep for business sides). */
  userId: string;
  businessAccountId?: string;
}

/** Realtime payload for MESSAGE_CREATED — public sender identity only. */
export interface MessageCreatedEvent {
  type: 'MESSAGE_CREATED';
  messageId: string;
  conversationId: string;
  sequenceNo: number;
  senderId: string;
  senderBusinessAccountId?: string;
  senderDisplayName?: string;
  /** Present only when the business enabled customer staff attribution. */
  actorUserId?: string;
  actorDisplayName?: string;
  actorRole?: string;
  createdAt: string;
}

export interface PresenceEvent {
  type: 'PRESENCE_ONLINE' | 'PRESENCE_OFFLINE';
  userId: string;
  online: boolean;
}
