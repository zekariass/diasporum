/**
 * Feed API types — mirror FeedService records exactly.
 * Verified against FeedController.java and FeedService.java.
 */
import type { RsvpStatus } from "@/features/events/types/event-types";

// ---- ProfileSummary (IdentityApi.ProfileSummary — serialized in FeedItem.author) ----
export interface ViewShare {
  id: string;
  name: string;
  views: number;
}

/** GET /feed/posts/{id}/stats, author only. The two lists are empty without the plan benefit. */
export interface PostStats {
  postId: string;
  views: number;
  boostViews: number;
  reactions: number;
  comments: number;
  shares: number;
  breakdownIncluded: boolean;
  communities: ViewShare[];
  countries: ViewShare[];
}

export interface ProfileSummary {
  id: string;
  username: string;
  displayName: string;
  accountStatus: string;
  profileCompleted: boolean;
  avatarMediaId: string | null;
  bio?: string | null;
  premiumBadge?: boolean;
  /** Author's origin country UUID — present since V1 of ProfileSummary. */
  originCountryId?: string | null;
  /** Author's current country UUID — present since V1 of ProfileSummary. */
  currentCountryId?: string | null;
  /** Author's city — present after the city field was added to ProfileSummary. */
  city?: string | null;
}

/** feed_posts.target_mode — fixed CHECK constraint, don't invent new values. */
export type TargetMode =
  | "SINGLE_COMMUNITY"
  | "SELECTED_COMMUNITIES"
  | "ALL_SAME_ORIGIN"
  | "ALL_SAME_CURRENT_COUNTRY";

// ---- FeedItem (FeedService.FeedItem — JSON field order follows record order) ----
export interface FeedItem {
  itemId: string; // "FEED_POST:<uuid>" | "EVENT_REFERENCE:<uuid>"
  contentType: PostType | "EVENT_REFERENCE"; // posts carry post_type; events EVENT_REFERENCE
  sourceModule: string; // "feed"
  sourceId: string; // post UUID
  author: ProfileSummary | null; // resolved server-side via profileSummaries
  communityId: string;
  publishedAt: string; // ISO 8601
  title: string | null;
  body: string | null;
  mediaIds: string[];
  media: MediaAttachment[]; // FeedService.MediaAttachment — kind-aware
  tags: string[]; // hashtag display names, post order
  commentCount: number;
  reactionCount: number;
  shareCount: number;
  viewerReaction: ReactionKey | null;
  viewed: boolean;
  saved: boolean;
  payload: FeedPayload;
  targetMode: TargetMode;
  targetCommunityIds: string[];
  ctaLabel: string | null;
  ctaUrl: string | null;
}

// ---- CommunitySummary (TaxonomyApi.CommunityView — serialized by /me/communities/*) ----
export interface CommunitySummary {
  id: string;
  name: string;
  slug: string;
  originCountryId: string;
  destinationCountryId: string;
  description: string | null;
  active: boolean;
}

export interface FeedPage {
  items: FeedItem[];
  nextCursor: string | null;
}

/** One of the viewer's own comments; `post` is null once the post can't be read. */
export interface FeedReply {
  id: string;
  postId: string;
  body: string;
  createdAt: string;
  post: { authorName: string | null; excerpt: string | null } | null;
}

/** GET /api/v1/feed/mine — own posts plus a total count. */
export interface MinePage {
  items: FeedItem[];
  nextCursor: string | null;
  total: number;
}

/** TaxonomyApi.CategoryView — country practical category for a module. */
export interface CategoryView {
  id: string;
  countryId: string;
  name: string;
  slug: string;
  description: string | null;
  colorToken: string | null;
  iconKey: string | null;
  sortOrder: number;
  active: boolean;
  /** Canonical v10.17 code (GENERAL, QUESTIONS, HELP, JOB, PROPERTY, VEHICLE,
   *  SPARE_BAG, SERVICE, POLL) — null for legacy subject-based rows. */
  categoryCode: string | null;
}

