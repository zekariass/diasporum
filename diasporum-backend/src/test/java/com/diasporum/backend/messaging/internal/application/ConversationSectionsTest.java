package com.diasporum.backend.messaging.internal.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** The context type to inbox section table - pure, no database. */
class ConversationSectionsTest {

    private record Case(String contextType, String mailbox,
            String section, String kind) {
    }

    private static final List<Case> TABLE = List.of(
            new Case("GENERAL", "DIRECT", "SOCIAL", null),
            new Case("MATCHMAKING_MATCH", "DATING", "SOCIAL", null),
            new Case("COMMUNITY_HELP_POST", "COMMUNITY", "SOCIAL", null),
            new Case("SHOP", "SHOP", "MARKETPLACE", "SHOP"),
            new Case("SHOP_PRODUCT", "SHOP", "MARKETPLACE", "SHOP"),
            new Case("SHOP_ORDER", "SHOP", "MARKETPLACE", "SHOP"),
            new Case("EVENT", "EVENT", "MARKETPLACE", "EVENT"),
            new Case("BUSINESS_PROFILE", "BUSINESS", "MARKETPLACE", "BUSINESS"),
            new Case("SERVICE_REQUEST", "SERVICE", "MARKETPLACE", "SERVICE"),
            // Retired marketplaces stay readable, so they still need a home.
            new Case("PROPERTY_LISTING", "PROPERTY", "MARKETPLACE", "PROPERTY"),
            new Case("VEHICLE_LISTING", "VEHICLE", "MARKETPLACE", "VEHICLE"),
            new Case("JOB_LISTING", "JOB", "MARKETPLACE", "JOB"),
            new Case("SPARE_BAG_CONTACT", "SPARE_BAG", "MARKETPLACE", "SPARE_BAG"),
            new Case("SPARE_BAG_SENDER_REQUEST", "SPARE_BAG", "MARKETPLACE", "SPARE_BAG"));

    @Test
    void everyContextTypeLandsInTheDocumentedSection() {
        for (Case c : TABLE) {
            assertEquals(c.mailbox(),
                    ConversationSections.mailboxOf(c.contextType()),
                    c.contextType() + " mailbox");
            assertEquals(c.section(),
                    ConversationSections.sectionOf(c.contextType()),
                    c.contextType() + " section");
            assertEquals(c.kind(),
                    ConversationSections.marketplaceKindOf(c.contextType()),
                    c.contextType() + " kind");
        }
    }

    @Test
    void socialConversationsCarryNoMarketplaceKind() {
        assertNull(ConversationSections.marketplaceKindOf("GENERAL"));
        assertNull(ConversationSections.marketplaceKindOf("MATCHMAKING_MATCH"));
        assertNull(ConversationSections.marketplaceKindOf("COMMUNITY_HELP_POST"));
    }

    @Test
    void everyCreatableContextTypeMapsToAKnownMailbox() {
        for (String type : MessagingService.CONTEXT_TYPES) {
            String mailbox = ConversationSections.mailboxOf(type);
            assertTrue(MessagingService.MAILBOX_SQL.containsKey(mailbox),
                    type + " -> " + mailbox + " has no MAILBOX_SQL entry");
        }
    }

    @Test
    void callersCannotCreateADatingThread() {
        assertFalse(MessagingService.CONTEXT_TYPES.contains(ConversationSections.DATING_CONTEXT));
    }

    @Test
    void sectionsPartitionTheMailboxes() {
        Set<String> all = MessagingService.MAILBOX_SQL.keySet();
        var social = ConversationSections.mailboxesOf("SOCIAL", all);
        var market = ConversationSections.mailboxesOf("MARKETPLACE", all);
        assertEquals(List.of("COMMUNITY", "DATING", "DIRECT"), social);
        assertEquals(all.size(), social.size() + market.size());
        assertFalse(market.contains("DIRECT"));
        assertTrue(market.containsAll(List.of("SHOP", "EVENT", "BUSINESS", "SERVICE")));
    }

    @Test
    void sectionFilterBuildsAClauseOverItsMailboxesOnly() {
        var social = MessagingService.MailboxFilter.of(null, "DATING", "social").clause();
        assertTrue(social.contains("dc.context_type='MATCHMAKING_MATCH'"),
                "DATING is excluded explicitly");
        assertTrue(social.contains("dc.context_type='COMMUNITY_HELP_POST'"));
        assertFalse(social.contains("'SHOP'"), "no marketplace mailbox in the social clause");

        var market = MessagingService.MailboxFilter.of(null, null, "MARKETPLACE").clause();
        assertTrue(market.contains("dc.context_type='EVENT'"));
        assertFalse(market.contains("COMMUNITY_HELP_POST"));
        assertFalse(market.contains("MATCHMAKING_MATCH"));
    }

    @Test
    void unknownSectionIsRejectedAndBlankMeansNoFilter() {
        var e = assertThrows(ResponseStatusException.class,
                () -> MessagingService.MailboxFilter.of(null, null, "NOPE"));
        assertEquals("INVALID_SECTION", e.getReason());
        assertEquals(MessagingService.MailboxFilter.NONE,
                MessagingService.MailboxFilter.of(null, null, " "));
        assertEquals(MessagingService.MailboxFilter.NONE,
                MessagingService.MailboxFilter.of(null, null));
    }
}
