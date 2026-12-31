package com.diasporum.backend.messaging.internal.realtime;

/** Publication failed: the event stays unpublished and retryable. */
public class RealtimePublishException extends RuntimeException {

    public RealtimePublishException(String message) {
        super(message);
    }

    public RealtimePublishException(String message, Throwable cause) {
        super(message, cause);
    }
}
