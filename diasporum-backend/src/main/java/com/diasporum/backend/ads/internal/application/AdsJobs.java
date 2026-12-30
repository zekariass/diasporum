package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Background ads work. Each run is one transaction; the spend accrual takes a
 * transaction-scoped advisory lock so concurrent instances never post the same
 * delta twice.
 */
@Component
public class AdsJobs {
    private static final Logger log = LoggerFactory.getLogger(AdsJobs.class);

    private final AdsRepository repository;
    private final TransactionTemplate tx;

    public AdsJobs(AdsRepository repository, TransactionTemplate tx) {
        this.repository = repository;
        this.tx = tx;
    }

    /** Posts accrued delivery spend to the immutable budget ledger. */
    @Scheduled(fixedDelayString = "${diasporum.ads.jobs.spend-interval:PT5M}")
    public void postSpend() {
        Integer posted = tx.execute(s -> repository.tryJobLock("diasporum.ads.spend-accrual")
                ? repository.postAccruedSpend() : 0);
        if (posted != null && posted > 0) log.info("ads: posted spend for {} campaigns", posted);
    }

    /** Ends campaigns whose schedule has passed; unpaid ones are cancelled. */
    @Scheduled(fixedDelayString = "${diasporum.ads.jobs.schedule-interval:PT5M}")
    public void endSchedules() {
        tx.executeWithoutResult(s -> {
            repository.context(null, "SYSTEM", "SCHEDULE_ENDED");
            for (String status : new String[] {"ACTIVE", "PAUSED", "BUDGET_EXHAUSTED"}) {
                for (UUID id : repository.endedCampaigns(status)) repository.setStatus(id, "COMPLETED");
            }
            repository.context(null, "SYSTEM", "SCHEDULE_ENDED_UNPAID");
            for (UUID id : repository.endedCampaigns("PENDING_PAYMENT")) repository.setStatus(id, "CANCELLED");
        });
    }

    /**
     * Frequency/click counters are only needed for the current window (max 7 days). Click
     * attributions live as long as the 7-day conversion window; conversion rows (hashed, used to
     * count each viewer once) go once their campaign can no longer convert.
     */
    @Scheduled(fixedDelayString = "${diasporum.ads.jobs.counter-purge-interval:PT1H}")
    public void purgeCounters() {
        tx.executeWithoutResult(s -> {
            repository.purgeCounters();
            repository.purgeServes();
            repository.purgeClickAttributions();
            repository.purgeConversionEvents();
        });
    }
}
