package com.diasporum.backend.events.internal.application.ticketing;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * Platform-admin management of {@code ticket_fee_configurations}: the per-market ticket fee and
 * settlement rule that paid ticket checkout requires (TICKET_FEES_NOT_CONFIGURED otherwise).
 *
 * <p>Rows are versioned, never edited in place: publishing a rule for a scope (country or global,
 * category or all categories) deactivates the scope's current active row and inserts the new one
 * in the same transaction, so the history of what a market was charged stays readable. Orders keep
 * the fee they were priced with; settlement (payout delay, minimum payout) reads the active row
 * when a payout is computed. Every change is written to {@code audit_logs}.
 */
@Service
public class TicketFeeAdminService {

    static final Set<String> FEE_MODELS = Set.of("BUYER_PAYS", "ORGANISER_ABSORBS", "SPLIT");

    private static final String COLUMNS = "f.id,f.country_id,c.iso2,f.event_category_id,"
            + "ec.category_key,f.commission_rate_bps,f.fixed_fee_minor,f.currency_code,f.fee_model,"
            + "f.organiser_split_bps,f.min_payout_amount,f.payout_delay_days,f.is_active,"
            + "f.created_at,f.updated_at";
    private static final String FROM = " FROM ticket_fee_configurations f"
            + " LEFT JOIN countries c ON c.id=f.country_id"
            + " LEFT JOIN event_categories ec ON ec.id=f.event_category_id";

    private final JdbcTemplate jdbc;
    private final TicketingAccess access;
    private final ObjectMapper json;

    public TicketFeeAdminService(JdbcTemplate jdbc, TicketingAccess access, ObjectMapper json) {
        this.jdbc = jdbc;
        this.access = access;
        this.json = json;
    }

    /** A fee rule as published. {@code countryId == null} is the global rule. */
    public record FeeRuleCommand(UUID countryId, UUID eventCategoryId, int commissionRateBps,
            long fixedFeeMinor, String currencyCode, String feeModel, Integer organiserSplitBps,
            BigDecimal minPayoutAmount, int payoutDelayDays) {
    }

    public record FeeRuleView(UUID id, UUID countryId, String countryCode, UUID eventCategoryId,
            String eventCategoryKey, int commissionRateBps, long fixedFeeMinor, String currencyCode,
            String feeModel, Integer organiserSplitBps, BigDecimal minPayoutAmount,
            int payoutDelayDays, boolean active, Instant createdAt, Instant updatedAt) {
    }

    public List<FeeRuleView> list(UUID actor, UUID countryId, boolean includeInactive) {
        access.requirePlatformAdmin(actor);
        StringBuilder sql = new StringBuilder("SELECT ").append(COLUMNS).append(FROM).append(" WHERE true");
        List<Object> args = new ArrayList<>();
        if (countryId != null) {
            sql.append(" AND f.country_id=?");
            args.add(countryId);
        }
        if (!includeInactive) {
            sql.append(" AND f.is_active");
        }
        sql.append(" ORDER BY (f.country_id IS NULL), c.iso2, (f.event_category_id IS NULL),"
                + " ec.category_key, f.is_active DESC, f.created_at DESC LIMIT 500");
        return jdbc.query(sql.toString(), TicketFeeAdminService::map, args.toArray());
    }

