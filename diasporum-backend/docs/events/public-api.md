# Public events API

Read-only, unauthenticated endpoints for the public website. No login, no cookies, nothing that depends on who is asking, so
responses can be cached by a CDN. Base path: `/api/v1/public/events`.

## What is public

An event appears only when **all** of these hold:

- the organiser opted in (`publicListing: true` on create/update, column `events.public_listing`);
- its visibility is `COUNTRY` (community-only, selected-community and origin events can never be public; the database enforces it
  and moving an event off `COUNTRY` withdraws the listing);
- status `PUBLISHED`, not cancelled, not deleted;
- the organiser account (person or business) is `ACTIVE`.

Anything else, including an unknown id, answers `404` `{"code":"EVENT_NOT_FOUND"}` with the usual error envelope.

Never returned: participant identities (only a count), the organiser's user id, username, bio or city, business account ids,
the online meeting link, capacity, community, anything viewer-specific (RSVP, saved, can-manage).

## Endpoints

### `GET /api/v1/public/events`

Upcoming and still-running events, soonest first. Query parameters (all optional):

| Parameter | Meaning |
|---|---|
| `country` | ISO 3166-1 alpha-2 code of the event country, e.g. `DE` (case-insensitive). Unknown code gives an empty list. |
| `countryId` | Same, by id. |
| `category` | Category key, e.g. `WORKSHOP` (case-insensitive). |
| `categoryId` | Same, by id. |
| `search` | Text found in title or description (max 100 chars, `%` and `_` are plain characters). |
| `from` / `to` | ISO-8601 instants. `from` defaults to now and keeps events that have not ended yet; `to` keeps events starting at or before it. |
| `cursor` | `nextCursor` of the previous page. Malformed cursor gives `400 INVALID_CURSOR`. |
| `size` | Page size, default 20, max 50. |

Response:

```json
{
  "items": [ /* PublicEventCard */ ],
  "nextCursor": "string or null"
}
```

A page can contain fewer than `size` items (an event whose organiser is no longer active is skipped); keep paging while
`nextCursor` is not null.

`PublicEventCard`:

```json
{
  "id": "uuid",
  "title": "Coffee ceremony",
  "summary": "Plain text, whitespace collapsed, at most about 280 characters, ends with an ellipsis when cut.",
  "category": { "id": "uuid", "key": "WORKSHOP", "name": "Workshop" },
  "startsAt": "2026-12-17T12:16:00Z",
  "endsAt": "2026-12-17T14:16:00Z",
  "timezone": "Europe/Berlin",
  "eventMode": "IN_PERSON",
  "venueName": "Meskel Hall",
  "country": { "id": "uuid", "name": "Germany", "iso2": "DE" },
  "coverImageUrl": "/api/v1/public/events/{id}/cover",
  "organizerName": "Aster Organiser",
  "organizerIsBusiness": false,
  "ticketed": true,
  "tickets": { "lowestPrice": 15.00, "highestPrice": 60.50, "currency": "EUR" },
  "attendeeCount": 12,
  "updatedAt": "2026-12-16T09:30:00Z"
}
```

- `endsAt`, `venueName`, `coverImageUrl` and `tickets` are `null` when absent. `tickets` is non-null only when `ticketed` is true.
- `startsAt`/`endsAt` are UTC instants; render them in `timezone` (the event's own IANA zone).
- `eventMode` is `IN_PERSON` or `ONLINE_EXTERNAL`; `venueName` is set for in-person events only.
- Prices are decimal amounts of `currency` (not minor units); a free ticket is `0.00`. They are the range over the active
  ticket types and say nothing about stock or sales windows; the app handles purchase.
- There is no city field: events store a venue name, not a city.
- `attendeeCount` is the number of people expected (valid tickets plus going RSVPs), a count only.
- `updatedAt` is when the event last changed, for `lastModified` in a sitemap.
- `organizerName` is the business name for business events, otherwise the organiser's display name.

### `GET /api/v1/public/events/{id}`

Same fields as the card, with `description` (full text, may contain line breaks) instead of `summary`.

### `GET /api/v1/public/events/{id}/cover`

`302` to a short-lived signed image URL (valid about 2 minutes, so always link to this path rather than storing the target).
`404 COVER_NOT_FOUND` when the event has no cover or is not public. Use it as the `src` of an image; it is relative to the
API origin.

## Caching and limits

- `Cache-Control: public, max-age=60, s-maxage=60, stale-while-revalidate=120` on list and detail; the cover redirect uses
  `public, max-age=45`.
- Per client IP: 300 requests per minute on list/detail and 600 per minute on covers (`429` with `Retry-After`). A website that
  renders on the server calls from one address, so cache pages (for example Next.js `revalidate = 60`) rather than calling per
  visitor.
- CORS follows `diasporum.cors.allowed-origins`; server-side rendering needs no CORS.

## For organisers (app API)

`publicListing` (boolean, optional) on `POST /api/v1/events` and `PATCH /api/v1/events/{id}`; also returned inside `event` on
the detail response. Setting it with a visibility other than `COUNTRY` is `400 PUBLIC_REQUIRES_COUNTRY_SCOPE`. Changing the
visibility away from `COUNTRY` clears it.
