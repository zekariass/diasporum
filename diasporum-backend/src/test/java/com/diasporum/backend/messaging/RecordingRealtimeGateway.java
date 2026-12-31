package com.diasporum.backend.messaging;

import com.diasporum.backend.messaging.internal.realtime.RealtimeGateway;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Predicate;

/**
 * In-memory {@link RealtimeGateway} for integration tests. Both
 * {@link #publish} and {@link #broadcast} are recorded as one
 * {@link Delivery} per channel, so a test asserts what each recipient got
 * whichever call carried it. {@link #failWith} makes every call throw.
 */
public class RecordingRealtimeGateway implements RealtimeGateway {

    /**
     * One event as received on one channel. {@code call} numbers the gateway
     * call that carried it, so deliveries sharing a {@code call} came from
     * one broadcast.
     */
    public record Delivery(String channel, String eventType, Map<String, Object> data,
            boolean broadcast, int call) {
    }

    private volatile boolean usable;
    private volatile RuntimeException failure;
    private final List<Delivery> deliveries = new CopyOnWriteArrayList<>();
    private final AtomicInteger publishCalls = new AtomicInteger();
    private final AtomicInteger broadcastCalls = new AtomicInteger();
    private final AtomicInteger calls = new AtomicInteger();

    /** Back to "not usable, never fails, nothing delivered". */
    public void reset() {
        usable = false;
        failure = null;
        deliveries.clear();
        publishCalls.set(0);
        broadcastCalls.set(0);
        calls.set(0);
    }

    public void setUsable(boolean usable) {
        this.usable = usable;
    }

    /** Every publish and broadcast throws {@code failure}; {@code null} heals. */
    public void failWith(RuntimeException failure) {
        this.failure = failure;
    }

    @Override
    public boolean isUsable() {
        return usable;
    }

    @Override
    public void publish(String channel, String eventType, Map<String, Object> data) {
        publishCalls.incrementAndGet();
        int call = calls.incrementAndGet();
        throwIfFailing();
        deliveries.add(new Delivery(channel, eventType, new LinkedHashMap<>(data), false, call));
    }

    @Override
    public void broadcast(Collection<String> channels, String eventType,
            Map<String, Object> data) {
        broadcastCalls.incrementAndGet();
        int call = calls.incrementAndGet();
        throwIfFailing();
        for (String channel : channels) {
            deliveries.add(new Delivery(channel, eventType, new LinkedHashMap<>(data), true, call));
        }
    }

    private void throwIfFailing() {
        RuntimeException f = failure;
        if (f != null) {
            throw f;
        }
    }

    public List<Delivery> deliveries() {
        return List.copyOf(deliveries);
    }

    /** Deliveries of {@code eventType} on {@code channel} whose data matches. */
    public long count(String channel, String eventType, Predicate<Map<String, Object>> data) {
        return deliveries.stream()
                .filter(d -> channel == null || d.channel().equals(channel))
                .filter(d -> eventType == null || d.eventType().equals(eventType))
                .filter(d -> data.test(d.data()))
                .count();
    }

    public long count(String channel, String eventType) {
        return count(channel, eventType, d -> true);
    }

    public int publishCalls() {
        return publishCalls.get();
    }

    public int broadcastCalls() {
        return broadcastCalls.get();
    }
}
