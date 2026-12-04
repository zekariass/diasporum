package com.diasporum.backend.platform;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import com.diasporum.backend.platform.internal.infrastructure.config.DevShortcutGuard;

class DevShortcutGuardTest {

    @Test
    void productionLikeEnvironmentWithoutShortcutsStarts() {
        MockEnvironment env = new MockEnvironment()
                .withProperty("diasporum.mail.provider", "smtp")
                .withProperty("diasporum.auth.jwt.allow-ephemeral-keys", "false")
                .withProperty("diasporum.ads.funding-mode", "MANUAL");
        env.setDefaultProfiles("default");

        assertThatCode(() -> new DevShortcutGuard(env).afterPropertiesSet()).doesNotThrowAnyException();
    }

    @Test
    void anyShortcutOutsideLocalProfileFailsStartup() {
        MockEnvironment env = new MockEnvironment()
                .withProperty("diasporum.ads.funding-mode", "auto_fund")
                .withProperty("diasporum.shop.moderation-mode", "AUTO_APPROVE")
                .withProperty("diasporum.auth.jwt.allow-ephemeral-keys", "true");
        env.setActiveProfiles("prod");

        assertThatThrownBy(() -> new DevShortcutGuard(env).afterPropertiesSet())
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("diasporum.ads.funding-mode=auto_fund")
                .hasMessageContaining("diasporum.shop.moderation-mode=AUTO_APPROVE")
                .hasMessageContaining("diasporum.auth.jwt.allow-ephemeral-keys=true");
    }

    @Test
    void localProfileMayUseShortcuts() {
        MockEnvironment env = new MockEnvironment()
                .withProperty("diasporum.ads.funding-mode", "AUTO_FUND")
                .withProperty("diasporum.mail.provider", "local");
        env.setActiveProfiles("local");

        assertThatCode(() -> new DevShortcutGuard(env).afterPropertiesSet()).doesNotThrowAnyException();
    }

    @Test
    void unsetDefaultProfileIsNotTreatedAsLocal() {
        MockEnvironment env = new MockEnvironment()
                .withProperty("diasporum.mail.provider", "local");

        assertThatThrownBy(() -> new DevShortcutGuard(env).afterPropertiesSet())
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("diasporum.mail.provider=local");
    }
}
