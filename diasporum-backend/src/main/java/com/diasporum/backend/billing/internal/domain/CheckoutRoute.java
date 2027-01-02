package com.diasporum.backend.billing.internal.domain;

import com.diasporum.backend.billing.internal.domain.BillingModels.CountryBillingSettings;
import com.diasporum.backend.billing.internal.domain.BillingModels.ProviderCapability;
import java.util.List;
import java.util.Locale;

/**
 * Which payment methods an app may offer: the app store ({@link #STORE}, through RevenueCat), or
 * the country's own methods ({@link #LOCAL}, e.g. ArifPay and manual transfer) on the platforms
 * the country has them switched on for. {@link #ANY} is a client that does not say what it is.
 */
public enum CheckoutRoute {
    STORE, LOCAL, ANY;

    public static final List<String> PLATFORMS = List.of("IOS", "ANDROID");

    public static boolean isWeb(String platform) {
        return platform != null && "WEB".equalsIgnoreCase(platform.trim());
    }

    public static CheckoutRoute of(String platform, CountryBillingSettings settings) {
        String key = platform == null ? "" : platform.trim().toUpperCase(Locale.ROOT);
        if (PLATFORMS.contains(key)) {
            return settings != null && settings.localPaymentPlatforms().contains(key) ? LOCAL : STORE;
        }
        return isWeb(platform) ? LOCAL : ANY;
    }

    public boolean offers(ProviderCapability capability) {
        return this == ANY || capability.store() == (this == STORE);
    }
}
