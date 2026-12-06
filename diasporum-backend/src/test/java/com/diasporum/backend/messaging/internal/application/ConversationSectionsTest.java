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

    private record Case(String contextType, boolean matchLinked, String mailbox,
            String section, String kind) {
    }

    private static final List<Case> TABLE = List.of(
            new Case("GENERAL", false, "DIRECT", "SOCIAL", null),
            new Case("GENERAL", true, "DATING", "SOCIAL", null),
            new Case("COMMUNITY_HELP_POST", false, "COMMUNITY", "SOCIAL", null),
            new Case("SHOP", false, "SHOP", "MARKETPLACE", "SHOP"),
            new Case("SHOP_PRODUCT", false, "SHOP", "MARKETPLACE", "SHOP"),
            new Case("SHOP_ORDER", false, "SHOP", "MARKETPLACE", "SHOP"),
            new Case("EVENT", false, "EVENT", "MARKETPLACE", "EVENT"),
            new Case("BUSINESS_PROFILE", false, "BUSINESS", "MARKETPLACE", "BUSINESS"),
            new Case("SERVICE_REQUEST", false, "SERVICE", "MARKETPLACE", "SERVICE"),
            // Retired marketplaces stay readable, so they still need a home.
            new Case("PROPERTY_LISTING", false, "PROPERTY", "MARKETPLACE", "PROPERTY"),
            new Case("VEHICLE_LISTING", false, "VEHICLE", "MARKETPLACE", "VEHICLE"),
            new Case("JOB_LISTING", false, "JOB", "MARKETPLACE", "JOB"),
            new Case("SPARE_BAG_CONTACT", false, "SPARE_BAG", "MARKETPLACE", "SPARE_BAG"),
            new Case("SPARE_BAG_SENDER_REQUEST", false, "SPARE_BAG", "MARKETPLACE", "SPARE_BAG"));

    @Test
    void everyContextTypeLandsInTheDocumentedSection() {
        for (Case c : TABLE) {
            assertEquals(c.mailbox(),
                    ConversationSections.mailboxOf(c.contextType(), c.matchLinked()),
                    c.contextType() + " mailbox");
            assertEquals(c.section(),
                    ConversationSections.sectionOf(c.contextType(), c.matchLinked()),
                    c.contextType() + " section");
            assertEquals(c.kind(),
                    ConversationSections.marketplaceKindOf(c.contextType(), c.matchLinked()),
                    c.contextType() + " kind");
        }
    }

    @Test
    void socialConversationsCarryNoMarketplaceKind() {
        assertNull(ConversationSections.marketplaceKindOf("GENERAL", false));
        assertNull(ConversationSections.marketplaceKindOf("GENERAL", true));
        assertNull(ConversationSections.marketplaceKindOf("COMMUNITY_HELP_POST", false));
    }

    @Test
    void everyCreatableContextTypeMapsToAKnownMailbox() {
        for (String type : MessagingService.CONTEXT_TYPES) {
            for (boolean linked : new boolean[]{false, true}) {
                String mailbox = ConversationSections.mailboxOf(type, linked);
                assertTrue(MessagingService.MAILBOX_SQL.containsKey(mailbox),
                        type + " -> " + mailbox + " has no MAILBOX_SQL entry");
            }
        }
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
        assertTrue(social.contains("dc.matchmaking_match_id IS NOT NULL"),
                "DATING is excluded explicitly");
        assertTrue(social.contains("dc.context_type='COMMUNITY_HELP_POST'"));
        assertFalse(social.contains("'SHOP'"), "no marketplace mailbox in the social clause");

        var market = MessagingService.MailboxFilter.of(null, null, "MARKETPLACE").clause();
        assertTrue(market.contains("dc.context_type='EVENT'"));
        assertFalse(market.contains("COMMUNITY_HELP_POST"));
        assertFalse(market.contains("matchmaking_match_id"));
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
