package com.diasporum.backend.identity.internal.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.crypto.password.PasswordEncoder;

/** The local-only switch that lets test users register without the email link. */
class AuthServiceVerificationSwitchTest {

    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final EmailService email = mock(EmailService.class);

    private AuthService service(boolean required, String profile) {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles(profile);
        return new AuthService(db, encoder, mock(SessionService.class), mock(TokenService.class), email,
                mock(AccountDeletionService.class),
                mock(com.diasporum.backend.notifications.NotificationsApi.class), Duration.ofDays(30), Duration.ofDays(90),
                required, environment);
    }

    @Test
    void switchedOffRegistersAnActiveAccountWithoutSendingMail() {
        when(db.queryForObject(anyString(), eq(Integer.class), any(Object.class))).thenReturn(0);

        UUID userId = service(false, "local").register(
                "Tester@Example.com", "password123", "MOBILE", null, null, null, null);

        assertThat(userId).isNotNull();
        verify(db).update(startsWith("INSERT INTO users("), eq(userId), eq("tester@example.com"), eq("ACTIVE"));
        verify(email, never()).sendVerification(anyString(), anyString());
    }

    @Test
    void cannotBeSwitchedOffOutsideLocalProfiles() {
        assertThatThrownBy(() -> service(false, "prod"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("require-email-verification");
    }
}
