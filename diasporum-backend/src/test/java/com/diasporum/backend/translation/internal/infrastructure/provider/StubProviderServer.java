package com.diasporum.backend.translation.internal.infrastructure.provider;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import tools.jackson.databind.ObjectMapper;

/** Local HTTP stub standing in for a translation API: never leaves the machine. */
final class StubProviderServer implements AutoCloseable {

    private static final ObjectMapper JSON = new ObjectMapper();

    private final HttpServer server;
    private volatile int status = 200;
    private volatile String responseBody = "{}";
    final AtomicReference<String> lastPath = new AtomicReference<>();
    final AtomicReference<String> lastBody = new AtomicReference<>();
    final AtomicReference<String> lastAuthorization = new AtomicReference<>();

    StubProviderServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    String base() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    StubProviderServer reply(int status, String body) {
        this.status = status;
        this.responseBody = body;
        return this;
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> lastJson() {
        return (Map<String, Object>) JSON.readValue(lastBody.get(), Map.class);
    }

    private void handle(HttpExchange ex) throws IOException {
        lastPath.set(ex.getRequestURI().toString());
        lastAuthorization.set(ex.getRequestHeaders().getFirst("Authorization"));
        lastBody.set(new String(ex.getRequestBody().readAllBytes(),
                StandardCharsets.UTF_8));
        byte[] out = responseBody.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, out.length);
        try (var os = ex.getResponseBody()) {
            os.write(out);
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
