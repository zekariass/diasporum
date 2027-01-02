package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.BillingPurchasesApi;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import com.diasporum.backend.billing.internal.domain.BillingModels.CountryBillingSettings;
import com.diasporum.backend.billing.internal.domain.BillingModels.ProviderCapability;
import com.diasporum.backend.billing.internal.domain.CheckoutRoute;
import com.diasporum.backend.billing.internal.infrastructure.integration.PaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.integration.PaymentProvider.PaymentInitiation;
import com.diasporum.backend.billing.internal.infrastructure.integration.PaymentProviderRegistry;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository.PurposeOrder;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.CountryBillingRepository;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/**
 * One-time purchases on the subscription checkout rails (V106). The country, provider
 * capability and adapter resolution are the same as {@link BillingCheckoutService}: the
 * billing country is the profile's current country (never client-chosen), a provider is
 * offered only when its country capability is enabled, supports one-time payments in the
 * currency, its registry row is active and operational and its adapter is configured.
 * Which of them an app sees follows {@link CheckoutRoute}. The app store sells products rather
 * than amounts, in its own currency, so country currencies do not apply to it.
 *
 * <p>Settlement is not here: the existing confirmation paths settle the payment and
 * {@link BillingOrderFulfilment} publishes the paid event.
 */
@Service
public class BillingOneTimePurchaseService implements BillingPurchasesApi {

    static final Set<String> PURPOSES = Set.of(PURPOSE_AD_DEPOSIT);
    private static final BigDecimal MAX_AMOUNT = new BigDecimal("9999999999.99");

    private final BillingOneTimeOrderRepository orders;
    private final BillingPurchaseRepository purchases;
    private final CountryBillingRepository config;
    private final PaymentProviderRegistry registry;
    private final IdentityApi identity;
    private final TaxonomyApi taxonomy;
    private final PaymentsApi payments;
    private final ObjectMapper mapper;
    private final String webReturnUrl;

    public BillingOneTimePurchaseService(BillingOneTimeOrderRepository orders,
            BillingPurchaseRepository purchases, CountryBillingRepository config,
            PaymentProviderRegistry registry, IdentityApi identity, TaxonomyApi taxonomy,
            PaymentsApi payments, ObjectMapper mapper,
            @Value("${diasporum.billing.web-return-url:}") String webReturnUrl) {
        this.orders = orders;
        this.purchases = purchases;
        this.config = config;
        this.registry = registry;
        this.identity = identity;
        this.taxonomy = taxonomy;
        this.payments = payments;
        this.mapper = mapper;
        String page = webReturnUrl == null ? "" : webReturnUrl.trim();
        // http only on the developer's own machine.
        this.webReturnUrl = page.startsWith("https://") || page.startsWith("http://localhost") ? page : null;
    }

    @Override
    @Transactional(readOnly = true)
    public List<PaymentOption> oneTimePaymentOptions(UUID userId, String currencyCode, String platform) {
        String currency = normalized(currencyCode);
        UUID countryId = identity.profileSummary(userId).map(ProfileSummary::currentCountryId)
                .orElse(null);
        if (currency == null || countryId == null || !taxonomy.isCountryActive(countryId)) {
            return List.of();
        }
        Optional<CountryBillingSettings> settings = config.settings(countryId);
        CheckoutRoute route = CheckoutRoute.of(platform, settings.orElse(null));
        boolean store = route == CheckoutRoute.STORE;
        if (!settings.map(s -> s.active() && s.billingEnabled()
                && (store || s.supportsCurrency(currency))).orElse(store)) {
            return List.of();
        }
        String iso2 = countryIso2(countryId);
        return config.offeredCapabilities(countryId).stream()
                .filter(c -> c.store() == store && comesBack(platform, c) && usable(c, currency, iso2))
                .map(c -> new PaymentOption(c.providerKey(), c.displayName(), c.supportedMethods(),
                        c.manual(), c.store()))
                .toList();
    }

