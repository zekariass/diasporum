package com.diasporum.backend.messaging.internal.realtime;

import com.diasporum.backend.identity.IdentityApi;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Issues Centrifugo connection tokens for the authenticated user.
 *
 * <p>The token is an HS256 JWT signed with the secret Centrifugo shares
 * ({@code client.token.hmac_secret_key}). Claims: {@code sub} = user id,
 * {@code iat}, {@code exp} = now + {@code tokenTtl}, and
 * {@code channels = ["user:{id}"]}. {@code channels} is a server-side
 * subscription: Centrifugo subscribes the connection to the user's own
 * channel, so the client never subscribes itself and cannot name a channel.
 *
 * <p>Authorization model: realtime events fan out per participant over
 * {@code user:{userId}} channels, so the only channel a client can ever
 * receive is its own. There is deliberately no parameter for channel
 * names, and business acting adds nothing (business events arrive on the
 * acting member's own channel). Conversation access itself is still
 * enforced by the REST API and the publish-side participant resolution,
 * never by the channel name.
 */
@Service
public class RealtimeTokenService {

    private final RealtimeGateway gateway;
    private final RealtimeProperties props;
    private final IdentityApi identity;

    public RealtimeTokenService(RealtimeGateway gateway, RealtimeProperties props,
            IdentityApi identity) {
        this.gateway = gateway;
        this.props = props;
        this.identity = identity;
    }

    /** A signed connection token, the websocket URL to use it on, and its expiry. */
    public record ConnectionToken(String token, String url, Instant expiresAt) {
    }

    /** Channel an authenticated user receives events on: always their own. */
    public static String channelFor(UUID userId) {
        return RealtimeGateway.userChannel(userId);
    }

    /**
     * Connection token for the caller. Requires realtime to be enabled
     * ({@code 503 REALTIME_UNAVAILABLE}) and an ACTIVE account
     * ({@code 404 USER_NOT_FOUND}, {@code 403 ACCOUNT_NOT_ACTIVE}): realtime
     * never elevates a suspended user.
     */
    public ConnectionToken connectionToken(UUID actor) {
        if (!props.usable() || !gateway.isUsable()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "REALTIME_UNAVAILABLE");
        }
        var p = identity.profileSummary(actor)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
        if (!"ACTIVE".equals(p.accountStatus())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "ACCOUNT_NOT_ACTIVE");
        }
        // JWT times are whole seconds; expiresAt reports exactly the exp claim.
        Instant issuedAt = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        Instant expiresAt = issuedAt.plus(props.tokenTtl()).truncatedTo(ChronoUnit.SECONDS);
        var claims = new JWTClaimsSet.Builder()
                .subject(actor.toString())
                .issueTime(Date.from(issuedAt))
                .expirationTime(Date.from(expiresAt))
                .claim("channels", List.of(channelFor(actor)))
                .build();
        var jwt = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.HS256)
                .type(JOSEObjectType.JWT).build(), claims);
        try {
            jwt.sign(new MACSigner(
                    props.tokenHmacSecret().getBytes(StandardCharsets.UTF_8)));
        } catch (JOSEException e) {
            throw new IllegalStateException("REALTIME_TOKEN_SIGNING_FAILED", e);
        }
        return new ConnectionToken(jwt.serialize(), props.clientUrl(), expiresAt);
    }
}
