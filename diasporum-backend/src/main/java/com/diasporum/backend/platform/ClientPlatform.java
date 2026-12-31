package com.diasporum.backend.platform;

/** The app a request comes from: {@code ios}, {@code android} or {@code web}. */
public final class ClientPlatform {

    public static final String HEADER = "X-Client-Platform";

    private ClientPlatform() {
    }
}
