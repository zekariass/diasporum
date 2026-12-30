package com.diasporum.backend.shopmarketplace;

import com.diasporum.backend.shopmarketplace.internal.application.ProviderStatementAdapter;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** A provider statement set by the test, for the {@link RecordingPaymentProvider} key. Off by default. */
public class FakeStatementAdapter implements ProviderStatementAdapter {
    volatile boolean enabled;
    volatile boolean failing;
    volatile boolean complete = true;
    final List<StatementLine> lines = new CopyOnWriteArrayList<>();
    final List<Instant[]> windows = new CopyOnWriteArrayList<>();

    void reset() {
        enabled = false;
        failing = false;
        complete = true;
        lines.clear();
        windows.clear();
    }

    @Override
    public String providerKey() {
        return RecordingPaymentProvider.KEY;
    }

    @Override
    public boolean available() {
        return enabled;
    }

    @Override
    public Statement statement(Instant from, Instant to) {
        windows.add(new Instant[] {from, to});
        if (failing) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PROVIDER_STATEMENT_UNAVAILABLE");
        }
        return new Statement(lines.stream().filter(l -> !l.createdAt().isBefore(from) && l.createdAt().isBefore(to))
                .toList(), complete);
    }

    static StatementLine line(String txn, String type, String source, long amount, String currency, Instant at,
            String chargeId, String paymentIntentId, boolean marketplace) {
        return new StatementLine(txn, type, type.toLowerCase(), source, amount, currency, at, chargeId,
                paymentIntentId, marketplace);
    }
}
