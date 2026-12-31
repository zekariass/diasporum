package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.internal.domain.BillingModels.ProviderCapability;
import com.diasporum.backend.billing.internal.domain.CheckoutRoute;
import com.diasporum.backend.billing.internal.domain.TransferBank;
import com.diasporum.backend.billing.internal.infrastructure.integration.ManualPaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.integration.ManualPaymentProvider.TransferAccount;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatPaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.integration.VeritasClient;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.CountryBillingRepository;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * Where a country's own payment methods replace the app store, and the accounts members make
 * manual transfers into.
 */
@Service
public class PaymentMethodsAdminService {

    private static final int MAX_ACCOUNTS = 10;

    private final BillingAdminService admin;
    private final CountryBillingRepository config;
    private final BillingPurchaseRepository purchases;
    private final BillingCheckoutService checkout;
    private final ManualTransferService transfers;
    private final VeritasClient veritas;
    private final PaymentsApi payments;
    private final TaxonomyApi taxonomy;
    private final ObjectMapper mapper;

    public PaymentMethodsAdminService(BillingAdminService admin, CountryBillingRepository config,
            BillingPurchaseRepository purchases, BillingCheckoutService checkout,
            ManualTransferService transfers, VeritasClient veritas, PaymentsApi payments,
            TaxonomyApi taxonomy, ObjectMapper mapper) {
        this.admin = admin;
        this.config = config;
        this.purchases = purchases;
        this.checkout = checkout;
        this.transfers = transfers;
        this.veritas = veritas;
        this.payments = payments;
        this.taxonomy = taxonomy;
        this.mapper = mapper;
    }

    public record BankView(String key, String name) {
    }

    /** {@code active}: switched on; {@code ready}: also set up, so members are offered it. */
    public record MethodView(String providerKey, String displayName, boolean active, boolean ready) {
    }

    public record AccountView(String bank, String bankName, String accountName, String accountNumber) {
    }

    public record CountryView(UUID countryId, String iso2, String name, List<String> localPaymentPlatforms,
            List<MethodView> methods, List<AccountView> accounts) {
    }

    public record View(boolean storeReady, boolean transferCheckReady, List<BankView> checkedBanks,
            List<CountryView> countries) {
    }

    @Transactional(readOnly = true)
    public View view(UUID actor) {
        admin.requireGlobalAdmin(actor);
        return new View(checkout.usable(RevenueCatPaymentProvider.PROVIDER_KEY, null), veritas.configured(),
                Arrays.stream(TransferBank.values()).map(b -> new BankView(b.name(), b.displayName())).toList(),
                config.countriesWithLocalMethods().stream().map(this::country).toList());
    }

    @Transactional
    public CountryView setPlatforms(UUID actor, UUID countryId, List<String> platforms) {
        admin.requireGlobalAdmin(actor);
        requireLocalMethods(countryId);
        List<String> wanted = platforms == null ? List.of()
                : platforms.stream().map(p -> String.valueOf(p).trim().toUpperCase(Locale.ROOT)).distinct()
                        .sorted().toList();
        if (!CheckoutRoute.PLATFORMS.containsAll(wanted)) {
            throw bad("BILLING_PLATFORM_INVALID");
        }
        if (config.setLocalPaymentPlatforms(countryId, wanted) == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "BILLING_COUNTRY_NOT_CONFIGURED");
        }
        purchases.audit(actor, "BILLING_PAYMENT_PLATFORMS_UPDATED", "COUNTRY", countryId,
                BillingSubscriptionService.json("platforms", String.join(",", wanted)));
        return country(countryId);
    }

    @Transactional
    public CountryView setAccounts(UUID actor, UUID countryId, List<AccountView> accounts) {
        admin.requireGlobalAdmin(actor);
        requireLocalMethods(countryId);
        if (accounts == null || accounts.size() > MAX_ACCOUNTS) {
            throw bad("BILLING_ACCOUNTS_INVALID");
        }
        Set<TransferBank> seen = EnumSet.noneOf(TransferBank.class);
        var cleaned = new ArrayList<AccountView>();
        for (AccountView account : accounts) {
            Optional<TransferBank> bank = TransferBank.of(account.bank());
            // Members say which bank they paid, so one bank cannot have two accounts.
            if (bank.isPresent() && !seen.add(bank.get())) {
                throw bad("BILLING_ACCOUNT_BANK_REPEATED");
            }
            String name = bank.map(TransferBank::displayName).orElseGet(() -> text(account.bankName(), 60));
            String number = text(account.accountNumber(), 40);
            if (number.replaceAll("\\D", "").length() < 4) {
                throw bad("BILLING_ACCOUNTS_INVALID");
            }
            cleaned.add(new AccountView(bank.map(Enum::name).orElse(null), name,
                    text(account.accountName(), 120), number));
        }
        payments.setProviderAccounts(actor, ManualPaymentProvider.PROVIDER_KEY, iso2(countryId),
                mapper.writeValueAsString(cleaned));
        return country(countryId);
    }

    private CountryView country(UUID countryId) {
        var country = taxonomy.findCountryById(countryId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "COUNTRY_NOT_FOUND"));
        List<MethodView> methods = config.capabilities(countryId).stream()
                .filter(c -> c.enabled() && !c.store())
                .map(c -> new MethodView(c.providerKey(), c.displayName(), c.providerActive(), ready(c, country.iso2())))
                .toList();
        List<AccountView> accounts = transfers.accounts(countryId).stream().map(PaymentMethodsAdminService::account)
                .toList();
        return new CountryView(countryId, country.iso2(), country.name(),
                config.settings(countryId).map(s -> s.localPaymentPlatforms()).orElse(List.of()), methods, accounts);
    }

    private boolean ready(ProviderCapability capability, String iso2) {
        return checkout.usable(capability.providerKey(), iso2);
    }

    private static AccountView account(TransferAccount a) {
        return new AccountView(a.bank(), a.bankName(), a.accountName(), a.accountNumber());
    }

    private void requireLocalMethods(UUID countryId) {
        if (!config.countriesWithLocalMethods().contains(countryId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "BILLING_COUNTRY_HAS_NO_OWN_METHODS");
        }
    }

    private String iso2(UUID countryId) {
        return taxonomy.findCountryById(countryId).map(TaxonomyApi.CountryView::iso2).orElseThrow();
    }

    private static String text(String value, int max) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty() || text.length() > max) {
            throw bad("BILLING_ACCOUNTS_INVALID");
        }
        return text;
    }

    private static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }
}
