# Centrifugo (self-hosted realtime)

Diasporum's realtime transport is a self-hosted [Centrifugo](https://centrifugal.dev)
v6 server (pinned: `centrifugo/centrifugo:v6.11.0`). It replaced Ably on
2026-12-31 (see `docs/HISTORY_AND_DECISIONS.md`).

Centrifugo is transport only. PostgreSQL and REST stay the source of truth:
the backend writes realtime events to `outbox_events` in the same transaction
as the change, its dispatcher publishes them through Centrifugo's server HTTP
API after commit, and the apps refetch over REST when an event or a reconnect
arrives. If Centrifugo is down, nothing is lost: events stay queued and the
apps keep working over REST.

## Channel model

- One personal channel per user: `user:<userId>` (the `user` namespace in
  `config.json`).
- The backend's `POST /api/v1/realtime/token` returns
  `{ token, url, expiresAt }`: a short-lived HS256 connection JWT and the
  websocket URL. The JWT's `channels` claim subscribes the connection to its
  own `user:<id>` on the server side.
- Clients cannot subscribe, publish, read history or read presence on any
  channel. Only the backend publishes, with the API key.
- Presence and join/leave are off. Online status comes from the backend's own
  presence heartbeats, delivered as `PRESENCE_ONLINE` / `PRESENCE_OFFLINE` events.
- History is small and only for reconnects: 50 publications for 120 s per
  channel, with forced recovery. After a short network drop the SDK gets the
  missed events replayed; after a longer one the app reloads over REST anyway.
- Every publication's `data` is a JSON object with a `type`
  (`MESSAGE_CREATED`, `TYPING_STARTED`, `NOTIFICATION_CREATED`, ...). Outbox
  events also carry an `eventId`, which the app uses to drop duplicates.

`config.json` holds no secrets. The HMAC secret and the API key come from
environment variables:

| Centrifugo env var | Value | Backend env var with the same value |
|---|---|---|
| `CENTRIFUGO_CLIENT_TOKEN_HMAC_SECRET_KEY` | HMAC secret that verifies connection JWTs (≥ 32 bytes) | `CENTRIFUGO_TOKEN_HMAC_SECRET` |
| `CENTRIFUGO_HTTP_API_KEY` | Key for the server HTTP API (`X-API-Key` header) | `CENTRIFUGO_API_KEY` |
| `CENTRIFUGO_CLIENT_ALLOWED_ORIGINS` | Space-separated allowed `Origin`s (see below) | none |

Any other option can be overridden the same way: `CENTRIFUGO_` plus the
option's path in upper case, with `_` for nesting (for example
`CENTRIFUGO_LOG_LEVEL=debug`). Environment variables win over the file.

## Running it locally

1. In `diasporum-backend/.env`, set:

   ```dotenv
   CENTRIFUGO_ENABLED=true
   CENTRIFUGO_API_URL=http://localhost:8000
   CENTRIFUGO_API_KEY=<openssl rand -hex 32>
   CENTRIFUGO_TOKEN_HMAC_SECRET=<openssl rand -hex 32>
   # The URL the apps get with each token; it must work from the device:
   #   iOS simulator:     ws://localhost:8000/connection/websocket
   #   Android emulator:  ws://10.0.2.2:8000/connection/websocket
   CENTRIFUGO_CLIENT_URL=ws://localhost:8000/connection/websocket
   ```

2. From the repository root, start it. It is in the `realtime` profile, so a
   plain `docker compose up -d` still starts PostgreSQL alone:

   ```bash
   docker compose --env-file diasporum-backend/.env --profile realtime up -d centrifugo
   docker compose --env-file diasporum-backend/.env --profile realtime ps   # wait for "healthy"
   ```

   If the secret or the key is empty, the container exits with
   `Set CENTRIFUGO_TOKEN_HMAC_SECRET and CENTRIFUGO_API_KEY in diasporum-backend/.env`
   (see `docker logs diasporum-centrifugo`).

3. Check it:

   ```bash
   curl -i http://localhost:8000/health        # 200 {}
   curl -s -X POST -H "X-API-Key: <CENTRIFUGO_API_KEY>" \
        http://localhost:8000/api/info -d '{}'  # node info; 401 without the key
   ```

4. Restart the backend. The mobile app needs no configuration: it gets the
   URL and the token from the backend.

The port is bound to `127.0.0.1:8000`, which the iOS simulator and the Android
emulator (through `10.0.2.2`) can reach. For a physical device on your network,
bind the port to your LAN address in a local compose override, set
`CENTRIFUGO_CLIENT_URL=ws://<LAN IP>:8000/connection/websocket`, and add
`http://<LAN IP>:8000` to the allowed origins (below).

To check the config file after editing it:

