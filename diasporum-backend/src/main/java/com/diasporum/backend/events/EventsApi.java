package com.diasporum.backend.events;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Public API of the events module: event lifecycle, discovery, RSVPs and
 * ticketing. Other modules consume only this interface — never
 * {@code events.internal.*}.
 */
public interface EventsApi {

    /**
     * Events eligible for a community's feed, ordered by merge-sort timestamp
     * (GREATEST(COALESCE(published_at, created_at), updated_at)) descending,
     * id descending. The result is the complete eligible set (up to
     * {@code limit} rows) — callers merge it into the feed in memory and
     * paginate the merged stream themselves, so {@code limit} acts as a hard
     * cap, not a page size.
     *
     * <p>Visibility mirrors community-scoped event discovery: COMMUNITY-scope
     * events of the community, COUNTRY-scope events of the community within
     * the viewer's current country, SELECTED_COMMUNITIES events listing the
     * community, and ORIGIN-scope events sharing the host community's origin.
     * Cancelled events are included (the feed renders them with a cancelled
     * badge); drafts, pending-review and deleted events never are. Only
     * upcoming or recently-ended events qualify. The caller is responsible
     * for enforcing community read access before invoking this.
     */
    List<EventFeedRef> communityFeedEvents(UUID viewer, UUID communityId,
            int limit);

    /**
     * Batch summaries for feed display. Events that are not visible content
     * (anything but PUBLISHED) are omitted from the result — callers must
     * tolerate missing ids.
     */
    List<EventSummary> eventSummaries(Collection<UUID> eventIds);

    /** The viewer's RSVP status per event; events without one are absent. */
    Map<UUID, String> myRsvps(UUID viewer, Collection<UUID> eventIds);

    /** Feed ordering reference: event id plus its merge-sort timestamp. */
    record EventFeedRef(UUID eventId, Instant sortTimestamp) {
    }

    /**
     * Feed-card projection of an event. {@code status} is the content status
     * ('PUBLISHED' for live events); {@code cancelled} is separate because
     * cancellation does not change the status. {@code ticketsAvailable} is
     * true only for ticketed events with at least one purchasable ticket
     * type inside its sales window; {@code soldOut} is the inverse flag for
     * ticketed events with nothing currently purchasable. The organizer
     * identity is the business account name for business-organized events
     * (never an individual staff member) and the personal profile otherwise;
     * {@code organizerBusiness} tells the client which it is.
     * {@code organizerId} is the personal organizer's user id for
     * individual-organized events (needed for block-checked avatar
     * resolution) and null for business-organized ones.
     * {@code rsvpCount}/{@code interestedCount} are the live GOING and
     * INTERESTED RSVP totals; {@code attendingCount} also counts ticket
     * holders (each valid ticket, plus GOING RSVPs from people with none).
     */
    record EventSummary(UUID eventId, UUID communityId, String title,
            String description, Instant startsAt, Instant endsAt,
            String timezone, String eventMode, String locationName,
            String status, boolean cancelled, UUID coverMediaId,
            String organizerDisplayName, UUID organizerAvatarMediaId,
            UUID organizerId, boolean organizerBusiness,
            int rsvpCount, int interestedCount, int attendingCount,
            boolean ticketsAvailable,
            boolean soldOut, String categoryDisplayName) {
    }

    /**
     * Domain event: a ticket order was confirmed and its tickets issued, paid or free
     * (published once per order, synchronously inside the fulfilment transaction).
     */
    record TicketOrderPaidEvent(UUID orderId, UUID eventId, UUID buyerUserId) {
    }
}
