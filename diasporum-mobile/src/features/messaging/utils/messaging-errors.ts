/**
 * User-facing copy for messaging/social machine codes (`ApiError.backendCode`).
 * Unknown codes fall back to the generic `userMessage`.
 */

import { ApiError } from "@/core/api/api-error";

const MESSAGES: Record<string, string> = {
  BLOCKED: "You can't message this person.",
  MESSAGE_REQUESTS_NOT_ALLOWED: "This person isn't accepting messages right now.",
  MESSAGE_REQUEST_COOLDOWN:
    "Your earlier request was declined. You can try again later.",
  MESSAGE_REQUEST_LIMIT:
    "You have too many pending message requests. Wait for some replies first.",
  DIRECT_MESSAGES_MUTED: "Your messaging is temporarily restricted.",
  CONVERSATION_NOT_ACCEPTED: "You can send more once your request is accepted.",
  CONVERSATION_NOT_SENDABLE: "This conversation is closed.",
  USER_NOT_FOUND: "This account isn't available.",
  RECIPIENT_UNAVAILABLE: "This account isn't available.",
  FOLLOW_NOT_ALLOWED: "This person isn't accepting new followers.",
  FOLLOW_BLOCKED: "You can't follow this person.",
  INVALID_MESSAGE_BODY: "Messages must be between 1 and 10,000 characters.",
  TOO_MANY_ATTACHMENTS: "Too many attachments on one message.",
};

export function messagingErrorMessage(err: unknown, fallback: string): string {
  if (!ApiError.isApiError(err)) return fallback;
  const mapped = err.backendCode ? MESSAGES[err.backendCode] : undefined;
  return mapped ?? err.userMessage ?? fallback;
}

/** Codes that retrying the same send can never fix. */
export function isPermanentSendError(err: unknown): boolean {
  if (!ApiError.isApiError(err) || !err.backendCode) return false;
  return [
    "BLOCKED",
    "DIRECT_MESSAGES_MUTED",
    "CONVERSATION_NOT_ACCEPTED",
    "CONVERSATION_NOT_SENDABLE",
    "INVALID_MESSAGE_BODY",
  ].includes(err.backendCode);
}