    /** Publishes the rule for its scope, replacing the scope's active rule if there is one. */
    @Transactional
    public FeeRuleView publish(UUID actor, FeeRuleCommand c) {
        access.requirePlatformAdmin(actor);
        String currency = validate(c);
        // Serialise publishers of the same scope: the partial unique index would otherwise turn a
        // race between two admins into a 500 instead of "last one wins".
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", Object.class,
                "ticket-fee:" + c.countryId() + ":" + c.eventCategoryId());
        List<UUID> replaced = jdbc.queryForList("UPDATE ticket_fee_configurations"
                + " SET is_active=false, updated_at=now() WHERE is_active"
                + " AND country_id IS NOT DISTINCT FROM ? AND event_category_id IS NOT DISTINCT FROM ?"
                + " RETURNING id", UUID.class, c.countryId(), c.eventCategoryId());
        UUID id = jdbc.queryForObject("INSERT INTO ticket_fee_configurations(country_id,"
                + "event_category_id,commission_rate_bps,fixed_fee_minor,currency_code,fee_model,"
                + "organiser_split_bps,min_payout_amount,payout_delay_days)"
                + " VALUES(?,?,?,?,?,?,?,?,?) RETURNING id", UUID.class,
                c.countryId(), c.eventCategoryId(), c.commissionRateBps(), c.fixedFeeMinor(), currency,
                c.feeModel(), c.organiserSplitBps(), c.minPayoutAmount(), c.payoutDelayDays());
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("countryId", c.countryId());
        meta.put("eventCategoryId", c.eventCategoryId());
        meta.put("commissionRateBps", c.commissionRateBps());
        meta.put("fixedFeeMinor", c.fixedFeeMinor());
        meta.put("currencyCode", currency);
        meta.put("feeModel", c.feeModel());
        meta.put("organiserSplitBps", c.organiserSplitBps());
        meta.put("minPayoutAmount", c.minPayoutAmount());
        meta.put("payoutDelayDays", c.payoutDelayDays());
        meta.put("replaced", replaced);
        audit(actor, "TICKET_FEE_RULE_PUBLISHED", id, meta);
        return view(id);
    }

    /**
     * Deactivates a rule without a replacement. Paid ticket sales in that scope then fall back to
     * the next broader rule, or are refused when none is left.
     */
    @Transactional
    public FeeRuleView deactivate(UUID actor, UUID id) {
        access.requirePlatformAdmin(actor);
        int changed = jdbc.update("UPDATE ticket_fee_configurations SET is_active=false, updated_at=now()"
                + " WHERE id=? AND is_active", id);
        FeeRuleView view = view(id);
        if (changed == 1) {
            audit(actor, "TICKET_FEE_RULE_DEACTIVATED", id, Map.of());
        }
        return view;
    }

    private String validate(FeeRuleCommand c) {
        String currency = c.currencyCode() == null ? "" : c.currencyCode().trim().toUpperCase();
        if (!currency.matches("[A-Z]{3}")) {
            throw bad("TICKET_FEE_CURRENCY_INVALID");
        }
        if (c.commissionRateBps() < 0 || c.commissionRateBps() > 5000) {
            throw bad("TICKET_FEE_COMMISSION_INVALID");
        }
        if (c.fixedFeeMinor() < 0) {
            throw bad("TICKET_FEE_FIXED_FEE_INVALID");
        }
        if (c.feeModel() == null || !FEE_MODELS.contains(c.feeModel())) {
            throw bad("TICKET_FEE_MODEL_INVALID");
        }
        boolean split = "SPLIT".equals(c.feeModel());
        if (split != (c.organiserSplitBps() != null)
                || (split && (c.organiserSplitBps() < 0 || c.organiserSplitBps() > 10000))) {
            throw bad("TICKET_FEE_SPLIT_INVALID");
        }
        if (c.minPayoutAmount() != null && c.minPayoutAmount().signum() < 0) {
            throw bad("TICKET_FEE_MIN_PAYOUT_INVALID");
        }
        if (c.payoutDelayDays() < 0 || c.payoutDelayDays() > 90) {
            throw bad("TICKET_FEE_PAYOUT_DELAY_INVALID");
        }
        if (c.countryId() != null && !exists("SELECT 1 FROM countries WHERE id=?", c.countryId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "COUNTRY_NOT_FOUND");
        }
        if (c.eventCategoryId() != null) {
            List<UUID> categoryCountry = jdbc.query("SELECT country_id FROM event_categories WHERE id=?",
                    (rs, n) -> rs.getObject(1, UUID.class), c.eventCategoryId());
            if (categoryCountry.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "EVENT_CATEGORY_NOT_FOUND");
            }
            // A country's own category cannot carry a rule for another country (it would never match).
            UUID owner = categoryCountry.get(0);
            if (owner != null && !owner.equals(c.countryId())) {
                throw bad("TICKET_FEE_CATEGORY_COUNTRY_MISMATCH");
            }
        }
        return currency;
    }

    private boolean exists(String sql, Object arg) {
        return !jdbc.queryForList(sql, Integer.class, arg).isEmpty();
    }

    private FeeRuleView view(UUID id) {
        List<FeeRuleView> rows = jdbc.query("SELECT " + COLUMNS + FROM + " WHERE f.id=?",
                TicketFeeAdminService::map, id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "TICKET_FEE_RULE_NOT_FOUND");
        }
        return rows.get(0);
    }

    private void audit(UUID actor, String action, UUID targetId, Map<String, Object> metadata) {
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,metadata)"
                + " VALUES(?,'ADMIN',?,'TICKET_FEE_CONFIGURATION',?,?::jsonb)", actor, action, targetId,
                json.writeValueAsString(metadata));
    }

    private static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }

    private static FeeRuleView map(ResultSet rs, int n) throws SQLException {
        int split = rs.getInt("organiser_split_bps");
        Integer splitBps = rs.wasNull() ? null : split;
        String iso2 = rs.getString("iso2");
        return new FeeRuleView(rs.getObject("id", UUID.class), rs.getObject("country_id", UUID.class),
                iso2 == null ? null : iso2.trim(), rs.getObject("event_category_id", UUID.class),
                rs.getString("category_key"), rs.getInt("commission_rate_bps"),
                rs.getLong("fixed_fee_minor"), rs.getString("currency_code").trim(),
                rs.getString("fee_model"), splitBps, rs.getBigDecimal("min_payout_amount"),
                rs.getInt("payout_delay_days"), rs.getBoolean("is_active"),
                rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant());
    }
}