/** EventsApi.EventSummary — typed payload object on EVENT_REFERENCE items. */
export interface EventSummary {
  eventId: string;
  communityId: string | null;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  eventMode: string; // IN_PERSON | ONLINE_VOICE | ONLINE_EXTERNAL
  locationName: string | null;
  status: string;
  cancelled: boolean;
  coverMediaId: string | null;
  organizerDisplayName: string | null;
  organizerAvatarMediaId: string | null;
  /** Personal organizer's user id — needed for block-checked avatar
   * resolution. Null for business-organized events. Absent on older backends. */
  organizerId?: string | null;
  /** True when the organizer identity is a business account — never expose
   * the publishing staff member for those. Absent on older backends. */
  organizerBusiness?: boolean;
  rsvpCount: number;
  /** INTERESTED rsvp total — absent on older backends. */
  interestedCount?: number;
  /** RSVPs and ticket holders together — absent on older backends. */
  attendingCount?: number;
  ticketsAvailable: boolean;
  /** Ticketed event with nothing currently purchasable. Absent on older backends. */
  soldOut?: boolean;
  /** Event category display name (Cultural, Business, …) — the Events
   * taxonomy, NOT a community feed category. Absent on older backends. */
  categoryDisplayName?: string | null;
}

/** CommunityView from /api/v1/taxonomy/communities/{id} */
export interface CommunityDetail {
  id: string;
  name: string;
  slug: string;
  originCountryId: string;
  destinationCountryId: string | null;
  description: string | null;
  active: boolean;
}

/** FeedService.MediaAttachment — attachment metadata for kind-aware render. */
export interface MediaAttachment {
  id: string;
  purpose: string; // FEED_IMAGE | FEED_VIDEO | FEED_AUDIO | DOCUMENT
  mimeType: string | null;
  durationMs: number | null;
  sizeBytes: number | null;
}

/** FeedService.TagView — suggestion row. */
export interface TagView {
  tagKey: string;
  displayName: string;
  postCount: number;
}

/** FeedService.PostDetail — GET /feed/posts/{id}. */
export interface PostDetail {
  post: PostRow;
  tags: string[];
  media: MediaAttachment[];
  viewerReaction: ReactionKey | null;
  saved: boolean;
  /** Display name of the post's practical category; absent on older servers. */
  categoryName?: string | null;
}

export interface PostRow {
  id: string;
  authorId: string;
  communityId: string;
  countryId: string;
  postType: PostType;
  status: string;
  scope: string;
  title: string | null;
  body: string | null;
  linkUrl: string | null;
  categoryId: string | null;
  commentsEnabled: boolean;
  commentCount: number;
  reactionCount: number;
  shareCount: number;
  publishedAt: string;
  createdAt: string;
  targetMode: TargetMode;
  // Note: PostRow has no targetCommunityIds — that list is only resolved for
  // feed-listing FeedItems (community/following feed), not GET /posts/{id}.
  ctaLabel: string | null;
  ctaUrl: string | null;
  sponsored: boolean; // true for ad backing posts — render a Sponsored label
}

export interface CommentRow {
  id: string;
  postId: string;
  authorId: string;
  parentCommentId: string | null;
  body: string;
  createdAt: string;
}

export interface CommentPage {
  items: CommentRow[];
  nextCursor: string | null;
}

export type PostType =
  | "GENERAL"
  | "ANNOUNCEMENT"
  | "POLL"
  | "REEL"
  | "COMMUNITY_HELP";
/** Mirrors FeedService.REACTIONS (backend) — keep the two lists identical. */
export const REACTION_KEYS = [
  "LIKE",
  "LOVE",
  "HELPFUL",
  "SUPPORT",
  "THANKS",
] as const;
export type ReactionKey = (typeof REACTION_KEYS)[number];
/** FOLLOWING = posts from people the viewer follows, across communities. */
export type FeedMode = "FOR_YOU" | "FOLLOWING" | "LATEST";
/** Home-feed content filter behind the Help / Polls tabs (server-side). */
export type FeedPostFilter = "POLL" | "COMMUNITY_HELP";
/** Reels screen mode — distinct from the timeline FOR_YOU/LATEST modes. */
export type ReelsMode = "community" | "following";
export type HelpKind = "REQUEST" | "OFFER";
export type HelpStatus = "OPEN" | "PAUSED" | "RESOLVED" | "CLOSED" | "EXPIRED";

