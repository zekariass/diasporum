package com.diasporum.backend.shopmarketplace.internal.infrastructure.config;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.scheduling.annotation.ScheduledAnnotationBeanPostProcessor;

/** Payouts, refunds and reminders depend on the timed jobs: only tests may run without them. */
class ShopSchedulingConfigTest {
    private static final String KEY = "diasporum.scheduling.enabled";

    @Test
    void timedJobsRunUnlessSwitchedOff() {
        assertEquals(1, schedulers(null));
        assertEquals(1, schedulers("true"));
        assertEquals(0, schedulers("false"));
    }

    private static int schedulers(String enabled) {
        // The build sets the property for every test, so it is taken away or replaced here for a moment.
        String before = enabled == null ? System.clearProperty(KEY) : System.setProperty(KEY, enabled);
        try {
            int[] found = new int[1];
            new ApplicationContextRunner().withUserConfiguration(ShopSchedulingConfig.class).run(context ->
                    found[0] = context.getBeansOfType(ScheduledAnnotationBeanPostProcessor.class).size());
            return found[0];
        } finally {
            if (before == null) {
                System.clearProperty(KEY);
            } else {
                System.setProperty(KEY, before);
            }
        }
    }
}
