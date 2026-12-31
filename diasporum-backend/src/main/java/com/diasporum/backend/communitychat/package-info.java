/**
 * Chat rooms: private group chats (stage 1), community rooms next. Groups are
 * {@code chat_rooms} of type GROUP with members, roles, invites, messages, mentions and
 * per-member read state; realtime events go through the messaging outbox
 * ({@code CHAT_ROOM} audience) and typing through {@code messaging.RealtimeApi}. See
 * docs/design/group-chats.md.
 * <p><b>Boundary:</b> depends on identity, social, media, messaging, notifications and
 * moderation through their public APIs. Nothing may depend on this module (it would form a
 * cycle through messaging). Access to {@code internal.*} packages is forbidden;
 * architecture tests enforce it.
 */
package com.diasporum.backend.communitychat;
