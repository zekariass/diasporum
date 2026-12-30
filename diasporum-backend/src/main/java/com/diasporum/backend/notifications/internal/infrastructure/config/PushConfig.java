package com.diasporum.backend.notifications.internal.infrastructure.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** Binds {@link PushProperties}; scheduling itself is enabled application-wide. */
@Configuration
@EnableConfigurationProperties(PushProperties.class)
class PushConfig {
}
