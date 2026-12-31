package com.diasporum.backend.messaging.internal.realtime;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/** Realtime configuration: inert by default, and fails fast when enabled but incomplete. */
class RealtimeConfigTest {

    private static final String SECRET = "0123456789abcdef0123456789abcdef";

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(RealtimeConfig.class, CentrifugoHttpGateway.class);

    private static String rootMessage(Throwable t) {
        while (t.getCause() != null) {
            t = t.getCause();
        }
        return t.getMessage();
    }

    @Test
    void defaultsAreDisabledAndInert() {
        runner.run(ctx -> {
            assertThat(ctx).hasNotFailed();
            var props = ctx.getBean(RealtimeProperties.class);
            assertThat(props.enabled()).isFalse();
            assertThat(props.tokenTtl()).isEqualTo(Duration.ofHours(1));
            assertThat(props.requestTimeout()).isEqualTo(Duration.ofSeconds(5));
            assertThat(ctx.getBean(RealtimeGateway.class).isUsable()).isFalse();
        });
    }

    @Test
    void enabledWithFullConfigIsUsable() {
        runner.withPropertyValues(
                        "diasporum.realtime.enabled=true",
                        "diasporum.realtime.api-url=http://centrifugo:8000",
                        "diasporum.realtime.api-key=key",
                        "diasporum.realtime.client-url=wss://rt.test/connection/websocket",
                        "diasporum.realtime.token-hmac-secret=" + SECRET,
                        "diasporum.realtime.token-ttl=PT15M",
                        "diasporum.realtime.request-timeout=PT2S")
                .run(ctx -> {
                    assertThat(ctx).hasNotFailed();
                    var props = ctx.getBean(RealtimeProperties.class);
                    assertThat(props.tokenTtl()).isEqualTo(Duration.ofMinutes(15));
                    assertThat(props.requestTimeout()).isEqualTo(Duration.ofSeconds(2));
                    assertThat(ctx.getBean(RealtimeGateway.class).isUsable()).isTrue();
                });
    }

    @Test
    void enabledWithShortSecretFailsStartup() {
        runner.withPropertyValues(
                        "diasporum.realtime.enabled=true",
                        "diasporum.realtime.api-url=http://centrifugo:8000",
                        "diasporum.realtime.api-key=key",
                        "diasporum.realtime.client-url=wss://rt.test/connection/websocket",
                        "diasporum.realtime.token-hmac-secret=too-short-secret")
                .run(ctx -> {
                    assertThat(ctx).hasFailed();
                    String message = rootMessage(ctx.getStartupFailure());
                    assertThat(message).contains("CENTRIFUGO_TOKEN_HMAC_SECRET")
                            .contains("at least 32 bytes")
                            // The secret itself is never echoed.
                            .doesNotContain("too-short-secret");
                });
    }

    @Test
    void enabledWithoutCredentialsFailsStartupNamingEachGap() {
        runner.withPropertyValues(
                        "diasporum.realtime.enabled=true",
                        "diasporum.realtime.api-key=",
                        "diasporum.realtime.client-url=",
                        "diasporum.realtime.token-hmac-secret=")
                .run(ctx -> {
                    assertThat(ctx).hasFailed();
                    assertThat(rootMessage(ctx.getStartupFailure()))
                            .contains("CENTRIFUGO_API_URL")
                            .contains("CENTRIFUGO_API_KEY")
                            .contains("CENTRIFUGO_CLIENT_URL")
                            .contains("CENTRIFUGO_TOKEN_HMAC_SECRET");
                });
    }
}