    @Override
    @Transactional
    public Checkout startOneTimePurchase(PurchaseCommand command) {
        if (command == null || command.userId() == null) {
            throw error(HttpStatus.BAD_REQUEST, "BILLING_PURCHASE_INVALID");
        }
        String purpose = normalized(command.purpose());
        if (purpose == null || !PURPOSES.contains(purpose) || command.referenceId() == null) {
            throw error(HttpStatus.BAD_REQUEST, "BILLING_PURCHASE_INVALID");
        }
        BigDecimal amount = command.amount();
        if (amount == null || amount.signum() <= 0 || amount.scale() > 2
                || amount.compareTo(MAX_AMOUNT) > 0) {
            throw error(HttpStatus.BAD_REQUEST, "BILLING_AMOUNT_INVALID");
        }
        String currency = normalized(command.currencyCode());
        if (currency == null || !currency.matches("[A-Z]{3}")) {
            throw error(HttpStatus.BAD_REQUEST, "BILLING_CURRENCY_INVALID");
        }
        String key = command.idempotencyKey() == null ? null : command.idempotencyKey().trim();
        if (key == null || key.isEmpty() || key.length() > 200) {
            throw error(HttpStatus.BAD_REQUEST, "IDEMPOTENCY_KEY_REQUIRED");
        }
        UUID userId = command.userId();
        requireActiveProfile(userId);
        UUID countryId = billingCountry(userId);
        boolean store = command.storeProductId() != null;
        CountryBillingSettings settings = config.settings(countryId)
                .or(() -> store ? Optional.of(CountryBillingSettings.storeOnly(countryId)) : Optional.empty())
                .orElseThrow(() -> error(HttpStatus.CONFLICT, "BILLING_COUNTRY_NOT_CONFIGURED"));
        if (!settings.active() || !settings.billingEnabled()) {
            throw error(HttpStatus.CONFLICT, "BILLING_NOT_ENABLED_IN_COUNTRY");
        }
        if (!store && !settings.supportsCurrency(currency)) {
            throw error(HttpStatus.CONFLICT, "BILLING_CURRENCY_NOT_SUPPORTED");
        }
        ProviderCapability capability = requireCapability(command.providerKey(), countryId,
                currency, command.method(), store,
                CheckoutRoute.of(command.platform(), config.settings(countryId).orElse(null)));
        if (!comesBack(command.platform(), capability)) {
            throw error(HttpStatus.CONFLICT, "PAYMENT_PROVIDER_NOT_AVAILABLE");
        }
        BigDecimal due = amount.setScale(2);
        String description = command.description() == null || command.description().isBlank()
                ? null : truncate(command.description().trim(), 200);

        if (store) {
            Optional<UUID> open = orders.openStoreOrder(userId, purpose, command.referenceId(),
                    command.storeProductId(), due, currency);
            if (open.isPresent()) {
                return reinitiate(orders.order(open.get()).orElseThrow(), countryId, capability,
                        command, description);
            }
        }
        Optional<UUID> replayed = purchases.orderByIdempotencyKey(userId, key);
        if (replayed.isPresent()) {
            PurposeOrder existing = orders.order(replayed.get()).orElseThrow();
            if (!purpose.equals(existing.purpose())
                    || !command.referenceId().equals(existing.referenceId())
                    || existing.totalAmount().compareTo(due) != 0
                    || !currency.equals(existing.currencyCode())
                    || !capability.providerKey().equals(existing.providerKey())
                    || !java.util.Objects.equals(command.storeProductId(), existing.storeProductId())) {
                throw error(HttpStatus.CONFLICT, "IDEMPOTENCY_KEY_REUSED");
            }
            return reinitiate(existing, countryId, capability, command, description);
        }

        UUID orderId = orders.insertOrder(userId, countryId, currency, due,
                capability.providerKey(), purpose, command.referenceId(), description, key,
                command.storeProductId());
        UUID paymentId = purchases.insertPayment(orderId, null, capability.providerKey(), due,
                currency);
        purchases.audit(userId, "BILLING_ONE_TIME_CHECKOUT_STARTED", "BILLING_ORDER", orderId,
                BillingSubscriptionService.json("purpose", purpose,
                        "referenceId", command.referenceId().toString(),
                        "providerKey", capability.providerKey()));
        PaymentInitiation initiation = initiate(userId, countryId, capability, orderId, paymentId,
                due, currency, command, description);
        return new Checkout(orderId, paymentId, capability.providerKey(), initiation.status(),
                initiation.instructions(), details(initiation, command.storeProductId()));
    }

