# Events — List & Detail Screen Spec

Data spec for designing the **events list** and **event detail** screens of the
Diasporum mobile app (diaspora community social platform, iOS/Android, dark-mode
capable). Field names match the REST API exactly; all screens must be designed
around these fields and states only.

## 1. Data model

### Event (core record)

| Field | Type | Notes for the designer |
|---|---|---|
| `id` | UUID | |
| `title` | string ≤200 | 2-line clamp on cards |
| `description` | string ≤12000 | long text, expandable on detail |
| `category` | object `{ id, categoryKey, displayName, sortOrder, countryId? }` | chip/pill label |
| `countryTopicCategoryId` | UUID? | optional secondary topic tag |
| `eventMode` | `"IN_PERSON"` \| `"ONLINE_EXTERNAL"` | drives location vs link row |
| `visibilityScope` | `"COMMUNITY"` \| `"COUNTRY"` | audience badge (community-only vs country-wide) |
| `startsAt` | ISO-8601 instant | always present; render in `timezone` |
| `endsAt` | instant \| null | optional end time |
| `timezone` | IANA string e.g. `"Europe/London"` | show abbreviation, not raw id |
| `locationName` | string ≤200 \| null | required when `IN_PERSON` |
| `externalUrl` | URL \| null | required when `ONLINE_EXTERNAL`; show as "Join online" link |
| `capacity` | int \| null | null = unlimited; drives spots-left / waitlist UI |
| `status` | `"DRAFT"` \| `"PUBLISHED"` \| `"DELETED"` | drafts only visible to organisers |
| `cancelledAt` | instant \| null | **independent of status** — show cancelled banner |
| `cancelReason` | string ≤1000 \| null | show under the cancelled banner |
| `publishedAt`, `createdAt`, `updatedAt` | instant | rarely shown |
| `coverMediaId` | UUID \| null | hero image; URL fetched via `GET /events/{id}/cover/download-url` → `{ downloadUrl }` |
| `communityId`, `countryId`, `organizerId`, `ownerUserId`, `businessAccountId`, `createdByUserId`, `voiceRoomId` | UUIDs | internal — not displayed |

### Engagement envelope (every list/detail item)

```ts
{
  event: Event,                       // above
  category: EventCategory | null,
  counts: { going: int, interested: int, waitlisted: int },
  myRsvp: "GOING" | "INTERESTED" | "NOT_GOING" | "WAITLISTED" | null,
  saved: boolean,                     // bookmark state
  canManage: boolean                  // viewer is organiser/business manager
}
```

### Detail adds

```ts
{
  organizer: { id, username, displayName | null, avatarMediaId | null } | null,
  businessAccountName: string | null   // shown as host when business-run
}
```

### Participants list (`GET /events/{id}/participants?status=&page=&size=`)

```ts
{ items: [{ profile: { id, username, displayName, avatarMediaId }, rsvpStatus }],
  counts: { going, interested, waitlisted }, page, size }
```

### Ticket types (optional section on detail — `GET /events/{id}/ticket-types`)

```ts
{ items: [{
    id, name, description | null,
    priceAmount: number, currencyCode: string,    // format server values only
    quantityTotal, quantitySold, quantityReserved, quantityAvailable,
    maxPerOrder, salesStartAt | null, salesEndAt | null,
    sortOrder, active }] }
```

If ticket types exist → primary CTA is **"Get tickets"** (per-type price, sold-out
when `quantityAvailable === 0`); the RSVP block becomes secondary. Free/RSVP
events use the Going/Interested buttons.

## 2. List screen

- `GET /api/v1/events` — cursor pagination (`nextCursor`, `size` ≤50),
  ordered by `startsAt` ascending, upcoming published non-cancelled only.
- **Filters**: `scope` (COMMUNITY/COUNTRY), `categoryId` (chips from
  `GET /events/categories`), `topicCategoryId`, `mode`, `location` (text
  search on venue), `from`/`to` date range, `search` (title+description).
- **Card contents**: cover (16:9, fallback gradient), category chip, date block
  (day + month), title, location name or "Online" icon row, `counts.going`
  going (+ `counts.interested` interested), bookmark icon (`saved`), my-RSVP
  badge (`Going` / `Interested` / `Waitlisted`), `CANCELLED` overlay when
  `cancelledAt`, `DRAFT` badge when `status=DRAFT && canManage`.
- Capacity hint: `"N spots left"` when `capacity - counts.going` is small;
  `"Waitlist"` when full.
- States: skeleton cards, empty state ("No upcoming events"), error + retry.

## 3. Detail screen

- `GET /api/v1/events/{id}` → the detail envelope above.
- **Hero**: cover image, back + share + bookmark + (⋯ report/manage menu) buttons.
- **Title block**: category chip, title, visibility badge, cancelled banner
  (with `cancelReason`) when set.
- **Host row**: organizer avatar + `displayName` (fallback `@username`),
  or `businessAccountName` when business-hosted; "Organizer" label.
- **When/where block**: localized date/time range in event `timezone`;
  `locationName` (IN_PERSON, tappable → maps intent) or `externalUrl`
  (ONLINE_EXTERNAL → "Join online" button).
- **RSVP action bar**: segmented Going / Interested / Not going; reflect
  `myRsvp` (incl. `WAITLISTED` state "You're on the waitlist"). Disabled when
  cancelled, draft, or already started.
- **Capacity**: `counts.going / capacity` progress; waitlist count when full.
- **Participants**: `counts` summary + avatar stack → participants screen
  (tabbed by status).
- **Tickets section** (when ticketed): ticket-type cards — name, description,
  `priceAmount currencyCode`, availability / sold-out, quantity stepper →
  checkout CTA.
- **Manage menu** (only when `canManage`): Edit, Publish (draft), Cancel
  (prompts `reason`), Delete (before start, no participants), Ticketing setup,
  Sales dashboard, Check-in scanner.
- **Description**: collapsible long text.

## 4. Interaction endpoints (for affordances, not visuals)

| Action | Call |
|---|---|
| RSVP / change | `PUT /events/{id}/rsvp` `{status}` → returns `{status, counts, capacity, promotedUserId}` (GOING over capacity auto-becomes WAITLISTED) |
| Remove RSVP | `DELETE /events/{id}/rsvp` |
| Save / unsave | `PUT` / `DELETE /events/{id}/save` |
| Report | `POST /events/{id}/report` `{reason, details}` |

## 5. Edge cases to mock

1. `myRsvp = WAITLISTED` card + detail state
2. `cancelledAt` set → banner + disabled actions (both screens)
3. `capacity` reached → waitlist affordance
4. `eventMode = ONLINE_EXTERNAL` → link row instead of map row
5. Ticketed event → ticket section replaces primary RSVP CTA
6. `canManage = true` + `status = DRAFT` → organiser preview with Publish