```bash
docker run --rm -v "$PWD/centrifugo/config.json:/centrifugo/config.json:ro" \
  centrifugo/centrifugo:v6.11.0 centrifugo checkconfig -c /centrifugo/config.json
```

## Allowed origins

React Native's WebSocket sends an `Origin` header on both platforms
(SocketRocket on iOS, OkHttp on Android), equal to the socket's own host with
an http(s) scheme: `wss://rt.example.com/...` sends
`Origin: https://rt.example.com`. Centrifugo v6 refuses any request whose
`Origin` is not in `client.allowed_origins`, and an empty list refuses every
`Origin` (only clients that send none, such as server-side tools, get through).

So `config.json` keeps the list empty, which is the strict default, and each
deployment sets `CENTRIFUGO_CLIENT_ALLOWED_ORIGINS` to the realtime host's own
origin:

- local compose: defaults to
  `http://localhost:8000 http://127.0.0.1:8000 http://10.0.2.2:8000`
  (override with `CENTRIFUGO_ALLOWED_ORIGINS` in `diasporum-backend/.env`);
- production: `https://rt.example.com`, the host of `CENTRIFUGO_CLIENT_URL`.

Never use `*`. Add the web app's origin only once `diasporum-web` connects.
Authentication is the JWT in the connect command, not a cookie, so the origin
check is a second line of defence, not the main one.

## Production notes

- **TLS in front.** Terminate TLS at a reverse proxy or load balancer (Caddy,
  nginx, Traefik, a cloud LB) and give the apps
  `CENTRIFUGO_CLIENT_URL=wss://rt.example.com/connection/websocket`. The proxy
  must pass the WebSocket upgrade and should keep idle timeouts above
  Centrifugo's 25 s ping interval (60 s or more).
- **Same secret and key as the backend.** Set
  `CENTRIFUGO_CLIENT_TOKEN_HMAC_SECRET_KEY` to the backend's
  `CENTRIFUGO_TOKEN_HMAC_SECRET`, and `CENTRIFUGO_HTTP_API_KEY` to its
  `CENTRIFUGO_API_KEY`. Keep them in your secret store, never in
  `config.json`. To rotate the secret without dropping connections, set the
  old one as `CENTRIFUGO_CLIENT_TOKEN_HMAC_PREVIOUS_SECRET_KEY` with
  `CENTRIFUGO_CLIENT_TOKEN_HMAC_PREVIOUS_SECRET_KEY_VALID_UNTIL` (Unix
  seconds) for one token lifetime.
- **Keep the HTTP API private.** Set `CENTRIFUGO_HTTP_SERVER_INTERNAL_PORT=9000`:
  the server API and `/health` then move to port 9000 and port 8000 serves only
  the websocket. Expose only 8000 (through the TLS proxy), keep 9000 on a
  private network or firewalled, and point the backend's `CENTRIFUGO_API_URL` at
  `http://<private host>:9000`. If you keep a single port, the proxy must not
  forward `/api`.
- **Admin UI off.** `admin.enabled` is `false`. If you ever need it, turn it on
  for a while with `CENTRIFUGO_ADMIN_ENABLED=true`, `CENTRIFUGO_ADMIN_PASSWORD`
  and `CENTRIFUGO_ADMIN_SECRET`, on the internal port only.
- **One node is fine.** The default in-memory engine keeps the 2-minute history
  in the node's memory, so a restart loses it. Clients then reconnect without
  recovery and the app reloads over REST, which it does on every reconnect
  anyway. To run several nodes behind a load balancer, switch all of them to
  the Redis engine (`CENTRIFUGO_ENGINE_TYPE=redis`,
  `CENTRIFUGO_ENGINE_REDIS_ADDRESS=redis://...`). Redis is a new service and
  needs approval first (see the header of `compose.yaml`).
- **Health check.** `GET /health` answers `200 {}` when `health.enabled` is
  true (it is). It is on port 8000 by default, or on the internal port when one
  is set. The compose service checks it with `wget`.
- **File descriptors.** Each connection is a socket: raise `nofile` (the
  compose service sets 65536).
- **Upgrades.** The image tag is pinned. Read the release notes before moving
  it. Centrifugo v7 is announced but not released yet.

## References

- Configuration (v6): https://centrifugal.dev/docs/server/configuration
- Channels and namespace options: https://centrifugal.dev/docs/server/channels
- Connection JWT and the `channels` claim: https://centrifugal.dev/docs/server/authentication
- Server-side subscriptions: https://centrifugal.dev/docs/server/server_subs
- History and recovery: https://centrifugal.dev/docs/server/history_and_recovery
- JS SDK (`centrifuge` on npm): https://github.com/centrifugal/centrifuge-js