    @Override
    @Transactional(readOnly = true)
    public List<PurchaseView> oneTimePurchases(UUID userId, String purpose, int limit) {
        String p = normalized(purpose);
        if (userId == null || p == null || !PURPOSES.contains(p)) {
            return List.of();
        }
        return orders.purchases(userId, p, Math.min(Math.max(limit, 1), 100));
    }

    // ---- helpers ----

    /** Re-hands an unpaid order to its provider; a still-valid hosted page is returned as is. */
    private Checkout reinitiate(PurposeOrder order, UUID countryId, ProviderCapability capability,
            PurchaseCommand command, String description) {
        UUID paymentId = purchases.paymentOfOrder(order.id()).orElseThrow(
                () -> error(HttpStatus.CONFLICT, "BILLING_PAYMENT_NOT_FOUND"));
        if ("PAID".equals(order.status())) {
            return new Checkout(order.id(), paymentId, order.providerKey(), "SUCCEEDED", null,
                    Map.of());
        }
        var payment = purchases.payment(paymentId).orElseThrow();
        if (!"PENDING".equals(payment.status())) {
            // A failed or cancelled attempt: the client must start over with a new key.
            return new Checkout(order.id(), paymentId, order.providerKey(), payment.status(), null,
                    Map.of());
        }
        var hosted = purchases.liveHostedCheckout(paymentId);
        if (hosted.isPresent()) {
            return new Checkout(order.id(), paymentId, order.providerKey(), "REQUIRES_ACTION", null,
                    hosted.get());
        }
        PaymentInitiation initiation = initiate(order.userId(), countryId, capability, order.id(),
                paymentId, order.totalAmount(), order.currencyCode(), command, description);
        return new Checkout(order.id(), paymentId, order.providerKey(), initiation.status(),
                initiation.instructions(), details(initiation, order.storeProductId()));
    }

    private static Map<String, Object> details(PaymentInitiation initiation, String storeProductId) {
        var details = new java.util.LinkedHashMap<String, Object>(
                initiation.details() == null ? Map.of() : initiation.details());
        if (storeProductId != null) {
            details.put("storeProductId", storeProductId);
        }
        return details;
    }

    private PaymentInitiation initiate(UUID userId, UUID countryId, ProviderCapability capability,
            UUID orderId, UUID paymentId, BigDecimal amount, String currency,
            PurchaseCommand command, String description) {
        Map<String, Object> providerConfig = providerConfig(capability.providerKey());
        PaymentProvider provider = registry.require(capability.providerKey(), providerConfig);
        PaymentInitiation initiation = provider.initiate(new CheckoutCommand(userId, countryId,
                countryIso2(countryId), null, capability.providerKey(), command.method(), orderId,
                paymentId, amount, currency, providerConfig,
                identity.verifiedEmail(userId).orElse(null), command.payerPhone(), description,
                CheckoutRoute.isWeb(command.platform()) ? webReturnUrl : null));
        Map<String, Object> details = initiation.details() == null ? Map.of() : initiation.details();
        if (details.get(PaymentProvider.HOSTED_CHECKOUT_URL) instanceof String url) {
            purchases.recordHostedCheckout(paymentId,
                    (String) details.get(PaymentProvider.PROVIDER_PAYMENT_ID), url,
                    details.get(PaymentProvider.HOSTED_CHECKOUT_EXPIRES_AT) instanceof String at
                            ? Instant.parse(at) : null);
        } else if (details.get(PaymentProvider.PROVIDER_PAYMENT_ID) instanceof String ppid) {
            purchases.setProviderPaymentId(paymentId, ppid);
        }
        return initiation;
    }

    /**
     * Whether the customer finds the way back. The providers' own return page leads to the app, so
     * without a page on the website a hosted checkout is not offered there.
     */
    private boolean comesBack(String platform, ProviderCapability c) {
        return !CheckoutRoute.isWeb(platform) || c.manual() || webReturnUrl != null;
    }

