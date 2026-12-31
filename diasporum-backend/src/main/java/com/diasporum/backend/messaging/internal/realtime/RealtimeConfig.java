package com.diasporum.backend.messaging.internal.realtime;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * Realtime wiring: binds the Centrifugo and outbox properties (an enabled
 * but misconfigured transport fails startup here) and enables the outbox
 * scheduler.
 */
@Configuration
@EnableScheduling
@EnableConfigurationProperties({RealtimeProperties.class, OutboxProperties.class})
class RealtimeConfig {
}
