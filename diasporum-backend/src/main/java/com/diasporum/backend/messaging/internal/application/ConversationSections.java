package com.diasporum.backend.messaging.internal.application;

import java.util.List;
import java.util.Set;

/**
 * Single source of truth for how a conversation is bucketed in the inbox.
 *
 * <p>Every conversation has exactly one derived <em>mailbox</em> (see
 * {@link MessagingService#MAILBOX_SQL}: the SQL side of the same mapping) and
 * every mailbox belongs to exactly one <em>section</em>:
 *
 * <ul>
 *   <li>{@code SOCIAL} — people talking to people: direct member chats and
 *       message requests ({@code DIRECT}), matchmaking chats ({@code DATING})
 *       and community help-post chats ({@code COMMUNITY}).</li>
 *   <li>{@code MARKETPLACE} — anything about buying, selling, events or
 *       businesses: shop / product / order threads, event enquiries, business
 *       profile enquiries, service requests, and the retired property,
 *       vehicle, job and spare-bag threads that remain readable. The mailbox
 *       name doubles as the {@code marketplaceKind} the app labels the row
 *       with.</li>
 * </ul>
 *
 * Adding a context type means touching this class and {@code MAILBOX_SQL};
 * {@code ConversationSectionsTest} fails if the two drift apart.
 */
final class ConversationSections {

    static final String SOCIAL = "SOCIAL";
    static final String MARKETPLACE = "MARKETPLACE";

    /** Context type of a match's own thread; its {@code context_id} is the match. */
    static final String DATING_CONTEXT = "MATCHMAKING_MATCH";

    /** Mailboxes that belong to the SOCIAL section; all others are MARKETPLACE. */
    static final Set<String> SOCIAL_MAILBOXES = Set.of("DIRECT", "DATING", "COMMUNITY");

    private ConversationSections() {
    }

    /**
     * Derived mailbox for a conversation — mirrors the {@code MAILBOX_SQL}
     * predicates.
     */
    static String mailboxOf(String contextType) {
        if (contextType == null) {
            return "DIRECT";
        }
        return switch (contextType) {
            case "SHOP", "SHOP_PRODUCT", "SHOP_ORDER" -> "SHOP";
            case "PROPERTY_LISTING" -> "PROPERTY";
            case "VEHICLE_LISTING" -> "VEHICLE";
            case "JOB_LISTING" -> "JOB";
            case "SERVICE_REQUEST" -> "SERVICE";
            case "EVENT" -> "EVENT";
            case "BUSINESS_PROFILE" -> "BUSINESS";
            case "COMMUNITY_HELP_POST" -> "COMMUNITY";
            case "SPARE_BAG_CONTACT", "SPARE_BAG_SENDER_REQUEST" -> "SPARE_BAG";
            case DATING_CONTEXT -> "DATING";
            default -> "DIRECT";
        };
    }

    static String sectionOfMailbox(String mailbox) {
        return SOCIAL_MAILBOXES.contains(mailbox) ? SOCIAL : MARKETPLACE;
    }

    static String sectionOf(String contextType) {
        return sectionOfMailbox(mailboxOf(contextType));
    }

    /** {@code null} for SOCIAL conversations; the mailbox name otherwise. */
    static String marketplaceKindOf(String contextType) {
        String mailbox = mailboxOf(contextType);
        return SOCIAL_MAILBOXES.contains(mailbox) ? null : mailbox;
    }

    /** Mailboxes making up a section, in {@code MAILBOX_SQL} terms. */
    static List<String> mailboxesOf(String section, Set<String> allMailboxes) {
        return allMailboxes.stream()
                .filter(m -> sectionOfMailbox(m).equals(section))
                .sorted()
                .toList();
    }

    static boolean isSection(String value) {
        return SOCIAL.equals(value) || MARKETPLACE.equals(value);
    }
}