    /**
     * {@code supportsOneTime} on a store row means prepaid Premium terms, which stores do not
     * sell; its one-time products are always allowed.
     */
    private boolean usable(ProviderCapability c, String currency, String iso2) {
        return c.enabled() && c.providerActive()
                && (c.store() || c.supportsOneTime() && c.supportedCurrencies().contains(currency))
                && payments.providerOperational(c.providerKey())
                && registry.find(c.providerKey())
                        .map(p -> p.available(providerConfig(c.providerKey()), iso2)).orElse(false);
    }

    private ProviderCapability requireCapability(String providerKey, UUID countryId,
            String currency, String method, boolean store, CheckoutRoute route) {
        String key = normalized(providerKey);
        if (key == null) {
            throw error(HttpStatus.BAD_REQUEST, "PAYMENT_PROVIDER_REQUIRED");
        }
        ProviderCapability capability = config.offeredCapability(key, countryId).orElseThrow(
                () -> error(HttpStatus.CONFLICT, "PAYMENT_PROVIDER_NOT_AVAILABLE"));
        if (!capability.enabled() || !capability.providerActive() || !route.offers(capability)
                || !payments.providerOperational(capability.providerKey())) {
            throw error(HttpStatus.CONFLICT, "PAYMENT_PROVIDER_NOT_AVAILABLE");
        }
        if (capability.store() != store || !store && !capability.supportsOneTime()) {
            throw error(HttpStatus.CONFLICT, "PAYMENT_PROVIDER_ONE_TIME_UNSUPPORTED");
        }
        if (store) {
            return capability;
        }
        if (!capability.supportedCurrencies().contains(currency)) {
            throw error(HttpStatus.CONFLICT, "BILLING_CURRENCY_NOT_SUPPORTED");
        }
        if (method != null && !method.isBlank()
                && !capability.supportedMethods().contains(normalized(method))) {
            throw error(HttpStatus.CONFLICT, "PAYMENT_METHOD_NOT_SUPPORTED");
        }
        return capability;
    }

    /** The profile's current country, as for subscriptions (never IP, never client-chosen). */
    private UUID billingCountry(UUID userId) {
        UUID countryId = identity.profileSummary(userId).map(ProfileSummary::currentCountryId)
                .orElse(null);
        if (countryId == null) {
            throw error(HttpStatus.UNPROCESSABLE_ENTITY, "BILLING_COUNTRY_REQUIRED");
        }
        if (!taxonomy.isCountryActive(countryId)) {
            throw error(HttpStatus.UNPROCESSABLE_ENTITY, "BILLING_COUNTRY_INACTIVE");
        }
        return countryId;
    }

    private void requireActiveProfile(UUID userId) {
        ProfileSummary profile = identity.profileSummary(userId).orElseThrow(
                () -> error(HttpStatus.FORBIDDEN, "ACTIVE_PROFILE_REQUIRED"));
        if (!"ACTIVE".equals(profile.accountStatus())) {
            throw error(HttpStatus.FORBIDDEN, "ACTIVE_PROFILE_REQUIRED");
        }
    }

    private Map<String, Object> providerConfig(String providerKey) {
        String json = payments.providerConfig(providerKey).orElse(null);
        if (json == null || json.isBlank()) {
            return Map.of();
        }
        try {
            return mapper.readValue(json, new TypeReference<Map<String, Object>>() { });
        } catch (JacksonException e) {
            throw error(HttpStatus.CONFLICT, "PAYMENT_PROVIDER_NOT_CONFIGURED");
        }
    }

    private String countryIso2(UUID countryId) {
        return taxonomy.findCountryById(countryId).map(TaxonomyApi.CountryView::iso2)
                .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "COUNTRY_NOT_FOUND"));
    }

    private static String truncate(String value, int max) {
        return value.length() <= max ? value : value.substring(0, max);
    }

    private static String normalized(String value) {
        return value == null || value.isBlank() ? null : value.trim().toUpperCase(Locale.ROOT);
    }

    private static ResponseStatusException error(HttpStatus status, String reason) {
        return new ResponseStatusException(status, reason);
    }
}
