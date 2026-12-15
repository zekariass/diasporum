package com.diasporum.backend.identity.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountDeletionRequestedEvent;
import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Self-service account deletion (App Store 5.1.1(v), Google Play, GDPR erasure).
 *
 * <p>Requesting deletion records a DELETE_ACCOUNT privacy request and moves the account
 * to DELETION_PENDING, which the users trigger turns into immediate revocation of every
 * session. Signing in again during the grace period cancels the request. When the grace
 * period ends, {@link #eraseDue()} anonymises the identity data and publishes
 * {@link AccountErasedEvent} so each module erases what it owns.
 */
@Service
public class AccountDeletionService {

    private static final Logger log = LoggerFactory.getLogger(AccountDeletionService.class);
    private static final String CONFIRMATION = "DELETE";

    private final JdbcTemplate db;
    private final ApplicationEventPublisher events;
    private final TransactionTemplate tx;
    private final Duration gracePeriod;

    public AccountDeletionService(JdbcTemplate db, ApplicationEventPublisher events,
            TransactionTemplate tx,
            @Value("${diasporum.account-deletion.grace-period:P30D}") Duration gracePeriod) {
        this.db = db;
        this.events = events;
        this.tx = tx;
        this.gracePeriod = gracePeriod;
    }

    public record DeletionRequested(String status, Instant scheduledFor) {
    }

    /**
     * Schedules erasure and signs the account out everywhere. Repeating it is harmless. A module
     * may refuse the request while it still owes the user something (see
     * {@link AccountDeletionRequestedEvent}); the refusal's machine code becomes the error.
     */
    @Transactional
    public DeletionRequested request(UUID userId, String confirmation) {
        if (!CONFIRMATION.equals(confirmation)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "DELETION_CONFIRMATION_REQUIRED");
        }
        String status = db.query("SELECT account_status::text FROM users WHERE id=? AND deleted_at IS NULL"
                + " FOR UPDATE", rs -> rs.next() ? rs.getString(1) : null, userId);
        if (status == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "ACCOUNT_NOT_FOUND");
        }
        if (!"DELETION_PENDING".equals(status)) {
            // Modules that still owe the user money or work veto here, before anything changes.
            events.publishEvent(new AccountDeletionRequestedEvent(userId));
        }
        Instant scheduledFor = Instant.now().plus(gracePeriod);
        db.update("INSERT INTO privacy_data_requests(user_id,request_type,status,request_channel,"
                + "confirmed_at,scheduled_for) VALUES(?,'DELETE_ACCOUNT','CONFIRMED','MOBILE',now(),?)"
                + " ON CONFLICT (user_id,request_type) WHERE user_id IS NOT NULL"
                + " AND status IN ('REQUESTED','CONFIRMED','PROCESSING') DO NOTHING",
                userId, java.sql.Timestamp.from(scheduledFor));
        Instant actual = db.queryForObject("SELECT scheduled_for FROM privacy_data_requests"
                + " WHERE user_id=? AND request_type='DELETE_ACCOUNT'"
                + " AND status IN ('REQUESTED','CONFIRMED','PROCESSING')",
                (rs, i) -> rs.getTimestamp(1).toInstant(), userId);
        // The users trigger revokes every session and refresh token on this transition.
        db.update("UPDATE users SET account_status='DELETION_PENDING',updated_at=now() WHERE id=?", userId);
        return new DeletionRequested("DELETION_PENDING", actual);
    }

    /**
     * Cancels a pending deletion when its owner signs in during the grace period.
     * Returns true when the account was restored.
     */
    @Transactional
    public boolean cancelIfPending(UUID userId) {
        int cancelled = db.update("UPDATE privacy_data_requests SET status='CANCELLED',cancelled_at=now()"
                + " WHERE user_id=? AND request_type='DELETE_ACCOUNT' AND status IN ('REQUESTED','CONFIRMED')",
                userId);
        if (cancelled == 0) {
            return false;
        }
        db.update("UPDATE users SET account_status='ACTIVE',updated_at=now()"
                + " WHERE id=? AND account_status='DELETION_PENDING' AND deleted_at IS NULL", userId);
        log.info("Account deletion cancelled by sign-in for {}", userId);
        return true;
    }

    /** Erases accounts whose grace period has ended, one transaction per account. */
    @Scheduled(fixedDelayString = "${diasporum.account-deletion.erasure-interval:PT1H}")
    public void eraseDue() {
        List<UUID> due = db.queryForList("SELECT id FROM privacy_data_requests WHERE request_type='DELETE_ACCOUNT'"
                + " AND status='CONFIRMED' AND scheduled_for <= now() ORDER BY scheduled_for LIMIT 100", UUID.class);
        for (UUID requestId : due) {
            try {
                tx.executeWithoutResult(s -> erase(requestId));
            } catch (RuntimeException e) {
                log.error("Account erasure failed for request {}", requestId, e);
                tx.executeWithoutResult(s -> db.update("UPDATE privacy_data_requests SET status='FAILED',"
                        + "failure_code='ERASURE_FAILED' WHERE id=? AND status='CONFIRMED'", requestId));
            }
        }
    }

    private void erase(UUID requestId) {
        UUID userId = db.query("SELECT user_id FROM privacy_data_requests WHERE id=? AND status='CONFIRMED'"
                + " AND scheduled_for <= now() FOR UPDATE SKIP LOCKED",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, requestId);
        if (userId == null) {
            return;
        }
        db.update("UPDATE privacy_data_requests SET status='PROCESSING',processing_started_at=now() WHERE id=?",
                requestId);
        // Other modules first, while their rows can still be found by user id.
        events.publishEvent(new AccountErasedEvent(userId));
        db.update("DELETE FROM user_credentials WHERE user_id=?", userId);
        db.update("DELETE FROM external_identities WHERE user_id=?", userId);
        db.update("DELETE FROM email_verification_tokens WHERE user_id=?", userId);
        db.update("DELETE FROM password_reset_tokens WHERE user_id=?", userId);
        db.update("DELETE FROM profile_media WHERE user_id=?", userId);
        UUID currentAddressId = db.query("SELECT current_address_id FROM profiles WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, userId);
        db.update("UPDATE profiles SET username=NULL,display_name='Deleted user',bio=NULL,city=NULL,"
                + "date_of_birth=NULL,current_address_id=NULL,updated_at=now() WHERE id=?", userId);
        // The other modules' listeners can't touch the current address while the profile points at
        // it (a trigger guards the link), so scrub it here once the pointer is gone. The row stays so
        // anything else referencing it keeps a valid foreign key.
        if (currentAddressId != null) {
            db.update("UPDATE addresses a SET address_line_1=NULL,address_line_2=NULL,city=NULL,region=NULL,"
                    + "postal_code=NULL,formatted_address='Address removed',latitude=NULL,longitude=NULL,"
                    + "location=NULL,discovery_location=NULL,owner_user_id=NULL,updated_at=now() "
                    + "WHERE a.id=? AND a.owner_user_id=? AND a.visibility='PRIVATE' "
                    + "AND NOT EXISTS(SELECT 1 FROM profiles p WHERE p.current_address_id=a.id)",
                    currentAddressId, userId);
        }
        db.update("UPDATE users SET email='deleted-' || id || '@deleted.invalid',email_verified_at=NULL,"
                + "account_status='DELETED',deleted_at=now(),updated_at=now() WHERE id=?", userId);
        db.update("UPDATE privacy_data_requests SET status='COMPLETED',completed_at=now(),"
                + "cleanup_summary=?::jsonb WHERE id=?",
                "{\"identity\":\"anonymised\",\"event\":\"AccountErasedEvent\"}", requestId);
        log.info("Account {} erased (request {})", userId, requestId);
    }

    /** Status of the caller's own pending deletion, if any. */
    public Map<String, Object> pending(UUID userId) {
        return db.query("SELECT status::text,scheduled_for FROM privacy_data_requests WHERE user_id=?"
                + " AND request_type='DELETE_ACCOUNT' AND status IN ('REQUESTED','CONFIRMED','PROCESSING')",
                rs -> rs.next() ? Map.<String, Object>of("status", rs.getString(1),
                        "scheduledFor", rs.getTimestamp(2).toInstant()) : Map.<String, Object>of());
    }
}
