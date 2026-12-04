package com.diasporum.backend.platform.internal.infrastructure.config;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.springframework.beans.factory.InitializingBean;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

/**
 * Refuses to start the application when a development shortcut is enabled
 * outside the {@code local} profile.
 *
 * <p>These switches exist so local development works without an admin console,
 * a mail server or signing keys. Enabled anywhere else they create fake ad
 * deposits in the immutable budget ledger, skip moderation, seed demo data,
 * write password-reset links to the log or sign tokens with keys that vanish on
 * restart. Failing at startup is the only safe response.
 */
@Component
public class DevShortcutGuard implements InitializingBean {

    static final String LOCAL_PROFILE = "local";

    private final Environment env;

    public DevShortcutGuard(Environment env) {
        this.env = env;
    }

    @Override
    public void afterPropertiesSet() {
        if (env.acceptsProfiles(Profiles.of(LOCAL_PROFILE))) {
            return;
        }
        List<String> violations = violations(env);
        if (!violations.isEmpty()) {
            throw new IllegalStateException("Development shortcuts are enabled outside the '"
                    + LOCAL_PROFILE + "' profile: " + String.join(", ", violations)
                    + ". Set the production values or activate the local profile explicitly.");
        }
    }

    static List<String> violations(Environment env) {
        List<String> out = new ArrayList<>();
        flagIfTrue(env, out, "diasporum.auth.jwt.allow-ephemeral-keys");
        flagIfTrue(env, out, "diasporum.shop.demo-seed-enabled");
        flagIfEquals(env, out, "diasporum.mail.provider", "local");
        flagIfEquals(env, out, "diasporum.ads.moderation-mode", "AUTO_APPROVE");
        flagIfEquals(env, out, "diasporum.ads.funding-mode", "AUTO_FUND");
        flagIfEquals(env, out, "diasporum.shop.moderation-mode", "AUTO_APPROVE");
        flagIfEquals(env, out, "diasporum.spare-bag.v2.moderation-mode", "AUTO_APPROVE");
        // Same literal as CandidateHandles.LOCAL_DEV_SECRET (no cross-module import).
        flagIfEquals(env, out, "diasporum.matchmaking.handle-secret",
                "local-dev-matchmaking-handle-secret");
        return out;
    }

    private static void flagIfTrue(Environment env, List<String> out, String key) {
        if ("true".equalsIgnoreCase(trimmed(env.getProperty(key)))) {
            out.add(key + "=true");
        }
    }

    private static void flagIfEquals(Environment env, List<String> out, String key, String devValue) {
        String value = trimmed(env.getProperty(key));
        if (value != null && value.toUpperCase(Locale.ROOT).equals(devValue.toUpperCase(Locale.ROOT))) {
            out.add(key + "=" + value);
        }
    }

    private static String trimmed(String value) {
        return value == null ? null : value.trim();
    }
}
