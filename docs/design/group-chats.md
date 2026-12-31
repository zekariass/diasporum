# Group chats — stage 1 design

Status: approved for build on 2026-12-31. Mock: https://claude.ai/artifact/BXCqhbyzYqHK3d2Ws8FEDz (six screens: inbox with groups, choose people, name and settings, group conversation, group info, invite).

Stage 1 is **small private groups** of up to 50 people. Stage 2 (moderated community rooms) will reuse the same tables. Realtime is self-hosted Centrifugo, transport only: events go through `outbox_events` to each member's personal `user:{id}` channel. REST and PostgreSQL stay the source of truth.

Out of stage 1 (say so in the UI only by leaving the entry points out): group photo, photo/file attachments in group messages, message editing, invite links, calls.

## 1. Rules

### Who can be added
Adding someone always goes through one server-side decision, `addMode(actor, target)`:

| Result | When | What happens |
|---|---|---|
| `DIRECT` | the target follows the actor, the target's new privacy setting `allow_group_add_by_following` is on (default on), and no block exists in either direction | The target becomes an ACTIVE member at once. System message "X added Y". |
| `INVITE` | otherwise, if the target's DM privacy would let the actor message them directly or send a message request (the same `dm_permission` / `allow_message_requests` policy as DMs), no block exists, the target hasn't blocked invites from the actor, and the target didn't decline an invite to this group in the last 30 days | The target gets a pending invite (status INVITED) and a GROUP_INVITE notification. They see no messages until they accept. |
| `NOT_ALLOWED` | anything else | It can't be added. Blocked users are never listed at all, so a block is never revealed. |

The server re-checks on every add. The client only uses `addMode` for display.

