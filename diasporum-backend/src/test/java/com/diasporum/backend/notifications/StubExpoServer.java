package com.diasporum.backend.notifications;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;
import tools.jackson.databind.ObjectMapper;

/** In-process stand-in for the Expo push service; never leaves the machine. */
final class StubExpoServer implements AutoCloseable {

    static final ObjectMapper JSON = new ObjectMapper();

    record Request(String path, String authorization, Object json) {
    }

    record Reply(int status, Object body) {
    }

    private final HttpServer server;
    final List<Request> requests = new CopyOnWriteArrayList<>();
    private volatile Function<Request, Reply> send = r -> new Reply(200, Map.of("data", List.of()));
    private volatile Function<Request, Reply> receipts = r -> new Reply(200, Map.of("data", Map.of()));

    StubExpoServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    String base() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    void onSend(Function<Request, Reply> handler) {
        this.send = handler;
    }

    void onReceipts(Function<Request, Reply> handler) {
        this.receipts = handler;
    }

    void reset() {
        requests.clear();
        send = r -> new Reply(200, Map.of("data", List.of()));
        receipts = r -> new Reply(200, Map.of("data", Map.of()));
    }

    List<Request> sends() {
        return requests.stream().filter(r -> r.path().endsWith("/push/send")).toList();
    }

    private void handle(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getPath();
        String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        var request = new Request(path, ex.getRequestHeaders().getFirst("Authorization"),
                JSON.readValue(body, Object.class));
        requests.add(request);
        Reply reply = path.equals("/--/api/v2/push/send") ? send.apply(request)
                : path.equals("/--/api/v2/push/getReceipts") ? receipts.apply(request)
                : new Reply(404, Map.of());
        byte[] out = JSON.writeValueAsString(reply.body()).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(reply.status(), out.length);
        try (var os = ex.getResponseBody()) {
            os.write(out);
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
