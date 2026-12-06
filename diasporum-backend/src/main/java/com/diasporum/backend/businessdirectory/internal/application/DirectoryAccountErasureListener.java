package com.diasporum.backend.businessdirectory.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Takes an erased user's personal directory footprint offline: profiles they own personally
 * (contact details included), their reviews and their saves. Profiles owned by a business
 * account belong to the workspace and stay.
 */
@Component
class DirectoryAccountErasureListener {

    private final JdbcTemplate jdbc;

    DirectoryAccountErasureListener(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @EventListener
    void onAccountErased(AccountErasedEvent event) {
        jdbc.update("UPDATE business_listings SET status='DELETED',"
                + "deleted_at=COALESCE(deleted_at,now()),updated_at=now()"
                + " WHERE owner_user_id=? AND status<>'DELETED'", event.userId());
        // The rating summary trigger recomputes each affected business.
        jdbc.update("DELETE FROM business_reviews WHERE reviewer_user_id=?", event.userId());
        jdbc.update("DELETE FROM business_saves WHERE user_id=?", event.userId());
    }
}
