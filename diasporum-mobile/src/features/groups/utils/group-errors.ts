/**
 * User-facing copy for the group API's machine codes (`ApiError.backendCode`,
 * docs/design/group-chats.md §4). Unknown codes fall back to the generic
 * `userMessage`, then to the caller's fallback.
 */
import { ApiError } from '@/core/api/api-error';
import { t, type TranslationKey } from '@/core/i18n';

const MESSAGES: Record<string, TranslationKey> = {
  GROUP_NOT_FOUND: 'groups.errorGroupNotFound',
  GROUP_FULL: 'groups.errorGroupFull',
  GROUP_MEMBER_NOT_ADDABLE: 'groups.errorNotAddable',
  NOT_GROUP_ADMIN: 'groups.errorNotAdmin',
  ADMINS_ONLY_SEND: 'groups.errorAdminsOnlySend',
  LAST_ADMIN: 'groups.errorLastAdmin',
  INVITE_NOT_FOUND: 'groups.errorInviteNotFound',
  GROUP_CREATE_LIMIT: 'groups.errorCreateLimit',
  GROUP_INVITE_LIMIT: 'groups.errorInviteLimit',
  GROUP_MEMBERSHIP_LIMIT: 'groups.errorMembershipLimit',
  GROUP_NAME_INVALID: 'groups.errorNameInvalid',
  MESSAGE_TOO_LONG: 'groups.errorMessageTooLong',
  REPLY_TARGET_INVALID: 'groups.errorReplyInvalid',
  ACCOUNT_NOT_ACTIVE: 'groups.errorAccountNotActive',
};

export function groupErrorMessage(err: unknown, fallback: string = t('common.somethingWentWrong')): string {
  if (!ApiError.isApiError(err)) return fallback;
  const key = err.backendCode ? MESSAGES[err.backendCode] : undefined;
  return key ? t(key) : err.userMessage ?? fallback;
}

/** The group is gone for this viewer (never existed, left, removed). */
export function isGroupGone(err: unknown): boolean {
  return ApiError.isApiError(err)
    && (err.backendCode === 'GROUP_NOT_FOUND' || err.isNotFound);
}

/** Codes that resending the same message can never fix. */
export function isPermanentGroupSendError(err: unknown): boolean {
  if (!ApiError.isApiError(err) || !err.backendCode) return false;
  return ['GROUP_NOT_FOUND', 'ADMINS_ONLY_SEND', 'MESSAGE_TOO_LONG', 'REPLY_TARGET_INVALID',
    'ACCOUNT_NOT_ACTIVE'].includes(err.backendCode);
}
