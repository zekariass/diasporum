/**
 * Opens (or creates) the canonical 1:1 GENERAL conversation with a person and
 * returns its id. The backend reuses an existing thread and applies the
 * recipient's DM privacy: depending on it the thread opens ACCEPTED or as an
 * outgoing message REQUESTED — the thread screen lets the requester write
 * the opening message either way.
 */

import type { ApiClient } from "@/core/api/api-client";
import { createMessagingApi } from "../services/messaging-api";

export async function openDirectConversation(
  client: ApiClient,
  recipientUserId: string,
): Promise<string> {
  const conversation = await createMessagingApi(client).createConversation({
    contextType: "GENERAL",
    recipientUserId,
  });
  return conversation.id;
}
