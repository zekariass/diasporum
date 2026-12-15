package com.diasporum.backend.events.internal.application.ticketing;

import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.bad;

import com.diasporum.backend.events.internal.application.ticketing.TicketingAccess.TicketedEvent;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Door scanning. Every attempt against a known ticket is logged in
 * {@code ticket_check_ins} with its scan_result — a re-scan is a recorded
 * ALREADY_CHECKED_IN result, not an error. The VALID → CHECKED_IN flip is one
 * conditional UPDATE, so two scanners racing on the same ticket produce exactly
 * one VALID. Offline batches are applied in device scan order (earliest wins) and
 * are idempotent: a batch sent again (the first response was lost) finds each scan
 * already logged by (ticket, device, device time) and answers with the original result.
 *
 * <p>Unknown codes return INVALID but cannot be logged (issued_ticket_id is NOT NULL). A code
 * that belongs to an event the scanner does not manage answers exactly like an unknown one, so
 * nobody can probe which codes exist (P3-9). When the scan names its event, the lookup is
 * limited to that event.
 */
@Service
public class TicketCheckInService {

    // FOR UPDATE: the row lock serialises a scan with a refund being opened on the same ticket
    // (the refund side locks it too), and the conditional UPDATE below then sees that refund.
    private static final String FIND = "SELECT id,event_id,status FROM issued_tickets"
            + " WHERE qr_payload=? OR ticket_code=? LIMIT 1 FOR UPDATE";
    private static final String FIND_IN_EVENT = "SELECT id,event_id,status FROM issued_tickets"
            + " WHERE event_id=? AND (qr_payload=? OR ticket_code=?) LIMIT 1 FOR UPDATE";
    private static final String PRIOR_OFFLINE = "SELECT scan_result FROM ticket_check_ins"
            + " WHERE issued_ticket_id=? AND device_id=? AND is_offline_scan AND scanned_at=? LIMIT 1";
    private static final String CHECK_IN = "UPDATE issued_tickets SET status='CHECKED_IN',"
            + "checked_in_at=?,checked_in_by_user_id=?,updated_at=now() WHERE id=? AND status='VALID'"
            // A ticket being refunded must not also get its holder in (PAY-P2-2).
            + " AND NOT EXISTS (SELECT 1 FROM ticket_refunds r WHERE r.issued_ticket_id=issued_tickets.id"
            + " AND r.status IN ('PENDING','APPROVED','PROCESSING'))";
    private static final String LOG = "INSERT INTO ticket_check_ins(issued_ticket_id,"
            + "scanned_by_user_id,scan_result,scanned_at,device_id,latitude,longitude,"
            + "is_offline_scan,synced_at,notes) VALUES(?,?,?,?,?,?,?,?,?,?)";

    private final JdbcTemplate jdbc;
    private final TicketingAccess access;

