/**
 * Events module types — mirror the backend EventController DTOs exactly.
 * Verified against EventService.java records and EventController.java.
 */

export type RsvpStatus = "GOING" | "INTERESTED" | "NOT_GOING" | "WAITLISTED";
/** v10.12 also defines ONLINE_VOICE, but the backend rejects it with
 * ONLINE_VOICE_NOT_SUPPORTED until the Voice Rooms milestone ships; the form
 * therefore only offers the two modes below. */
export type EventMode = "IN_PERSON" | "ONLINE_EXTERNAL";
/** Event audience model — SELECTED_COMMUNITIES targets the explicit
 *  event_listing_communities set (host always included); ORIGIN matches the
 *  viewer's profile origin country against the event's origin snapshot. */
export type VisibilityScope =
  | "COMMUNITY"
  | "COUNTRY"
  | "SELECTED_COMMUNITIES"
  | "ORIGIN";

/** Single event row as serialized by the backend EventRow record. */
export interface EventRow {
  id: string;
  countryId: string | null;
  communityId: string;
  visibilityScope: VisibilityScope;
  /** Organiser opted this COUNTRY-scope event into the public website. */
  publicListing?: boolean;
  /** Origin-country snapshot for ORIGIN-scope events (null otherwise). */
  originCountryId: string | null;
  organizerId: string;
  ownerUserId: string | null;
  businessAccountId: string | null;
  createdByUserId: string | null;
  categoryId: string;
  countryTopicCategoryId: string | null;
  title: string;
  description: string;
  eventMode: EventMode;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  locationName: string | null;
  externalUrl: string | null;
  capacity: number | null;
  status: "DRAFT" | "PUBLISHED" | "DELETED";
  publishedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  coverMediaId: string | null;
  /** Future Diasporum voice-room reference for ONLINE_VOICE events (null
   * while the Voice Rooms milestone is pending). Provider credentials are
   * never stored on the event. */
  voiceRoomId: string | null;
}

export interface EventCategory {
  id: string;
  countryId: string | null;
  categoryKey: string;
  displayName: string;
  sortOrder: number;
}

export interface ParticipantCounts {
  /** GOING RSVPs; capacity applies to these. */
  going: number;
  interested: number;
  waitlisted: number;
  /** Who is expected: every valid ticket, plus GOING RSVPs from people with none. */
  attending: number;
}

/** Organizer / participant profile summary (IdentityApi.ProfileSummary subset). */
export interface ProfileSummaryLite {
  id: string;
  username: string;
  displayName: string | null;
  avatarMediaId: string | null;
}

/** Ticket line for cards and the detail screen. priceFrom is before any buyer
 *  fee; refundUntil is set only for the time-limited refund policies. */
export interface TicketSummary {
  priceFrom: number;
  currencyCode: string;
  fewLeft: boolean;
  refundPolicy:
    | "NO_REFUNDS"
    | "ORGANISER_DISCRETION"
    | "REFUND_UNTIL_EVENT"
    | "REFUND_UNTIL_CUTOFF";
  refundUntil: string | null;
}

/** followed is null when there is nobody to follow (own or business event). */
export interface OrganiserStats {
  publishedEvents: number;
  followed: boolean | null;
}

/** List item with viewer-dependent engagement flags. */
export interface EventItem {
  event: EventRow;
  category: EventCategory | null;
  counts: ParticipantCounts;
  myRsvp: RsvpStatus | null;
  saved: boolean;
  canManage: boolean;
  /** Ticketed event with nothing currently purchasable (sold out / sales
   * closed). Absent on older backends — treat undefined as false. */
  soldOut: boolean;
  /** Host community. Absent on older backends. */
  communityName?: string | null;
  /** Null for events without ticket types. Absent on older backends. */
  tickets?: TicketSummary | null;
}

export interface EventPage {
  items: EventItem[];
  nextCursor: string | null;
}

/** A community the event explicitly targets (SELECTED_COMMUNITIES scope). */
export interface EventTargetCommunity {
  id: string;
  name: string;
}

/** Full detail — list item + organizer + business account name. */
export interface EventDetail extends EventItem {
  organizer: ProfileSummaryLite | null;
  businessAccountName: string | null;
  /** Explicit audience (host included) — only populated for
   *  SELECTED_COMMUNITIES scope; absent on older backends. */
  targetCommunities?: EventTargetCommunity[];
  organizerStats?: OrganiserStats | null;
}

export interface RsvpResult {
  status: RsvpStatus;
  counts: ParticipantCounts;
  capacity: number | null;
  promotedUserId: string | null;
}

export interface EventParticipant {
  profile: ProfileSummaryLite;
  rsvpStatus: RsvpStatus;
}

export interface ParticipantPage {
  items: EventParticipant[];
  counts: ParticipantCounts;
  page: number;
  size: number;
}

/** POST /api/v1/events request body. startsAt/endsAt are ISO-8601 instants. */
export interface CreateEventRequest {
  communityId: string;
  visibilityScope?: VisibilityScope;
  /** Only valid with COUNTRY scope. */
  publicListing?: boolean;
  /** Explicit audience for SELECTED_COMMUNITIES scope (the host is added
   *  server-side). Rejected for other scopes. */
  communityIds?: string[];
  categoryId: string;
  countryTopicCategoryId?: string;
  title: string;
  description: string;
  eventMode: EventMode;
  startsAt: string;
  endsAt?: string;
  timezone: string;
  locationName?: string;
  externalUrl?: string;
  capacity?: number;
  coverMediaId?: string;
  businessAccountId?: string;
  draft?: boolean;
}

/** PATCH /api/v1/events/{id} — null/undefined fields keep current values.
 * visibilityScope is validated server-side (membership / event country). */
export interface UpdateEventRequest {
  visibilityScope?: VisibilityScope;
  /** Only valid while the scope is COUNTRY (leaving COUNTRY withdraws it). */
  publicListing?: boolean;
  /** Replaces the explicit audience — only valid while the resulting scope
   *  is SELECTED_COMMUNITIES. */
  communityIds?: string[];
  title?: string;
  description?: string;
  eventMode?: EventMode;
  startsAt?: string;
  endsAt?: string;
  /** Explicitly clears endsAt when true (endsAt must be omitted). */
  clearEndsAt?: boolean;
  timezone?: string;
  locationName?: string;
  externalUrl?: string;
  capacity?: number;
  categoryId?: string;
  countryTopicCategoryId?: string;
  /** Explicitly clears the optional country topic when true. */
  clearCountryTopic?: boolean;
  coverMediaId?: string;
  clearCover?: boolean;
}

export interface DiscoveryFilters {
  communityId?: string;
  scope?: VisibilityScope;
  categoryId?: string;
  /** Optional country practical-category filter (never widens visibility). */
  topicCategoryId?: string;
  mode?: EventMode;
  /** Matches the venue/location text for in-person events. */
  location?: string;
  from?: string;
  to?: string;
  search?: string;
  /** Only ticketed events with a free ticket available now. */
  free?: boolean;
}
