package com.diasporum.backend.shopmarketplace.internal.infrastructure.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * The shop marketplace owns its scheduling: {@code MarketplaceJobs} must not depend on another
 * module happening to enable it. {@code @EnableScheduling} is idempotent across modules.
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
public class ShopSchedulingConfig {
}
