"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/business/action-form";
import { attempt, refreshDashboard, requireAccount } from "@/lib/business/access";
import * as api from "@/lib/business/api";
import { MAX_FILES } from "@/lib/business/chats";
import { accountPath, isUuid } from "@/lib/business/paths";

/* Messages to buyers, guests and customers. The backend checks who may read and write in a conversation. */

/** Opens the chat with the buyer of an order, starting it if they never wrote. */
export async function writeToBuyer(accountId: string, orderId: string): Promise<ActionState> {
  const account = await requireAccount(accountId);
  const chat = await attempt(() => api.orderConversation(orderId, account.businessAccountId));
  if (!chat.ok) return { error: chat.error };
  redirect(accountPath(account.id, "messages", { chat: chat.data.id }));
}

/** `id` stays the same when a message is sent again, so that it can't arrive twice. */
export async function send(chatId: string, message: { id: string; text: string; files: string[] }): Promise<ActionState> {
  const text = typeof message?.text === "string" ? message.text.trim() : "";
  const files = Array.isArray(message?.files) ? message.files.filter(isUuid) : [];
  if (!isUuid(message?.id)) return { error: "Something is off with this page. Reload it and try again." };
  if (!text && files.length === 0) return { error: "Write a message first." };
  if (text.length > 10_000) return { error: "Keep the message under 10,000 characters." };
  if (files.length > MAX_FILES) return { error: `Send up to ${MAX_FILES} photos or files at once.` };
  const sent = await attempt(() => api.sendMessage(chatId, { body: text, clientMessageId: message.id, attachmentIds: files }));
  refreshDashboard();
  return sent.ok ? {} : { error: sent.error };
}

/** Called by the page once a conversation is open. When it doesn't work, it just stays unread. */
export async function markRead(chatId: string): Promise<void> {
  const read = await attempt(() => api.markChatRead(chatId));
  if (read.ok) refreshDashboard();
}

export async function archive(chatId: string, archived: boolean): Promise<ActionState> {
  const done = await attempt(() => api.archiveChat(chatId, archived === true));
  refreshDashboard();
  return done.ok ? {} : { error: done.error };
}