export interface CreatePostRequest {
  communityId: string;
  postType: PostType;
  title?: string;
  body?: string;
  linkUrl?: string;
  visibilityScope?: string;
  categoryId?: string;
  mediaIds?: string[];
  tags?: string[];
  idempotencyKey?: string;
  targetMode?: TargetMode;
  targetCommunityIds?: string[];
  ctaLabel?: string;
  ctaUrl?: string;
}

/** PATCH /feed/posts/{id} partial-update body. */
export interface UpdatePostRequest {
  title?: string;
  body?: string;
  linkUrl?: string;
  categoryId?: string;
  tags?: string[];
  targetMode?: TargetMode;
  targetCommunityIds?: string[];
  ctaLabel?: string;
  ctaUrl?: string;
}

export type PollStatus = "ACTIVE" | "EXPIRED" | "CLOSED";
export type PollResultsVisibility =
  | "IMMEDIATE"
  | "AFTER_VOTING"
  | "AFTER_CLOSE";
export type ReportReason =
  | "SPAM"
  | "SCAM"
  | "HARASSMENT"
  | "HATE"
  | "SEXUAL_MISCONDUCT"
  | "MISINFORMATION"
  | "IMPERSONATION"
  | "PRIVACY"
  | "OTHER";

export interface PollOption {
  id: string;
  text: string;
  sortOrder: number;
  voteCount: number | null;
  percentage: number | null;
}

export interface Poll {
  postId: string;
  question: string;
  status: PollStatus;
  closesAt: string | null;
  closedAt: string | null;
  allowMultiple: boolean;
  anonymousVoting: boolean;
  maxOptions: number;
  resultsVisibility: PollResultsVisibility;
  resultsVisible: boolean;
  totalVoters: number | null;
  totalVotes: number | null;
  myVotes: string[];
  options: PollOption[];
}

export interface FeedPayload extends Record<string, unknown> {
  categoryId?: string;
  categoryName?: string;
  helpKind?: HelpKind;
  helpStatus?: HelpStatus;
  poll?: Poll;
  /** Typed event summary on EVENT_REFERENCE items. */
  event?: EventSummary;
  /** The viewer's RSVP on EVENT_REFERENCE items. Absent on older backends. */
  myRsvp?: RsvpStatus | null;
  /** In the all-communities feed: the community the item reached the viewer through. */
  viaCommunity?: { id: string; name: string };
}

export interface CreatePollRequest {
  communityId: string;
  categoryId: string;
  question: string;
  options: string[];
  maxOptions?: number;
  closesAt?: string;
  allowMultiple?: boolean;
  anonymousVoting?: boolean;
  resultsVisibility?: PollResultsVisibility;
}

export interface UpdatePollRequest {
  question?: string;
  options?: string[];
  maxOptions?: number;
  closesAt?: string;
  allowMultiple?: boolean;
  anonymousVoting?: boolean;
  resultsVisibility?: PollResultsVisibility;
}

export interface ReportPostRequest {
  reason: ReportReason;
  details?: string;
}

export interface ReportResponse {
  reportId: string;
}

// ---- TranslationApi.TranslationView — POST /api/v1/translations ----
export interface TranslationResult {
  contentType: string; // "FEED_POST"
  contentId: string;
  fieldName: string; // "body" | "title"
  /** Null when the provider couldn't map the detected language to the
   *  taxonomy — the result is served but deliberately not cached. */
  sourceLanguageCode: string | null;
  targetLanguageCode: string;
  translatedText: string;
  provider: string;
  cached: boolean;
}
