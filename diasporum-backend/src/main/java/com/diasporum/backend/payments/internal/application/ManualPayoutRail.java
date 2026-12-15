package com.diasporum.backend.payments.internal.application;

import static com.diasporum.backend.payments.internal.application.PaymentsService.error;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.ManualPayoutDetails;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.platform.crypto.FieldCipher;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * The manual payout rail ({@code MANUAL_PAYOUT}): sellers register bank / mobile-money details,
 * finance staff pay each payout outside Diasporum and mark it paid or failed.
 *
 * <p>"Verified" for a manual account means a platform admin checked the details out of band (for
 * example a bank letter or a small test deposit acknowledged by the seller) and set the account
 * VERIFIED in the payments console ({@code POST /api/v1/admin/payments/payee-accounts/{id}/status},
 * reason required, audited, history written by trigger). Until then it is never used for a payout.
 *
 * <p>Account and mobile-money numbers are encrypted with {@link FieldCipher} under
 * {@code PAYOUT_DATA_ENCRYPTION_KEY} (the key organiser payout details already use). Without a key,
 * registration fails closed. Only masked values ("****1234") leave this class, except through
 * {@link #clearDetails}, which only the audited admin endpoint calls. Numbers are never logged.
 */
@Component
public class ManualPayoutRail implements PayoutRailAdapter {
    private static final int MAX_OPEN_ACCOUNTS = 5;

    private final JdbcTemplate jdbc;
    private final FieldCipher cipher;

    public ManualPayoutRail(JdbcTemplate jdbc,
            @Value("${diasporum.payments.payout-data-key:${PAYOUT_DATA_ENCRYPTION_KEY:}}") String key) {
        this.jdbc = jdbc;
        this.cipher = FieldCipher.forKey(key);
    }

    @Override
    public String providerKey() {
        return PaymentsApi.MANUAL_PAYOUT_PROVIDER;
    }

    @Override
    public ResponseStatusException beneficiaryRegistrationUnavailable() {
        return error(HttpStatus.BAD_REQUEST, "MANUAL_PAYOUT_DETAILS_REQUIRED");
    }

    private static String trimmed(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /** Registers the details as a new PENDING_VERIFICATION payout account; see {@link PaymentsApi}. */
    UUID register(PayeeRef payee, ManualPayoutDetails in, UUID actorUserId, String routeLiveSql) {
        if (payee.payoutCountryId() == null) {
            throw error(HttpStatus.CONFLICT, "PAYEE_PAYOUT_COUNTRY_UNKNOWN");
        }
        String type = in == null || in.destinationType() == null ? null : in.destinationType().trim().toUpperCase();
        if (!"BANK_ACCOUNT".equals(type) && !"MOBILE_MONEY".equals(type)) {
            throw error(HttpStatus.BAD_REQUEST, "PAYOUT_DESTINATION_TYPE_INVALID");
        }
        String currency = in.currencyCode() == null ? null : in.currencyCode().trim().toUpperCase();
        if (currency == null || !currency.matches("^[A-Z]{3}$")) {
            throw error(HttpStatus.BAD_REQUEST, "CURRENCY_NOT_SUPPORTED");
        }
        String holder = trimmed(in.accountHolderName());
        if (holder == null || holder.length() < 2 || holder.length() > 140) {
            throw error(HttpStatus.BAD_REQUEST, "ACCOUNT_HOLDER_NAME_REQUIRED");
        }
        String bank = trimmed(in.bankName());
        if (bank != null && (bank.length() < 2 || bank.length() > 120)) {
            throw error(HttpStatus.BAD_REQUEST, "BANK_NAME_REQUIRED");
        }
        String account = trimmed(in.accountNumber()) == null ? null
                : in.accountNumber().replaceAll("[\\s-]", "").toUpperCase();
        String mobile = trimmed(in.mobileMoneyNumber()) == null ? null
                : in.mobileMoneyNumber().replaceAll("[\\s()-]", "");
        if ("BANK_ACCOUNT".equals(type)) {
            if (bank == null) {
                throw error(HttpStatus.BAD_REQUEST, "BANK_NAME_REQUIRED");
            }
            if (account == null) {
                throw error(HttpStatus.BAD_REQUEST, "ACCOUNT_NUMBER_INVALID");
            }
        } else if (mobile == null) {
            throw error(HttpStatus.BAD_REQUEST, "MOBILE_MONEY_NUMBER_INVALID");
        }
        // Account number or IBAN (at most 34 characters); E.164-style mobile number.
        if (account != null && !account.matches("^[A-Z0-9]{4,34}$")) {
            throw error(HttpStatus.BAD_REQUEST, "ACCOUNT_NUMBER_INVALID");
        }
        if (mobile != null && !mobile.matches("^\\+?[0-9]{7,15}$")) {
            throw error(HttpStatus.BAD_REQUEST, "MOBILE_MONEY_NUMBER_INVALID");
        }
        boolean routed = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_payout_routes r "
                + "JOIN payment_provider_accounts a ON a.id=r.provider_account_id JOIN payment_providers p "
                + "ON p.provider_key=a.provider_key WHERE r.payee_country_id=? AND r.destination_type=? "
                + "AND a.provider_key=? AND r.currency_code=? AND " + routeLiveSql + " AND a.status='ACTIVE' "
                + "AND p.is_active AND p.operational_status<>'SUSPENDED')", Boolean.class, payee.payoutCountryId(), type,
                providerKey(), currency));
        if (!routed) {
            throw error(HttpStatus.CONFLICT, "PAYOUT_METHOD_NOT_AVAILABLE");
        }
        Integer open = jdbc.queryForObject("SELECT count(*) FROM payee_payout_accounts WHERE payee_type=? "
                + "AND marketplace_seller_id=? AND provider_key=? AND revoked_at IS NULL "
                + "AND verification_status NOT IN ('REJECTED','REVOKED','EXPIRED')", Integer.class, payee.payeeType(),
                payee.payeeId(), providerKey());
        if (open != null && open >= MAX_OPEN_ACCOUNTS) {
            throw error(HttpStatus.CONFLICT, "PAYOUT_ACCOUNT_LIMIT_REACHED");
        }
        // Encrypt first: without a key nothing is written (503 PAYOUT_ENCRYPTION_UNAVAILABLE).
        String accountCipher = cipher.encrypt(account);
        String mobileCipher = cipher.encrypt(mobile);
        if (!cipher.available()) {
            throw error(HttpStatus.SERVICE_UNAVAILABLE, "PAYOUT_ENCRYPTION_UNAVAILABLE");
        }
        String label = "BANK_ACCOUNT".equals(type) ? bank + " " + FieldCipher.mask(account)
                : "Mobile money " + FieldCipher.mask(mobile);
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO payee_payout_accounts(id,payee_type,marketplace_seller_id,provider_key,destination_type,"
                + "destination_country_id,currency_code,display_label,verification_status,onboarding_status,"
                + "created_by_user_id) VALUES(?,?,?,?,?,?,?,?,'PENDING_VERIFICATION','COMPLETE',?)", id,
                payee.payeeType(), payee.payeeId(), providerKey(), type, payee.payoutCountryId(), currency,
                label.length() > 120 ? label.substring(0, 120) : label, actorUserId);
        jdbc.update("INSERT INTO payee_manual_payout_details(payout_account_id,bank_name,account_holder_name,"
                + "account_number_encrypted,account_number_last4,mobile_money_number_encrypted,mobile_money_last4) "
                + "VALUES(?,?,?,?,?,?,?)", id, bank, holder, accountCipher, last4(account), mobileCipher, last4(mobile));
        return id;
    }

    private static String last4(String value) {
        if (value == null) {
            return null;
        }
        String digits = value.startsWith("+") ? value.substring(1) : value;
        return digits.substring(Math.max(0, digits.length() - 4));
    }

    /**
     * The registered details in clear, for the finance staff who pay the payout. Only the audited
     * admin endpoint calls this. Empty when the account is not on the manual rail.
     */
    Map<String, Object> clearDetails(UUID payoutAccountId) {
        return jdbc.query("SELECT ppa.id,ppa.destination_type,c.iso2,ppa.currency_code::text,ppa.verification_status,"
                + "d.bank_name,d.account_holder_name,d.account_number_encrypted,d.mobile_money_number_encrypted "
                + "FROM payee_payout_accounts ppa JOIN payee_manual_payout_details d ON d.payout_account_id=ppa.id "
                + "JOIN countries c ON c.id=ppa.destination_country_id WHERE ppa.id=?", rs -> {
                    if (!rs.next()) {
                        return Map.<String, Object>of();
                    }
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("payoutAccountId", rs.getObject(1, UUID.class));
                    out.put("destinationType", rs.getString(2));
                    out.put("destinationCountry", rs.getString(3).trim());
                    out.put("currencyCode", rs.getString(4).trim());
                    out.put("verificationStatus", rs.getString(5));
                    out.put("bankName", rs.getString(6));
                    out.put("accountHolderName", rs.getString(7));
                    out.put("accountNumber", cipher.decrypt(rs.getString(8)));
                    out.put("mobileMoneyNumber", cipher.decrypt(rs.getString(9)));
                    return out;
                }, payoutAccountId);
    }
}
