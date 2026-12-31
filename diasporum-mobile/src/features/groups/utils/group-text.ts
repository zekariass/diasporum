/**
 * The sentences the app builds for groups: name lists, system lines,
 * inbox previews, typing lines and member notes. System events arrive
 * structured (docs/design/group-chats.md §1 Messages) so names stay current
 * and the text follows the interface language.
 */
import { t, type TranslationKey } from '@/core/i18n';
import type {
  GroupLastMessage,
  GroupMember,
  GroupSystemEvent,
  Person,
} from '../types/group-types';

/** First word of a display name ("Hana Girma" → "Hana"). */
export function firstName(name: string | null | undefined): string {
  const word = (name ?? '').trim().split(/\s+/)[0];
  return word || t('groups.someone');
}

/** "Abel" / "Abel and Selam" / "Abel, Selam and Hana" / "Abel, Selam and 2 others". */
export function joinNames(names: string[]): string {
  const [a, b, c] = names;
  if (names.length === 0) return '';
  if (names.length === 1) return a;
  if (names.length === 2) return t('groups.namesTwo', { a, b });
  if (names.length === 3) return t('groups.namesThree', { a, b, c });
  return t('groups.namesMore', { a, b, count: names.length - 2 });
}

type SentenceKeys = { other: TranslationKey; you: TranslationKey };

const SENTENCES: Record<string, SentenceKeys> = {
  CREATED: { other: 'groups.sysCreated', you: 'groups.sysCreatedYou' },
  ADDED: { other: 'groups.sysAdded', you: 'groups.sysAddedYou' },
  JOINED: { other: 'groups.sysJoined', you: 'groups.sysJoinedYou' },
  LEFT: { other: 'groups.sysLeft', you: 'groups.sysLeftYou' },
  REMOVED: { other: 'groups.sysRemoved', you: 'groups.sysRemovedYou' },
  RENAMED: { other: 'groups.sysRenamed', you: 'groups.sysRenamedYou' },
  ADMIN_GRANTED: { other: 'groups.sysAdminGranted', you: 'groups.sysAdminGrantedYou' },
  ADMIN_REVOKED: { other: 'groups.sysAdminRevoked', you: 'groups.sysAdminRevokedYou' },
  SETTINGS_CHANGED: { other: 'groups.sysSettings', you: 'groups.sysSettingsYou' },
};

/**
 * Resolves a person id to a short name. `people` maps ids to names when the
 * event carries ids only (the inbox's last message).
 */
function nameFor(person: Person | null | undefined, id: string | null | undefined,
    viewerId: string, people: Map<string, string> | undefined, subject: boolean): string {
  const userId = person?.userId ?? id ?? null;
  if (userId && userId === viewerId) return subject ? t('groups.you') : t('groups.youObject');
  if (person?.displayName) return firstName(person.displayName);
  const known = userId ? people?.get(userId) : undefined;
  return known ? firstName(known) : t('groups.someone');
}

/** The centred line for a system message, e.g. "Selam added Meron". */
export function systemEventText(event: GroupSystemEvent | null | undefined, viewerId: string,
    people?: Map<string, string>): string {
  if (!event) return t('groups.sysUpdated');
  const actorId = event.actor?.userId ?? event.actorId ?? null;
  const hasActor = !!event.actor || !!event.actorId;
  const targets = event.targets?.length
    ? event.targets.map((p) => nameFor(p, null, viewerId, people, false))
    : (event.targetIds ?? []).map((id) => nameFor(null, id, viewerId, people, false));
  const targetText = joinNames(targets);
  // The longest-standing member becomes admin when the last admin leaves:
  // nobody did it.
  if (event.kind === 'ADMIN_GRANTED' && !hasActor) {
    const ids = event.targets?.length ? event.targets.map((p) => p.userId) : (event.targetIds ?? []);
    if (ids.length === 1 && ids[0] === viewerId) return t('groups.sysAdminAutoYou');
    return t('groups.sysAdminAuto', { targets: targetText });
  }
  const keys = SENTENCES[event.kind];
  if (!keys) return t('groups.sysUpdated');
  if (actorId && actorId === viewerId) return t(keys.you, { targets: targetText });
  const actor = nameFor(event.actor, event.actorId, viewerId, people, true);
  return t(keys.other, { actor, targets: targetText });
}

/** Inbox preview: "Hana: see you there", "You: …", a system line, or deleted. */
export function lastMessagePreview(last: GroupLastMessage | null, viewerId: string): string {
  if (!last) return t('groups.noMessages');
  if (last.type === 'SYSTEM') {
    return last.systemEvent
      ? systemEventText(last.systemEvent, viewerId)
      : last.preview ?? t('groups.sysUpdated');
  }
  const text = last.deleted ? t('groups.messageDeleted') : last.preview ?? '';
  if (last.senderId && last.senderId === viewerId) return t('groups.previewYou', { text });
  if (!last.senderName) return text;
  return t('groups.previewSender', { name: firstName(last.senderName), text });
}

/** "Dawit is typing" / "2 people are typing"; '' when nobody is. */
export function typingLabel(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return t('groups.typingOne', { name: firstName(names[0]) });
  return t('groups.typingMany', { count: names.length });
}

/** The note under a member's name in Group info. */
export function memberNote(member: GroupMember, viewerId: string, createdById: string | null): string {
  const by = (p: Person | null) => (p && p.userId === viewerId ? null : firstName(p?.displayName));
  if (member.status === 'INVITED') {
    const name = by(member.invitedBy);
    return name ? t('groups.noteInvited', { name }) : t('groups.noteInvitedByYou');
  }
  if (createdById && member.person.userId === createdById) return t('groups.noteCreated');
  if (member.addedBy) {
    const name = by(member.addedBy);
    return name ? t('groups.noteAddedBy', { name }) : t('groups.noteAddedByYou');
  }
  if (member.invitedBy) {
    const name = by(member.invitedBy);
    return name ? t('groups.noteAccepted', { name }) : t('groups.noteAcceptedYours');
  }
  return '';
}
