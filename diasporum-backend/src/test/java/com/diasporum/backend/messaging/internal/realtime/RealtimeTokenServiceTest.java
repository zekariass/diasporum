package com.diasporum.backend.messaging.internal.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.SignedJWT;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Centrifugo connection tokens: signature, claims, expiry and who may get one. */
class RealtimeTokenServiceTest {

    private static final String SECRET = "unit-test-hmac-secret-0123456789abcdef";
    private static final String CLIENT_URL = "wss://rt.test/connection/websocket";

    private final UUID user = UUID.randomUUID();
    private final IdentityApi identity = mock(IdentityApi.class);
    private final RealtimeGateway gateway = mock(RealtimeGateway.class);

    private static RealtimeProperties enabled(Duration ttl) {
        return new RealtimeProperties(true, "http://centrifugo:8000", "key", CLIENT_URL,
                SECRET, ttl, null);
    }

    private void profile(String status) {
        when(identity.profileSummary(user)).thenReturn(Optional.of(new ProfileSummary(user,
                "user", "User", status, true, null, null, null, null, null)));
    }

    @Test
    void tokenIsAnHs256JwtForTheCallersOwnChannel() throws Exception {
        when(gateway.isUsable()).thenReturn(true);
        profile("ACTIVE");
        var service = new RealtimeTokenService(gateway, enabled(Duration.ofMinutes(20)), identity);

        Instant before = Instant.now();
        var token = service.connectionToken(user);

        SignedJWT jwt = SignedJWT.parse(token.token());
        assertThat(jwt.getHeader().getAlgorithm()).isEqualTo(JWSAlgorithm.HS256);
        assertThat(jwt.getHeader().getType()).isEqualTo(JOSEObjectType.JWT);
        assertThat(jwt.verify(new MACVerifier(SECRET.getBytes(StandardCharsets.UTF_8)))).isTrue();
        // Another secret does not verify it.
        assertThat(jwt.verify(new MACVerifier(
                "some-other-secret-0123456789abcdefgh".getBytes(StandardCharsets.UTF_8))))
                .isFalse();

        var claims = jwt.getJWTClaimsSet();
        assertThat(claims.getClaims().keySet()).isEqualTo(Set.of("sub", "iat", "exp", "channels"));
        assertThat(claims.getSubject()).isEqualTo(user.toString());
        assertThat(claims.getStringListClaim("channels")).isEqualTo(List.of("user:" + user));
        Instant iat = claims.getIssueTime().toInstant();
        Instant exp = claims.getExpirationTime().toInstant();
        assertThat(Duration.between(iat, exp)).isEqualTo(Duration.ofMinutes(20));
        assertThat(Duration.between(before, exp).toSeconds()).isBetween(1198L, 1200L);

        assertThat(token.expiresAt()).isEqualTo(exp);
        assertThat(token.url()).isEqualTo(CLIENT_URL);
    }

    @Test
    void disabledRealtimeIsUnavailable() {
        var disabled = new RealtimeProperties(false, null, null, null, null, null, null);
        var service = new RealtimeTokenService(gateway, disabled, identity);

        assertThatThrownBy(() -> service.connectionToken(user))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
                    assertThat(e.getReason()).isEqualTo("REALTIME_UNAVAILABLE");
                });
        verifyNoInteractions(identity);
    }

    @Test
    void unusableGatewayIsUnavailable() {
        when(gateway.isUsable()).thenReturn(false);
        var service = new RealtimeTokenService(gateway, enabled(null), identity);

        assertThatThrownBy(() -> service.connectionToken(user))
                .isInstanceOfSatisfying(ResponseStatusException.class, e ->
                        assertThat(e.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
    }

    @Test
    void nonActiveAccountIsForbidden() {
        when(gateway.isUsable()).thenReturn(true);
        profile("SUSPENDED");
        var service = new RealtimeTokenService(gateway, enabled(null), identity);

        assertThatThrownBy(() -> service.connectionToken(user))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
                    assertThat(e.getReason()).isEqualTo("ACCOUNT_NOT_ACTIVE");
                });
    }

    @Test
    void unknownUserIsNotFound() {
        when(gateway.isUsable()).thenReturn(true);
        when(identity.profileSummary(user)).thenReturn(Optional.empty());
        var service = new RealtimeTokenService(gateway, enabled(null), identity);

        assertThatThrownBy(() -> service.connectionToken(user))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
                    assertThat(e.getReason()).isEqualTo("USER_NOT_FOUND");
                });
    }

    @Test
    void defaultTtlIsOneHour() throws Exception {
        when(gateway.isUsable()).thenReturn(true);
        profile("ACTIVE");
        var token = new RealtimeTokenService(gateway, enabled(null), identity)
                .connectionToken(user);
        var claims = SignedJWT.parse(token.token()).getJWTClaimsSet();
        assertThat(Duration.between(claims.getIssueTime().toInstant(),
                claims.getExpirationTime().toInstant())).isEqualTo(Duration.ofHours(1));
    }
}