### Membership
- Creator: ADMIN. Others: MEMBER. Max 50 ACTIVE+INVITED per group. The count is checked under a row lock on the room (`SELECT … FOR UPDATE`).
- Admins can rename, edit the description, change the settings, remove members, cancel invites, make or remove admins, and delete any message.
- Members can add people only when `members_can_add` is on; their adds use the same `addMode` rules.
- `admins_only_send`: only admins can send messages.
- Leave: any member. If the last admin leaves while others remain, the longest-standing active member becomes admin (system message). If the last member leaves, the room becomes inactive.
- The last admin can't demote themselves (`LAST_ADMIN`).
- History: a member sees only messages with `sequence_no > visible_from_seq`. That value is set to the room's `last_message_seq` when they become ACTIVE, so people never see what was said before they joined. The creator gets 0.
- Limits (constants, 429 with codes): create ≤ 10 groups/day per user (`GROUP_CREATE_LIMIT`); ≤ 50 invites/day per user (`GROUP_INVITE_LIMIT`); a user can be in ≤ 200 active groups (`GROUP_MEMBERSHIP_LIMIT`).
- Decline: the inviter is never told. "Report and decline" also records an invite block (the target won't get invites from that inviter again) and files a moderation report on the room.
- Blocks between existing members: both stay members. A blocked pair gets no pushes from each other. Mentions of someone who blocked you are dropped silently.

### Notifications (per member)
`notification_level` ∈ `ALL` (default), `MENTIONS`, `OFF`.
- ALL: push for every message from others (type `GROUP_MESSAGE`; title = group name, body = "Sender: preview").
- MENTIONS: push only when @mentioned or when someone replies to your message (type `GROUP_MENTION`).
- OFF: no pushes; unread counts still show.
- Invites: `GROUP_INVITE` to the invitee. Direct adds: `GROUP_ADDED` to the added person.
- Notification target type: `CHAT_ROOM`, target id = room id. Opening the room marks its notifications read (`markTargetRead`).

### Messages
- Text up to 10 000 chars (the existing `chat_messages` check). `clientMessageId` makes sends idempotent (existing unique index).
- Optional `replyToMessageId` (same room, visible to the sender).
- Optional `mentionedUserIds` (must be ACTIVE members; others are dropped). Stored in `chat_message_mentions`.
- System messages (`message_type='SYSTEM'`) for: CREATED, ADDED, JOINED (accepted invite), LEFT, REMOVED, RENAMED, ADMIN_GRANTED, ADMIN_REVOKED, SETTINGS_CHANGED. Store the structured event in a new `system_event jsonb` column `{kind, actorId, targetIds}`. The API returns it structured and the app renders the text, so names stay current and the text can be translated.
- Delete: your own messages, or any message if you're an admin. Soft delete: `deleted_at` is set, the body is nulled in responses and the app shows "Message deleted".
- Read cursor: `chat_room_user_state.last_read_seq`, monotonic (existing trigger). Sending advances your own cursor.
- "Seen by": members (excluding the sender) whose `last_read_seq >= message.sequence_no`. Names only, no times.

## 2. Database (Flyway, V116 onwards: V114/V115 are the Centrifugo migration, V113 is reserved by another unmerged branch)
- `chat_rooms`:
  - make `community_id` nullable;
  - add `'GROUP'` to the `room_type` check, with `CHECK ((room_type='GROUP') = (community_id IS NULL))`;
  - add `created_by uuid REFERENCES users(id) ON DELETE SET NULL`, `members_can_add boolean NOT NULL DEFAULT true` and `admins_only_send boolean NOT NULL DEFAULT false`;
  - group names: 1–60 chars, descriptions ≤ 300 (check constraints that apply only to GROUP rooms).
- Fix the triggers that assume a community: `enforce_chat_message_restriction` (it raises when `community_id` is NULL) and anything else that reads `chat_rooms.community_id` for chat messages or mutes. Groups must work; community behaviour stays identical.
- New `chat_room_members` table:
  - `room_id`, `user_id`, `role` (`ADMIN`/`MEMBER`), `status` (`INVITED`/`ACTIVE`/`LEFT`/`REMOVED`/`DECLINED`);
  - `invited_by`, `added_by`, `visible_from_seq bigint NOT NULL DEFAULT 0`;
  - `created_at`, `joined_at`, `left_at`, `responded_at`, `updated_at`;
  - `PRIMARY KEY(room_id,user_id)`, index `(user_id,status)`.
- New `chat_group_invite_blocks(user_id, blocked_inviter_id, created_at, PRIMARY KEY(user_id,blocked_inviter_id))`.
- `chat_room_user_state`: add `notification_level text NOT NULL DEFAULT 'ALL' CHECK (IN ('ALL','MENTIONS','OFF'))`.
- `chat_messages`: add `system_event jsonb`.
- `user_privacy_settings`: add `allow_group_add_by_following boolean NOT NULL DEFAULT true`, exposed through the existing privacy settings API (identity module) and the app's Privacy settings.
- `report_target_type`: add `'CHAT_ROOM'` (`CHAT_MESSAGE` already exists).
- Notification type check (if there is one): add `GROUP_MESSAGE`, `GROUP_MENTION`, `GROUP_INVITE`, `GROUP_ADDED`.
- Outbox rows use `destination='REALTIME'` and `aggregate_type='CHAT_ROOM'` (to all active members, resolved when sent) or `'USER'` (to one user).
- Regenerate the schema export afterwards (`FreshInstallSchemaEquivalenceTest -Ddiasporum.schema.export=true`).

## 3. Backend structure
- Code lives in the `communitychat` module (today an empty shell; update its package-info: "chat rooms: private group chats (stage 1), community rooms next").
- Allowed dependencies: identity, social, messaging (public API only), notifications, moderation (SPI) and appconfiguration if needed. **Nothing may depend on communitychat** (the ArchUnit no-cycles rule).
- Messaging additions (public API only, no cycle):
  - `messaging.RealtimeAudienceProvider` SPI: `boolean supports(String aggregateType)` + `Set<UUID> recipients(UUID aggregateId, String eventType, Map<String,Object> payload)`. `OutboxDispatcher` asks the providers for aggregate types it doesn't handle itself. communitychat implements it for `CHAT_ROOM` (currently ACTIVE members).
  - `MessagingApi.dmReach(UUID actor, UUID target)` → `{directAllowed, requestAllowed}`, reusing the private `dmPolicy` (personal → personal).
  - `messaging.RealtimeApi.publishEphemeral(Collection<UUID> userIds, String type, Map<String,Object> data)` for typing: best effort, a no-op when realtime is unusable, never throws to the caller.
- Moderation: implement `ModerationTargetHandler` for `CHAT_ROOM` and `CHAT_MESSAGE`. Reports go through the existing report endpoint and flow. `removeContent` deactivates a room or soft-deletes a message.
- ModuleBoundaryTest must stay green.

## 4. REST API (`/api/v1/groups`, authenticated; errors are `ResponseStatusException` with UPPER_SNAKE codes like the rest of the API)

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/api/v1/groups` | — | `GroupSummary[]`: my ACTIVE groups, newest activity first (no paging, ≤ 200) |
| GET | `/api/v1/groups/invites` | — | `GroupInvite[]`: my pending invites |
| GET | `/api/v1/groups/candidates` | `q?`, `groupId?`, `limit?` (≤ 50) | `GroupCandidate[]`: people the caller might add. Pool: people they follow, their followers and their recent DM partners, filtered by name `q`; blocked users are left out |
| POST | `/api/v1/groups` | `{name, description?, membersCanAdd?, adminsOnlySend?, memberIds[]}` | 201 `{group: GroupDetail, added: UUID[], invited: UUID[]}` |
| GET | `/api/v1/groups/{id}` | — | `GroupDetail` (ACTIVE members only; 404 `GROUP_NOT_FOUND` for everyone else, so existence isn't leaked) |
| PATCH | `/api/v1/groups/{id}` | `{name?, description?, membersCanAdd?, adminsOnlySend?}` | `GroupDetail` (admin) |
| POST | `/api/v1/groups/{id}/members` | `{userIds[]}` | `{added, invited}` |
| DELETE | `/api/v1/groups/{id}/members/{userId}` | — | 204: remove a member or cancel an invite (admin; the inviter may cancel their own invite) |
| PUT | `/api/v1/groups/{id}/members/{userId}/role` | `{role}` | `GroupDetail` (admin) |
| POST | `/api/v1/groups/{id}/leave` | — | 204 |
| POST | `/api/v1/groups/{id}/invite/accept` | — | `GroupDetail` |
| POST | `/api/v1/groups/{id}/invite/decline` | `{report?: boolean, reason?: string}` | 204 |
| PUT | `/api/v1/groups/{id}/notifications` | `{level}` | 204 |
| GET | `/api/v1/groups/{id}/messages` | `beforeSeq?`, `limit?` (≤ 50, default 30) | `{items: GroupMessage[], hasMore}`, newest first |
| POST | `/api/v1/groups/{id}/messages` | `{body, clientMessageId, replyToMessageId?, mentionedUserIds?}` | 201 `GroupMessage` |
| DELETE | `/api/v1/groups/{id}/messages/{messageId}` | — | 204 |
| POST | `/api/v1/groups/{id}/read` | `{lastReadSeq}` | 204 |
| GET | `/api/v1/groups/{id}/messages/{messageId}/seen` | — | `{seenBy: Person[], notSeen: Person[]}` |
| POST | `/api/v1/groups/{id}/typing` | `{typing: boolean}` | 204 (ephemeral, rate-limited per user and room) |

Shapes (JSON, camelCase; `Person` = `{userId, displayName, avatarUrl|null}`):
- `GroupSummary`:
  - identity and counts: `{id, name, memberCount, myRole, notificationLevel, unreadCount, unreadMentionCount}`;
  - activity: `lastMessage: {sequenceNo, senderId|null, senderName|null, preview, type: 'TEXT'|'SYSTEM', systemEvent|null, deleted, createdAt}|null`, plus `lastActivityAt`;
  - `avatarPeople: Person[2]`: two other members for the stacked avatar, most recent speakers first;
  - settings: `adminsOnlySend`, `membersCanAdd`.
- `GroupInvite`: `{groupId, name, description|null, memberCount, invitedBy: Person, knownMembers: Person[] (members the invitee follows, ≤ 3), invitedAt}`.
- `GroupCandidate`: `{person: Person, addMode: 'DIRECT'|'INVITE'|'NOT_ALLOWED', reason: 'FOLLOWS_YOU'|'NEEDS_INVITE'|'NOT_ACCEPTING'|'ALREADY_MEMBER'|'INVITE_PENDING'}`.
- `GroupDetail`:
  - identity and settings: `{id, name, description|null, createdAt, createdBy: Person|null, membersCanAdd, adminsOnlySend}`;
  - you: `myRole`, `notificationLevel`, `myLastReadSeq`;
  - room: `memberCount`, `lastMessageSeq`;
  - `members: GroupMember[]`, ACTIVE first (admins first, then by joinedAt), then INVITED.
- `GroupMember`: `{person: Person, role, status: 'ACTIVE'|'INVITED', addedBy: Person|null, invitedBy: Person|null, joinedAt|null}`.
- `GroupMessage`:
  - identity: `{id, groupId, sequenceNo, type: 'TEXT'|'SYSTEM', sender: Person|null}`;
  - content: `body|null` (null when deleted or SYSTEM), `deleted`;
  - `replyTo: {messageId, senderName, preview, deleted}|null`, `mentions: Person[]`;
  - `systemEvent: {kind, actor: Person|null, targets: Person[]}|null`;
  - `createdAt`, `clientMessageId|null`.

Error codes the app handles: `GROUP_NOT_FOUND`, `GROUP_FULL`, `GROUP_MEMBER_NOT_ADDABLE`, `NOT_GROUP_ADMIN`, `ADMINS_ONLY_SEND`, `LAST_ADMIN`, `INVITE_NOT_FOUND`, `GROUP_CREATE_LIMIT`, `GROUP_INVITE_LIMIT`, `GROUP_MEMBERSHIP_LIMIT`, `GROUP_NAME_INVALID`, `MESSAGE_TOO_LONG`, `REPLY_TARGET_INVALID`, plus the existing `ACCOUNT_NOT_ACTIVE`.

## 5. Realtime events (data on `user:{id}`, always with `type`)
| type | payload | to |
|---|---|---|
| `GROUP_MESSAGE_CREATED` | `{groupId, messageId, sequenceNo, senderId, createdAt}` | active members (CHAT_ROOM audience) |
| `GROUP_MESSAGE_DELETED` | `{groupId, messageId}` | active members |
| `GROUP_READ` | `{groupId, readerId, lastReadSeq}` | active members |
| `GROUP_UPDATED` | `{groupId}` (name, settings or membership changed; refetch) | active members |
| `GROUP_MEMBERSHIP_CHANGED` | `{groupId, status: 'ACTIVE'|'LEFT'|'REMOVED'}` | the affected user (USER aggregate) |
| `GROUP_INVITE_CREATED` | `{groupId}` | the invitee (USER aggregate) |
| `GROUP_TYPING_STARTED` / `GROUP_TYPING_STOPPED` | `{groupId, userId}` | other active members (ephemeral, not outbox) |

Outbox events carry `eventId`; the app dedupes on it as today.

## 6. App (mobile)
- **Inbox** (`messages-screen.tsx`):
  - new **Groups** chip after Unread;
  - **All** merges group rows into the DM list by `lastActivityAt` (the groups list is small and unpaged; insert groups newer than the oldest loaded DM, or all of them once the DM list has no more pages);
  - **Unread** includes groups with `unreadCount > 0`, and the unread counts include groups that aren't OFF;
  - a group row has the two-person stacked avatar, "Sender: preview", an @ badge when `unreadMentionCount > 0`, a muted icon and a grey count when the level is OFF;
  - the Requests entry also counts and opens group invites;
  - the **+** button opens a sheet: New message (today's People route) or New group.
- **New group**: two screens (choose people with `addMode` labels, then name and settings), exactly as in the mock, with no photo picker.
- **Group conversation** (new route `groups/[id]`):
  - message rows: sender name and avatar on others' messages (grouped when consecutive), reply quote, highlighted @mentions, centred system lines, day pills;
  - composer with @mention autocomplete from members, and long-press to reply or delete;
  - "Seen by N" under your latest message, opening a sheet;
  - typing line;
  - read cursor on view;
  - header tap opens group info;
  - read-only banner when `adminsOnlySend` and you're not an admin.
- **Group info**:
  - notification level radio, Group settings (admin edits), the member list with Admin labels and pending invites, and Add people;
  - member actions sheet: Message (DM), View profile, Make or Remove admin, Remove or Cancel invite;
  - Leave group and Report group, both with confirmation.
- **Invite screen**: as in the mock — Join, Decline, Report and decline; the inviter isn't told.
- **Privacy settings**: a toggle "People I follow can add me to groups without asking".
- **Realtime**: add the event types to `MessagingEventType` and refetch or patch on them. Push notification taps with target `CHAT_ROOM` open the group (or the invite screen when the user is invited).
- **Strings** go in the i18n files following the existing convention (en plus am/ti/so, as PR #62 set up).
- **Error messages** for the codes above.
- A `FEATURE_FLAGS.groupChats` flag (on) hides every entry point when off.