    public TicketCheckInService(JdbcTemplate jdbc, TicketingAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    public record Scan(String qrPayload, String ticketCode, UUID eventId, String deviceId,
            BigDecimal latitude, BigDecimal longitude, Instant scannedAt, String notes) {
    }

    public record ScanResult(String scanResult, UUID ticketId, UUID eventId, String ticketCode,
            String holderName, String ticketTypeName, Instant checkedInAt, boolean logged) {
    }

    @Transactional
    public ScanResult checkIn(UUID actor, Scan scan) {
        return apply(actor, scan, false);
    }

    /** Offline scanner sync: applied in scannedAt order; each scan logged with synced_at. */
    @Transactional
    public List<ScanResult> syncOffline(UUID actor, List<Scan> scans) {
        if (scans == null || scans.isEmpty() || scans.size() > 500) {
            throw bad("SCAN_BATCH_INVALID");
        }
        List<Scan> ordered = new ArrayList<>(scans);
        ordered.sort(Comparator.comparing(s -> s.scannedAt() == null ? Instant.now() : s.scannedAt()));
        List<ScanResult> out = new ArrayList<>();
        for (Scan s : ordered) {
            out.add(apply(actor, s, true));
        }
        return out;
    }

    private ScanResult apply(UUID actor, Scan scan, boolean offline) {
        String code = scan.qrPayload() != null && !scan.qrPayload().isBlank() ? scan.qrPayload().trim()
                : scan.ticketCode() == null ? null : scan.ticketCode().trim();
        if (code == null || code.isEmpty()) {
            if (offline) {
                // One unreadable scan must not fail the whole batch the device keeps retrying.
                return new ScanResult("INVALID", null, scan.eventId(), null, null, null, null, false);
            }
            throw bad("TICKET_CODE_REQUIRED");
        }
        UUID declared = scan.eventId();
        if (declared != null) {
            access.requireManager(actor, declared);
        }
        Object[] ticket = declared != null
                ? jdbc.query(FIND_IN_EVENT, rs -> rs.next() ? new Object[]{rs.getObject(1, UUID.class),
                    rs.getObject(2, UUID.class), rs.getString(3)} : null, declared, code,
                        code.toUpperCase())
                : jdbc.query(FIND, rs -> rs.next() ? new Object[]{rs.getObject(1, UUID.class),
                    rs.getObject(2, UUID.class), rs.getString(3)} : null, code, code.toUpperCase());
        if (ticket == null) {
            return new ScanResult("INVALID", null, declared, null, null, null, null, false);
        }
        UUID ticketId = (UUID) ticket[0];
        UUID eventId = (UUID) ticket[1];
        TicketedEvent e = access.requireEvent(eventId);
        if (!access.canManage(actor, e) && !access.isPlatformAdmin(actor)) {
            // Same answer as for a code that does not exist.
            return new ScanResult("INVALID", null, declared, null, null, null, null, false);
        }
        Instant now = Instant.now();
        // What the device says (kept in the log as it is, and the key of an offline scan's identity);
        // a device clock running ahead must not date the check-in itself in the future.
        Instant scannedAt = (offline && scan.scannedAt() != null ? scan.scannedAt() : now)
                .truncatedTo(ChronoUnit.MICROS);
        Instant checkedInAt = scannedAt.isAfter(now) ? now : scannedAt;
        if (offline && scan.deviceId() != null && scan.scannedAt() != null) {
            String prior = jdbc.query(PRIOR_OFFLINE, rs -> rs.next() ? rs.getString(1) : null,
                    ticketId, scan.deviceId(), Timestamp.from(scannedAt));
            if (prior != null) {
                return details(ticketId, eventId, prior);
            }
        }
        String result;
        if (jdbc.update(CHECK_IN, Timestamp.from(checkedInAt), actor, ticketId) == 1) {
            result = "VALID";
        } else {
            String status = jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                    String.class, ticketId);
            result = switch (status) {
                case "VALID" -> "REFUND_PENDING";
                case "CHECKED_IN" -> "ALREADY_CHECKED_IN";
                case "REFUNDED", "CANCELLED", "EXPIRED", "TRANSFERRED" -> status;
                default -> "INVALID";
            };
        }
        jdbc.update(LOG, ticketId, actor, result, Timestamp.from(scannedAt), scan.deviceId(),
                scan.latitude(), scan.longitude(), offline, offline ? Timestamp.from(Instant.now()) : null,
                scan.notes());
        return details(ticketId, eventId, result);
    }

    private ScanResult details(UUID ticketId, UUID eventId, String result) {
        var details = jdbc.queryForMap("SELECT t.ticket_code,t.holder_name,t.checked_in_at,"
                + "tt.name FROM issued_tickets t JOIN event_ticket_types tt ON tt.id=t.ticket_type_id"
                + " WHERE t.id=?", ticketId);
        Timestamp checkedIn = (Timestamp) details.get("checked_in_at");
        return new ScanResult(result, ticketId, eventId, (String) details.get("ticket_code"),
                (String) details.get("holder_name"), (String) details.get("name"),
                checkedIn == null ? null : checkedIn.toInstant(), true);
    }
}
